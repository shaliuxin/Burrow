import { messages } from './messages';

export type LanguageCode = 'en' | 'zh-Hans';
export type LanguagePreference = 'system' | LanguageCode;
export const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ['system', 'zh-Hans', 'en'];
export type TranslateParams = Record<string, string | number>;

export interface I18n {
  readonly lang: LanguageCode;
  readonly locale: string;
  t(key: string, params?: TranslateParams): string;
  tp(key: string, count: number, params?: TranslateParams): string;
}

/** Accepts stored or renderer-supplied values and falls back to following the system. */
export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  if (typeof value !== 'string') return 'system';
  const normalized = value.trim().toLowerCase();
  if (['zh', 'zh-hans', 'zh-cn', 'zh-sg', 'chinese', '简体中文'].includes(normalized)) return 'zh-Hans';
  if (['en', 'en-us', 'en-gb', 'english'].includes(normalized)) return 'en';
  return 'system';
}

/** Chinese variants use the Simplified Chinese dictionary; every other language uses English. */
export function languageFromLocale(locale: string | null | undefined): LanguageCode {
  return typeof locale === 'string' && /^zh(?:$|[-_])/i.test(locale.trim())
    ? 'zh-Hans'
    : 'en';
}

/** Resolves the stored preference against the ordered system locales. */
export function resolveLanguage(
  preference: unknown,
  systemLocales: string | readonly string[] | null | undefined,
): LanguageCode {
  const normalized = normalizeLanguagePreference(preference);
  if (normalized !== 'system') return normalized;
  const list =
    typeof systemLocales === 'string'
      ? [systemLocales]
      : Array.isArray(systemLocales)
        ? systemLocales
        : [];
  for (const locale of list) {
    if (typeof locale === 'string' && locale.trim()) return languageFromLocale(locale);
  }
  return 'en';
}

function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

export function translate(
  language: LanguageCode,
  key: string,
  params?: TranslateParams,
): string {
  const table = messages[language] ?? messages.en;
  const template = table[key] ?? messages.en[key] ?? key;
  return interpolate(template, params);
}

/** English distinguishes singular and plural (`key.one` / `key.other`); Chinese only needs `key.other`. */
export function translatePlural(
  language: LanguageCode,
  key: string,
  count: number,
  params?: TranslateParams,
): string {
  const table = messages[language] ?? messages.en;
  const category = language === 'en' && count === 1 ? 'one' : 'other';
  const template =
    table[`${key}.${category}`] ??
    table[`${key}.other`] ??
    table[`${key}.one`] ??
    messages.en[`${key}.${category}`] ??
    messages.en[`${key}.other`] ??
    messages.en[`${key}.one`] ??
    key;
  return interpolate(template, { ...params, count });
}

export function createI18n(language: LanguageCode): I18n {
  const lang = language === 'zh-Hans' ? 'zh-Hans' : 'en';
  return {
    lang,
    locale: lang === 'zh-Hans' ? 'zh-CN' : 'en-US',
    t: (key, params) => translate(lang, key, params),
    tp: (key, count, params) => translatePlural(lang, key, count, params),
  };
}
