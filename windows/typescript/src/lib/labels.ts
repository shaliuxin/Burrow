import type { Diagnostic } from '../shared/contracts';
import type { I18n } from '../shared/i18n';

const CATEGORY_KEYS: Record<string, string> = {
  Folder: 'category.folder',
  File: 'category.file',
  'Installer / archive · older than 30 days': 'category.installerArchive30d',
  'SHA-256 match': 'category.shaMatch',
  'JavaScript dependencies / cache': 'category.jsDeps',
  'Rust build output': 'category.rustBuild',
  'Java build output': 'category.javaBuild',
  '.NET build output': 'category.dotnetBuild',
  'Python environment / cache': 'category.pythonEnv',
  'Temporary files': 'category.cleanKind',
  purge: 'category.purgeKind',
  installers: 'category.installersKind',
  analyze: 'category.analyzeKind',
  duplicates: 'category.duplicatesKind',
  'Similar photos': 'category.similarPhotos',
  'Leftover data · previously installed app': 'category.leftoverPrevious',
  'Leftover data · stale app data': 'category.leftoverStale',
};

/** Maps scan category tokens (stored in English) to the current language for display only. */
export function categoryLabel(category: string, i18n: I18n): string {
  const key = CATEGORY_KEYS[category];
  if (key) return i18n.t(key);
  const temporary = /^Temporary files · older than (\d+) days$/.exec(category);
  if (temporary) return i18n.t('category.temporaryOlder', { days: temporary[1] });
  return category;
}

const WARNING_PROVIDERS: Record<string, string> = {
  'CPU counters': 'warning.provider.cpu',
  'Memory counters': 'warning.provider.memory',
  'Disk counters': 'warning.provider.disk',
  'Network interfaces': 'warning.provider.networkInterfaces',
  'Network traffic': 'warning.provider.networkTraffic',
  'Battery information': 'warning.provider.battery',
  'Process information': 'warning.provider.processes',
};

const WARNING_KEYS: Record<string, string> = {
  'System uptime is unavailable.': 'warning.uptime',
  'Disk counters are unavailable; this sample is partial.': 'warning.diskPartial',
  'Process information is unavailable; this sample is partial.': 'warning.processesPartial',
};

/** Telemetry warnings are stored as stable English tokens; localize them at display time. */
export function warningLabel(warning: string, i18n: I18n): string {
  const key = WARNING_KEYS[warning];
  if (key) return i18n.t(key);
  const partial = /^(.+) is unavailable; this sample is partial\.$/.exec(warning);
  if (partial) {
    const providerKey = WARNING_PROVIDERS[partial[1]];
    if (providerKey) return i18n.t('warning.partial', { name: i18n.t(providerKey) });
  }
  return warning;
}

const DIAGNOSTIC_NAMES: Record<string, string> = {
  'Network interface': 'diag.networkInterface',
  'DNS configuration': 'diag.dnsConfig',
  'Public DNS lookup': 'diag.publicDns',
  'Example network adapter': 'diag.exampleAdapter',
};

const DIAGNOSTIC_DETAILS: Record<string, string> = {
  'No non-loopback network address is available.': 'diag.detail.noNonLoopback',
  'No DNS servers were reported.': 'diag.detail.noDns',
  'Resolved example.com successfully.': 'diag.detail.resolved',
  'The DNS query returned no IPv4 addresses.': 'diag.detail.noIpv4',
  'Could not resolve example.com. Check DNS settings, your network connection, or VPN.':
    'diag.detail.resolveFailed',
  'Ethernet · 192.168.1.42. Preview data; no network checks were performed.':
    'diag.detail.previewExample',
};

/** Network diagnostics keep their raw engine text; translate the known results for display. */
export function diagnosticLabel(diagnostic: Diagnostic, i18n: I18n): Diagnostic {
  const nameKey = DIAGNOSTIC_NAMES[diagnostic.name];
  const detailKey = DIAGNOSTIC_DETAILS[diagnostic.detail];
  const active = /^(\d+) active local address(?:es)?\.$/.exec(diagnostic.detail);
  return {
    ...diagnostic,
    name: nameKey ? i18n.t(nameKey) : diagnostic.name,
    detail: active
      ? i18n.tp('diag.detail.activeAddresses', Number(active[1]), { n: active[1] })
      : detailKey
        ? i18n.t(detailKey)
        : diagnostic.detail,
  };
}

export function rawLabel(value: string, i18n: I18n): string {
  if (value === 'Unavailable') return i18n.t('label.unavailable');
  if (value === 'Unassigned') return i18n.t('label.unassigned');
  return value;
}
