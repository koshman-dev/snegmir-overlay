import type {
  DetectedGameStatus,
  DeviceInfoPayload,
  ElectronBridgeApi,
  HostEnv,
  OverlaySettings,
  RuntimeFlags,
  SiteId,
} from '../../shared/types';
import type { HotkeyStatus, UpdateState } from '../../shared/updateTypes';
import type { SkyrimDiscoveryResult, VoiceStatus, VoiceTranscribeResult } from '../../shared/voiceTypes';

declare global {
  interface Window {
    koshBridge?: ElectronBridgeApi;
  }
}

const fallbackSettings: OverlaySettings = {
  locale: 'ru',
  hostEnv: 'prod',
  site: 'requiembase',
  pack: 'rfab',
  autoSwitchByProcess: false,
  hotkey: 'Alt+R',
  opacity: 0.98,
  compactMode: false,
  skyrimSavesDir: '',
  skyrimInstallDir: '',
  anomalyDir: '',
  autoFillFromSave: true,
  autoSpeak: false,
  voiceURI: '',
  speechRate: 1.0,
  autoUpdate: true,
  launchAtLogin: false,
  onboardingCompleted: false,
  voiceEnabled: false,
  voiceHotkey: 'Alt+V',
  voiceAutoSend: false,
  windowBounds: { width: 460, height: 646 },
};

const fallbackFlags: RuntimeFlags = {
  allowLocalHost: false,
  defaultHostEnv: 'prod',
  singleSiteRequiem: true,
  appVersion: 'dev',
  isPackaged: false,
};

const fallbackUpdateState: UpdateState = {
  phase: 'idle',
  currentVersion: 'dev',
  latestVersion: null,
  force: false,
  notes: '',
  progress: 0,
  pageUrl: null,
  manualReason: null,
  message: null,
  announcement: null,
  checkedAt: null,
};

const fallbackHotkeyStatus: HotkeyStatus = {
  hotkey: 'Alt+R',
  registered: true,
  conflict: false,
  requested: 'Alt+R',
};

const fallbackBridge: ElectronBridgeApi = {
  getRuntimeFlags: async () => fallbackFlags,
  getUpdateState: async () => fallbackUpdateState,
  checkForUpdates: async () => fallbackUpdateState,
  installUpdate: async () => fallbackUpdateState,
  onUpdateState: () => () => {},
  getHotkeyStatus: async () => fallbackHotkeyStatus,
  onHotkeyStatus: () => () => {},
  copyDiagnostics: async () => ({ ok: false, length: 0 }),
  logEvent: async () => {},
  getSettings: async () => fallbackSettings,
  updateSettings: async (patch) => Object.assign(fallbackSettings, patch),
  getDeviceInfo: async (): Promise<DeviceInfoPayload> => ({
    deviceHash: 'browser-dev-device-hash-000000000000',
    deviceName: 'SnegmirOverlay (Dev)',
  }),
  getToken: async (hostEnv: HostEnv, site: SiteId) => sessionStorage.getItem(`kcm_tok_${hostEnv}_${site}`),
  setToken: async (hostEnv: HostEnv, site: SiteId, token: string | null) => {
    const k = `kcm_tok_${hostEnv}_${site}`;
    if (token) sessionStorage.setItem(k, token);
    else sessionStorage.removeItem(k);
    return true;
  },
  detectGameAndSaves: async (): Promise<DetectedGameStatus> => ({
    runningProcess: null,
    detectedSite: null,
    detectedGame: null,
    skyrimSave: null,
    anomalySave: null,
  }),
  discoverSkyrim: async (): Promise<SkyrimDiscoveryResult> => ({
    skyrimInstallDir: null,
    savesDir: null,
    saveCandidates: [],
    suggestedPack: null,
  }),
  getVoiceStatus: async (): Promise<VoiceStatus> => ({
    enabled: false,
    installed: false,
    downloading: false,
    phase: 'idle',
    progress: 0,
    error: null,
    modelName: 'ggml-base.bin',
    modelSizeMb: 141,
    hotkey: 'Alt+V',
    hotkeyRegistered: false,
    hotkeyConflict: false,
  }),
  onVoiceStatus: () => () => {},
  onVoiceToggleRecord: () => () => {},
  installVoiceModel: async (): Promise<VoiceStatus> => ({
    enabled: false,
    installed: false,
    downloading: false,
    phase: 'error',
    progress: 0,
    error: 'Доступно только в desktop-версии.',
    modelName: 'ggml-base.bin',
    modelSizeMb: 141,
    hotkey: 'Alt+V',
    hotkeyRegistered: false,
    hotkeyConflict: false,
  }),
  setVoiceEnabled: async (enabled: boolean): Promise<VoiceStatus> => ({
    enabled,
    installed: false,
    downloading: false,
    phase: 'idle',
    progress: 0,
    error: null,
    modelName: 'ggml-base.bin',
    modelSizeMb: 141,
    hotkey: 'Alt+V',
    hotkeyRegistered: false,
    hotkeyConflict: false,
  }),
  setVoiceHotkey: async (hotkey) => ({ ok: true, hotkey }),
  transcribeVoice: async (): Promise<VoiceTranscribeResult> => ({
    ok: false,
    error: 'Доступно только в desktop-версии.',
  }),
  pickDirectory: async () => null,
  setCompactMode: async (compact) => Object.assign(fallbackSettings, { compactMode: compact }),
  toggleMaximize: async () => false,
  onMaximizedChange: () => () => {},
  setHotkey: async (hotkey) => ({ ok: true, hotkey }),
  getWindowBounds: async () => ({ x: 100, y: 100, width: 460, height: 680 }),
  setWindowBounds: async () => {},
  hideOverlay: async () => {},
  quitApp: async () => {},
  openExternal: async (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  },
  onOpenSettings: () => () => {},
  onSettingsSync: () => () => {},
  onGameStatusUpdate: () => () => {},
};

export function getBridge(): ElectronBridgeApi {
  return window.koshBridge ?? fallbackBridge;
}
