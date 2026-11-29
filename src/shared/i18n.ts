import { i18n } from '@wix/essentials';
import type { TFunction } from 'i18next';
import { createSiteCopyTranslator } from '@/shared/site-copy';

export const LOCALES = ['en', 'es', 'it'] as const;
export type Locale = (typeof LOCALES)[number];
export const PRIMARY_LOCALE: Locale = 'en';

export function useTranslation(): { t: TFunction } {
  const t = createSiteCopyTranslator(currentLanguage()) as unknown as TFunction;
  return { t };
}

export function currentLanguage(): string {
  if (typeof document === 'undefined') return i18n.getLanguage();
  return readSiteLanguage();
}

export function localize(path: string): string {
  return localeUrl(path, currentLanguage());
}

export function stripLocalePrefix(pathname: string): string {
  const [, first, ...rest] = pathname.split('/');
  if (!first || !(LOCALES as readonly string[]).includes(first)) return pathname;
  const remainder = rest.join('/');
  return remainder ? `/${remainder}` : '/';
}

export function localeUrl(pathname: string, locale: string): string {
  const clean = stripLocalePrefix(pathname);
  if (locale === PRIMARY_LOCALE) return clean;
  return clean === '/' ? `/${locale}` : `/${locale}${clean}`;
}

// The URL prefix is authoritative for secondary locales; the cookie covers the primary-locale path.
export function readSiteLanguage(): string {
  if (typeof document === 'undefined') return PRIMARY_LOCALE;
  const pathMatch = /^\/(en|es|it)(?:\/|$)/.exec(window.location.pathname);
  if (pathMatch) return pathMatch[1];
  const cookieMatch = /(?:^|;\s*)wixLanguage=([a-z]{2,3})/i.exec(document.cookie);
  return cookieMatch?.[1] ?? PRIMARY_LOCALE;
}
