import { httpClient } from '@wix/essentials';

const SITE_COPY_APP_ID = '97fb6d92-71e8-4b5d-8e48-98e2af7ba141';
const SITE_COPY_ITEM_ID = 'SINGLE_ITEM_ID';
const DATA_ITEMS_URL = 'https://www.wixapis.com/wix-data/v2/items/query';
const PUBLISHED_CONTENT_URL = 'https://www.wixapis.com/translation-published-content/v3/published-contents/query';
const CACHE_TTL_MS = 60_000;
const BROWSER_SNAPSHOT_ID = 'site-copy-data';

export const SITE_COPY_LOCALES = ['en', 'es', 'it'] as const;
export const SITE_COPY_NAMESPACES = [
  'about',
  'account',
  'blog',
  'booking-confirmation',
  'cart',
  'category',
  'comments',
  'club',
  'common',
  'consent',
  'contact-form',
  'contact',
  'dining',
  'donations',
  'events',
  'faq',
  'footer',
  'gift-cards',
  'header',
  'home',
  'journal',
  'lookbook',
  'nav',
  'not-found',
  'order-history',
  'product',
  'profile',
  'reviews',
  'search',
  'services',
  'shop',
  'smart-chat',
  'thank-you',
  'wishlist',
] as const;

const SITE_COPY_ALIASES: Record<string, string> = { home: 'paseo' };

export type SiteCopyLocale = (typeof SITE_COPY_LOCALES)[number];
export type SiteCopyFields = Record<string, string>;
export type SiteCopySnapshot = Record<string, SiteCopyFields>;
export type SiteCopyTranslator = (key: string, options?: Record<string, unknown>) => string;

interface CacheEntry {
  value: SiteCopySnapshot;
  expiresAt: number;
}

interface DataItemResponse {
  dataItems?: Array<{ data?: Record<string, unknown> }>;
}

interface PublishedContentField {
  schemaFieldKey?: string;
  textValue?: string;
}

interface PublishedContentEntry {
  schemaKey?: { entityType?: string };
  fields?: PublishedContentField[];
}

interface PublishedContentResponse {
  publishedContent?: PublishedContentEntry[];
}

const cache = new Map<SiteCopyLocale, CacheEntry>();
let browserSnapshot: Record<string, SiteCopySnapshot> | null = null;
let inflight: Promise<void> | null = null;

function normalizeLocale(locale: string): SiteCopyLocale {
  return (SITE_COPY_LOCALES as readonly string[]).includes(locale) ? locale as SiteCopyLocale : 'en';
}

function toFieldKey(localKey: string): string {
  const parts = localKey.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const key = parts
    .map((part, index) => (index === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('');
  return /^[A-Za-z]/.test(key) ? key : `f${key}`;
}

function toCopyValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const elevatedFetch = httpClient.fetchWithAuth as typeof fetch;
  const response = await elevatedFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`[site-copy] POST ${url} failed: HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchPrimaryCopy(): Promise<SiteCopySnapshot> {
  const entries = await Promise.all(SITE_COPY_NAMESPACES.map(async (namespace) => {
    const response = await postJson<DataItemResponse>(DATA_ITEMS_URL, {
      dataCollectionId: `site-copy-${namespace}`,
      query: {
        filter: { _id: SITE_COPY_ITEM_ID },
        paging: { limit: 1 },
      },
    });
    const data = response.dataItems?.[0]?.data ?? {};
    const fields: SiteCopyFields = {};
    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith('_')) continue;
      const copyValue = toCopyValue(value);
      if (copyValue !== undefined) fields[key] = copyValue;
    }
    return [namespace, fields] as const;
  }));
  const snapshot: SiteCopySnapshot = Object.fromEntries(entries);
  for (const [source, alias] of Object.entries(SITE_COPY_ALIASES)) {
    if (snapshot[source]) snapshot[alias] = { ...snapshot[source] };
  }
  return snapshot;
}

async function fetchTranslatedCopy(locale: SiteCopyLocale): Promise<SiteCopySnapshot> {
  if (locale === 'en') return {};
  const response = await postJson<PublishedContentResponse>(PUBLISHED_CONTENT_URL, {
    query: {
      filter: {
        'schemaKey.appId': { $eq: SITE_COPY_APP_ID },
        'schemaKey.scope': { $eq: 'SITE' },
        'schemaKey.entityType': { $in: SITE_COPY_NAMESPACES.map((namespace) => `site-copy-${namespace}`) },
        entityId: { $eq: SITE_COPY_ITEM_ID },
        locale: { $eq: locale },
      },
      cursorPaging: { limit: 100 },
    },
  });
  const snapshot: SiteCopySnapshot = {};
  for (const entry of response.publishedContent ?? []) {
    const entityType = entry.schemaKey?.entityType;
    if (!entityType?.startsWith('site-copy-')) continue;
    const namespace = entityType.slice('site-copy-'.length);
    const fields = snapshot[namespace] ?? (snapshot[namespace] = {});
    for (const field of entry.fields ?? []) {
      const key = field.schemaFieldKey;
      if (!key) continue;
      const copyValue = toCopyValue(field.textValue);
      if (copyValue !== undefined) fields[key] = copyValue;
    }
    for (const [source, alias] of Object.entries(SITE_COPY_ALIASES)) {
      if (source === namespace) snapshot[alias] = { ...(snapshot[alias] ?? {}), ...fields };
    }
  }
  return snapshot;
}

function mergeSnapshots(base: SiteCopySnapshot, overlay: SiteCopySnapshot): SiteCopySnapshot {
  const merged: SiteCopySnapshot = {};
  for (const [namespace, fields] of Object.entries(base)) merged[namespace] = { ...fields };
  for (const [namespace, fields] of Object.entries(overlay)) {
    merged[namespace] = { ...(merged[namespace] ?? {}), ...fields };
  }
  return merged;
}

export async function primeSiteCopy(): Promise<void> {
  if (inflight) return inflight;
  const now = Date.now();
  const fresh = SITE_COPY_LOCALES.every((locale) => {
    const entry = cache.get(locale);
    return entry !== undefined && entry.expiresAt > now;
  });
  if (fresh) return;

  inflight = (async () => {
    const [primary, spanish, italian] = await Promise.allSettled([
      fetchPrimaryCopy(),
      fetchTranslatedCopy('es'),
      fetchTranslatedCopy('it'),
    ]);
    const expiresAt = Date.now() + CACHE_TTL_MS;
    if (primary.status === 'fulfilled') cache.set('en', { value: primary.value, expiresAt });
    if (spanish.status === 'fulfilled') {
      cache.set('es', { value: mergeSnapshots(primary.status === 'fulfilled' ? primary.value : {}, spanish.value), expiresAt });
    }
    if (italian.status === 'fulfilled') {
      cache.set('it', { value: mergeSnapshots(primary.status === 'fulfilled' ? primary.value : {}, italian.value), expiresAt });
    }
    const failures = [primary, spanish, italian].filter((result) => result.status === 'rejected');
    if (failures.length > 0 && primary.status === 'rejected') throw primary.reason;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

function hydrateBrowserSnapshot(): void {
  if (browserSnapshot || typeof document === 'undefined') return;
  const node = document.getElementById(BROWSER_SNAPSHOT_ID);
  if (!node?.textContent) return;
  try {
    browserSnapshot = JSON.parse(node.textContent) as Record<string, SiteCopySnapshot>;
  } catch {
    browserSnapshot = {};
  }
  for (const locale of SITE_COPY_LOCALES) {
    cache.set(locale, { value: browserSnapshot[locale] ?? {}, expiresAt: Number.POSITIVE_INFINITY });
  }
}

export function getSiteCopySnapshot(locale: string): SiteCopySnapshot {
  const key = normalizeLocale(locale);
  const cached = cache.get(key);
  if (cached) return cached.value;
  hydrateBrowserSnapshot();
  return cache.get(key)?.value ?? {};
}

export function serializeSiteCopyForClient(): string {
  const data = Object.fromEntries(SITE_COPY_LOCALES.map((locale) => [locale, getSiteCopySnapshot(locale)]));
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function parseJsonObject(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function lookupIn(snapshot: SiteCopySnapshot, key: string): string | undefined {
  const separator = key.indexOf('.');
  if (separator <= 0) return undefined;
  const namespace = key.slice(0, separator);
  const localKey = key.slice(separator + 1);
  const value = snapshot[namespace]?.[toFieldKey(localKey)];
  return typeof value === 'string' ? value : undefined;
}

function lookupNested(snapshot: SiteCopySnapshot, key: string): string | undefined {
  const parts = key.split('.');
  if (parts.length < 3) return undefined;
  const namespace = parts[0];
  const root = parts[1];
  const nestedKey = parts.slice(2).join('.');
  const raw = snapshot[namespace]?.[toFieldKey(root)];
  if (typeof raw !== 'string') return undefined;
  const parsed = parseJsonObject(raw);
  if (!parsed) return undefined;
  const value = parsed[nestedKey] ?? parsed[toFieldKey(nestedKey)];
  return typeof value === 'string' ? value : undefined;
}

function lookupCopy(snapshot: SiteCopySnapshot, fallback: SiteCopySnapshot, key: string): string | undefined {
  return lookupIn(snapshot, key)
    ?? lookupNested(snapshot, key)
    ?? lookupIn(fallback, key)
    ?? lookupNested(fallback, key);
}

function formatOption(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function interpolate(value: string, options: Record<string, unknown> | undefined): string {
  if (!options) return value;
  const withDouble = value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, name: string) => formatOption(options[name]));
  return withDouble.replace(/\{\s*([\w.-]+)\s*\}/g, (_, name: string) => formatOption(options[name]));
}

export function createSiteCopyTranslatorFrom(
  snapshot: SiteCopySnapshot,
  fallback: SiteCopySnapshot,
): SiteCopyTranslator {
  return (key, options) => interpolate(lookupCopy(snapshot, fallback, key) ?? key, options);
}

export function createSiteCopyTranslator(locale: string): SiteCopyTranslator {
  return createSiteCopyTranslatorFrom(getSiteCopySnapshot(locale), getSiteCopySnapshot('en'));
}
