import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Resolver } from 'node:dns/promises';
import { getServers } from 'node:dns';
import os from 'node:os';
import path from 'node:path';
import si from 'systeminformation';
import type {
  Diagnostic,
  InstalledApp,
  OptimizeAction,
  PortInfo,
} from '../../src/shared/contracts';

const run = promisify(execFile);
const APPS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$paths = @('HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')
@(Get-ItemProperty -Path $paths -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent } | Select-Object -First 3000 @{n='id';e={$_.PSPath}}, @{n='name';e={$_.DisplayName}}, @{n='version';e={$_.DisplayVersion}}, @{n='publisher';e={$_.Publisher}}, @{n='size';e={[double]$_.EstimatedSize * 1024}}, @{n='installDate';e={$_.InstallDate}}) | ConvertTo-Json -Compress -Depth 3
`;
const FACTS_SCRIPT = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$count = 0
foreach($p in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run','HKLM:\Software\Microsoft\Windows\CurrentVersion\Run','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run')){
  if(Test-Path $p){
    $key = Get-ItemProperty -Path $p -ErrorAction SilentlyContinue
    if($key){ $count += @($key.PSObject.Properties | Where-Object { $_.Name -notmatch '^PS' }).Count }
  }
}
foreach($d in @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup","$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Startup")){
  if(Test-Path -LiteralPath $d){ $count += @(Get-ChildItem -LiteralPath $d -File -ErrorAction SilentlyContinue).Count }
}
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
@{ startupCount = $count; isAdmin = $admin } | ConvertTo-Json -Compress
`;
const ADMIN_GUARD = String.raw`
if(-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){
  Write-Error 'Administrator privileges are required for this maintenance action.'
  exit 5
}
`;
const OPTIMIZE_SCRIPTS: Record<Exclude<OptimizeAction, 'flush-dns' | 'reset-store-cache'>, string> = {
  'trim-disk':
    ADMIN_GUARD +
    String.raw`
$ErrorActionPreference = 'Stop'
$letter = $env:SystemDrive.TrimEnd(':')
if(-not $letter){ throw 'Could not determine the system drive.' }
$null = Optimize-Volume -DriveLetter ([char]$letter) -ErrorAction Stop
'Disk optimization completed'
`,
  'reset-network':
    ADMIN_GUARD +
    String.raw`
$ErrorActionPreference = 'Stop'
$winsock = & netsh.exe winsock reset 2>&1 | Out-String
if($LASTEXITCODE -ne 0){ throw "netsh winsock reset failed ($LASTEXITCODE): $winsock" }
$arp = & netsh.exe interface ip delete arpcache 2>&1 | Out-String
if($LASTEXITCODE -ne 0){ throw "netsh arpcache clear failed ($LASTEXITCODE): $arp" }
'Winsock catalog reset; ARP cache cleared. Restart Windows to finish applying the reset.'
`,
  'rebuild-font-cache':
    ADMIN_GUARD +
    String.raw`
$ErrorActionPreference = 'Stop'
foreach($name in @('FontCache','FontCache3.0.0.0')){
  $service = Get-Service -Name $name -ErrorAction SilentlyContinue
  if($service -and $service.Status -ne 'Stopped'){ Stop-Service -Name $name -Force -ErrorAction Stop }
}
foreach($p in @("$env:WINDIR\ServiceProfiles\LocalService\AppData\Local\FontCache", "$env:WINDIR\System32\FNTCACHE.DAT")){
  if(Test-Path -LiteralPath $p){ Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue }
}
foreach($name in @('FontCache','FontCache3.0.0.0')){
  $service = Get-Service -Name $name -ErrorAction SilentlyContinue
  if($service -and $service.Status -eq 'Stopped'){ try { Start-Service -Name $name -ErrorAction Stop } catch { } }
}
'Font cache rebuilt'
`,
  'rebuild-icon-cache':
    String.raw`
$ErrorActionPreference = 'Stop'
$stopped = $false
$explorers = @(Get-Process -Name explorer -ErrorAction SilentlyContinue)
if($explorers.Count -gt 0){
  $explorers | Stop-Process -Force -ErrorAction SilentlyContinue
  $stopped = $true
  Start-Sleep -Milliseconds 800
}
$directory = "$env:LOCALAPPDATA\Microsoft\Windows\Explorer"
if(Test-Path -LiteralPath $directory){
  foreach($filter in @('iconcache_*.db','thumbcache_*.db')){
    Get-ChildItem -LiteralPath $directory -Filter $filter -File -Force -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
  }
}
$legacy = "$env:LOCALAPPDATA\IconCache.db"
if(Test-Path -LiteralPath $legacy){ Remove-Item -LiteralPath $legacy -Force -ErrorAction SilentlyContinue }
if($stopped){ Start-Process -FilePath 'explorer.exe' }
'Icon and thumbnail caches rebuilt'
`,
  'reset-search-index':
    ADMIN_GUARD +
    String.raw`
$ErrorActionPreference = 'Stop'
Stop-Service -Name WSearch -Force -ErrorAction Stop
Start-Sleep -Milliseconds 800
$index = "$env:ProgramData\Microsoft\Search\Data\Applications\Windows"
if(Test-Path -LiteralPath $index){
  Get-ChildItem -LiteralPath $index -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}
Start-Service -Name WSearch -ErrorAction SilentlyContinue
'Windows Search index reset; indexing will rebuild in the background'
`,
};

export class SystemService {
  async getApps(): Promise<InstalledApp[]> {
    requireWindows('Installed-app inventory');
    const powershell = powershellPath();
    const { stdout } = await run(
      powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', APPS_SCRIPT],
      { windowsHide: true, timeout: 20_000, maxBuffer: 4 * 1024 ** 2, encoding: 'utf8' },
    );
    const parsed: unknown = stdout.trim() ? JSON.parse(stdout) : [];
    const rows: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 1_024) : '');
    const apps = rows
      .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
      .map((row) => ({
        id: text(row.id),
        name: text(row.name),
        version: text(row.version),
        publisher: text(row.publisher),
        size: typeof row.size === 'number' && Number.isFinite(row.size) ? Math.max(0, row.size) : 0,
        installDate: text(row.installDate),
      }));
    return apps
      .filter((app) => app.name)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 3_000);
  }
  async getFacts(): Promise<{ startupCount: number; isAdmin: boolean }> {
    requireWindows('System checkup');
    try {
      const { stdout } = await run(
        powershellPath(),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', FACTS_SCRIPT],
        { windowsHide: true, timeout: 15_000, maxBuffer: 256 * 1024, encoding: 'utf8' },
      );
      const parsed: unknown = stdout.trim() ? JSON.parse(stdout.trim()) : {};
      const facts =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      return {
        startupCount:
          typeof facts.startupCount === 'number' && Number.isFinite(facts.startupCount)
            ? Math.max(0, Math.round(facts.startupCount))
            : 0,
        isAdmin: facts.isAdmin === true,
      };
    } catch {
      return { startupCount: 0, isAdmin: false };
    }
  }
  async getPorts(): Promise<PortInfo[]> {
    const connections = await si.networkConnections();
    return connections
      .filter(
        (connection) =>
          connection.state === 'LISTEN' ||
          connection.state === 'LISTENING' ||
          connection.protocol.toLowerCase().startsWith('udp'),
      )
      .map((connection) => ({
        port: Number(connection.localPort),
        address: connection.localAddress,
        pid: Number(connection.pid) || 0,
        name: connection.process || 'Unavailable',
        protocol: connection.protocol.toUpperCase(),
      }))
      .filter(
        (connection) =>
          Number.isInteger(connection.port) && connection.port > 0 && connection.port <= 65535,
      )
      .sort((a, b) => a.port - b.port)
      .slice(0, 2_000);
  }
  async diagnose(): Promise<Diagnostic[]> {
    const connected = Object.values(os.networkInterfaces())
      .flat()
      .filter((iface) => iface && !iface.internal);
    const results: Diagnostic[] = [
      {
        name: 'Network interface',
        status: connected.length ? 'pass' : 'fail',
        detail: connected.length
          ? `${connected.length} active local address${connected.length === 1 ? '' : 'es'}.`
          : 'No non-loopback network address is available.',
      },
    ];
    const servers = getServers();
    results.push({
      name: 'DNS configuration',
      status: servers.length ? 'pass' : 'warning',
      detail: servers.length ? servers.join(', ') : 'No DNS servers were reported.',
    });
    const resolver = new Resolver({ timeout: 3_000, tries: 1 });
    try {
      const addresses = await resolver.resolve4('example.com');
      results.push({
        name: 'Public DNS lookup',
        status: addresses.length ? 'pass' : 'warning',
        detail: addresses.length
          ? 'Resolved example.com successfully.'
          : 'The DNS query returned no IPv4 addresses.',
      });
    } catch {
      results.push({
        name: 'Public DNS lookup',
        status: 'fail',
        detail:
          'Could not resolve example.com. Check DNS settings, your network connection, or VPN.',
      });
    }
    return results;
  }
  async optimize(action: OptimizeAction): Promise<string> {
    if (typeof action !== 'string' || !isOptimizeAction(action))
      throw new Error('Unsupported optimization action');
    requireWindows('Windows maintenance');
    if (action === 'flush-dns') {
      const ipconfig = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ipconfig.exe');
      const { stdout } = await run(ipconfig, ['/flushdns'], {
        windowsHide: true,
        timeout: 15_000,
        maxBuffer: 64 * 1024,
        encoding: 'utf8',
      });
      return stdout.trim();
    }
    if (action === 'reset-store-cache') {
      const { stdout } = await run('wsreset.exe', [], {
        windowsHide: true,
        timeout: 40_000,
        maxBuffer: 64 * 1024,
        encoding: 'utf8',
      }).catch((error: unknown) => {
        throw new Error(
          error instanceof Error ? error.message : 'The Store cache reset could not be started.',
        );
      });
      return stdout.trim();
    }
    const script = OPTIMIZE_SCRIPTS[action];
    try {
      const { stdout } = await run(
        powershellPath(),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
        {
          windowsHide: true,
          timeout: action === 'trim-disk' ? 180_000 : 90_000,
          maxBuffer: 256 * 1024,
          encoding: 'utf8',
        },
      );
      return stdout.trim();
    } catch (error) {
      const stderr =
        error && typeof error === 'object' && 'stderr' in error
          ? String((error as { stderr?: unknown }).stderr ?? '')
          : '';
      const message = stderr.trim() || (error instanceof Error ? error.message : '');
      throw new Error(message || 'The maintenance action did not finish.');
    }
  }
}
export const OPTIMIZE_ACTIONS: readonly OptimizeAction[] = [
  'flush-dns',
  'trim-disk',
  'reset-network',
  'rebuild-font-cache',
  'rebuild-icon-cache',
  'reset-store-cache',
  'reset-search-index',
];
function isOptimizeAction(value: string): value is OptimizeAction {
  return (OPTIMIZE_ACTIONS as readonly string[]).includes(value);
}
function powershellPath(): string {
  return path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
}
function requireWindows(feature: string): void {
  if (process.platform !== 'win32')
    throw new Error(`${feature} is available when running Burrow on Windows.`);
}
