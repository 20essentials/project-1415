import { httpClient } from '@wix/essentials';

const SITE_MEDIA_COLLECTION_ID = 'site-copy-home';
const SITE_MEDIA_ITEM_ID = 'SINGLE_ITEM_ID';
const ITEMS_URL = 'https://www.wixapis.com/wix-data/v2/items/query';
const CACHE_TTL_MS = 60_000;

export const SITE_MEDIA_KEYS = [
  'paseoInicioPoster',
  'paseoInstinctPoster',
  'paseoCollectionPoster',
  'paseoProofPoster',
  'paseoCarePoster',
  'paseoHowItWorksPoster',
  'paseoYourSpacePoster',
  'connectorV1',
  'connectorV2',
  'connectorV3',
  'connectorV4',
  'connectorV5',
  'connectorMobileV1',
  'connectorMobileV2',
  'connectorMobileV3',
  'connectorMobileV4',
  'connectorMobileV5',
] as const;

export type SiteMediaKey = (typeof SITE_MEDIA_KEYS)[number];
export type SiteMedia = Partial<Record<SiteMediaKey, string>>;

interface CacheEntry {
  value: SiteMedia;
  expiresAt: number;
}

interface DataItemResponse {
  dataItems?: Array<{ data?: Record<string, unknown> }>;
}

let cache: CacheEntry | null = null;
let inflight: Promise<void> | null = null;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const elevatedFetch = httpClient.fetchWithAuth as typeof fetch;
  const response = await elevatedFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`[site-media] POST ${url} failed: HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchSiteMedia(): Promise<SiteMedia> {
  const response = await postJson<DataItemResponse>(ITEMS_URL, {
    dataCollectionId: SITE_MEDIA_COLLECTION_ID,
    query: {
      filter: { _id: SITE_MEDIA_ITEM_ID },
      paging: { limit: 1 },
    },
  });
  const data = response.dataItems?.[0]?.data ?? {};
  const media: SiteMedia = {};
  for (const key of SITE_MEDIA_KEYS) {
    const value = data[key];
    if (typeof value === 'string' && value) media[key] = value;
  }
  return media;
}

export async function primeSiteMedia(): Promise<void> {
  if (inflight) return inflight;
  const now = Date.now();
  if (cache && cache.expiresAt > now) return;

  inflight = fetchSiteMedia()
    .then((value) => {
      cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function getSiteMedia(): SiteMedia {
  return cache?.value ?? {};
}
