import { describe, expect, it } from 'vitest';
import { formatUptime } from '../src/lib/format';
import {
  categoryLabel,
  diagnosticLabel,
  rawLabel,
  warningLabel,
} from '../src/lib/labels';
import { en, messages, zhHans } from '../src/shared/messages';
import {
  createI18n,
  languageFromLocale,
  normalizeLanguagePreference,
  resolveLanguage,
  translate,
  translatePlural,
} from '../src/shared/i18n';

describe('language preference and system detection', () => {
  it('normalizes stored language aliases and rejects unknown values', () => {
    expect(normalizeLanguagePreference('zh')).toBe('zh-Hans');
    expect(normalizeLanguagePreference('zh-CN')).toBe('zh-Hans');
    expect(normalizeLanguagePreference('zh-Hans')).toBe('zh-Hans');
    expect(normalizeLanguagePreference('简体中文')).toBe('zh-Hans');
    expect(normalizeLanguagePreference('en-US')).toBe('en');
    expect(normalizeLanguagePreference('EN')).toBe('en');
    expect(normalizeLanguagePreference('system')).toBe('system');
    expect(normalizeLanguagePreference('fr-FR')).toBe('system');
    expect(normalizeLanguagePreference(undefined)).toBe('system');
    expect(normalizeLanguagePreference(42)).toBe('system');
  });

  it('maps system locales to bundled languages with English fallback', () => {
    expect(languageFromLocale('zh-CN')).toBe('zh-Hans');
    expect(languageFromLocale('zh-Hans-CN')).toBe('zh-Hans');
    expect(languageFromLocale('zh_TW')).toBe('zh-Hans');
    expect(languageFromLocale('en-US')).toBe('en');
    expect(languageFromLocale('de-DE')).toBe('en');
    expect(languageFromLocale('')).toBe('en');
  });

  it('follows the first system locale unless the user picked a language', () => {
    expect(resolveLanguage('system', ['zh-CN', 'en-US'])).toBe('zh-Hans');
    expect(resolveLanguage('system', 'zh-CN')).toBe('zh-Hans');
    expect(resolveLanguage('system', ['en-US', 'zh-CN'])).toBe('en');
    expect(resolveLanguage('system', [])).toBe('en');
    expect(resolveLanguage('system', undefined)).toBe('en');
    expect(resolveLanguage('en', ['zh-CN'])).toBe('en');
    expect(resolveLanguage('zh-Hans', ['en-US'])).toBe('zh-Hans');
    expect(resolveLanguage('zh-cn', ['en-US'])).toBe('zh-Hans');
    expect(resolveLanguage(undefined, ['zh-CN'])).toBe('zh-Hans');
  });
});

describe('translation catalogs', () => {
  it('keeps English and Simplified Chinese keys in sync with non-empty text', () => {
    const missingInChinese = Object.keys(en).filter((key) => {
      if (key in zhHans) return false;
      // Chinese has no singular form; `translatePlural` falls back to `.other`.
      if (key.endsWith('.one') && `${key.slice(0, -4)}.other` in zhHans) return false;
      return true;
    });
    expect(missingInChinese).toEqual([]);
    const missingInEnglish = Object.keys(zhHans).filter((key) => !(key in en));
    expect(missingInEnglish).toEqual([]);
    for (const [language, table] of Object.entries(messages))
      for (const [key, value] of Object.entries(table)) {
        expect(value.trim(), `${language}:${key}`).not.toBe('');
      }
  });

  it('interpolates named parameters and keeps unknown keys visible', () => {
    expect(translate('en', 'settings.seconds', { n: 5 })).toBe('5 seconds');
    expect(translate('zh-Hans', 'settings.seconds', { n: 5 })).toBe('5 秒');
    expect(translate('zh-Hans', 'missing.key')).toBe('missing.key');
    expect(translate('zh-Hans', 'settings.seconds', { other: 1 })).toBe('{n} 秒');
  });

  it('selects singular and plural forms per language', () => {
    expect(translatePlural('en', 'recycle.moved', 1, { n: 1, bytes: '1 KB' })).toBe(
      '1 item · 1 KB moved to Recycle Bin.',
    );
    expect(translatePlural('en', 'recycle.moved', 2, { n: 2, bytes: '2 KB' })).toBe(
      '2 items · 2 KB moved to Recycle Bin.',
    );
    expect(translatePlural('zh-Hans', 'recycle.moved', 1, { n: 1, bytes: '1 KB' })).toBe(
      '1 项 · 1 KB 已移入回收站。',
    );
    expect(translatePlural('en', 'history.samplesNote', 2, { n: 2 })).toBe(
      '2 samples · stored locally · breaks in sampling remain gaps',
    );
    expect(translatePlural('en', 'missing.plural', 1)).toBe('missing.plural');
  });

  it('exposes matching English and Chinese UI helpers', () => {
    const english = createI18n('en');
    const chinese = createI18n('zh-Hans');
    expect(english.locale).toBe('en-US');
    expect(chinese.locale).toBe('zh-CN');
    expect(english.t('tool.clean')).toBe('Clean');
    expect(chinese.t('tool.clean')).toBe('清理');
    expect(english.tp('duplicates.keeping', 1, { n: 1 })).toBe('Keeping 1 copy');
    expect(chinese.tp('duplicates.keeping', 3, { n: 3 })).toBe('保留 3 份');
  });
});

describe('display labels for engine tokens', () => {
  const english = createI18n('en');
  const chinese = createI18n('zh-Hans');

  it('localizes scan categories without losing unknown values', () => {
    expect(categoryLabel('Folder', chinese)).toBe('文件夹');
    expect(categoryLabel('Temporary files · older than 7 days', english)).toBe(
      'Temporary files · older than 7 days',
    );
    expect(categoryLabel('Temporary files · older than 7 days', chinese)).toBe(
      '临时文件 · 超过 7 天',
    );
    expect(categoryLabel('Installer / archive · older than 30 days', chinese)).toBe(
      '安装包 / 压缩包 · 超过 30 天',
    );
    expect(categoryLabel('purge', chinese)).toBe('项目构建产物');
    expect(categoryLabel('custom token', chinese)).toBe('custom token');
  });

  it('localizes telemetry warnings and diagnostic results', () => {
    expect(warningLabel('Memory counters is unavailable; this sample is partial.', chinese)).toBe(
      '内存计数器不可用；此样本不完整。',
    );
    expect(warningLabel('System uptime is unavailable.', chinese)).toBe('系统运行时间不可用。');
    expect(warningLabel('Something else happened.', chinese)).toBe('Something else happened.');
    expect(
      diagnosticLabel(
        {
          name: 'Network interface',
          status: 'pass',
          detail: '2 active local addresses.',
        },
        chinese,
      ),
    ).toEqual({ name: '网络接口', status: 'pass', detail: '2 个活动的本地地址。' });
    expect(
      diagnosticLabel(
        {
          name: 'Public DNS lookup',
          status: 'fail',
          detail: 'Could not resolve example.com. Check DNS settings, your network connection, or VPN.',
        },
        chinese,
      ),
    ).toEqual({
      name: '公共 DNS 查询',
      status: 'fail',
      detail: '无法解析 example.com。请检查 DNS 设置、网络连接或 VPN。',
    });
    expect(
      diagnosticLabel(
        { name: 'DNS configuration', status: 'pass', detail: '10.0.0.1, 10.0.0.2' },
        chinese,
      ),
    ).toEqual({ name: 'DNS 配置', status: 'pass', detail: '10.0.0.1, 10.0.0.2' });
    expect(
      diagnosticLabel(
        { name: 'Custom check', status: 'warning', detail: 'Raw detail' },
        chinese,
      ),
    ).toEqual({ name: 'Custom check', status: 'warning', detail: 'Raw detail' });
  });

  it('localizes placeholder raw values and formats uptime', () => {
    expect(rawLabel('Unavailable', chinese)).toBe('不可用');
    expect(rawLabel('Unassigned', chinese)).toBe('未分配');
    expect(rawLabel('AMD Ryzen 7', chinese)).toBe('AMD Ryzen 7');
    expect(formatUptime(183420)).toBe('2d 2h');
    expect(formatUptime(183420, 'zh-Hans')).toBe('2 天 2 小时');
    expect(formatUptime(3720)).toBe('1h 2m');
    expect(formatUptime(3720, 'zh-Hans')).toBe('1 小时 2 分钟');
  });
});
