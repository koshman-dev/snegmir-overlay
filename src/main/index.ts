import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import type {
  DetectedGameStatus,
  HostEnv,
  OverlaySettings,
  RuntimeFlags,
  SiteId,
  WindowBoundsPayload,
} from '../shared/types';
import { HOST_MAP } from '../shared/types';
import { formatDiagnostics } from '../shared/diagnostics';
import type { HotkeyStatus, UpdateState } from '../shared/updateTypes';
import type { VoiceStatus } from '../shared/voiceTypes';
import { OverlayLogger } from './logger';
import { migrateLegacyUserData, resolveOverlayPaths } from './paths';
import { readLatestSkyrimSave } from './parsers/skyrimEssParser';
import { detectRunningGameProcess } from './processDetector';
import { discoverSkyrimEnvironment } from './skyrimLocator';
import { DEFAULT_HOTKEY, DEFAULT_VOICE_HOTKEY, StateStore } from './stateStore';
import { createTrayIcon, createWindowIcon } from './trayIcon';
import { canWriteToDir, Updater } from './updater';
import { VoiceManager } from './voiceManager';

const COMPACT_WIDTH = 340;
const COMPACT_HEIGHT = 54;
const MIN_WIDTH = 460;
const MIN_HEIGHT = 646;
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 1200;

const IS_LOCAL_CLI =
  process.argv.includes('--local') ||
  process.argv.includes('--dev') ||
  process.env.SNEGMIR_LOCAL === '1';

const RUNTIME_FLAGS: RuntimeFlags = {
  allowLocalHost: IS_LOCAL_CLI,
  defaultHostEnv: IS_LOCAL_CLI ? 'local' : 'prod',
  singleSiteRequiem: true,
  appVersion: app.getVersion(),
  isPackaged: app.isPackaged,
};

const overlayPaths = resolveOverlayPaths();
app.setName('SnegmirOverlay');
app.setPath('userData', overlayPaths.dataDir);

let store: StateStore;
let logger: OverlayLogger = new OverlayLogger();
let updater: Updater | null = null;
let voiceManager: VoiceManager | null = null;
let lastGameStatus: DetectedGameStatus | null = null;
let lastSaveLogKey = '';
let hotkeyStatus: HotkeyStatus = {
  hotkey: DEFAULT_HOTKEY,
  registered: false,
  conflict: false,
  requested: DEFAULT_HOTKEY,
};
let voiceHotkeyState = { registered: false, conflict: false };
let currentRegisteredVoiceHotkey: string | null = null;
let overlayWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let isMaximizedOverlay = false;
let preMaximizeBounds: WindowBoundsPayload | null = null;
let currentRegisteredHotkey: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
}

app.on('second-instance', () => {
  showOverlayWindow();
});

function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.protocol === 'http:') {
      return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    }
    return true;
  } catch {
    return false;
  }
}

function clampBoundsToScreen(bounds: { x?: number; y?: number; width: number; height: number }): WindowBoundsPayload {
  const primaryWork = screen.getPrimaryDisplay().workArea;
  const rawW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(bounds.width || MIN_WIDTH)));
  const rawH = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(bounds.height || MIN_HEIGHT)));

  if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number' || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) {
    const width = Math.min(rawW, primaryWork.width);
    const height = Math.min(rawH, primaryWork.height);
    const fallbackX = Math.max(primaryWork.x, primaryWork.x + primaryWork.width - width - 24);
    const fallbackY = Math.max(primaryWork.y, Math.min(primaryWork.y + primaryWork.height - height, primaryWork.y + 48));
    return { x: fallbackX, y: fallbackY, width, height };
  }

  const targetDisplay = screen.getDisplayMatching({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: rawW,
    height: rawH,
  });
  const wa = targetDisplay?.workArea ?? primaryWork;
  const width = Math.min(rawW, wa.width);
  const height = Math.min(rawH, wa.height);
  // Окно целиком внутри рабочей области экрана (не обрезается краями и панелью задач)
  const clampedX = Math.max(wa.x, Math.min(wa.x + wa.width - width, Math.round(bounds.x)));
  const clampedY = Math.max(wa.y, Math.min(wa.y + wa.height - height, Math.round(bounds.y)));

  return { x: clampedX, y: clampedY, width, height };
}

function enforceReleaseSettings(): void {
  const current = store.getSettings();
  const patch: Partial<OverlaySettings> = {
    site: 'requiembase',
    locale: 'ru',
    autoSwitchByProcess: false,
    compactMode: false,
  };
  if (current.pack !== 'rfab' && current.pack !== 'rfab-respect' && current.pack !== 'rfad') {
    patch.pack = 'rfab';
  }
  if (!RUNTIME_FLAGS.allowLocalHost) {
    patch.hostEnv = 'prod';
  } else {
    patch.hostEnv = 'local';
  }
  store.updateSettings(patch);
}

const OVERLAY_RADIUS = 14;

/**
 * Builds a rounded-rectangle region for Electron `win.setShape()` so Windows DWM
 * physically clips the window corners and never flashes white classic-caption pixels
 * on initial show or focus loss (WM_NCACTIVATE).
 */
function buildRoundedRectShape(width: number, height: number, radius = OVERLAY_RADIUS): Electron.Rectangle[] {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const r = Math.min(Math.max(0, Math.round(radius)), Math.floor(w / 2), Math.floor(h / 2));
  if (r <= 0) {
    return [{ x: 0, y: 0, width: w, height: h }];
  }

  const rects: Electron.Rectangle[] = [];
  for (let y = 0; y < r; y++) {
    const dy = r - (y + 0.5);
    const inset = Math.max(0, Math.round(r - Math.sqrt(Math.max(0, r * r - dy * dy))));
    const rowW = w - inset * 2;
    if (rowW > 0) {
      rects.push({ x: inset, y, width: rowW, height: 1 });
    }
  }
  if (h > r * 2) {
    rects.push({ x: 0, y: r, width: w, height: h - r * 2 });
  }
  for (let i = 0; i < r; i++) {
    const dy = i + 0.5;
    const inset = Math.max(0, Math.round(r - Math.sqrt(Math.max(0, r * r - dy * dy))));
    const rowW = w - inset * 2;
    if (rowW > 0) {
      rects.push({ x: inset, y: h - r + i, width: rowW, height: 1 });
    }
  }
  return rects;
}

function applyWindowShape(win: BrowserWindow, width: number, height: number, radius = OVERLAY_RADIUS): void {
  if (win.isDestroyed()) return;
  try {
    win.setShape(buildRoundedRectShape(width, height, radius));
  } catch {
    // ignore if unsupported
  }
}

function setMaximizedState(next: boolean): void {
  isMaximizedOverlay = next;
  if (!next) {
    preMaximizeBounds = null;
  }
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('window:maximized-changed', next);
  }
}

function toggleMaximizeOverlay(): boolean {
  if (!overlayWin || overlayWin.isDestroyed()) return false;
  const current = store.getSettings();
  if (current.compactMode) {
    const restored = applyCompactBounds(false);
    overlayWin.webContents.send('overlay:settings-sync', restored);
  }

  if (!isMaximizedOverlay) {
    const cur = overlayWin.getBounds();
    if (cur.width >= MIN_WIDTH && cur.height >= MIN_HEIGHT) {
      preMaximizeBounds = { x: cur.x, y: cur.y, width: cur.width, height: cur.height };
      store.updateSettings({ windowBounds: preMaximizeBounds });
    } else {
      preMaximizeBounds = clampBoundsToScreen(store.getSettings().windowBounds);
    }
    const display = screen.getDisplayMatching(cur);
    const wa = display?.workArea ?? screen.getPrimaryDisplay().workArea;
    setMaximizedState(true);
    overlayWin.setBounds({ x: wa.x, y: wa.y, width: wa.width, height: wa.height });
    applyWindowShape(overlayWin, wa.width, wa.height, 0);
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    return true;
  }

  const target = clampBoundsToScreen(preMaximizeBounds ?? store.getSettings().windowBounds);
  setMaximizedState(false);
  overlayWin.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);
  overlayWin.setBounds(target);
  applyWindowShape(overlayWin, target.width, target.height, OVERLAY_RADIUS);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  return false;
}

function createOverlayWindow(): BrowserWindow {
  const settings = store.getSettings();
  const safeBounds = clampBoundsToScreen(settings.windowBounds);
  if (
    settings.windowBounds.x !== safeBounds.x ||
    settings.windowBounds.y !== safeBounds.y ||
    settings.windowBounds.width !== safeBounds.width ||
    settings.windowBounds.height !== safeBounds.height
  ) {
    store.updateSettings({ windowBounds: safeBounds });
  }

  const win = new BrowserWindow({
    x: safeBounds.x,
    y: safeBounds.y,
    width: safeBounds.width,
    height: safeBounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: '',
    icon: createWindowIcon(),
    frame: false,
    transparent: true,
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  // Ensure overlay stays above borderless fullscreen games on Windows
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Микрофон разрешаем только при явно включённом голосовом вводе; остальные разрешения отклоняем
  win.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' && store?.getSettings().voiceEnabled) {
      callback(true);
      return;
    }
    callback(false);
  });

  // Prevent navigation away from overlay UI; open external links safely in default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const prodHtmlFileUrl = pathToFileURL(path.join(__dirname, '../../dist/index.html')).href;
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    if (url === prodHtmlFileUrl || url.startsWith(`${prodHtmlFileUrl}#`)) return;
    event.preventDefault();
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
  });

  const saveNormalBounds = () => {
    if (!overlayWin || overlayWin.isDestroyed() || !overlayWin.isVisible() || overlayWin.isMinimized()) return;
    if (isMaximizedOverlay) return;
    const current = store.getSettings();
    if (current.compactMode) return;
    const b = overlayWin.getBounds();
    if (b.width >= MIN_WIDTH && b.height >= MIN_HEIGHT) {
      store.updateSettings({
        windowBounds: {
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
        },
      });
    }
  };

  win.on('moved', saveNormalBounds);

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideOverlayWindow();
    }
  });

  win.once('ready-to-show', () => {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setBounds(safeBounds);
    applyWindowShape(win, safeBounds.width, safeBounds.height);
    win.show();
    refreshTrayMenu();
  });

  win.on('blur', () => {
    if (!win.isDestroyed()) {
      const b = win.getBounds();
      applyWindowShape(win, b.width, b.height, isMaximizedOverlay ? 0 : OVERLAY_RADIUS);
    }
  });

  win.on('focus', () => {
    if (!win.isDestroyed()) {
      const b = win.getBounds();
      applyWindowShape(win, b.width, b.height, isMaximizedOverlay ? 0 : OVERLAY_RADIUS);
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  return win;
}

function showOverlayWindow(): void {
  if (!overlayWin || overlayWin.isDestroyed()) {
    overlayWin = createOverlayWindow();
    return;
  }

  const settings = store.getSettings();
  if (overlayWin.isMinimized()) {
    overlayWin.restore();
  }

  // Always restore normal size cleanly if it was hidden or accidentally shrunk
  let targetBounds: WindowBoundsPayload;
  if (settings.compactMode) {
    setMaximizedState(false);
    const restored = applyCompactBounds(false);
    targetBounds = clampBoundsToScreen(restored.windowBounds);
    overlayWin.webContents.send('overlay:settings-sync', restored);
  } else if (isMaximizedOverlay) {
    const cur = overlayWin.getBounds();
    const display = screen.getDisplayMatching(cur);
    const wa = display?.workArea ?? screen.getPrimaryDisplay().workArea;
    targetBounds = { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
    overlayWin.setBounds(targetBounds);
  } else {
    targetBounds = clampBoundsToScreen(settings.windowBounds);
    overlayWin.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);
    overlayWin.setBounds(targetBounds);
  }

  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  applyWindowShape(overlayWin, targetBounds.width, targetBounds.height, isMaximizedOverlay ? 0 : OVERLAY_RADIUS);
  overlayWin.show();
  overlayWin.focus();
  refreshTrayMenu();
}

function hideOverlayWindow(): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const current = store.getSettings();
  if (!current.compactMode && !isMaximizedOverlay && overlayWin.isVisible() && !overlayWin.isMinimized()) {
    const b = overlayWin.getBounds();
    if (b.width >= MIN_WIDTH && b.height >= MIN_HEIGHT) {
      store.updateSettings({
        windowBounds: { x: b.x, y: b.y, width: b.width, height: b.height },
      });
    }
  }
  overlayWin.hide();
  refreshTrayMenu();
}

function toggleOverlayWindow(): void {
  if (!overlayWin || overlayWin.isDestroyed()) {
    showOverlayWindow();
    return;
  }
  if (overlayWin.isVisible() && !overlayWin.isMinimized()) {
    hideOverlayWindow();
  } else {
    showOverlayWindow();
  }
}

function setHotkeyStatus(next: HotkeyStatus): void {
  hotkeyStatus = next;
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('hotkey:status', next);
  }
}

function registerOverlayHotkey(accelerator: string): { ok: boolean; hotkey: string; error?: string } {
  const cleaned = accelerator.trim() || DEFAULT_HOTKEY;
  const previous = currentRegisteredHotkey;

  if (previous) {
    try {
      globalShortcut.unregister(previous);
    } catch {
      // ignore
    }
  }

  try {
    const ok = globalShortcut.register(cleaned, () => {
      toggleOverlayWindow();
    });
    if (!ok) {
      logger.log('hotkey', `Хоткей ${cleaned} занят другой программой или неверно задан`);
      if (previous) {
        try {
          globalShortcut.register(previous, () => toggleOverlayWindow());
        } catch {
          // ignore
        }
      } else {
        setHotkeyStatus({ hotkey: cleaned, registered: false, conflict: true, requested: cleaned });
      }
      return {
        ok: false,
        hotkey: previous ?? DEFAULT_HOTKEY,
        error: 'Хоткей занят другой программой — выберите другой в настройках',
      };
    }

    currentRegisteredHotkey = cleaned;
    store.updateSettings({ hotkey: cleaned });
    setHotkeyStatus({ hotkey: cleaned, registered: true, conflict: false, requested: cleaned });
    refreshTrayMenu();
    return { ok: true, hotkey: cleaned };
  } catch (err) {
    logger.log('hotkey', err);
    if (previous) {
      try {
        globalShortcut.register(previous, () => toggleOverlayWindow());
      } catch {
        // ignore
      }
    }
    return {
      ok: false,
      hotkey: previous ?? DEFAULT_HOTKEY,
      error: err instanceof Error ? err.message : 'Некорректное сочетание клавиш',
    };
  }
}

function registerVoiceHotkey(accelerator: string, enabled: boolean): { ok: boolean; hotkey: string; error?: string } {
  const cleaned = accelerator.trim() || DEFAULT_VOICE_HOTKEY;
  if (currentRegisteredVoiceHotkey) {
    try {
      globalShortcut.unregister(currentRegisteredVoiceHotkey);
    } catch {
      // ignore
    }
    currentRegisteredVoiceHotkey = null;
  }

  if (!enabled) {
    voiceHotkeyState = { registered: false, conflict: false };
    voiceManager?.notifyStateChanged();
    return { ok: true, hotkey: cleaned };
  }

  try {
    const ok = globalShortcut.register(cleaned, () => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        if (!overlayWin.isVisible()) {
          showOverlayWindow();
        }
        overlayWin.webContents.send('voice:toggle-record');
      }
    });
    if (!ok) {
      logger.log('voice', `Хоткей голоса ${cleaned} занят другой программой`);
      voiceHotkeyState = { registered: false, conflict: true };
      voiceManager?.notifyStateChanged();
      return {
        ok: false,
        hotkey: cleaned,
        error: 'Хоткей голоса занят другой программой — выберите другой',
      };
    }
    currentRegisteredVoiceHotkey = cleaned;
    voiceHotkeyState = { registered: true, conflict: false };
    store.updateSettings({ voiceHotkey: cleaned });
    voiceManager?.notifyStateChanged();
    return { ok: true, hotkey: cleaned };
  } catch (err) {
    voiceHotkeyState = { registered: false, conflict: true };
    voiceManager?.notifyStateChanged();
    return {
      ok: false,
      hotkey: cleaned,
      error: err instanceof Error ? err.message : 'Некорректное сочетание клавиш',
    };
  }
}

function centerPrimaryBounds(width: number, height: number): WindowBoundsPayload {
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width || MIN_WIDTH)));
  const h = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(height || MIN_HEIGHT)));
  return {
    x: Math.round(wa.x + (wa.width - w) / 2),
    y: Math.round(wa.y + (wa.height - h) / 2),
    width: w,
    height: h,
  };
}

function resetWindowPosition(): void {
  const settings = store.getSettings();
  const target = centerPrimaryBounds(settings.windowBounds.width, settings.windowBounds.height);
  setMaximizedState(false);
  store.updateSettings({ compactMode: false, windowBounds: target });
  if (!overlayWin || overlayWin.isDestroyed()) {
    showOverlayWindow();
    return;
  }
  overlayWin.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);
  overlayWin.setBounds(target);
  applyWindowShape(overlayWin, target.width, target.height);
  overlayWin.webContents.send('overlay:settings-sync', store.getSettings());
  showOverlayWindow();
}

function applyLaunchAtLogin(enabled: boolean): void {
  if (!app.isPackaged) return; // в dev-режиме автозапуск не регистрируем
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
  } catch (err) {
    logger.log('autostart', err);
  }
}

function buildDiagnosticsText(): string {
  const settings = store.getSettings();
  const save = lastGameStatus?.skyrimSave ?? null;
  const saveStatus = save
    ? `найден: ${save.characterName || 'без имени'}, ур. ${save.levelOrRank || '?'} (${save.sourceFile})`
    : `не найден в ${settings.skyrimSavesDir || '(папка не задана)'}`;
  return formatDiagnostics({
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    osRelease: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    hotkey: hotkeyStatus.hotkey,
    hotkeyRegistered: hotkeyStatus.registered,
    hotkeyConflict: hotkeyStatus.conflict,
    gameProcess: lastGameStatus?.runningProcess ?? null,
    saveStatus,
    host: HOST_MAP[settings.hostEnv].requiembase,
    autoUpdate: settings.autoUpdate,
    recentErrors: logger.recent(30),
  });
}

function extractZipWithPowerShell(zipPath: string, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(destDir)} -Force`,
      ],
      { windowsHide: true, timeout: 5 * 60 * 1000 },
      (error) => (error ? reject(error) : resolve()),
    );
  });
}

function createUpdater(): Updater {
  return new Updater({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    getBaseUrl: () => HOST_MAP[store.getSettings().hostEnv].requiembase,
    getToken: () => store.getToken(store.getSettings().hostEnv, 'requiembase'),
    getAutoUpdate: () => store.getSettings().autoUpdate,
    installDir: path.dirname(process.execPath),
    exeName: path.basename(process.execPath),
    pid: process.pid,
    tempRoot: path.join(app.getPath('temp'), 'SnegmirOverlay-update'),
    canWriteDir: canWriteToDir,
    extractZip: extractZipWithPowerShell,
    launchHelper: (scriptPath, args) => {
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          scriptPath,
          '-ProcessId',
          String(args.pid),
          '-Source',
          args.source,
          '-Target',
          args.target,
          '-ExeName',
          args.exeName,
          '-TempRoot',
          args.tempRoot,
        ],
        { detached: true, stdio: 'ignore', windowsHide: true },
      );
      child.unref();
    },
    quit: () => {
      isQuitting = true;
      app.quit();
    },
    log: (source, message) => logger.log(source, message),
    onState: (state: UpdateState) => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.webContents.send('update:state', state);
      }
    },
  });
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const settings = store.getSettings();
  const isVisible = Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible());

  const toggleLabel = isVisible
    ? `Скрыть оверлей (${settings.hotkey})`
    : `Открыть оверлей (${settings.hotkey})`;

  const contextMenu = Menu.buildFromTemplate([
    {
      label: toggleLabel,
      click: () => toggleOverlayWindow(),
    },
    {
      label: 'Настройки',
      click: () => {
        showOverlayWindow();
        overlayWin?.webContents.send('overlay:open-settings');
      },
    },
    { type: 'separator' },
    {
      label: 'Сбросить позицию окна',
      click: () => resetWindowPosition(),
    },
    { type: 'separator' },
    {
      label: 'Выход из SnegmirOverlay',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip(`SnegmirOverlay — ${settings.hotkey}`);
  tray.setContextMenu(contextMenu);
}

function createSystemTray(): void {
  tray = new Tray(createTrayIcon());
  tray.on('click', () => {
    toggleOverlayWindow();
  });
  refreshTrayMenu();
}

async function collectGameAndSavesStatus(): Promise<DetectedGameStatus> {
  const settings = store.getSettings();
  const proc = await detectRunningGameProcess();
  let skyrimSave: DetectedGameStatus['skyrimSave'] = null;
  try {
    skyrimSave = readLatestSkyrimSave(settings.skyrimSavesDir);
  } catch (err) {
    logger.log('save', err);
  }
  const saveKey = skyrimSave ? `ok:${skyrimSave.sourceFile}` : `none:${settings.skyrimSavesDir}`;
  if (saveKey !== lastSaveLogKey) {
    lastSaveLogKey = saveKey;
    if (!skyrimSave) logger.log('save', `Сейвы Skyrim не найдены в «${settings.skyrimSavesDir || 'папка не задана'}»`);
  }

  const status: DetectedGameStatus = {
    runningProcess: proc.game === 'skyrim_se' ? proc.processName : null,
    detectedSite: proc.game === 'skyrim_se' ? 'requiembase' : null,
    detectedGame: proc.game === 'skyrim_se' ? 'skyrim_se' : null,
    skyrimSave,
    anomalySave: null,
  };
  lastGameStatus = status;
  return status;
}

function applyCompactBounds(compact: boolean): OverlaySettings {
  const current = store.getSettings();
  if (!overlayWin || overlayWin.isDestroyed()) {
    return store.updateSettings({ compactMode: compact });
  }

  const currentBounds = overlayWin.getBounds();
  if (compact) {
    const savedNormal = isMaximizedOverlay
      ? (preMaximizeBounds ?? current.windowBounds)
      : !current.compactMode && currentBounds.width >= MIN_WIDTH && currentBounds.height >= MIN_HEIGHT
        ? {
            x: currentBounds.x,
            y: currentBounds.y,
            width: currentBounds.width,
            height: currentBounds.height,
          }
        : current.windowBounds;
    setMaximizedState(false);

    const updated = store.updateSettings({
      compactMode: true,
      windowBounds: savedNormal,
    });

    overlayWin.setMinimumSize(COMPACT_WIDTH, COMPACT_HEIGHT);
    overlayWin.setBounds({
      x: currentBounds.x,
      y: currentBounds.y,
      width: COMPACT_WIDTH,
      height: COMPACT_HEIGHT,
    });
    applyWindowShape(overlayWin, COMPACT_WIDTH, COMPACT_HEIGHT);
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    return updated;
  }

  const restored = clampBoundsToScreen({
    x: currentBounds.x,
    y: currentBounds.y,
    width: current.windowBounds.width,
    height: current.windowBounds.height,
  });
  const updated = store.updateSettings({ compactMode: false, windowBounds: restored });

  overlayWin.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);
  overlayWin.setBounds(restored);
  applyWindowShape(overlayWin, restored.width, restored.height);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  return updated;
}

function registerIpcHandlers(): void {
  ipcMain.handle('runtime:flags', () => RUNTIME_FLAGS);

  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('settings:update', (_e, patch: Partial<OverlaySettings>) => {
    const safePatch: Partial<OverlaySettings> = { ...patch, site: 'requiembase', locale: 'ru' };
    if (!RUNTIME_FLAGS.allowLocalHost) {
      safePatch.hostEnv = 'prod';
    }
    if (safePatch.pack && safePatch.pack !== 'rfab' && safePatch.pack !== 'rfab-respect' && safePatch.pack !== 'rfad') {
      safePatch.pack = 'rfab';
    }
    const updated = store.updateSettings(safePatch);
    if (typeof safePatch.launchAtLogin === 'boolean') {
      applyLaunchAtLogin(safePatch.launchAtLogin);
    }
    refreshTrayMenu();
    return updated;
  });

  ipcMain.handle('update:get-state', () => updater?.getState());
  ipcMain.handle('update:check', () => updater?.check({ manual: true }));
  ipcMain.handle('update:install', () => updater?.install());
  ipcMain.handle('hotkey:get-status', () => hotkeyStatus);
  ipcMain.handle('diagnostics:copy', () => {
    const text = buildDiagnosticsText();
    clipboard.writeText(text);
    return { ok: true, length: text.length };
  });
  ipcMain.handle('log:event', (_e, source: unknown, message: unknown) => {
    logger.log(`ui:${String(source ?? 'app').slice(0, 24)}`, String(message ?? ''));
  });
  ipcMain.handle('window:reset-position', () => resetWindowPosition());

  ipcMain.handle('device:get-info', () => store.getDeviceInfo());

  ipcMain.handle('auth:get-token', (_e, hostEnv: HostEnv, site: SiteId) => {
    const resolvedEnv = RUNTIME_FLAGS.allowLocalHost ? hostEnv : 'prod';
    return store.getToken(resolvedEnv, site);
  });

  ipcMain.handle('auth:set-token', (_e, hostEnv: HostEnv, site: SiteId, token: string | null) => {
    const resolvedEnv = RUNTIME_FLAGS.allowLocalHost ? hostEnv : 'prod';
    return store.setToken(resolvedEnv, site, token);
  });

  ipcMain.handle('game:detect-and-saves', async () => {
    return collectGameAndSavesStatus();
  });

  ipcMain.handle('game:discover-skyrim', () => {
    let docsDir: string | undefined;
    try {
      docsDir = app.getPath('documents');
    } catch {
      docsDir = undefined;
    }
    return discoverSkyrimEnvironment(docsDir);
  });

  ipcMain.handle('voice:get-status', (): VoiceStatus | null => voiceManager?.getStatus() ?? null);

  ipcMain.handle('voice:install', async (): Promise<VoiceStatus | null> => {
    if (!voiceManager) return null;
    const status = await voiceManager.install();
    if (status.installed) {
      store.updateSettings({ voiceEnabled: true });
      registerVoiceHotkey(store.getSettings().voiceHotkey, true);
    }
    return voiceManager.getStatus();
  });

  ipcMain.handle('voice:set-enabled', async (_e, enabled: boolean): Promise<VoiceStatus | null> => {
    const next = Boolean(enabled);
    store.updateSettings({ voiceEnabled: next });
    registerVoiceHotkey(store.getSettings().voiceHotkey, next);
    if (next && voiceManager && !voiceManager.isInstalled()) {
      void voiceManager.install();
    } else {
      voiceManager?.notifyStateChanged();
    }
    return voiceManager?.getStatus() ?? null;
  });

  ipcMain.handle('voice:set-hotkey', (_e, accelerator: string) => {
    const cleaned = String(accelerator || DEFAULT_VOICE_HOTKEY).trim() || DEFAULT_VOICE_HOTKEY;
    store.updateSettings({ voiceHotkey: cleaned });
    return registerVoiceHotkey(cleaned, store.getSettings().voiceEnabled);
  });

  ipcMain.handle('voice:transcribe', async (_e, wavBuffer: ArrayBuffer) => {
    if (!voiceManager) {
      return { ok: false, error: 'Голосовой модуль не инициализирован.' };
    }
    return voiceManager.transcribeWav(Buffer.from(wavBuffer));
  });

  ipcMain.handle('dialog:pick-dir', async (_e, currentPath?: string) => {
    const res = await dialog.showOpenDialog({
      defaultPath: currentPath && currentPath.trim() ? currentPath : undefined,
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return res.filePaths[0];
  });

  ipcMain.handle('window:set-compact', (_e, compact: boolean) => {
    return applyCompactBounds(Boolean(compact));
  });

  ipcMain.handle('window:toggle-maximize', () => {
    return toggleMaximizeOverlay();
  });

  ipcMain.handle('window:set-hotkey', (_e, accelerator: string) => {
    return registerOverlayHotkey(String(accelerator || DEFAULT_HOTKEY));
  });

  ipcMain.handle('window:get-bounds', (): WindowBoundsPayload | null => {
    if (!overlayWin || overlayWin.isDestroyed()) return null;
    return overlayWin.getBounds();
  });

  ipcMain.handle('window:set-bounds', (_e, nextBounds: Partial<WindowBoundsPayload>) => {
    if (!overlayWin || overlayWin.isDestroyed() || isMaximizedOverlay) return;
    const currentSettings = store.getSettings();
    const cur = overlayWin.getBounds();
    const x = Math.round(nextBounds.x ?? cur.x);
    const y = Math.round(nextBounds.y ?? cur.y);
    if (currentSettings.compactMode) {
      overlayWin.setBounds({ x, y, width: COMPACT_WIDTH, height: COMPACT_HEIGHT });
      return;
    }
    const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(nextBounds.width ?? cur.width)));
    const height = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(nextBounds.height ?? cur.height)));
    overlayWin.setBounds({ x, y, width, height });
    if (width !== cur.width || height !== cur.height) {
      applyWindowShape(overlayWin, width, height);
    }
    store.updateSettings({ windowBounds: { x, y, width, height } });
  });

  ipcMain.handle('window:hide', () => {
    hideOverlayWindow();
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('shell:open-external', async (_e, url: string) => {
    if (!isAllowedExternalUrl(url)) {
      return false;
    }
    await shell.openExternal(url);
    return true;
  });
}

void app.whenReady().then(() => {
  migrateLegacyUserData(overlayPaths.dataDir, overlayPaths.legacyRoamingDir);
  store = new StateStore(overlayPaths.dataDir);
  logger = new OverlayLogger(overlayPaths.logsDir);
  enforceReleaseSettings();
  applyLaunchAtLogin(store.getSettings().launchAtLogin);

  // Версия оверлея — в каждый HTTP-запрос к сайту (минимальная версия / принудительное обновление на сервере)
  const overlayVersion = app.getVersion();
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://requiembase.ru/*', 'http://127.0.0.1:8351/*', 'http://localhost:8351/*'] },
    (details, callback) => {
      details.requestHeaders['X-Overlay-Version'] = overlayVersion;
      callback({ requestHeaders: details.requestHeaders });
    },
  );

  updater = createUpdater();
  voiceManager = new VoiceManager({
    modelsDir: overlayPaths.modelsDir,
    tempDir: path.join(app.getPath('temp'), 'SnegmirOverlay-voice'),
    getEnabled: () => store.getSettings().voiceEnabled,
    getHotkey: () => store.getSettings().voiceHotkey,
    getHotkeyState: () => voiceHotkeyState,
    extractZip: extractZipWithPowerShell,
    log: (source, message) => logger.log(source, message),
    onStatus: (status: VoiceStatus) => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        overlayWin.webContents.send('voice:status', status);
      }
    },
  });
  registerIpcHandlers();
  overlayWin = createOverlayWindow();
  createSystemTray();

  const initialSettings = store.getSettings();
  const hkRes = registerOverlayHotkey(initialSettings.hotkey);
  if (!hkRes.ok && initialSettings.hotkey !== DEFAULT_HOTKEY) {
    const fallback = registerOverlayHotkey(DEFAULT_HOTKEY);
    if (fallback.ok) {
      // выбранное сочетание занято, работаем на запасном — показываем предупреждение
      setHotkeyStatus({ hotkey: DEFAULT_HOTKEY, registered: true, conflict: true, requested: initialSettings.hotkey });
    }
  }
  if (initialSettings.voiceEnabled) {
    registerVoiceHotkey(initialSettings.voiceHotkey, true);
  }

  // Фоновая проверка обновлений через ~2 с после старта (prod; в --local — только с SNEGMIR_UPDATE_CHECK=1)
  if (!IS_LOCAL_CLI || process.env.SNEGMIR_UPDATE_CHECK === '1') {
    setTimeout(() => {
      void updater?.check().catch((err) => logger.log('updater', err));
    }, 2000);
  }

  // Periodic background read-only scan of running game process & latest save header (every 12s)
  pollTimer = setInterval(async () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    try {
      const status = await collectGameAndSavesStatus();
      overlayWin.webContents.send('game:status-update', status);
    } catch {
      // ignore background poll error
    }
  }, 12000);
});

app.on('will-quit', () => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  store?.flush();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
