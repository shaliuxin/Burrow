import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { LocalStore, ScanService, SystemService, TelemetryService } from './services';
import { OPTIMIZE_ACTIONS } from './services/system';
import { drainWithin } from './services/lifecycle';
import { recycleReviewed } from './services/recycle';
import {
  createI18n,
  normalizeLanguagePreference,
  resolveLanguage,
  type I18n,
} from '../src/shared/i18n';
import type { CheckupResult, OptimizeAction, ScanKind, Settings, Snapshot } from '../src/shared/contracts';

protocol.registerSchemesAsPrivileged([
  { scheme: 'burrow', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const devUrl =
  !app.isPackaged && process.env.BURROW_DEV_URL === 'http://127.0.0.1:5173'
    ? process.env.BURROW_DEV_URL
    : undefined;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let quitReady = false;
let shutdown: Promise<void> | null = null;
let creatingWindow: Promise<void> | null = null;
let store: LocalStore;
const telemetry = new TelemetryService();
const system = new SystemService();
const scanner = new ScanService(
  {},
  {
    // Perceptual dHash (9x8 grayscale, 64-bit) decoded through Electron's native image bridge.
    photoHash: async (file) => {
      try {
        const image = nativeImage.createFromPath(file);
        if (image.isEmpty()) return null;
        const size = image.getSize();
        if (!size.width || !size.height) return null;
        const small = image.resize({ width: 9, height: 8, quality: 'good' });
        const bitmap = small.toBitmap();
        if (bitmap.length < 9 * 8 * 4) return null;
        const gray: number[] = [];
        for (let index = 0; index < 9 * 8; index++) {
          const blue = bitmap[index * 4];
          const green = bitmap[index * 4 + 1];
          const red = bitmap[index * 4 + 2];
          gray.push(0.114 * blue + 0.587 * green + 0.299 * red);
        }
        let bits = 0n;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            bits = (bits << 1n) | (gray[y * 9 + x] > gray[y * 9 + x + 1] ? 1n : 0n);
          }
        }
        return bits.toString(16).padStart(16, '0');
      } catch {
        return null;
      }
    },
    // Installed apps are recorded so a later scan can recognise data of apps since removed.
    leftoverContext: async () => {
      const installed = await system.getApps().catch(() => []);
      const previous = store
        .getKnownApps()
        .filter(
          (app) =>
            !installed.some(
              (current) =>
                appIdentity(app.name, app.publisher) ===
                appIdentity(current.name, current.publisher),
            ),
        );
      store.rememberApps(installed);
      return { installed, previous };
    },
  },
);
let latest: Snapshot | null = null;
const recentSamples: Snapshot[] = [];
let sampling: Promise<Snapshot> | null = null;
let timer: ReturnType<typeof setTimeout>;
let operation: 'scan' | 'recycle' | 'optimize' | null = null;
let operationCompletion: Promise<void> | null = null;
let stopRequested = false;
let choosingFolder = false;
const authorizedRoots = new Set<string>();
const revealedPaths = new Set<string>();

function appIcon(): string {
  const built = path.join(app.getAppPath(), 'dist', 'burrow.png');
  return existsSync(built) ? built : path.join(app.getAppPath(), 'public', 'burrow.png');
}
/** Main-process text follows the saved preference, or the Windows display language by default. */
function currentI18n(): I18n {
  let systemLocale: string | undefined;
  try {
    systemLocale = app.getSystemLocale?.() || app.getLocale();
  } catch {
    systemLocale = undefined;
  }
  return createI18n(resolveLanguage(store?.getSettings().language ?? 'system', systemLocale));
}
function trayTooltip(value: I18n): string {
  return latest
    ? value.t('tray.tooltip', {
        cpu: latest.cpu.usage.toFixed(0),
        memory: latest.memory.percent.toFixed(0),
      })
    : 'Burrow';
}
function refreshTray(): void {
  if (!tray) return;
  const value = currentI18n();
  tray.setToolTip(trayTooltip(value));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: value.t('tray.open'), click: showWindow },
      { type: 'separator' },
      { label: value.t('tray.quit'), click: () => app.quit() },
    ]),
  );
}
function rememberRoot(root: string): void {
  authorizedRoots.add(path.resolve(root));
  while (authorizedRoots.size > 32) authorizedRoots.delete(authorizedRoots.values().next().value!);
}
function within(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}
function appIdentity(name: string, publisher: string): string {
  return `${name.trim().toLowerCase()}|${publisher.trim().toLowerCase()}`;
}
function localPath(value: unknown): string {
  const file = textArg(value);
  if (
    !path.isAbsolute(file) ||
    /^\\\\/.test(file) ||
    (process.platform === 'win32' && file.slice(2).includes(':'))
  )
    throw new Error('An absolute local path is required');
  return path.resolve(file);
}
function runOperation<T>(kind: NonNullable<typeof operation>, work: () => Promise<T>): Promise<T> {
  if (quitting) throw new Error('Burrow is preparing to quit.');
  if (operation) throw new Error('Another operation is running. Stop it or wait for it to finish.');
  operation = kind;
  stopRequested = false;
  const result = Promise.resolve().then(work);
  const completion = result
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      if (operationCompletion === completion) {
        operation = null;
        operationCompletion = null;
      }
    });
  operationCompletion = completion;
  return result;
}

async function sample(): Promise<Snapshot> {
  if (sampling) return sampling;
  sampling = telemetry
    .sample()
    .then((snapshot) => {
      latest = snapshot;
      recentSamples.push({ ...snapshot, processes: [] });
      if (recentSamples.length > 600) recentSamples.shift();
      store.addSnapshot(snapshot);
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('burrow:snapshot', snapshot);
      tray?.setToolTip(trayTooltip(currentI18n()));
      return snapshot;
    })
    .finally(() => {
      sampling = null;
    });
  return sampling;
}
function scheduleSample() {
  clearTimeout(timer);
  if (quitting) return;
  timer = setTimeout(async () => {
    try {
      await sample();
    } catch (error) {
      console.error(
        'System sampling failed:',
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
    if (!quitting) scheduleSample();
  }, store.getSettings().sampleInterval * 1000);
}
function verifySender(event: IpcMainInvokeEvent) {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame
  )
    throw new Error('Untrusted request');
  const source = new URL(event.senderFrame.url);
  if (devUrl ? source.origin !== devUrl : source.protocol !== 'burrow:' || source.host !== 'app')
    throw new Error('Untrusted request origin');
}
function handle<Args extends unknown[], Result>(
  channel: string,
  callback: (...args: Args) => Result,
) {
  ipcMain.handle(`burrow:${channel}`, (event, ...args) => {
    verifySender(event);
    if (quitting) throw new Error('Burrow is preparing to quit.');
    if (args.length > 4) throw new Error('Invalid arguments');
    return callback(...(args as Args));
  });
}
function textArg(value: unknown, maxLength = 32768): string {
  if (typeof value !== 'string' || !value || value.length > maxLength || value.includes('\0'))
    throw new Error('Invalid input');
  return value;
}
async function confirm(
  title: string,
  message: string,
  detail: string,
  button: string,
): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed() || quitting) return false;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title,
    message,
    detail,
    buttons: [currentI18n().t('common.cancel'), button],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return result.response === 1 && !quitting && !stopRequested;
}
function registerIPC() {
  handle('snapshot', () => latest ?? sample());
  handle('history', (since: unknown) => {
    if (typeof since !== 'number' || !Number.isFinite(since) || since < 0)
      throw new Error('Invalid history range');
    const points = new Map(store.getHistory(since).map((point) => [point.timestamp, point]));
    for (const point of recentSamples)
      if (point.timestamp >= since) points.set(point.timestamp, point);
    return [...points.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-10_680);
  });
  handle('activity', () => store.getActivity());
  handle('settings', () => store.getSettings());
  handle('save-settings', async (settings: Settings) => {
    if (
      !settings ||
      typeof settings !== 'object' ||
      Array.isArray(settings) ||
      !['system', 'light', 'dark'].includes(settings.theme) ||
      typeof settings.minimizeToTray !== 'boolean' ||
      !Number.isInteger(settings.sampleInterval) ||
      settings.sampleInterval < 2 ||
      settings.sampleInterval > 60 ||
      !Number.isInteger(settings.retentionDays) ||
      settings.retentionDays < 1 ||
      settings.retentionDays > 90
    )
      throw new Error('Invalid settings');
    const saved = await store.saveSettings({
      ...settings,
      language: normalizeLanguagePreference(settings.language),
    });
    scheduleSample();
    refreshTray();
    return saved;
  });
  handle('choose-folder', async () => {
    if (choosingFolder || !mainWindow || mainWindow.isDestroyed())
      throw new Error('Folder chooser is unavailable');
    choosingFolder = true;
    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: currentI18n().t('dialog.chooseFolderTitle'),
        properties: ['openDirectory'],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const chosen = localPath(result.filePaths[0]);
      rememberRoot(chosen);
      return chosen;
    } finally {
      choosingFolder = false;
    }
  });
  handle('scan', (kind: ScanKind, root?: string) => {
    if (!['clean', 'purge', 'installers', 'analyze', 'duplicates', 'leftovers', 'photos'].includes(kind))
      throw new Error('Unknown scan kind');
    if (kind === 'clean' && root !== undefined)
      throw new Error('Temporary file cleanup uses only your user temporary folder.');
    if (kind === 'leftovers' && root !== undefined)
      throw new Error('Leftover discovery uses only your application-data folders.');
    if (
      kind === 'photos' &&
      root === undefined &&
      !existsSync(path.join(os.homedir(), 'Pictures'))
    )
      throw new Error(currentI18n().t('scan.picturesMissing'));
    if (root !== undefined) {
      root = localPath(root);
      if (![...authorizedRoots].some((approved) => within(root!, approved)))
        throw new Error('Choose this folder with the folder picker before scanning.');
    }
    return runOperation('scan', async () => {
      try {
        const result = await scanner.scan(kind, root, (progress) => {
          if (mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send('burrow:scan-progress', progress);
        });
        rememberRoot(result.root);
        revealedPaths.clear();
        revealedPaths.add(path.resolve(result.root));
        for (const item of result.entries) revealedPaths.add(path.resolve(item.path));
        const text = currentI18n();
        store.addActivity({
          title: text.t(`activity.scanTitle.${kind}`),
          detail: text.tp('activity.scanDetail', result.entries.length, {
            n: result.entries.length,
            root: result.root,
            truncated: result.truncated ? text.t('activity.scanTruncated') : '',
            skipped: result.skipped ? text.t('activity.scanSkipped', { n: result.skipped }) : '',
          }),
          status: result.cancelled
            ? 'cancelled'
            : result.truncated || result.skipped
              ? 'partial'
              : 'success',
          bytes: 0,
        });
        return result;
      } catch (error) {
        const text = currentI18n();
        store.addActivity({
          title: text.t('activity.scanFailedTitle'),
          detail: error instanceof Error ? error.message : text.t('activity.unknownError'),
          status: 'error',
          bytes: 0,
        });
        throw error;
      }
    });
  });
  handle('cancel-scan', () => {
    scanner.cancel();
    stopRequested = true;
  });
  handle('recycle', (scanId: string, ids: string[]) => {
    if (process.platform !== 'win32')
      throw new Error('Recycling is enabled only in the Windows desktop app.');
    textArg(scanId, 100);
    const text = currentI18n();
    return runOperation('recycle', () =>
      recycleReviewed(scanId, ids, {
        scanner,
        confirm: (selected) => {
          const review = selected
            .slice(0, 12)
            .map((item) => item.path)
            .join('\n');
          const duplicateNote =
            scanner.getResult(scanId)?.kind === 'duplicates'
              ? text.t('confirm.recycle.duplicateNote')
              : '';
          const more =
            selected.length > 12
              ? text.t('confirm.recycle.more', { n: selected.length - 12 })
              : '';
          return confirm(
            text.t('confirm.recycle.title'),
            text.tp('confirm.recycle.message', selected.length, { n: selected.length }),
            text.t('confirm.recycle.detail', { review, more, duplicateNote }),
            text.t('confirm.recycle.button'),
          );
        },
        trash: (file) => shell.trashItem(file),
        record: (entry) => store.addActivity(entry),
        flush: () => store.flush(),
        shouldStop: () => stopRequested || quitting,
        text,
      }),
    );
  });
  handle('reveal', async (file: string) => {
    const checked = localPath(file);
    if (!revealedPaths.has(checked))
      throw new Error('Only files from the latest scan can be revealed. Scan this folder again.');
    // A replaced local ancestor must not redirect Explorer to a network share.
    if (
      path.relative(checked, await realpath(checked)) !== '' ||
      (await lstat(checked)).isSymbolicLink()
    )
      throw new Error('The file path changed after the scan. Scan again.');
    shell.showItemInFolder(checked);
  });
  handle('thumbnail', async (file: string) => {
    const checked = localPath(file);
    if (!revealedPaths.has(checked))
      throw new Error('Only images from the scanned result can be previewed.');
    if ((await lstat(checked)).size > 40 * 1024 * 1024) return null;
    const image = nativeImage.createFromPath(checked);
    if (image.isEmpty()) return null;
    return image.resize({ width: 128, quality: 'good' }).toDataURL();
  });
  handle('apps', async () => {
    const apps = await system.getApps();
    store.rememberApps(apps);
    return apps;
  });
  handle('apps-settings', async () => {
    if (process.platform !== 'win32')
      throw new Error('Installed Apps settings are available on Windows.');
    await shell.openExternal('ms-settings:appsfeatures');
  });
  handle('ports', () => system.getPorts());
  handle('diagnose', () => system.diagnose());
  handle('checkup', () => {
    if (process.platform !== 'win32')
      throw new Error('System checkup is available on Windows.');
    return runOperation('scan', async (): Promise<CheckupResult> => {
      const text = currentI18n();
      try {
        const preview = await scanner.scan('clean', undefined, (progress) => {
          if (mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send('burrow:scan-progress', progress);
        });
        const [facts, diagnostics] = await Promise.all([system.getFacts(), system.diagnose()]);
        const result: CheckupResult = {
          timestamp: Date.now(),
          tempBytes: preview.totalBytes,
          tempCount: preview.entries.length,
          tempTruncated: preview.truncated,
          startupCount: facts.startupCount,
          isAdmin: facts.isAdmin,
          diagnostics,
        };
        store.addActivity({
          title: text.t('activity.checkup.title'),
          detail: text.tp('activity.checkup.detail', preview.entries.length, {
            n: preview.entries.length,
            bytes: preview.totalBytes,
          }),
          status: preview.cancelled ? 'cancelled' : 'success',
          bytes: preview.totalBytes,
        });
        return result;
      } catch (error) {
        store.addActivity({
          title: text.t('activity.checkup.failedTitle'),
          detail: error instanceof Error ? error.message : text.t('activity.unknownError'),
          status: 'error',
          bytes: 0,
        });
        throw error;
      } finally {
        await store.flush().catch(() => undefined);
      }
    });
  });
  handle('optimize', (action: OptimizeAction) => {
    if (!(OPTIMIZE_ACTIONS as readonly string[]).includes(action))
      throw new Error('Unknown maintenance action');
    if (process.platform !== 'win32')
      throw new Error('Windows maintenance is available on Windows.');
    return runOperation('optimize', async () => {
      const text = currentI18n();
      const key = `optimize.action.${action}`;
      try {
        if (
          !(await confirm(
            text.t('confirm.optimize.title'),
            text.t(`${key}.confirm`),
            text.t(`${key}.confirmDetail`),
            text.t(`${key}.name`),
          ))
        )
          return text.t('optimize.cancelled');
        const result = (await system.optimize(action)).trim() || text.t(`${key}.done`);
        store.addActivity({
          title: text.t('activity.optimize.doneTitle', { name: text.t(`${key}.name`) }),
          detail: result,
          status: 'success',
          bytes: 0,
        });
        return result;
      } catch (error) {
        store.addActivity({
          title: text.t('activity.optimize.failedTitleAction', { name: text.t(`${key}.name`) }),
          detail: error instanceof Error ? error.message : text.t('activity.unknownError'),
          status: 'error',
          bytes: 0,
        });
        throw error;
      } finally {
        await store.flush();
      }
    });
  });
  handle('window', (action: string) => {
    if (action === 'minimize') mainWindow?.minimize();
    else if (action === 'maximize') {
      if (mainWindow?.isMaximized()) mainWindow.unmaximize();
      else mainWindow?.maximize();
    } else if (action === 'close') mainWindow?.close();
    else throw new Error('Unknown window action');
  });
}
function createWindow(): Promise<void> {
  if (creatingWindow) return creatingWindow;
  creatingWindow = loadWindow().finally(() => {
    creatingWindow = null;
  });
  return creatingWindow;
}
async function loadWindow(): Promise<void> {
  if (mainWindow && !mainWindow.isDestroyed()) return;
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 900,
    minWidth: 940,
    minHeight: 760,
    show: false,
    frame: false,
    backgroundColor: '#17120A',
    title: 'Burrow',
    icon: appIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.on('close', (event) => {
    if (!quitting && tray && store.getSettings().minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    } else if (!quitReady && operation) {
      event.preventDefault();
      app.quit();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  await mainWindow.loadURL(devUrl ?? 'burrow://app/index.html');
}
function showWindow() {
  if (!store || !app.isReady() || quitting) return;
  if (!mainWindow)
    void createWindow().catch((error) =>
      dialog.showErrorBox(
        currentI18n().t('dialog.error.open'),
        error instanceof Error ? error.message : String(error),
      ),
    );
  else {
    mainWindow.show();
    mainWindow.restore();
    mainWindow.focus();
  }
}
async function prepareQuit(): Promise<void> {
  const drained = await drainWithin(
    (async () => {
      await operationCompletion;
      await sampling?.catch(() => undefined);
      await store?.flush();
    })(),
    15_000,
  );
  if (drained.status !== 'complete') {
    quitting = false;
    if (store) scheduleSample();
    showWindow();
    const text = currentI18n();
    const detail =
      drained.status === 'timeout'
        ? text.t('dialog.quittingTimeout')
        : text.t('dialog.quittingSaveFailed');
    dialog.showErrorBox(text.t('dialog.quittingTitle'), detail);
    return;
  }
  quitReady = true;
  tray?.destroy();
  tray = null;
  app.quit();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app
    .whenReady()
    .then(async () => {
      app.setAppUserModelId('computer.burrow.windows.typescript');
      // A separate data folder keeps the WinUI preview's history untouched.
      const devData =
        !app.isPackaged &&
        process.env.BURROW_DEV_DATA_DIR &&
        path.isAbsolute(process.env.BURROW_DEV_DATA_DIR)
          ? process.env.BURROW_DEV_DATA_DIR
          : undefined;
      app.setPath('userData', devData ?? path.join(app.getPath('appData'), 'BurrowTypeScript'));
      store = new LocalStore(app.getPath('userData'));
      await store.init();
      protocol.handle('burrow', (request) => {
        try {
          const url = new URL(request.url);
          if (url.host !== 'app' || !['GET', 'HEAD'].includes(request.method))
            return new Response('Forbidden', { status: 403 });
          const root = path.join(app.getAppPath(), 'dist');
          const file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
          if (
            path.relative(root, file).startsWith('..') ||
            path.isAbsolute(path.relative(root, file))
          )
            return new Response('Forbidden', { status: 403 });
          return net.fetch(pathToFileURL(file).toString());
        } catch {
          return new Response('Invalid request', { status: 400 });
        }
      });
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
        callback(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      Menu.setApplicationMenu(null);
      registerIPC();
      try {
        const source = nativeImage.createFromPath(appIcon());
        if (source.isEmpty()) throw new Error('Tray icon unavailable');
        const icon = source.resize({ width: 20, height: 20 });
        tray = new Tray(icon);
        tray.setToolTip('Burrow');
        refreshTray();
        tray.on('click', showWindow);
      } catch {
        tray = null;
      }
      await createWindow();
      try {
        await sample();
      } catch (error) {
        console.error(
          'Initial system sample unavailable:',
          error instanceof Error ? error.message : 'Unknown error',
        );
      }
      scheduleSample();
    })
    .catch((error) => {
      dialog.showErrorBox(
        currentI18n().t('dialog.error.start'),
        error instanceof Error ? error.message : String(error),
      );
      app.quit();
    });
  app.on('activate', showWindow);
  app.on('window-all-closed', () => {
    if (!tray || !store?.getSettings().minimizeToTray) app.quit();
  });
  app.on('before-quit', (event) => {
    if (quitReady) return;
    event.preventDefault();
    if (shutdown) return;
    quitting = true;
    clearTimeout(timer);
    scanner.cancel();
    stopRequested = true;
    shutdown = prepareQuit().finally(() => {
      shutdown = null;
    });
  });
}
