import { useState } from 'react';
import { Check, Monitor, Moon, Sun, Settings as SettingsIcon } from 'lucide-react';
import type { Settings } from '../shared/contracts';
import { resolveLanguage } from '../shared/i18n';
import { errorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';

const tabs = [
  { id: 'general', label: 'settings.tab.general' },
  { id: 'maintenance', label: 'settings.tab.maintenance' },
  { id: 'advanced', label: 'settings.tab.advanced' },
] as const;
type Tab = (typeof tabs)[number]['id'];
const detectedSystem = () =>
  resolveLanguage(
    'system',
    typeof navigator === 'undefined'
      ? []
      : Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator.language],
  );

export function SettingsPage({
  settings,
  onSave,
}: {
  settings: Settings;
  onSave: (settings: Settings) => Promise<void>;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('general');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const update = async (changes: Partial<Settings>) => {
    setError('');
    setSaving(true);
    setSaved(false);
    try {
      await onSave({ ...settings, ...changes });
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const language = settings.language ?? 'system';
  const systemLanguageName = t(
    detectedSystem() === 'zh-Hans' ? 'settings.langName.zhHans' : 'settings.langName.en',
  );
  return (
    <div>
      <div className="home-toolbar">
        <div className="segmented" role="tablist" aria-label={t('settings.sectionsAria')}>
          {tabs.map((item) => (
            <button
              role="tab"
              key={item.id}
              aria-selected={tab === item.id}
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <span className="muted">{t('settings.escHint')}</span>
      </div>
      <div className="page-body settings-page">
        <div className="page-heading">
          <div>
            <span className="eyebrow">{t('settings.eyebrow')}</span>
            <h1>{t('settings.title')}</h1>
            <p className="muted">{t('settings.description')}</p>
          </div>
          <SettingsIcon size={28} />
        </div>
        {error && (
          <p role="alert" className="error-banner">
            {error}
          </p>
        )}
        {tab === 'general' && (
          <>
            <div className="panel settings-group">
              <h2>{t('settings.appearance')}</h2>
              <p className="muted">{t('settings.appearanceHint')}</p>
              <div className="theme-options">
                {[
                  { value: 'system' as const, icon: Monitor, title: t('settings.theme.system') },
                  { value: 'light' as const, icon: Sun, title: t('settings.theme.light') },
                  { value: 'dark' as const, icon: Moon, title: t('settings.theme.dark') },
                ].map((theme) => (
                  <button
                    key={theme.value}
                    disabled={saving}
                    className={settings.theme === theme.value ? 'selected' : ''}
                    aria-pressed={settings.theme === theme.value}
                    onClick={() => update({ theme: theme.value })}
                  >
                    <theme.icon size={24} />
                    <span>{theme.title}</span>
                    {settings.theme === theme.value && <Check size={13} />}
                  </button>
                ))}
              </div>
            </div>
            <div className="panel settings-group">
              <div className="setting-row">
                <div>
                  <strong>{t('settings.language')}</strong>
                  <p className="muted">{t('settings.languageHint')}</p>
                </div>
                <select
                  aria-label={t('settings.languageAria')}
                  value={language}
                  disabled={saving}
                  onChange={(e) => update({ language: e.target.value as Settings['language'] })}
                >
                  <option value="system">
                    {t('settings.languageSystem', { language: systemLanguageName })}
                  </option>
                  <option value="zh-Hans">{t('settings.langName.zhHans')}</option>
                  <option value="en">{t('settings.langName.en')}</option>
                </select>
              </div>
              <div className="setting-row">
                <div>
                  <strong>{t('settings.tray')}</strong>
                  <p className="muted">{t('settings.trayHint')}</p>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={t('settings.tray')}
                  checked={settings.minimizeToTray}
                  disabled={saving}
                  onChange={(e) => update({ minimizeToTray: e.target.checked })}
                />
              </div>
              <div className="setting-row">
                <div>
                  <strong>{t('settings.sampleInterval')}</strong>
                  <p className="muted">{t('settings.sampleIntervalHint')}</p>
                </div>
                <select
                  aria-label={t('settings.sampleInterval')}
                  value={settings.sampleInterval}
                  disabled={saving}
                  onChange={(e) => update({ sampleInterval: Number(e.target.value) })}
                >
                  {[2, 3, 5, 10, 30].map((value) => (
                    <option key={value} value={value}>
                      {t('settings.seconds', { n: value })}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
        {tab === 'maintenance' && (
          <div className="panel settings-group">
            <h2>{t('settings.maintenanceTitle')}</h2>
            <p>{t('settings.maintenanceBody')}</p>
            <p className="muted">{t('settings.maintenanceNote')}</p>
          </div>
        )}
        {tab === 'advanced' && (
          <>
            <div className="panel settings-group">
              <div className="setting-row">
                <div>
                  <strong>{t('settings.retention')}</strong>
                  <p className="muted">{t('settings.retentionHint')}</p>
                </div>
                <select
                  aria-label={t('settings.retention')}
                  value={settings.retentionDays}
                  disabled={saving}
                  onChange={(e) => update({ retentionDays: Number(e.target.value) })}
                >
                  {[1, 7, 30, 90].map((days) => (
                    <option key={days} value={days}>
                      {t('settings.days', { n: days })}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="panel settings-group">
              <h2>{t('settings.localTitle')}</h2>
              <p className="muted">{t('settings.localBody')}</p>
            </div>
          </>
        )}
        {saved && (
          <p className="saved-message" role="status">
            <Check size={14} />
            {t('settings.saved')}
          </p>
        )}
        <div className="settings-about">
          <span className="burrow-mark" />
          <strong>burrow</strong>
          <span>{t('settings.aboutVersion')}</span>
          <span>{t('settings.aboutTagline')}</span>
        </div>
      </div>
    </div>
  );
}
