import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Copy,
  Download,
  ExternalLink,
  File,
  Folder,
  FolderOpen,
  HardDrive,
  Image,
  Info,
  LoaderCircle,
  Network,
  Package,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  BurrowAPI,
  Diagnostic,
  InstalledApp,
  OptimizeAction,
  PortInfo,
  Route,
  ScanEntry,
  ScanKind,
  ScanProgress,
  ScanResult,
  Snapshot,
} from '../shared/contracts';
import { errorMessage as cleanMessage, formatBytes } from '../lib/format';
import { currentI18n, useI18n } from '../lib/i18n';
import { categoryLabel, diagnosticLabel, rawLabel } from '../lib/labels';
import '../styles/tools.css';

type ToolProps = { api: BurrowAPI };
const errorMessage = (error: unknown) =>
  error instanceof Error ? cleanMessage(error) : currentI18n().t('common.genericError');
const navigate = (route: Route) =>
  window.dispatchEvent(new CustomEvent('burrow:navigate', { detail: route }));
const count = (value: number) => value.toLocaleString();
const accents = [
  '#4FA3E3',
  '#35C2A5',
  '#E6A93C',
  '#F0714E',
  '#8E84F0',
  '#DB7E9C',
  '#6FB06A',
  '#D98C5F',
];

function Heading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading tool-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {action}
    </header>
  );
}

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <div className={`tool-notice ${error ? 'tool-error' : ''}`} role={error ? 'alert' : 'status'}>
      <Info size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="tool-search">
      <Search size={16} aria-hidden="true" />
      <span className="tool-sr-only">{placeholder}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        type="search"
      />
    </label>
  );
}

function Busy({ text }: { text: string }) {
  return (
    <div className="tool-loading" role="status">
      <LoaderCircle className="tool-spin" size={20} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

function useScan(api: BurrowAPI, kind: ScanKind) {
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState('');
  const [root, setRoot] = useState('');
  const [choosing, setChoosing] = useState(false);
  const active = useRef(false);
  useEffect(
    () =>
      api.onScanProgress((value) => {
        if (active.current) setProgress(value);
      }),
    [api],
  );

  async function start(path = root) {
    if (active.current) return;
    active.current = true;
    setScanning(true);
    setError('');
    setProgress(null);
    try {
      const next = await api.scan(
        kind,
        kind === 'clean' || kind === 'leftovers' ? undefined : path || undefined,
      );
      setResult(next);
      setRoot(next.root);
      return next;
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      active.current = false;
      setScanning(false);
    }
  }

  async function choose() {
    setChoosing(true);
    setError('');
    try {
      const selected = await api.chooseFolder();
      if (selected) {
        setRoot(selected);
        setResult(null);
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setChoosing(false);
    }
  }

  async function cancel() {
    try {
      await api.cancelScan();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    }
  }

  return {
    result,
    scanning,
    progress,
    error,
    setError,
    root,
    choosing,
    start,
    choose,
    cancel,
    invalidate: () => setResult(null),
  };
}

type ScanState = ReturnType<typeof useScan>;
function ScanControls({
  state,
  action = 'Scan folder',
  disabled = false,
  fixedScope = false,
  allowDefaultScope = false,
  scopeLabel,
  scopeFallback,
  chooseLabel,
}: {
  state: ScanState;
  action?: string;
  disabled?: boolean;
  fixedScope?: boolean;
  /** True when scanning without choosing a folder falls back to a sensible default. */
  allowDefaultScope?: boolean;
  scopeLabel?: string;
  scopeFallback?: string;
  chooseLabel?: string;
}) {
  const { t } = useI18n();
  const label = scopeLabel ?? (fixedScope ? t('scan.currentUserTemp') : t('scan.selectedFolder'));
  const fallbackPath = scopeFallback ?? t(fixedScope ? 'scan.tempFolder' : 'scan.chooseToBegin');
  return (
    <>
      <div className="tool-scan-controls">
        <div className="tool-folder-path">
          <FolderOpen size={19} aria-hidden="true" />
          <div>
            <span className="tool-label">{label}</span>
            <span title={state.root || fallbackPath}>{state.root || fallbackPath}</span>
          </div>
        </div>
        {!fixedScope && (
          <button
            className="button"
            onClick={() => void state.choose()}
            disabled={disabled || state.scanning || state.choosing}
          >
            <Folder size={15} aria-hidden="true" />
            {state.choosing ? t('scan.choosing') : (chooseLabel ?? t('scan.chooseFolder'))}
          </button>
        )}
        <button
          className="button primary"
          onClick={() => void state.start()}
          disabled={
            disabled ||
            (!fixedScope && !allowDefaultScope && !state.root) ||
            state.scanning ||
            state.choosing
          }
        >
          <Search size={15} aria-hidden="true" />
          {action}
        </button>
      </div>
      {state.scanning && (
        <div className="tool-scan-progress" role="status">
          <div className="tool-progress-top">
            <LoaderCircle size={17} className="tool-spin" aria-hidden="true" />
            <strong>{t('scan.reading')}</strong>
            <span className="muted">
              {state.progress
                ? t('scan.progress', {
                    count: count(state.progress.scanned),
                    bytes: formatBytes(state.progress.bytes),
                  })
                : t('scan.preparing')}
            </span>
            <button className="button tool-small" onClick={() => void state.cancel()}>
              <X size={14} aria-hidden="true" />
              {t('scan.cancel')}
            </button>
          </div>
          <div className="tool-indeterminate" />
          <p className="tool-path muted">{state.progress?.path || t('scan.tip')}</p>
        </div>
      )}
      {state.error && <Notice error>{state.error}</Notice>}
    </>
  );
}

function ScanFootnote({ result }: { result: ScanResult }) {
  const { t, locale } = useI18n();
  return (
    <div className="tool-scan-footnote">
      <span>
        {t('scan.footScanned', {
          n: count(result.scanned),
          time: new Date(result.timestamp).toLocaleTimeString(locale, {
            hour: '2-digit',
            minute: '2-digit',
          }),
        })}
      </span>
      {result.skipped > 0 && <span>{t('scan.footSkipped', { n: count(result.skipped) })}</span>}
      {result.truncated && <span className="tool-warning-text">{t('scan.footLimit')}</span>}
      {result.cancelled && (
        <span className="tool-warning-text">{t('scan.footCancelled')}</span>
      )}
    </div>
  );
}

const cleanCategories = [
  {
    kind: 'clean',
    titleKey: 'clean.cat.temp.title',
    descriptionKey: 'clean.cat.temp.detail',
    icon: Sparkles,
    color: '#35C2A5',
  },
  {
    kind: 'purge',
    titleKey: 'clean.cat.purge.title',
    descriptionKey: 'clean.cat.purge.detail',
    icon: Boxes,
    color: '#6FB06A',
  },
  {
    kind: 'installers',
    titleKey: 'clean.cat.installers.title',
    descriptionKey: 'clean.cat.installers.detail',
    icon: Download,
    color: '#D98C5F',
  },
] as const;

function CleanPage({ api }: ToolProps) {
  const { t } = useI18n();
  const [category, setCategory] = useState<'clean' | 'purge' | 'installers'>('clean');
  return (
    <div className="tool-page tool-clean">
      <Heading
        eyebrow={t('clean.eyebrow')}
        title={t('clean.title')}
        description={t('clean.description')}
      />
      <div className="tool-category-grid" aria-label={t('scan.categoryAria')}>
        {cleanCategories.map((item) => (
          <button
            key={item.kind}
            className={`panel tool-category ${category === item.kind ? 'is-active' : ''}`}
            style={{ '--tool-accent': item.color } as CSSProperties}
            aria-pressed={category === item.kind}
            onClick={() => setCategory(item.kind)}
          >
            <item.icon size={25} strokeWidth={1.7} aria-hidden="true" />
            <div>
              <strong>{t(item.titleKey)}</strong>
              <span>{t(item.descriptionKey)}</span>
            </div>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div hidden={category !== 'clean'}>
        <CleanupScan api={api} kind="clean" />
      </div>
      <div hidden={category !== 'purge'}>
        <CleanupScan api={api} kind="purge" />
      </div>
      <div hidden={category !== 'installers'}>
        <CleanupScan api={api} kind="installers" />
      </div>
    </div>
  );
}

function useRecycle(api: BurrowAPI, state: ScanState) {
  const { t, tp } = useI18n();
  const [recycling, setRecycling] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef(false);

  async function recycle(ids: string[]) {
    if (!state.result || !ids.length || active.current || api.mode === 'preview') return;
    const snapshot = state.result;
    active.current = true;
    setRecycling(true);
    state.setError('');
    setMessage('');
    try {
      const outcome = await api.recycle(snapshot.id, ids);
      const moved = tp('recycle.moved', outcome.recycled, {
        n: count(outcome.recycled),
        bytes: formatBytes(outcome.bytes),
      });
      setMessage(
        `${
          outcome.cancelled
            ? outcome.recycled > 0
              ? t('recycle.stopped', { moved })
              : t('recycle.cancelled')
            : moved
        }${
          outcome.failures.length
            ? ` ${tp('recycle.issues', outcome.failures.length, {
                n: outcome.failures.length,
                list: outcome.failures.slice(0, 3).join('; '),
              })}`
            : ''
        }`,
      );
      if (!outcome.cancelled || outcome.recycled > 0) {
        // Never expose IDs from the pre-removal scan after a partial or completed batch.
        state.invalidate();
        await state.start(snapshot.root);
      }
    } catch (failure) {
      state.invalidate();
      state.setError(t('recycle.scanAgain', { message: errorMessage(failure) }));
    } finally {
      active.current = false;
      setRecycling(false);
      setStopping(false);
    }
  }
  async function stop() {
    setStopping(true);
    if (!(await state.cancel())) setStopping(false);
  }
  return { recycling, stopping, message, setMessage, recycle, stop };
}

function CleanupScan({ api, kind }: ToolProps & { kind: 'clean' | 'purge' | 'installers' }) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const state = useScan(api, kind);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { recycling, stopping, message, setMessage, recycle, stop } = useRecycle(api, state);
  const entries = state.result?.entries || [];
  const visible = useMemo(
    () =>
      entries
        .filter((entry) =>
          `${entry.name} ${entry.path} ${entry.category}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .sort((a, b) => b.bytes - a.bytes),
    [entries, query],
  );
  useEffect(() => {
    setSelected(new Set());
  }, [state.result]);
  const selectedBytes = entries.reduce(
    (total, entry) => total + (selected.has(entry.id) ? entry.bytes : 0),
    0,
  );
  const allVisibleSelected = visible.length > 0 && visible.every((entry) => selected.has(entry.id));
  const someVisibleSelected = visible.some((entry) => selected.has(entry.id));
  function toggle(id: string) {
    if (!selected.has(id) && selected.size >= 200) {
      setMessage(t('cleanup.limit200'));
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 200) next.add(id);
      return next;
    });
  }
  function toggleVisible() {
    const clear = allVisibleSelected || (selected.size >= 200 && someVisibleSelected);
    if (!clear && visible.filter((entry) => !selected.has(entry.id)).length + selected.size > 200)
      setMessage(t('cleanup.selectedMax'));
    setSelected((current) => {
      const next = new Set(current);
      for (const entry of visible) {
        if (clear) next.delete(entry.id);
        else if (next.size < 200) next.add(entry.id);
      }
      return next;
    });
  }
  async function reveal(path: string) {
    try {
      await api.reveal(path);
    } catch (failure) {
      state.setError(errorMessage(failure));
    }
  }

  return (
    <section className="panel tool-scan-panel">
      <div className="tool-section-heading">
        <div>
          <h2>{t(`cleanup.heading.${kind}`)}</h2>
          <p className="muted">{t(`cleanup.desc.${kind}`)}</p>
        </div>
        <span className="pill">
          {api.mode === 'preview' ? t('cleanup.pillPreview') : t('cleanup.pillLocal')}
        </span>
      </div>
      <ScanControls
        state={state}
        disabled={recycling}
        fixedScope={kind === 'clean'}
        action={kind === 'clean' ? t('scan.scanTemp') : t('scan.scanFolder')}
      />
      {kind === 'clean' && <Notice>{t('cleanup.cleanNotice')}</Notice>}
      {api.mode === 'preview' && <Notice>{t('cleanup.previewNotice')}</Notice>}
      {message && <Notice>{message}</Notice>}
      {state.result && !state.scanning ? (
        <>
          <div className="tool-results-toolbar">
            <div>
              <strong>{formatBytes(state.result.totalBytes)}</strong>
              <span className="muted">
                {tp('cleanup.across', entries.length, { count: count(entries.length) })}
              </span>
            </div>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t('cleanup.filterPlaceholder')}
            />
          </div>
          {visible.length ? (
            <div className="tool-table-wrap">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th className="tool-check-cell">
                      <input
                        type="checkbox"
                        aria-label={t('cleanup.selectAllAria')}
                        ref={(element) => {
                          if (element)
                            element.indeterminate = someVisibleSelected && !allVisibleSelected;
                        }}
                        checked={allVisibleSelected}
                        onChange={toggleVisible}
                        disabled={recycling}
                      />
                    </th>
                    <th>{t('table.item')}</th>
                    <th>{t('table.category')}</th>
                    <th className="tool-align-right">{t('table.size')}</th>
                    <th>
                      <span className="tool-sr-only">{t('table.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((entry) => (
                    <tr key={entry.id} className={selected.has(entry.id) ? 'is-selected' : ''}>
                      <td className="tool-check-cell">
                        <input
                          type="checkbox"
                          checked={selected.has(entry.id)}
                          aria-label={t('cleanup.selectItem', { name: entry.name })}
                          onChange={() => toggle(entry.id)}
                          disabled={recycling}
                        />
                      </td>
                      <td>
                        <div className="tool-file">
                          <span className="tool-file-icon">
                            {entry.isDirectory ? (
                              <Folder size={19} aria-hidden="true" />
                            ) : kind === 'clean' ? (
                              <File size={19} aria-hidden="true" />
                            ) : (
                              <Package size={19} aria-hidden="true" />
                            )}
                          </span>
                          <span>
                            <strong>{entry.name}</strong>
                            <small title={entry.path}>{entry.path}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="tool-tag">{categoryLabel(entry.category, i18n)}</span>
                      </td>
                      <td className="tool-align-right tool-mono">{formatBytes(entry.bytes)}</td>
                      <td>
                        <button
                          className="tool-icon-button"
                          aria-label={t('cleanup.revealItem', { name: entry.name })}
                          title={t('cleanup.revealTitle')}
                          onClick={() => void reveal(entry.path)}
                        >
                          <ExternalLink size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state tool-empty">
              <CheckCircle2 size={30} aria-hidden="true" />
              <h3>{query ? t('cleanup.emptyQueryTitle') : t('cleanup.emptyTitle')}</h3>
              <p className="muted">
                {query
                  ? t('cleanup.emptyQueryBody')
                  : kind === 'clean'
                    ? t('cleanup.emptyCleanBody')
                    : t('cleanup.emptyOtherBody')}
              </p>
            </div>
          )}
          <div className="tool-selection-bar">
            <span>
              <strong>{t('cleanup.selected', { n: selected.size })}</strong>
              <span className="muted"> · {formatBytes(selectedBytes)}</span>
            </span>
            <div className="tool-recycle-actions">
              {recycling && (
                <button className="button" onClick={() => void stop()} disabled={stopping}>
                  {stopping ? t('cleanup.stopping') : t('cleanup.stopAfter')}
                </button>
              )}
              <button
                className="button primary"
                disabled={selected.size === 0 || recycling || api.mode === 'preview'}
                onClick={() => void recycle([...selected])}
              >
                {recycling ? (
                  <LoaderCircle size={16} className="tool-spin" aria-hidden="true" />
                ) : (
                  <Trash2 size={16} aria-hidden="true" />
                )}
                {recycling ? t('cleanup.moving') : t('cleanup.reviewRecycle')}
              </button>
            </div>
          </div>
          <p className="muted tool-caption">
            {t('cleanup.caption')} {kind === 'purge' && t('cleanup.captionPurge')}
          </p>
          <ScanFootnote result={state.result} />
        </>
      ) : (
        !state.scanning && (
          <div className="empty-state tool-empty">
            <FolderOpen size={33} strokeWidth={1.4} aria-hidden="true" />
            <h3>
              {kind === 'clean' ? t('cleanup.startTitle.clean') : t('cleanup.startTitle.other')}
            </h3>
            <p className="muted">{t(`cleanup.startBody.${kind}`)}</p>
            <span className="tool-caption muted">{t('cleanup.startCaption')}</span>
          </div>
        )
      )}
    </section>
  );
}

type MapItem = { entry: ScanEntry | null; name: string; bytes: number; color: string };
type MapRect = MapItem & { x: number; y: number; width: number; height: number };
function partitionMap(items: MapItem[], x = 0, y = 0, width = 100, height = 100): MapRect[] {
  if (!items.length) return [];
  if (items.length === 1) return [{ ...items[0], x, y, width, height }];
  const total = items.reduce((sum, item) => sum + item.bytes, 0);
  let split = 1;
  let leftBytes = items[0].bytes;
  while (
    split < items.length - 1 &&
    Math.abs(leftBytes + items[split].bytes - total / 2) < Math.abs(leftBytes - total / 2)
  ) {
    leftBytes += items[split].bytes;
    split++;
  }
  const ratio = total > 0 ? leftBytes / total : split / items.length;
  return width * 1.8 >= height
    ? [
        ...partitionMap(items.slice(0, split), x, y, width * ratio, height),
        ...partitionMap(items.slice(split), x + width * ratio, y, width * (1 - ratio), height),
      ]
    : [
        ...partitionMap(items.slice(0, split), x, y, width, height * ratio),
        ...partitionMap(items.slice(split), x, y + height * ratio, width, height * (1 - ratio)),
      ];
}

function AnalyzePage({ api }: ToolProps) {
  const { t } = useI18n();
  const state = useScan(api, 'analyze');
  const [query, setQuery] = useState('');
  const [trail, setTrail] = useState<{ name: string; path: string }[]>([]);
  const entries = useMemo(
    () => [...(state.result?.entries || [])].sort((a, b) => b.bytes - a.bytes),
    [state.result],
  );
  const visible = entries.filter((entry) =>
    `${entry.name} ${entry.path}`.toLowerCase().includes(query.toLowerCase()),
  );
  const rectangles = useMemo(() => {
    const positive = entries.filter((entry) => entry.bytes > 0);
    const mapped: MapItem[] = positive.slice(0, 48).map((entry, index) => ({
      entry,
      name: entry.name,
      bytes: entry.bytes,
      color: accents[index % accents.length],
    }));
    const remaining = positive.slice(48).reduce((sum, entry) => sum + entry.bytes, 0);
    if (remaining > 0)
      mapped.push({
        entry: null,
        name: t('analyze.moreItems', { n: positive.length - 48 }),
        bytes: remaining,
        color: '#8B8171',
      });
    return partitionMap(mapped);
  }, [entries, t]);
  useEffect(() => {
    if (state.result && !trail.some((crumb) => crumb.path === state.result!.root))
      setTrail([
        {
          name: state.result.root.split(/[\\/]/).filter(Boolean).pop() || state.result.root,
          path: state.result.root,
        },
      ]);
  }, [state.result]);
  async function reveal(path: string) {
    try {
      await api.reveal(path);
    } catch (failure) {
      state.setError(errorMessage(failure));
    }
  }
  async function drill(entry: ScanEntry) {
    if (!entry.isDirectory || state.scanning) return;
    const previousTrail = trail;
    setTrail((current) => [...current, { name: entry.name, path: entry.path }]);
    setQuery('');
    if (!(await state.start(entry.path))) setTrail(previousTrail);
  }
  async function goTo(index: number) {
    const previousTrail = trail;
    setTrail((current) => current.slice(0, index + 1));
    setQuery('');
    if (!(await state.start(trail[index].path))) setTrail(previousTrail);
  }
  return (
    <div className="tool-page tool-analyze">
      <Heading
        eyebrow={t('analyze.eyebrow')}
        title={t('analyze.title')}
        description={t('analyze.description')}
      />
      <section className="panel tool-scan-panel">
        <ScanControls state={state} action={t('scan.mapFolder')} />
        {state.result && !state.scanning ? (
          <>
            <div className="tool-results-toolbar">
              <nav className="tool-breadcrumbs" aria-label={t('analyze.breadcrumbsAria')}>
                {trail.map((crumb, index) => (
                  <span key={crumb.path}>
                    {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
                    <button
                      onClick={() => void goTo(index)}
                      disabled={index === trail.length - 1}
                      title={crumb.path}
                    >
                      {crumb.name}
                    </button>
                  </span>
                ))}
              </nav>
              <strong className="tool-mono">{formatBytes(state.result.totalBytes)}</strong>
            </div>
            {rectangles.length > 0 ? (
              <div className="tool-treemap" aria-label={t('analyze.mapAria')}>
                {rectangles.map((rect, index) => {
                  const actionLabel = rect.entry?.isDirectory
                    ? t('analyze.openFolder')
                    : t('analyze.revealFile');
                  return (
                    <button
                      key={rect.entry?.id || 'remaining'}
                      className="tool-map-tile"
                      disabled={!rect.entry}
                      title={t('analyze.tileTitle', {
                        name: rect.name,
                        bytes: formatBytes(rect.bytes),
                        action: rect.entry?.isDirectory
                          ? t('analyze.tileOpen')
                          : t('analyze.tileReveal'),
                      })}
                      aria-label={t('analyze.tileAria', {
                        name: rect.name,
                        bytes: formatBytes(rect.bytes),
                        action: actionLabel,
                      })}
                      style={
                        {
                          left: `${rect.x}%`,
                          top: `${rect.y}%`,
                          width: `${rect.width}%`,
                          height: `${rect.height}%`,
                          '--tile-color': rect.color,
                        } as CSSProperties
                      }
                      onClick={() =>
                        rect.entry &&
                        (rect.entry.isDirectory
                          ? void drill(rect.entry)
                          : void reveal(rect.entry.path))
                      }
                    >
                      {rect.width * rect.height > 160 && (
                        <>
                          <span>
                            {rect.entry?.isDirectory ? (
                              <Folder size={17} aria-hidden="true" />
                            ) : (
                              <File size={17} aria-hidden="true" />
                            )}
                            {rect.name}
                          </span>
                          <strong>{formatBytes(rect.bytes)}</strong>
                          {index < 3 && (
                            <small>
                              {state.result!.totalBytes > 0
                                ? t('analyze.percentOfFolder', {
                                    percent: (
                                      (rect.bytes / state.result!.totalBytes) *
                                      100
                                    ).toFixed(1),
                                  })
                                : ''}
                            </small>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state tool-empty">
                <Folder size={32} aria-hidden="true" />
                <h3>{t('analyze.emptyTitle')}</h3>
                <p className="muted">{t('analyze.emptyBody')}</p>
              </div>
            )}
            <div className="tool-results-toolbar">
              <span className="muted">{t('analyze.exploreHint')}</span>
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder={t('analyze.filterPlaceholder')}
              />
            </div>
            <div className="tool-table-wrap">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>{t('table.name')}</th>
                    <th className="tool-align-right">{t('table.size')}</th>
                    <th className="tool-align-right">{t('table.share')}</th>
                    <th>
                      <span className="tool-sr-only">{t('table.reveal')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((entry, index) => (
                    <tr key={entry.id}>
                      <td>
                        <button
                          className="tool-file tool-file-link"
                          onClick={() =>
                            entry.isDirectory ? void drill(entry) : void reveal(entry.path)
                          }
                        >
                          <span
                            className="tool-file-icon"
                            style={{ color: accents[index % accents.length] }}
                          >
                            {entry.isDirectory ? (
                              <Folder size={19} aria-hidden="true" />
                            ) : (
                              <File size={19} aria-hidden="true" />
                            )}
                          </span>
                          <strong>{entry.name}</strong>
                          {entry.isDirectory && <ChevronRight size={14} aria-hidden="true" />}
                        </button>
                      </td>
                      <td className="tool-align-right tool-mono">{formatBytes(entry.bytes)}</td>
                      <td className="tool-align-right tool-mono muted">
                        {state.result!.totalBytes > 0
                          ? `${((entry.bytes / state.result!.totalBytes) * 100).toFixed(1)}%`
                          : '—'}
                      </td>
                      <td>
                        <button
                          className="tool-icon-button"
                          aria-label={t('cleanup.revealItem', { name: entry.name })}
                          onClick={() => void reveal(entry.path)}
                        >
                          <ExternalLink size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && query && (
                <p className="tool-empty muted">{t('analyze.noMatch', { query })}</p>
              )}
            </div>
            <ScanFootnote result={state.result} />
          </>
        ) : (
          !state.scanning && (
            <div className="empty-state tool-empty tool-large-empty">
              <div className="tool-orb tool-orb-blue">
                <HardDrive size={34} strokeWidth={1.4} aria-hidden="true" />
              </div>
              <h2>{t('analyze.startTitle')}</h2>
              <p className="muted">
                {t('analyze.startBody')}
                <br />
                {t('analyze.startBody2')}
              </p>
            </div>
          )
        )}
      </section>
    </div>
  );
}

function DuplicatesPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const state = useScan(api, 'duplicates');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { recycling, stopping, message, setMessage, recycle, stop } = useRecycle(api, state);
  const allGroups = useMemo(() => {
    const byGroup = new Map<string, ScanEntry[]>();
    for (const entry of state.result?.entries || []) {
      if (!entry.group) continue;
      byGroup.set(entry.group, [...(byGroup.get(entry.group) || []), entry]);
    }
    return [...byGroup.values()]
      .filter((group) => group.length > 1)
      .map((group) => group.sort((a, b) => a.modified - b.modified || a.path.localeCompare(b.path)))
      .sort((a, b) => b[0].bytes * (b.length - 1) - a[0].bytes * (a.length - 1));
  }, [state.result]);
  const groups = allGroups.filter((group) =>
    group.some((entry) =>
      `${entry.name} ${entry.path}`.toLowerCase().includes(query.toLowerCase()),
    ),
  );
  const extraBytes = groups.reduce(
    (total, group) => total + group[0].bytes * (group.length - 1),
    0,
  );
  const selectedBytes = allGroups
    .flat()
    .reduce((total, entry) => total + (selected.has(entry.id) ? entry.bytes : 0), 0);
  const retained = allGroups.flat().length - selected.size;
  const hiddenSelection = allGroups.some(
    (group) => !groups.includes(group) && group.some((entry) => selected.has(entry.id)),
  );
  useEffect(() => setSelected(new Set()), [state.result]);

  function toggle(entry: ScanEntry, group: ScanEntry[]) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(entry.id)) next.delete(entry.id);
      else if (next.size < 200 && group.some((copy) => copy.id !== entry.id && !next.has(copy.id)))
        next.add(entry.id);
      return next;
    });
  }
  function selectExtraCopies() {
    setSelected((current) => {
      const next = new Set(current);
      for (const group of groups) for (const entry of group) next.delete(entry.id);
      for (const group of groups)
        for (const entry of group.slice(1)) if (next.size < 200) next.add(entry.id);
      return next;
    });
    setMessage(t('duplicates.selectExtraMessage'));
  }
  async function reveal(path: string) {
    try {
      await api.reveal(path);
    } catch (failure) {
      state.setError(errorMessage(failure));
    }
  }
  const keptFiles = tp('duplicates.keptFiles', retained, { n: retained });
  const keptGroups = tp('duplicates.groupsCount', allGroups.length, { n: allGroups.length });
  return (
    <div className="tool-page tool-duplicates">
      <Heading
        eyebrow={t('duplicates.eyebrow')}
        title={t('duplicates.title')}
        description={t('duplicates.description')}
      />
      <section className="panel tool-scan-panel">
        <ScanControls state={state} action={t('scan.findDuplicates')} disabled={recycling} />
        <Notice>{t('duplicates.notice')}</Notice>
        {api.mode === 'preview' && <Notice>{t('cleanup.previewNotice')}</Notice>}
        {message && <Notice>{message}</Notice>}
        {state.result && !state.scanning ? (
          <>
            <div className="tool-results-toolbar">
              <div>
                <strong>{tp('duplicates.groupsCount', groups.length, { n: groups.length })}</strong>
                <span className="muted">
                  {t('duplicates.extraSummary', {
                    bytes: formatBytes(extraBytes),
                    filtered: query ? t('duplicates.extraFiltered') : '',
                  })}
                </span>
              </div>
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder={t('duplicates.searchPlaceholder')}
              />
            </div>
            {groups.length ? (
              <>
                <div className="tool-duplicate-actions">
                  <span className="muted">{t('duplicates.actionsHint')}</span>
                  <button
                    className="button tool-small"
                    onClick={selectExtraCopies}
                    disabled={recycling}
                  >
                    {t('duplicates.selectExtra')}
                  </button>
                  <button
                    className="button tool-small"
                    onClick={() => setSelected(new Set())}
                    disabled={recycling || selected.size === 0}
                  >
                    {t('duplicates.clearSelection')}
                  </button>
                </div>
                <div className="tool-duplicate-groups">
                  {groups.map((group) => {
                    const remaining = group.filter((entry) => !selected.has(entry.id)).length;
                    return (
                      <article
                        className="tool-duplicate-group"
                        key={group[0].group}
                        aria-label={t('duplicates.groupAria', { name: group[0].name })}
                      >
                        <header>
                          <span className="tool-file-icon">
                            <Copy size={18} aria-hidden="true" />
                          </span>
                          <div>
                            <strong>{group[0].name}</strong>
                            <p className="muted">
                              {tp('duplicates.identical', group.length, {
                                n: group.length,
                                bytes: formatBytes(group[0].bytes),
                              })}
                            </p>
                          </div>
                          <span className="pill">
                            {tp('duplicates.keeping', remaining, { n: remaining })}
                          </span>
                        </header>
                        {group.map((entry) => {
                          const isSelected = selected.has(entry.id);
                          const lastCopy = !isSelected && remaining === 1;
                          return (
                            <div
                              className={`tool-duplicate-file ${isSelected ? 'is-selected' : ''}`}
                              key={entry.id}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                aria-label={t('duplicates.selectCopy', { path: entry.path })}
                                onChange={() => toggle(entry, group)}
                                disabled={
                                  recycling || lastCopy || (!isSelected && selected.size >= 200)
                                }
                                title={lastCopy ? t('duplicates.keepTooltip') : undefined}
                              />
                              <File size={15} aria-hidden="true" />
                              <div className="tool-duplicate-detail">
                                <span className="tool-path" title={entry.path}>
                                  {entry.path}
                                </span>
                                <small className="muted">
                                  {t('duplicates.modified', {
                                    date: new Date(entry.modified).toLocaleDateString(locale),
                                  })}
                                  {lastCopy ? t('duplicates.keptCopy') : ''}
                                </small>
                              </div>
                              {lastCopy && (
                                <span className="tool-keep-tag">
                                  <ShieldCheck size={12} aria-hidden="true" />
                                  {t('duplicates.keep')}
                                </span>
                              )}
                              <button
                                className="button tool-small"
                                aria-label={t('duplicates.revealAria', { path: entry.path })}
                                onClick={() => void reveal(entry.path)}
                              >
                                {t('common.reveal')}
                                <ExternalLink size={13} aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty-state tool-empty">
                <CheckCircle2 size={31} aria-hidden="true" />
                <h3>{query ? t('duplicates.emptyQueryTitle') : t('duplicates.emptyTitle')}</h3>
                <p className="muted">
                  {query ? t('duplicates.emptyQueryBody') : t('duplicates.emptyBody')}
                </p>
              </div>
            )}
            <div className="tool-selection-bar">
              <div>
                <strong>{t('cleanup.selected', { n: selected.size })}</strong>
                <span className="muted"> · {formatBytes(selectedBytes)}</span>
                <p className="muted tool-caption">
                  {t('duplicates.keepLine', {
                    files: keptFiles,
                    groups: keptGroups,
                    hidden: hiddenSelection ? t('duplicates.hiddenSelection') : '',
                  })}
                </p>
              </div>
              <div className="tool-recycle-actions">
                {recycling && (
                  <button className="button" onClick={() => void stop()} disabled={stopping}>
                    {stopping ? t('cleanup.stopping') : t('cleanup.stopAfter')}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={selected.size === 0 || recycling || api.mode === 'preview'}
                  onClick={() => void recycle([...selected])}
                >
                  {recycling ? (
                    <LoaderCircle size={16} className="tool-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={16} aria-hidden="true" />
                  )}
                  {recycling ? t('cleanup.moving') : t('cleanup.reviewRecycle')}
                </button>
              </div>
            </div>
            <p className="muted tool-caption">{t('duplicates.caption')}</p>
            <ScanFootnote result={state.result} />
          </>
        ) : (
          !state.scanning && (
            <div className="empty-state tool-empty">
              <Copy size={33} strokeWidth={1.4} aria-hidden="true" />
              <h3>{t('duplicates.startTitle')}</h3>
              <p className="muted">
                {t('duplicates.startBody')}
                <br />
                {t('duplicates.startBody2')}
              </p>
            </div>
          )
        )}
      </section>
    </div>
  );
}

function LeftoversPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t, tp } = i18n;
  const state = useScan(api, 'leftovers');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { recycling, stopping, message, setMessage, recycle, stop } = useRecycle(api, state);
  const entries = state.result?.entries || [];
  const visible = useMemo(
    () =>
      entries
        .filter((entry) =>
          `${entry.name} ${entry.path} ${entry.category}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .sort((a, b) => b.bytes - a.bytes),
    [entries, query],
  );
  useEffect(() => {
    setSelected(new Set());
  }, [state.result]);
  const selectedBytes = entries.reduce(
    (total, entry) => total + (selected.has(entry.id) ? entry.bytes : 0),
    0,
  );
  const allVisibleSelected = visible.length > 0 && visible.every((entry) => selected.has(entry.id));
  const someVisibleSelected = visible.some((entry) => selected.has(entry.id));
  function toggle(id: string) {
    if (!selected.has(id) && selected.size >= 200) {
      setMessage(t('cleanup.limit200'));
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 200) next.add(id);
      return next;
    });
  }
  function toggleVisible() {
    const clear = allVisibleSelected || (selected.size >= 200 && someVisibleSelected);
    if (!clear && visible.filter((entry) => !selected.has(entry.id)).length + selected.size > 200)
      setMessage(t('cleanup.selectedMax'));
    setSelected((current) => {
      const next = new Set(current);
      for (const entry of visible) {
        if (clear) next.delete(entry.id);
        else if (next.size < 200) next.add(entry.id);
      }
      return next;
    });
  }
  async function reveal(path: string) {
    try {
      await api.reveal(path);
    } catch (failure) {
      state.setError(errorMessage(failure));
    }
  }
  return (
    <div className="tool-page tool-leftovers">
      <Heading
        eyebrow={t('leftovers.eyebrow')}
        title={t('leftovers.title')}
        description={t('leftovers.description')}
      />
      <section className="panel tool-scan-panel">
        <ScanControls
          state={state}
          fixedScope
          disabled={recycling}
          action={t('leftovers.scan')}
          scopeLabel={t('leftovers.scopeLabel')}
          scopeFallback={t('leftovers.scopeFallback')}
        />
        <Notice>{t('leftovers.notice')}</Notice>
        {api.mode === 'preview' && <Notice>{t('cleanup.previewNotice')}</Notice>}
        {message && <Notice>{message}</Notice>}
        {state.result && !state.scanning ? (
          <>
            <div className="tool-results-toolbar">
              <div>
                <strong>
                  {tp('leftovers.found', entries.length, {
                    n: entries.length,
                    bytes: formatBytes(state.result.totalBytes),
                  })}
                </strong>
                {query && (
                  <span className="muted"> · {count(visible.length)}</span>
                )}
              </div>
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder={t('leftovers.filterPlaceholder')}
              />
            </div>
            {visible.length ? (
              <div className="tool-table-wrap">
                <table className="tool-table">
                  <thead>
                    <tr>
                      <th className="tool-check-cell">
                        <input
                          type="checkbox"
                          aria-label={t('leftovers.selectAll')}
                          ref={(element) => {
                            if (element)
                              element.indeterminate =
                                someVisibleSelected && !allVisibleSelected;
                          }}
                          checked={allVisibleSelected}
                          onChange={toggleVisible}
                          disabled={recycling}
                        />
                      </th>
                      <th>{t('leftovers.col.folder')}</th>
                      <th>{t('leftovers.col.evidence')}</th>
                      <th className="tool-align-right">{t('leftovers.col.size')}</th>
                      <th>
                        <span className="tool-sr-only">{t('table.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((entry) => (
                      <tr key={entry.id} className={selected.has(entry.id) ? 'is-selected' : ''}>
                        <td className="tool-check-cell">
                          <input
                            type="checkbox"
                            checked={selected.has(entry.id)}
                            aria-label={t('leftovers.select', { name: entry.name })}
                            onChange={() => toggle(entry.id)}
                            disabled={recycling}
                          />
                        </td>
                        <td>
                          <div className="tool-file">
                            <span className="tool-file-icon">
                              {entry.isDirectory ? (
                                <Folder size={19} aria-hidden="true" />
                              ) : (
                                <File size={19} aria-hidden="true" />
                              )}
                            </span>
                            <span>
                              <strong>{entry.name}</strong>
                              <small title={entry.path}>{entry.path}</small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="tool-tag">{categoryLabel(entry.category, i18n)}</span>
                        </td>
                        <td className="tool-align-right tool-mono">{formatBytes(entry.bytes)}</td>
                        <td>
                          <button
                            className="tool-icon-button"
                            aria-label={t('cleanup.revealItem', { name: entry.name })}
                            title={t('cleanup.revealTitle')}
                            onClick={() => void reveal(entry.path)}
                          >
                            <ExternalLink size={16} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state tool-empty">
                <CheckCircle2 size={30} aria-hidden="true" />
                <h3>
                  {query ? t('leftovers.emptyQueryTitle') : t('leftovers.emptyTitle')}
                </h3>
                <p className="muted">
                  {query ? t('leftovers.emptyQueryBody') : t('leftovers.emptyBody')}
                </p>
              </div>
            )}
            <div className="tool-selection-bar">
              <span>
                <strong>{t('cleanup.selected', { n: selected.size })}</strong>
                <span className="muted"> · {formatBytes(selectedBytes)}</span>
              </span>
              <div className="tool-recycle-actions">
                {selected.size > 0 && (
                  <button
                    className="button tool-small"
                    onClick={() => setSelected(new Set())}
                    disabled={recycling}
                  >
                    {t('leftovers.clear')}
                  </button>
                )}
                {recycling && (
                  <button className="button" onClick={() => void stop()} disabled={stopping}>
                    {stopping ? t('cleanup.stopping') : t('cleanup.stopAfter')}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={selected.size === 0 || recycling || api.mode === 'preview'}
                  onClick={() => void recycle([...selected])}
                >
                  {recycling ? (
                    <LoaderCircle size={16} className="tool-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={16} aria-hidden="true" />
                  )}
                  {recycling ? t('cleanup.moving') : t('cleanup.reviewRecycle')}
                </button>
              </div>
            </div>
            <p className="muted tool-caption">{t('leftovers.caption')}</p>
            <ScanFootnote result={state.result} />
          </>
        ) : (
          !state.scanning && (
            <div className="empty-state tool-empty">
              <Boxes size={33} strokeWidth={1.4} aria-hidden="true" />
              <h3>{t('leftovers.startTitle')}</h3>
              <p className="muted">{t('leftovers.startBody')}</p>
            </div>
          )
        )}
      </section>
    </div>
  );
}

function PhotoThumb({ api, path, live }: { api: BurrowAPI; path: string; live: boolean }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const enabled = live && api.mode !== 'preview';
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api
      .thumbnail(path)
      .then((value) => {
        if (alive) setSrc(value);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [api, path, enabled]);
  return (
    <span className="tool-photo-thumb" aria-hidden="true">
      {src ? (
        <img src={src} alt="" onError={() => setSrc(null)} />
      ) : src === undefined && enabled ? (
        <LoaderCircle size={13} className="tool-spin" />
      ) : (
        <Image size={15} />
      )}
    </span>
  );
}

function PhotosPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const state = useScan(api, 'photos');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { recycling, stopping, message, setMessage, recycle, stop } = useRecycle(api, state);
  const allGroups = useMemo(() => {
    const byGroup = new Map<string, ScanEntry[]>();
    for (const entry of state.result?.entries || []) {
      if (!entry.group) continue;
      byGroup.set(entry.group, [...(byGroup.get(entry.group) || []), entry]);
    }
    return [...byGroup.values()]
      .filter((group) => group.length > 1)
      .map((group) => group.sort((a, b) => a.modified - b.modified || a.path.localeCompare(b.path)))
      .sort((a, b) => b[0].bytes * (b.length - 1) - a[0].bytes * (a.length - 1));
  }, [state.result]);
  const groups = allGroups.filter((group) =>
    group.some((entry) =>
      `${entry.name} ${entry.path}`.toLowerCase().includes(query.toLowerCase()),
    ),
  );
  const extraBytes = groups.reduce(
    (total, group) => total + group[0].bytes * (group.length - 1),
    0,
  );
  const selectedBytes = allGroups
    .flat()
    .reduce((total, entry) => total + (selected.has(entry.id) ? entry.bytes : 0), 0);
  const retained = allGroups.flat().length - selected.size;
  const hiddenSelection = allGroups.some(
    (group) => !groups.includes(group) && group.some((entry) => selected.has(entry.id)),
  );
  useEffect(() => setSelected(new Set()), [state.result]);

  function toggle(entry: ScanEntry, group: ScanEntry[]) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(entry.id)) next.delete(entry.id);
      else if (next.size < 200 && group.some((copy) => copy.id !== entry.id && !next.has(copy.id)))
        next.add(entry.id);
      return next;
    });
  }
  function selectExtraShots() {
    setSelected((current) => {
      const next = new Set(current);
      for (const group of groups) for (const entry of group) next.delete(entry.id);
      for (const group of groups)
        for (const entry of group.slice(1)) if (next.size < 200) next.add(entry.id);
      return next;
    });
    setMessage(t('photos.selectedExtrasMessage'));
  }
  async function reveal(path: string) {
    try {
      await api.reveal(path);
    } catch (failure) {
      state.setError(errorMessage(failure));
    }
  }
  const thumbPaths = new Set(groups.flat().slice(0, 160).map((entry) => entry.path));
  const keptFiles = tp('duplicates.keptFiles', retained, { n: retained });
  const keptGroups = tp('duplicates.groupsCount', allGroups.length, { n: allGroups.length });
  const visiblePhotoCount = groups.reduce((total, group) => total + group.length, 0);
  return (
    <div className="tool-page tool-photos">
      <Heading
        eyebrow={t('photos.eyebrow')}
        title={t('photos.title')}
        description={t('photos.description')}
      />
      <section className="panel tool-scan-panel">
        <ScanControls
          state={state}
          disabled={recycling}
          allowDefaultScope
          action={t('photos.scan')}
          scopeLabel={t('photos.scopeLabel')}
          scopeFallback={t('photos.scopeFallback')}
        />
        <Notice>{t('photos.notice')}</Notice>
        {api.mode === 'preview' && <Notice>{t('cleanup.previewNotice')}</Notice>}
        {message && <Notice>{message}</Notice>}
        {state.result && !state.scanning ? (
          <>
            <div className="tool-results-toolbar">
              <div>
                <strong>
                  {tp('photos.summary', groups.length, {
                    n: groups.length,
                    bytes: formatBytes(extraBytes),
                  })}
                  {query ? t('photos.filteredSuffix') : ''}
                </strong>
                {allGroups.length > 0 && (
                  <span className="muted"> · {count(visiblePhotoCount)}</span>
                )}
              </div>
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder={t('photos.searchPlaceholder')}
              />
            </div>
            {groups.length ? (
              <>
                <div className="tool-duplicate-actions">
                  <span className="muted">{t('photos.actionsHint')}</span>
                  <button
                    className="button tool-small"
                    onClick={selectExtraShots}
                    disabled={recycling}
                  >
                    {t('photos.selectExtras')}
                  </button>
                  <button
                    className="button tool-small"
                    onClick={() => setSelected(new Set())}
                    disabled={recycling || selected.size === 0}
                  >
                    {t('photos.clearSelection')}
                  </button>
                </div>
                <div className="tool-duplicate-groups">
                  {groups.map((group) => {
                    const remaining = group.filter((entry) => !selected.has(entry.id)).length;
                    const total = group.reduce((sum, entry) => sum + entry.bytes, 0);
                    return (
                      <article
                        className="tool-duplicate-group tool-photo-group"
                        key={group[0].group}
                        aria-label={t('photos.groupAria', { name: group[0].name })}
                      >
                        <header>
                          <span className="tool-file-icon">
                            <Image size={18} aria-hidden="true" />
                          </span>
                          <div>
                            <strong>{group[0].name}</strong>
                            <p className="muted">
                              {tp('photos.groupLine', group.length, { n: group.length })}
                              {t('photos.groupSize', { bytes: formatBytes(total) })}
                            </p>
                          </div>
                          <span className="pill">
                            {tp('photos.keeping', remaining, { n: remaining })}
                          </span>
                        </header>
                        {group.map((entry) => {
                          const isSelected = selected.has(entry.id);
                          const lastCopy = !isSelected && remaining === 1;
                          return (
                            <div
                              className={`tool-duplicate-file tool-photo-file ${isSelected ? 'is-selected' : ''}`}
                              key={entry.id}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                aria-label={t('photos.selectPhoto', { path: entry.path })}
                                onChange={() => toggle(entry, group)}
                                disabled={
                                  recycling || lastCopy || (!isSelected && selected.size >= 200)
                                }
                                title={lastCopy ? t('photos.keepTooltip') : undefined}
                              />
                              <PhotoThumb
                                api={api}
                                path={entry.path}
                                live={thumbPaths.has(entry.path)}
                              />
                              <div className="tool-duplicate-detail">
                                <span className="tool-path" title={entry.path}>
                                  {entry.path}
                                </span>
                                <small className="muted">
                                  {t('photos.modified', {
                                    date: new Date(entry.modified).toLocaleDateString(locale),
                                  })}
                                  {lastCopy ? t('photos.keptPhoto') : ''}
                                </small>
                              </div>
                              {lastCopy && (
                                <span className="tool-keep-tag">
                                  <ShieldCheck size={12} aria-hidden="true" />
                                  {t('photos.keep')}
                                </span>
                              )}
                              <button
                                className="button tool-small"
                                aria-label={t('duplicates.revealAria', { path: entry.path })}
                                onClick={() => void reveal(entry.path)}
                              >
                                {t('common.reveal')}
                                <ExternalLink size={13} aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty-state tool-empty">
                <CheckCircle2 size={31} aria-hidden="true" />
                <h3>{query ? t('photos.emptyQueryTitle') : t('photos.emptyTitle')}</h3>
                <p className="muted">
                  {query ? t('photos.emptyQueryBody') : t('photos.emptyBody')}
                </p>
              </div>
            )}
            <div className="tool-selection-bar">
              <div>
                <strong>{t('cleanup.selected', { n: selected.size })}</strong>
                <span className="muted"> · {formatBytes(selectedBytes)}</span>
                <p className="muted tool-caption">
                  {t('photos.keepLine', {
                    files: keptFiles,
                    groups: keptGroups,
                    hidden: hiddenSelection ? t('photos.hiddenSelection') : '',
                  })}
                </p>
              </div>
              <div className="tool-recycle-actions">
                {recycling && (
                  <button className="button" onClick={() => void stop()} disabled={stopping}>
                    {stopping ? t('cleanup.stopping') : t('cleanup.stopAfter')}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={selected.size === 0 || recycling || api.mode === 'preview'}
                  onClick={() => void recycle([...selected])}
                >
                  {recycling ? (
                    <LoaderCircle size={16} className="tool-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={16} aria-hidden="true" />
                  )}
                  {recycling ? t('cleanup.moving') : t('cleanup.reviewRecycle')}
                </button>
              </div>
            </div>
            <p className="muted tool-caption">{t('photos.caption')}</p>
            <ScanFootnote result={state.result} />
          </>
        ) : (
          !state.scanning && (
            <div className="empty-state tool-empty">
              <Image size={33} strokeWidth={1.4} aria-hidden="true" />
              <h3>{t('photos.startTitle')}</h3>
              <p className="muted">
                {t('photos.startBody')}
                <br />
                {t('photos.startBody2')}
              </p>
            </div>
          )
        )}
      </section>
    </div>
  );
}

function AppsPage({ api }: ToolProps) {
  const { t, tp } = useI18n();
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');
  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setApps(await api.getApps());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [api]);
  async function openSettings() {
    try {
      await api.openAppsSettings();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }
  const visible = useMemo(
    () =>
      apps
        .filter((app) => `${app.name} ${app.publisher}`.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) =>
          sort === 'size'
            ? b.size - a.size || a.name.localeCompare(b.name)
            : sort === 'publisher'
              ? a.publisher.localeCompare(b.publisher) || a.name.localeCompare(b.name)
              : a.name.localeCompare(b.name),
        ),
    [apps, query, sort],
  );
  return (
    <div className="tool-page tool-apps">
      <Heading
        eyebrow={t('apps.eyebrow')}
        title={t('apps.title')}
        description={t('apps.description')}
        action={
          <button className="button" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'tool-spin' : ''} aria-hidden="true" />
            {t('common.refresh')}
          </button>
        }
      />
      <section className="panel tool-scan-panel">
        <div className="tool-apps-summary">
          <div className="tool-orb tool-orb-coral">
            <Package size={29} strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div>
            <strong>
              {loading ? t('apps.summaryLoading') : tp('apps.summary', apps.length, { n: apps.length })}
            </strong>
            <p className="muted">{t('apps.summaryHint')}</p>
          </div>
          <button
            className="button primary"
            disabled={api.mode === 'preview'}
            onClick={() => void openSettings()}
          >
            {t('apps.manage')}
            <ExternalLink size={15} aria-hidden="true" />
          </button>
        </div>
        {error && <Notice error>{error}</Notice>}
        <div className="tool-results-toolbar">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t('apps.searchPlaceholder')}
          />
          <label className="tool-select">
            <span>{t('apps.sortBy')}</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="name">{t('apps.sort.name')}</option>
              <option value="size">{t('apps.sort.size')}</option>
              <option value="publisher">{t('apps.sort.publisher')}</option>
            </select>
          </label>
        </div>
        {loading ? (
          <Busy text={t('apps.busy')} />
        ) : visible.length ? (
          <div className="tool-table-wrap">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>{t('apps.col.application')}</th>
                  <th>{t('apps.col.publisher')}</th>
                  <th>{t('apps.col.version')}</th>
                  <th className="tool-align-right">{t('apps.col.size')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((app) => (
                  <tr key={app.id}>
                    <td>
                      <div className="tool-file">
                        <span className="tool-app-avatar">
                          {app.name.slice(0, 1).toUpperCase()}
                        </span>
                        <strong>{app.name}</strong>
                      </div>
                    </td>
                    <td className="muted">{app.publisher || '—'}</td>
                    <td className="tool-mono muted">{app.version || '—'}</td>
                    <td className="tool-align-right tool-mono">
                      {app.size > 0 ? formatBytes(app.size) : t('apps.notReported')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state tool-empty">
            <Package size={31} aria-hidden="true" />
            <h3>{query ? t('apps.emptyQueryTitle') : t('apps.emptyTitle')}</h3>
            <p className="muted">{query ? t('apps.emptyQueryBody') : t('apps.emptyBody')}</p>
          </div>
        )}
        <p className="tool-caption muted">{t('apps.caption')}</p>
      </section>
    </div>
  );
}

const optimizeActions = [
  { id: 'flush-dns', icon: Wifi, accent: '#4FC3D9' },
  { id: 'trim-disk', icon: HardDrive, accent: '#4FA3E3', admin: true },
  { id: 'reset-network', icon: Network, accent: '#6E8FE0', admin: true, restart: true },
  { id: 'rebuild-font-cache', icon: Sparkles, accent: '#8E84F0', admin: true },
  { id: 'rebuild-icon-cache', icon: Package, accent: '#E6A93C' },
  { id: 'reset-store-cache', icon: Download, accent: '#35C2A5' },
  { id: 'reset-search-index', icon: Search, accent: '#DB7E9C', admin: true },
] as const;

function OptimizePage({ api }: ToolProps) {
  const { t } = useI18n();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  async function run(action: OptimizeAction) {
    setBusyAction(action);
    setError('');
    setResult('');
    try {
      setResult(await api.optimize(action));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusyAction(null);
    }
  }
  return (
    <div className="tool-page tool-optimize">
      <Heading
        eyebrow={t('optimize.eyebrow')}
        title={t('optimize.title')}
        description={t('optimize.description')}
      />
      <section className="panel tool-optimize-hero">
        <div className="tool-orb tool-orb-violet">
          <Sparkles size={34} strokeWidth={1.4} aria-hidden="true" />
        </div>
        <div>
          <p className="eyebrow">{t('optimize.heroEyebrow')}</p>
          <h2>{t('optimize.heroTitle')}</h2>
          <p className="muted">{t('optimize.heroBody')}</p>
        </div>
      </section>
      {error && <Notice error>{error}</Notice>}
      {result && <Notice>{result}</Notice>}
      <div className="tool-optimize-list" role="list" aria-label={t('optimize.actionsAria')}>
        {optimizeActions.map((action) => {
          const key = `optimize.action.${action.id}`;
          const busy = busyAction === action.id;
          const name = t(`${key}.name`);
          return (
            <article
              className="panel tool-operation tool-optimize-card"
              key={action.id}
              role="listitem"
              aria-label={name}
            >
              <div className="tool-operation-heading">
                <div className="tool-file-icon" style={{ color: action.accent }}>
                  <action.icon size={22} aria-hidden="true" />
                </div>
                <div>
                  <h2>{name}</h2>
                  <p className="muted">{t(`${key}.hint`)}</p>
                </div>
                <span className="pill">
                  {'restart' in action
                    ? t('optimize.restartBadge')
                    : 'admin' in action
                      ? t('optimize.adminBadge')
                      : t('optimize.pill')}
                </span>
              </div>
              <div className="tool-operation-details">
                <div>
                  <span className="tool-label">{t('optimize.whatChanges')}</span>
                  <p>{t(`${key}.detail`)}</p>
                </div>
                <div>
                  <span className="tool-label">{t('optimize.beforeRun')}</span>
                  <p>{t(`${key}.confirmDetail`)}</p>
                </div>
              </div>
              <div className="tool-operation-footer">
                <span className="muted tool-caption">
                  {api.mode === 'preview' ? t('optimize.previewCaption') : t('optimize.localCaption')}
                </span>
                <button
                  className="button primary"
                  disabled={busyAction !== null || api.mode === 'preview'}
                  onClick={() => void run(action.id)}
                >
                  {busy ? (
                    <LoaderCircle className="tool-spin" size={16} aria-hidden="true" />
                  ) : (
                    <action.icon size={16} aria-hidden="true" />
                  )}
                  {busy ? t('optimize.runningAction', { name }) : t('optimize.runAction', { name })}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="subtle-note">{t('optimize.actionsNote')}</p>
      <button className="tool-next-link" onClick={() => navigate('connectivity')}>
        <CircleHelp size={17} aria-hidden="true" />
        <span>{t('optimize.nextLink')}</span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

function PortsPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const [ports, setPorts] = useState<PortInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [updated, setUpdated] = useState<number | null>(null);
  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setPorts(await api.getPorts());
      setUpdated(Date.now());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [api]);
  const visible = ports
    .filter((port) =>
      `${port.port} ${port.pid} ${port.name} ${port.address} ${port.protocol}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => a.port - b.port);
  return (
    <div className="tool-page tool-ports">
      <Heading
        eyebrow={t('ports.eyebrow')}
        title={t('ports.title')}
        description={t('ports.description')}
        action={
          <button className="button" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'tool-spin' : ''} aria-hidden="true" />
            {t('common.refresh')}
          </button>
        }
      />
      <section className="panel tool-scan-panel">
        <div className="tool-results-toolbar">
          <div>
            <strong>{tp('ports.endpoints', ports.length, { n: ports.length })}</strong>
            <p className="tool-caption muted">{t('ports.summaryHint')}</p>
          </div>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t('ports.searchPlaceholder')}
          />
        </div>
        {error && <Notice error>{error}</Notice>}
        {loading ? (
          <Busy text={t('ports.busy')} />
        ) : visible.length ? (
          <div className="tool-table-wrap">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>{t('ports.col.port')}</th>
                  <th>{t('ports.col.process')}</th>
                  <th>{t('ports.col.pid')}</th>
                  <th>{t('ports.col.protocol')}</th>
                  <th>{t('ports.col.address')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((port, index) => (
                  <tr key={`${port.protocol}-${port.address}-${port.port}-${port.pid}-${index}`}>
                    <td>
                      <span className="tool-port-number">
                        <Radio size={14} aria-hidden="true" />
                        {port.port}
                      </span>
                    </td>
                    <td>
                      <strong>
                        {port.name ? rawLabel(port.name, i18n) : t('ports.unknownProcess')}
                      </strong>
                    </td>
                    <td className="tool-mono muted">{port.pid}</td>
                    <td>
                      <span className="tool-tag">{port.protocol}</span>
                    </td>
                    <td className="tool-mono muted">{port.address}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state tool-empty">
            <Network size={31} aria-hidden="true" />
            <h3>{query ? t('ports.emptyQueryTitle') : t('ports.emptyTitle')}</h3>
            <p className="muted">{query ? t('ports.emptyQueryBody') : t('ports.emptyBody')}</p>
          </div>
        )}
        <p className="tool-caption muted">
          {updated ? t('ports.updated', { time: new Date(updated).toLocaleTimeString(locale) }) : ''}
          {t('ports.caption')}
        </p>
      </section>
    </div>
  );
}

function NetworkPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [recent, setRecent] = useState<{ rx: number | null; tx: number | null }[]>([]);
  useEffect(() => {
    let current = true;
    function receive(next: Snapshot) {
      if (!current) return;
      setSnapshot(next);
      setError('');
      setLoading(false);
      const validRx = next.network.filter((item) => item.rx !== null);
      const validTx = next.network.filter((item) => item.tx !== null);
      setRecent((history) => [
        ...history.slice(-29),
        {
          rx: validRx.length ? validRx.reduce((sum, item) => sum + item.rx!, 0) : null,
          tx: validTx.length ? validTx.reduce((sum, item) => sum + item.tx!, 0) : null,
        },
      ]);
    }
    void api
      .getSnapshot()
      .then(receive)
      .catch((failure) => {
        if (current) {
          setError(errorMessage(failure));
          setLoading(false);
        }
      });
    const unsubscribe = api.onSnapshot(receive);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [api]);
  const samples = recent.filter((item) => item.rx !== null || item.tx !== null);
  const last = recent[recent.length - 1];
  const maximum = Math.max(1, ...samples.flatMap((item) => [item.rx || 0, item.tx || 0]));
  const lines = (key: 'rx' | 'tx') => {
    const segments: string[] = [];
    let points: string[] = [];
    for (const [index, item] of recent.entries()) {
      const value = item[key];
      if (value === null) {
        if (points.length) segments.push(points.join(' '));
        points = [];
      } else {
        points.push(
          `${10 + (index / Math.max(1, recent.length - 1)) * 780},${130 - (value / maximum) * 105}`,
        );
      }
    }
    if (points.length) segments.push(points.join(' '));
    return segments;
  };
  return (
    <div className="tool-page tool-network">
      <Heading
        eyebrow={t('network.eyebrow')}
        title={t('network.title')}
        description={t('network.description')}
        action={
          <span className="pill">
            <span className="tool-live-dot" />
            {api.mode === 'preview' ? t('network.preview') : t('network.live')}
          </span>
        }
      />
      {error && <Notice error>{error}</Notice>}
      {loading ? (
        <section className="panel">
          <Busy text={t('network.busy')} />
        </section>
      ) : (
        <>
          <section className="panel tool-network-overview">
            <div className="tool-network-metrics">
              <div>
                <span>
                  <ArrowDownLeft size={18} aria-hidden="true" />
                  {t('network.received')}
                </span>
                <strong>{last?.rx != null ? `${formatBytes(last.rx)}/s` : '—'}</strong>
                <small className="muted">{t('network.perSecond')}</small>
              </div>
              <div>
                <span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                  {t('network.sent')}
                </span>
                <strong>{last?.tx != null ? `${formatBytes(last.tx)}/s` : '—'}</strong>
                <small className="muted">{t('network.perSecond')}</small>
              </div>
            </div>
            {samples.length > 1 ? (
              <div className="tool-network-chart">
                <svg viewBox="0 0 800 155" role="img" aria-label={t('network.chartAria')}>
                  <path className="tool-chart-grid" d="M10 25H790M10 77H790M10 130H790" />
                  {lines('rx').map((points, index) => (
                    <polyline key={`rx-${index}`} points={points} className="tool-chart-rx" />
                  ))}
                  {lines('tx').map((points, index) => (
                    <polyline key={`tx-${index}`} points={points} className="tool-chart-tx" />
                  ))}
                </svg>
                <div className="tool-chart-labels">
                  <span>{t('network.chartEarlier')}</span>
                  <span>{t('network.chartRecent')}</span>
                  <span>{t('network.chartNow')}</span>
                </div>
              </div>
            ) : (
              <div className="tool-network-wait muted">
                <Radio size={19} aria-hidden="true" />
                <p>
                  {samples.length ? t('network.collecting') : t('network.ratesUnavailable')}
                </p>
              </div>
            )}
          </section>
          <div className="tool-section-heading">
            <div>
              <h2>{t('network.interfacesTitle')}</h2>
              <p className="muted">{t('network.interfacesHint')}</p>
            </div>
            <span className="pill">
              {tp('network.interfaces', snapshot?.network.length || 0, {
                n: snapshot?.network.length || 0,
              })}
            </span>
          </div>
          <div className="tool-interface-grid">
            {snapshot?.network.map((item, index) => (
              <section
                className="panel tool-interface"
                key={`${item.name}-${item.address}-${index}`}
              >
                <header>
                  <span className="tool-file-icon">
                    <Network size={22} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>{item.name}</h3>
                    <p className="tool-mono muted">
                      {item.address ? rawLabel(item.address, i18n) : t('network.noAddress')}
                    </p>
                  </div>
                </header>
                <div className="tool-interface-stats">
                  <div>
                    <span className="tool-label">{t('network.received')}</span>
                    <strong>
                      {item.rx !== null
                        ? `${formatBytes(item.rx)}/s`
                        : t('network.unavailable')}
                    </strong>
                  </div>
                  <div>
                    <span className="tool-label">{t('network.sent')}</span>
                    <strong>
                      {item.tx !== null
                        ? `${formatBytes(item.tx)}/s`
                        : t('network.unavailable')}
                    </strong>
                  </div>
                </div>
              </section>
            ))}
          </div>
          {!snapshot?.network.length && (
            <div className="panel empty-state tool-empty">
              <Network size={31} aria-hidden="true" />
              <h3>{t('network.emptyTitle')}</h3>
              <p className="muted">{t('network.emptyBody')}</p>
            </div>
          )}
          <p className="tool-caption muted">
            {t('network.captionPrefix')}{' '}
            {snapshot &&
              t('network.lastSample', {
                time: new Date(snapshot.timestamp).toLocaleTimeString(locale),
              })}
          </p>
        </>
      )}
      <button className="tool-next-link" onClick={() => navigate('connectivity')}>
        <Wifi size={17} aria-hidden="true" />
        <span>{t('network.nextLink')}</span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>
  );
}

function ConnectivityPage({ api }: ToolProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Diagnostic[] | null>(null);
  const [error, setError] = useState('');
  async function diagnose() {
    setRunning(true);
    setError('');
    try {
      setResults(await api.diagnose());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setRunning(false);
    }
  }
  const healthy =
    results && results.length > 0 && results.every((result) => result.status === 'pass');
  return (
    <div className="tool-page tool-connectivity">
      <Heading
        eyebrow={t('connectivity.eyebrow')}
        title={t('connectivity.title')}
        description={t('connectivity.description')}
      />
      <section className="panel tool-connectivity-hero">
        <div className="tool-orb tool-orb-cyan">
          <Wifi size={36} strokeWidth={1.4} aria-hidden="true" />
        </div>
        <h2>
          {results
            ? results.length === 0
              ? t('connectivity.heading.noResults')
              : healthy
                ? t('connectivity.heading.healthy')
                : t('connectivity.heading.issues')
            : t('connectivity.heading.idle')}
        </h2>
        <p className="muted">{t('connectivity.body')}</p>
        <button className="button primary" disabled={running} onClick={() => void diagnose()}>
          {running ? (
            <LoaderCircle size={16} className="tool-spin" aria-hidden="true" />
          ) : (
            <Wifi size={16} aria-hidden="true" />
          )}
          {running
            ? t('connectivity.checking')
            : results
              ? t('connectivity.runAgain')
              : t('connectivity.run')}
        </button>
      </section>
      {error && <Notice error>{error}</Notice>}
      {running && <Busy text={t('connectivity.busy')} />}
      {results && !running && (
        <section className="panel tool-diagnostics" aria-label={t('connectivity.resultsAria')}>
          {results.map((raw, index) => {
            const result = diagnosticLabel(raw, i18n);
            return (
              <article
                className={`tool-diagnostic tool-diagnostic-${result.status}`}
                key={`${result.name}-${index}`}
              >
                <span className="tool-diagnostic-icon">
                  {result.status === 'pass' ? (
                    <Check size={18} aria-hidden="true" />
                  ) : result.status === 'fail' ? (
                    <X size={18} aria-hidden="true" />
                  ) : (
                    <Info size={18} aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h3>{result.name}</h3>
                  <p className="muted">{result.detail}</p>
                </div>
                <span className="tool-tag">{t(`connectivity.tag.${result.status}`)}</span>
              </article>
            );
          })}
        </section>
      )}
      <div className="tool-hint-grid">
        <section className="panel tool-hint">
          <Network size={20} aria-hidden="true" />
          <h3>{t('connectivity.hint.networkTitle')}</h3>
          <p className="muted">{t('connectivity.hint.networkBody')}</p>
        </section>
        <section className="panel tool-hint">
          <RefreshCw size={20} aria-hidden="true" />
          <h3>{t('connectivity.hint.dnsTitle')}</h3>
          <p className="muted">{t('connectivity.hint.dnsBody')}</p>
          <button className="tool-text-button" onClick={() => navigate('optimize')}>
            {t('connectivity.hint.openOptimize')}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}

export function ToolPage({ route, api }: { route: Route; api: BurrowAPI }) {
  switch (route) {
    case 'clean':
      return <CleanPage api={api} />;
    case 'analyze':
      return <AnalyzePage api={api} />;
    case 'duplicates':
      return <DuplicatesPage api={api} />;
    case 'apps':
      return <AppsPage api={api} />;
    case 'optimize':
      return <OptimizePage api={api} />;
    case 'ports':
      return <PortsPage api={api} />;
    case 'network':
      return <NetworkPage api={api} />;
    case 'connectivity':
      return <ConnectivityPage api={api} />;
    case 'leftovers':
      return <LeftoversPage api={api} />;
    case 'photos':
      return <PhotosPage api={api} />;
    default:
      return null;
  }
}
