import { contextBridge, ipcRenderer } from 'electron';
import type {
  DetectedGameStatus,
  ElectronBridgeApi,
  HostEnv,
  OverlaySettings,
  SiteId,
  WindowBoundsPayload,
} from '../shared/types';
import type { HotkeyStatus, UpdateState } from '../shared/updateTypes';
import type { VoiceStatus } from '../shared/voiceTypes';

const api: ElectronBridgeApi = {
  getRuntimeFlags: () => ipcRenderer.invoke('runtime:flags'),
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (callback: (state: UpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: UpdateState) => callback(state);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
  getHotkeyStatus: () => ipcRenderer.invoke('hotkey:get-status'),
  onHotkeyStatus: (callback: (status: HotkeyStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: HotkeyStatus) => callback(status);
    ipcRenderer.on('hotkey:status', listener);
    return () => ipcRenderer.removeListener('hotkey:status', listener);
  },
  copyDiagnostics: () => ipcRenderer.invoke('diagnostics:copy'),
  logEvent: (source: string, message: string) => ipcRenderer.invoke('log:event', source, message),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<OverlaySettings>) => ipcRenderer.invoke('settings:update', patch),
  getDeviceInfo: () => ipcRenderer.invoke('device:get-info'),
  getToken: (hostEnv: HostEnv, site: SiteId) => ipcRenderer.invoke('auth:get-token', hostEnv, site),
  setToken: (hostEnv: HostEnv, site: SiteId, token: string | null) =>
    ipcRenderer.invoke('auth:set-token', hostEnv, site, token),
  detectGameAndSaves: () => ipcRenderer.invoke('game:detect-and-saves'),
  discoverSkyrim: () => ipcRenderer.invoke('game:discover-skyrim'),
  getVoiceStatus: () => ipcRenderer.invoke('voice:get-status'),
  onVoiceStatus: (callback: (status: VoiceStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: VoiceStatus) => callback(status);
    ipcRenderer.on('voice:status', listener);
    return () => ipcRenderer.removeListener('voice:status', listener);
  },
  onVoiceToggleRecord: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('voice:toggle-record', listener);
    return () => ipcRenderer.removeListener('voice:toggle-record', listener);
  },
  installVoiceModel: () => ipcRenderer.invoke('voice:install'),
  setVoiceEnabled: (enabled: boolean) => ipcRenderer.invoke('voice:set-enabled', enabled),
  setVoiceHotkey: (accelerator: string) => ipcRenderer.invoke('voice:set-hotkey', accelerator),
  transcribeVoice: (wavBuffer: ArrayBuffer) => ipcRenderer.invoke('voice:transcribe', wavBuffer),
  pickDirectory: (currentPath?: string) => ipcRenderer.invoke('dialog:pick-dir', currentPath),
  setCompactMode: (compact: boolean) => ipcRenderer.invoke('window:set-compact', compact),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  onMaximizedChange: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(Boolean(maximized));
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },
  setHotkey: (accelerator: string) => ipcRenderer.invoke('window:set-hotkey', accelerator),
  getWindowBounds: () => ipcRenderer.invoke('window:get-bounds'),
  setWindowBounds: (bounds: Partial<WindowBoundsPayload>) => ipcRenderer.invoke('window:set-bounds', bounds),
  hideOverlay: () => ipcRenderer.invoke('window:hide'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  onOpenSettings: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('overlay:open-settings', listener);
    return () => ipcRenderer.removeListener('overlay:open-settings', listener);
  },
  onSettingsSync: (callback: (settings: OverlaySettings) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, next: OverlaySettings) => callback(next);
    ipcRenderer.on('overlay:settings-sync', listener);
    return () => ipcRenderer.removeListener('overlay:settings-sync', listener);
  },
  onGameStatusUpdate: (callback: (status: DetectedGameStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: DetectedGameStatus) => callback(status);
    ipcRenderer.on('game:status-update', listener);
    return () => ipcRenderer.removeListener('game:status-update', listener);
  },
};

contextBridge.exposeInMainWorld('koshBridge', api);
