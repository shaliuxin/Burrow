import { useMemo, useSyncExternalStore } from 'react';
import {
  createI18n,
  normalizeLanguagePreference,
  resolveLanguage,
  type I18n,
  type LanguageCode,
  type LanguagePreference,
} from '../shared/i18n';

function systemLocales(): string[] {
  if (typeof navigator === 'undefined') return [];
  const languages = Array.isArray(navigator.languages) ? [...navigator.languages] : [];
  if (languages.length) return languages;
  return navigator.language ? [navigator.language] : [];
}

let preference: LanguagePreference = 'system';
let current: LanguageCode = resolveLanguage(preference, systemLocales());
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function getCurrentLanguage(): LanguageCode {
  return current;
}

export function currentI18n(): I18n {
  return createI18n(current);
}

/** Applies the stored preference. While it is `system`, the OS display language decides. */
export function applyLanguagePreference(value: unknown): void {
  preference = normalizeLanguagePreference(value);
  const next = resolveLanguage(preference, systemLocales());
  if (next !== current) {
    current = next;
    emit();
  }
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useI18n(): I18n {
  const language = useSyncExternalStore(subscribeLanguage, getCurrentLanguage, getCurrentLanguage);
  return useMemo(() => createI18n(language), [language]);
}
