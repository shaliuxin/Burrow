import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Activity,
  ArrowUpRight,
  Battery,
  Check,
  Cpu,
  Fan,
  Gauge,
  HardDrive,
  Info,
  LoaderCircle,
  MemoryStick,
  Network,
  Pin,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  ActivityEntry,
  CheckupResult,
  Diagnostic,
  Route,
  Snapshot,
} from '../shared/contracts';
import { api } from '../lib/api';
import { errorMessage, formatBytes, formatUptime } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { diagnosticLabel, rawLabel, warningLabel } from '../lib/labels';

const sections = ['overview', 'tuneup', 'history', 'activity', 'doctor'] as const;
type Section = (typeof sections)[number];
export function Sparkline({
  values,
  color = '#3CB371',
  bars = false,
  timestamps,
  maxGap = 15 * 60000,
}: {
  values: number[];
  color?: string;
  bars?: boolean;
  timestamps?: number[];
  maxGap?: number;
}) {
  const { t } = useI18n();
  if (values.length < 2) return <div className="chart-wait muted">{t('monitor.chartCollecting')}</div>;
  const max = Math.max(...values, 1) * 1.12;
  const minTime = timestamps?.[0] ?? 0;
  const span = (timestamps?.at(-1) ?? 0) - minTime;
  const x = (i: number) =>
    timestamps && span > 0
      ? ((timestamps[i] - minTime) / span) * 300
      : (i / (values.length - 1)) * 300;
  const y = (v: number) => 46 - (v / max) * 42;
  const segments: string[][] = [[]];
  values.forEach((value, i) => {
    if (timestamps && i && timestamps[i] - timestamps[i - 1] > maxGap) segments.push([]);
    segments.at(-1)!.push(`${x(i)},${y(value)}`);
  });
  return (
    <svg className="sparkline" viewBox="0 0 300 50" preserveAspectRatio="none" aria-hidden="true">
      {bars
        ? values.map((value, index) => (
            <rect
              key={index}
              x={(index / values.length) * 300}
              y={y(value)}
              width={Math.max(1, 300 / values.length - 4)}
              height={48 - y(value)}
              rx="1.5"
              fill={color}
              opacity=".8"
            />
          ))
        : segments.map((points, i) => (
            <polyline
              key={i}
              points={points.join(' ')}
              fill="none"
              stroke={color}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
    </svg>
  );
}
function Metric({
  label,
  icon,
  color,
  value,
  unit,
  chip,
  foot,
  children,
}: {
  label: string;
  icon: ReactNode;
  color: string;
  value: string;
  unit?: string;
  chip?: string;
  foot: string;
  children?: ReactNode;
}) {
  return (
    <article className="panel metric-card" style={{ '--metric': color } as CSSProperties}>
      <div className="metric-header">
        <span className="eyebrow">
          {icon}
          {label}
        </span>
        {chip && <span className="pill">{chip}</span>}
      </div>
      <div className="metric-value">
        {value}
        <span>{unit}</span>
      </div>
      <div className="metric-chart">{children}</div>
      <p className="metric-foot">{foot}</p>
    </article>
  );
}
function Overview({ snapshot: s, samples }: { snapshot: Snapshot; samples: Snapshot[] }) {
  const i18n = useI18n();
  const { t, lang, tp } = i18n;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'cpu' | 'memory' | 'name'>('cpu');
  const [pins, setPins] = useState<number[]>([]);
  const [inspected, setInspected] = useState<number | null>(null);
  const disk = s.disks[0];
  const network = s.network.find((n) => n.rx !== null) ?? s.network[0];
  const diskPercent = disk && disk.total ? (disk.used / disk.total) * 100 : 0;
  const attention = s.cpu.usage > 85 || s.memory.percent > 90 || diskPercent > 90;
  const processes = [...s.processes]
    .filter((p) => `${p.name} ${p.pid}`.toLowerCase().includes(query.toLowerCase()))
    .sort(
      (a, b) =>
        Number(pins.includes(b.pid)) - Number(pins.includes(a.pid)) ||
        (sort === 'name' ? a.name.localeCompare(b.name) : b[sort] - a[sort]),
    );
  const history = samples.slice(-36);
  const process = s.processes.find((p) => p.pid === inspected);
  const freeBytes = disk ? formatBytes(Math.max(0, disk.total - disk.used)) : '';
  return (
    <div className="overview-content">
      <div className="health-hero">
        <div className={`health-icon ${attention ? 'attention' : ''}`}>
          <ShieldCheck size={31} strokeWidth={1.4} />
        </div>
        <div className="health-copy">
          <div className="eyebrow">{t('overview.eyebrow')}</div>
          <h1>
            {s.warnings.length
              ? t('overview.heading.partial')
              : attention
                ? t('overview.heading.attention')
                : t('overview.heading.good')}
          </h1>
          <p>
            {s.warnings.length
              ? t('overview.sub.partial')
              : s.cpu.usage > 85
                ? t('overview.sub.cpu')
                : s.memory.percent > 90
                  ? t('overview.sub.memory')
                  : diskPercent > 90
                    ? t('overview.sub.disk')
                    : t('overview.sub.good')}
          </p>
        </div>
        <div className="machine-info">
          <strong>{s.hostname}</strong>
          <span>
            {t('overview.coresRam', {
              cores: s.cpu.cores,
              ram: formatBytes(s.memory.total, 0),
            })}
          </span>
          <span>
            {s.warnings.some((w) => w.includes('uptime is unavailable'))
              ? t('overview.uptimeUnavailable')
              : t('overview.uptime', { duration: formatUptime(s.uptime, lang) })}
          </span>
        </div>
      </div>
      {s.warnings.length > 0 && (
        <div className="notice" role="status">
          {s.warnings.map((warning) => warningLabel(warning, i18n)).join(' · ')}
        </div>
      )}
      <div className="metric-grid">
        <Metric
          label={t('overview.cpu')}
          icon={<Cpu size={14} />}
          color="#3CB371"
          value={s.cpu.usage.toFixed(1)}
          unit="%"
          chip={tp('overview.coresChip', s.cpu.cores, { n: s.cpu.cores })}
          foot={rawLabel(s.cpu.model, i18n)}
        >
          <Sparkline values={history.map((h) => h.cpu.usage)} bars />
        </Metric>
        <Metric
          label={t('overview.memory')}
          icon={<MemoryStick size={14} />}
          color="#E6A93C"
          value={s.memory.percent.toFixed(0)}
          unit="%"
          chip={s.memory.percent > 90 ? t('overview.highUse') : t('overview.inUse')}
          foot={`${formatBytes(s.memory.used)} / ${formatBytes(s.memory.total)}`}
        >
          <Sparkline color="#E6A93C" values={history.map((h) => h.memory.percent)} />
        </Metric>
        <Metric
          label={t('overview.gpu')}
          icon={<Cpu size={14} />}
          color="#F0714E"
          value="—"
          chip={t('overview.unavailable')}
          foot={t('overview.gpuFoot')}
        >
          <div className="sensor-placeholder">
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </Metric>
        <Metric
          label={t('overview.disk')}
          icon={<HardDrive size={14} />}
          color="#4FA3E3"
          value={disk ? freeBytes.split(' ')[0] : '—'}
          unit={disk ? t('overview.free', { size: freeBytes.split(' ')[1] }) : ''}
          chip={disk ? formatBytes(disk.total, 0) : undefined}
          foot={
            disk
              ? t('overview.diskFoot', {
                  percent: diskPercent.toFixed(0),
                  mount: disk.mount,
                })
              : t('overview.diskUnavailable')
          }
        >
          <div className="disk-track">
            <span style={{ width: `${Math.min(100, diskPercent)}%` }} />
          </div>
        </Metric>
        <Metric
          label={t('overview.network')}
          icon={<Network size={14} />}
          color="#3CB371"
          value={network?.rx != null ? formatBytes(network.rx).split(' ')[0] : '—'}
          unit={network?.rx != null ? `${formatBytes(network.rx).split(' ')[1]}/s` : ''}
          chip={network?.name}
          foot={
            network?.tx != null
              ? t('overview.networkReceive', { tx: formatBytes(network.tx) })
              : t('overview.throughputUnavailable')
          }
        >
          <Sparkline
            color="#4FA3E3"
            values={history
              .map((h) => h.network.find((n) => n.name === network?.name)?.rx)
              .filter((v): v is number => v != null)}
          />
        </Metric>
        <Metric
          label={t('overview.fan')}
          icon={<Fan size={14} />}
          color="#b5afa4"
          value="—"
          foot={t('overview.fanFoot')}
        >
          <div className="sensor-note">{t('overview.noFan')}</div>
        </Metric>
      </div>
      <div className="memory-strip">
        <span>
          <MemoryStick size={14} /> {t('overview.memory')}
        </span>
        <div>
          <small>{t('overview.used')}</small>
          <strong className="gold">{formatBytes(s.memory.used)}</strong>
        </div>
        <div>
          <small>{t('overview.available')}</small>
          <strong>{formatBytes(s.memory.total - s.memory.used)}</strong>
        </div>
        <div className="memory-strip-track">
          <span style={{ width: `${Math.min(s.memory.percent, 100)}%` }} />
        </div>
        <span>{t('overview.percentInUse', { percent: s.memory.percent.toFixed(0) })}</span>
      </div>
      <div className="panel battery-card">
        <div>
          <span className="eyebrow gold">
            <Battery size={14} />
            {t('overview.power')}
          </span>
          <strong>{s.battery ? `${s.battery.percent}%` : t('overview.desktopPower')}</strong>
        </div>
        <span className="muted">
          {s.battery
            ? s.battery.charging
              ? t('overview.charging')
              : t('overview.onBattery')
            : t('overview.noBattery')}
        </span>
        <div className="power-glyph">
          <Battery size={30} />
        </div>
      </div>
      <article className="panel processes-card">
        <div className="process-heading">
          <div>
            <span className="eyebrow">
              <Activity size={14} />
              {t('overview.topProcesses')}
            </span>
            <span className="process-count">{t('overview.sampled', { n: s.processes.length })}</span>
          </div>
          <label className="search-field">
            <Search size={14} />
            <input
              aria-label={t('overview.filterProcesses')}
              placeholder={t('overview.filterPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <kbd>⌕</kbd>
          </label>
        </div>
        <div className="process-table-wrap">
          <table className="process-table">
            <thead>
              <tr>
                <th aria-label={t('overview.pinned')} />
                <th>
                  <button onClick={() => setSort('name')}>
                    {t('overview.process')} {sort === 'name' && '↓'}
                  </button>
                </th>
                <th>PID</th>
                <th>
                  <button onClick={() => setSort('cpu')}>
                    CPU {sort === 'cpu' && '↓'}
                  </button>
                </th>
                <th>
                  <button onClick={() => setSort('memory')}>
                    {t('overview.memory')} {sort === 'memory' && '↓'}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {processes.map((p) => (
                <tr key={p.pid}>
                  <td>
                    <button
                      className={`pin-button ${pins.includes(p.pid) ? 'pinned' : ''}`}
                      aria-label={t(pins.includes(p.pid) ? 'overview.unpin' : 'overview.pin', {
                        name: p.name,
                      })}
                      onClick={() =>
                        setPins((all) =>
                          all.includes(p.pid) ? all.filter((id) => id !== p.pid) : [...all, p.pid],
                        )
                      }
                    >
                      <Pin size={12} />
                    </button>
                  </td>
                  <td>
                    <button
                      className="process-name"
                      onClick={() => setInspected(inspected === p.pid ? null : p.pid)}
                    >
                      <span className="process-avatar">{p.name.charAt(0).toUpperCase()}</span>
                      {p.name}
                    </button>
                  </td>
                  <td>{p.pid}</td>
                  <td className="green">{p.cpu.toFixed(1)}%</td>
                  <td>{formatBytes(p.memory)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!processes.length && <p className="empty-inline">{t('overview.noMatch')}</p>}
        </div>
        {process && (
          <div className="process-inspector">
            <Cpu size={18} />
            <strong>{process.name}</strong>
            <span>{t('overview.pid', { pid: process.pid })}</span>
            <span>{t('overview.cpuUsage', { cpu: process.cpu.toFixed(1) })}</span>
            <span>{t('overview.memoryUsage', { memory: formatBytes(process.memory) })}</span>
            <button onClick={() => setInspected(null)}>{t('overview.close')}</button>
          </div>
        )}
        <div className="table-footer">
          {t('overview.liveSample')}
          <span>{t('overview.pinHint')}</span>
        </div>
      </article>
    </div>
  );
}
function History({ active }: { active: boolean }) {
  const { t, tp, locale } = useI18n();
  const ranges = [
    [300, 'history.range.5m'],
    [3600, 'history.range.1h'],
    [21600, 'history.range.6h'],
    [86400, 'history.range.24h'],
    [604800, 'history.range.7d'],
    [2592000, 'history.range.30d'],
    [7776000, 'history.range.90d'],
  ] as const;
  const [range, setRange] = useState(3600);
  const [maxGap, setMaxGap] = useState(15 * 60000);
  useEffect(() => {
    api
      .getSettings()
      .then((settings) =>
        setMaxGap(Math.max(1, Math.ceil((settings.retentionDays * 24 * 60) / 10080)) * 3 * 60000),
      )
      .catch(() => {});
  }, []);
  const [rows, setRows] = useState<Snapshot[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const refresh = () =>
      api
        .getHistory(Date.now() - range * 1000)
        .then((r) => {
          if (alive) {
            setRows(r);
            setError('');
          }
        })
        .catch((e) => alive && setError(errorMessage(e)));
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range, active]);
  return (
    <div className="page-body">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('history.eyebrow')}</span>
          <h1>{t('history.title')}</h1>
          <p className="muted">{t('history.description')}</p>
        </div>
        <div className="range-control" aria-label={t('history.rangeAria')}>
          {ranges.map(([seconds, key]) => (
            <button
              key={seconds}
              className={range === seconds ? 'active' : ''}
              onClick={() => setRange(seconds)}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {rows.length < 2 ? (
        <div className="panel empty-state">
          <Activity size={32} />
          <h2>{t('history.emptyTitle')}</h2>
          <p>{t('history.emptyBody')}</p>
        </div>
      ) : (
        <>
          <div className="history-grid">
            {[
              {
                title: t('history.cpuUsage'),
                color: '#3CB371',
                values: rows.map((r) => r.cpu.usage),
              },
              {
                title: t('history.memoryUsage'),
                color: '#E6A93C',
                values: rows.map((r) => r.memory.percent),
              },
            ].map((chart) => (
              <div className="panel history-card" key={chart.title}>
                <span className="eyebrow" style={{ color: chart.color }}>
                  {chart.title}
                </span>
                <strong>
                  {(chart.values.reduce((a, b) => a + b, 0) / chart.values.length).toFixed(1)}
                  <small>{t('history.averageSuffix')}</small>
                </strong>
                <Sparkline
                  color={chart.color}
                  values={chart.values}
                  timestamps={rows.map((r) => r.timestamp)}
                  maxGap={maxGap}
                />
                <div className="chart-axis">
                  <span>{new Date(rows[0].timestamp).toLocaleString(locale)}</span>
                  <span>{new Date(rows.at(-1)!.timestamp).toLocaleTimeString(locale)}</span>
                </div>
              </div>
            ))}
          </div>
          <p className="muted history-note">
            {tp('history.samplesNote', rows.length, { n: rows.length })}
          </p>
        </>
      )}
    </div>
  );
}
function ActivityPage({ active }: { active: boolean }) {
  const { t, tp, locale } = useI18n();
  const [rows, setRows] = useState<ActivityEntry[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active) return;
    let alive = true;
    api
      .getActivity()
      .then((value) => alive && setRows(value))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [active]);
  return (
    <div className="page-body">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('activity.eyebrow')}</span>
          <h1>{t('activity.title')}</h1>
          <p className="muted">{t('activity.description')}</p>
        </div>
        <span className="pill">{tp('activity.operations', rows.length, { n: rows.length })}</span>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.length ? (
        <div className="panel activity-list">
          {rows.map((row) => (
            <div className="activity-row" key={row.id}>
              <span className={`activity-status ${row.status}`}>
                {row.status === 'success' ? <Check size={17} /> : <Activity size={17} />}
              </span>
              <div>
                <strong>{row.title}</strong>
                <p className="muted">{row.detail}</p>
              </div>
              <span>
                {new Date(row.timestamp).toLocaleString(locale)}
                <small>
                  {t(`activity.status.${row.status}`)}
                  {row.bytes > 0
                    ? ` · ${t('activity.moved', { bytes: formatBytes(row.bytes) })}`
                    : ''}
                </small>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel empty-state">
          <Activity size={34} />
          <h2>{t('activity.emptyTitle')}</h2>
          <p>{t('activity.emptyBody')}</p>
        </div>
      )}
    </div>
  );
}
function Doctor() {
  const i18n = useI18n();
  const { t } = i18n;
  const [checks, setChecks] = useState<Diagnostic[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setChecks(await api.diagnose());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page-body">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('doctor.eyebrow')}</span>
          <h1>{t('doctor.title')}</h1>
          <p className="muted">{t('doctor.description')}</p>
        </div>
        <button className="button primary" disabled={busy} onClick={run}>
          <ShieldCheck size={16} />
          {busy ? t('doctor.checking') : t('doctor.run')}
        </button>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {checks.length ? (
        <div className="panel diagnostic-list">
          {checks.map((raw, i) => {
            const check = diagnosticLabel(raw, i18n);
            return (
              <div className="diagnostic-row" key={i}>
                <span className={`pill ${check.status}`}>{t(`doctor.status.${check.status}`)}</span>
                <div>
                  <strong>{check.name}</strong>
                  <p className="muted">{check.detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="panel empty-state">
          <ShieldCheck size={38} />
          <h2>{t('doctor.emptyTitle')}</h2>
          <p>{t('doctor.emptyBody')}</p>
        </div>
      )}
    </div>
  );
}
function Checkup({ navigate }: { navigate: (route: Route) => void }) {
  const i18n = useI18n();
  const { t, tp, locale } = i18n;
  const [result, setResult] = useState<CheckupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    try {
      setResult(await api.checkup());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const checks = result?.diagnostics ?? [];
  const issues = checks.filter((item) => item.status !== 'pass').length;
  return (
    <section className="panel checkup-panel" aria-label={t('tuneup.checkup.title')}>
      <header className="checkup-header">
        <div>
          <h2>{t('tuneup.checkup.title')}</h2>
          <p className="muted">{t('tuneup.checkup.body')}</p>
        </div>
        <button className="button primary" disabled={busy} onClick={() => void run()}>
          {busy ? (
            <LoaderCircle size={16} className="tool-spin" />
          ) : (
            <ShieldCheck size={16} />
          )}
          {busy ? t('tuneup.checkup.running') : t('tuneup.checkup.run')}
        </button>
      </header>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {result && (
        <>
          <div className="checkup-grid">
            <article className="checkup-cell">
              <span className="eyebrow">
                <Sparkles size={14} />
                {t('tuneup.checkup.tempTitle')}
              </span>
              {result.tempCount > 0 ? (
                <strong>
                  {tp('tuneup.checkup.tempValue', result.tempCount, {
                    n: result.tempCount,
                    bytes: formatBytes(result.tempBytes),
                  })}
                  {result.tempTruncated ? t('tuneup.checkup.truncated') : ''}
                </strong>
              ) : (
                <strong>{t('tuneup.checkup.tempEmpty')}</strong>
              )}
              <button className="checkup-link" onClick={() => navigate('clean')}>
                {t('tuneup.checkup.openClean')}
                <ArrowUpRight size={14} />
              </button>
            </article>
            <article className="checkup-cell">
              <span className="eyebrow">
                <Gauge size={14} />
                {t('tuneup.checkup.startupTitle')}
              </span>
              <strong>
                {tp('tuneup.checkup.startupValue', result.startupCount, {
                  n: result.startupCount,
                })}
              </strong>
              <p className="muted">{t('tuneup.checkup.startupHint')}</p>
            </article>
            <article className="checkup-cell">
              <span className="eyebrow">
                <Network size={14} />
                {t('tuneup.checkup.networkTitle')}
              </span>
              <strong>
                {checks.length === 0
                  ? '—'
                  : issues === 0
                    ? tp('tuneup.checkup.networkPass', checks.length, { n: checks.length })
                    : tp('tuneup.checkup.networkIssues', issues, { n: issues })}
              </strong>
              {checks.length > 0 && (
                <ul className="checkup-checks">
                  {checks.map((raw, index) => {
                    const check = diagnosticLabel(raw, i18n);
                    return (
                      <li key={`${check.name}-${index}`} className={check.status}>
                        <span>
                          {check.status === 'pass' ? <Check size={13} /> : <Info size={13} />}
                        </span>
                        <span>
                          {check.name}
                          {check.detail ? ` — ${check.detail}` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button className="checkup-link" onClick={() => navigate('connectivity')}>
                {t('tuneup.checkup.openConnectivity')}
                <ArrowUpRight size={14} />
              </button>
            </article>
          </div>
          <footer className="checkup-footer">
            <span className="muted">
              {t('tuneup.checkup.checkedAt', {
                time: new Date(result.timestamp).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </span>
            {!result.isAdmin && (
              <span className="checkup-admin">{t('tuneup.checkup.notAdmin')}</span>
            )}
          </footer>
        </>
      )}
    </section>
  );
}

export function MonitorPage({
  snapshot,
  active,
  navigate,
}: {
  snapshot: Snapshot | null;
  active: boolean;
  navigate: (route: Route) => void;
}) {
  const { t, locale } = useI18n();
  const [section, setSection] = useState<Section>('overview');
  const [samples, setSamples] = useState<Snapshot[]>([]);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    api
      .getHistory(Date.now() - 30 * 60000)
      .then((rows) => alive && setSamples(rows.slice(-90)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active]);
  useEffect(() => {
    if (snapshot && active)
      setSamples((rows) =>
        rows.at(-1)?.timestamp === snapshot.timestamp ? rows : [...rows.slice(-89), snapshot],
      );
  }, [snapshot, active]);
  const subtitle = useMemo(
    () =>
      snapshot
        ? new Date(snapshot.timestamp).toLocaleTimeString(locale, {
            hour: '2-digit',
            minute: '2-digit',
          })
        : t('monitor.waiting'),
    [snapshot, locale, t],
  );
  const tuneupCards = [
    {
      route: 'clean' as const,
      title: t('tuneup.clean.title'),
      detail: t('tuneup.clean.detail'),
      icon: Sparkles,
      color: '#35C2A5',
    },
    {
      route: 'analyze' as const,
      title: t('tuneup.analyze.title'),
      detail: t('tuneup.analyze.detail'),
      icon: HardDrive,
      color: '#4FA3E3',
    },
    {
      route: 'optimize' as const,
      title: t('tuneup.optimize.title'),
      detail: t('tuneup.optimize.detail'),
      icon: Gauge,
      color: '#8E84F0',
    },
  ];
  return (
    <div className="monitor-page">
      <div className="home-toolbar">
        <div className="segmented" role="tablist" aria-label={t('monitor.sectionsAria')}>
          {sections.map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={section === id}
              className={section === id ? 'active' : ''}
              onClick={() => setSection(id)}
            >
              {t(`monitor.section.${id}`)}
            </button>
          ))}
        </div>
        <span className="live-badge">
          <span className="status-dot" />
          {api.mode === 'preview' ? t('monitor.example') : t('monitor.live')}
          <span>{subtitle}</span>
        </span>
      </div>
      {section === 'overview' &&
        (snapshot ? (
          <Overview snapshot={snapshot} samples={samples} />
        ) : (
          <div className="empty-state">
            <Gauge className="spin" size={32} />
            <h2>{t('monitor.loadingTitle')}</h2>
            <p>{t('monitor.loadingBody')}</p>
          </div>
        ))}
      {section === 'history' && <History active={active} />}
      {section === 'activity' && <ActivityPage active={active} />}
      {section === 'doctor' && <Doctor />}
      {section === 'tuneup' && (
        <div className="page-body tuneup-page">
          <div className="tool-orb">
            <Sparkles size={37} />
          </div>
          <h1>{t('tuneup.heading')}</h1>
          <p className="muted">{t('tuneup.lede')}</p>
          <Checkup navigate={navigate} />
          <div className="tuneup-cards">
            {tuneupCards.map((card) => (
              <button
                key={card.route}
                className="panel tuneup-card"
                onClick={() => navigate(card.route)}
              >
                <card.icon size={25} color={card.color} />
                <h2>{card.title}</h2>
                <p className="muted">{card.detail}</p>
                <span style={{ color: card.color }}>
                  {t('tuneup.open', { name: t(`tool.${card.route}`) })}
                  <ArrowUpRight size={15} />
                </span>
              </button>
            ))}
          </div>
          <p className="subtle-note">{t('tuneup.note')}</p>
        </div>
      )}
    </div>
  );
}
