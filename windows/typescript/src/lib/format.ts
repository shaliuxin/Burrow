import type { LanguageCode } from '../shared/i18n';

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** index).toFixed(index ? decimals : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][index]}`;
}
export function formatUptime(seconds: number, language: LanguageCode = 'en'): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (language === 'zh-Hans')
    return days ? `${days} 天 ${hours} 小时` : `${Math.floor(seconds / 3600)} 小时 ${minutes} 分钟`;
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
}
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Electron's ipcRenderer.invoke wraps main-process errors; show only the message itself.
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '');
}
