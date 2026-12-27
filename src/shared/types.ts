import type { HotkeyStatus, UpdateState } from './updateTypes';
import type { SkyrimDiscoveryResult, VoiceStatus, VoiceTranscribeResult } from './voiceTypes';
export type SiteId = 'requiembase' | 'anomalybase';
export type HostEnv = 'prod' | 'local';
export type LocaleCode = 'ru' | 'en';
export type PackSlug = 'rfab' | 'rfab-respect' | 'rfad' | 'gamma' | 'anomaly';
export type GameFamily = 'skyrim_se' | 'stalker_anomaly';
export type ReasoningCode = 'none' | 'low' | 'high' | 'max';

export interface HostConfig {
  requiembase: string;
  anomalybase: string;
}

export const HOST_MAP: Record<HostEnv, HostConfig> = {
  prod: {
    requiembase: 'https://requiembase.ru',
    anomalybase: 'https://anomalybase.ru',
  },
  local: {
    requiembase: 'http://127.0.0.1:8351',
    anomalybase: 'http://127.0.0.1:8350',
  },
};

export const PACK_TO_SITE: Record<PackSlug, SiteId> = {
  rfab: 'requiembase',
  'rfab-respect': 'requiembase',
  rfad: 'requiembase',
  gamma: 'anomalybase',
  anomaly: 'anomalybase',
};

export const PACK_TO_GAME: Record<PackSlug, GameFamily> = {
  rfab: 'skyrim_se',
  'rfab-respect': 'skyrim_se',
  rfad: 'skyrim_se',
  gamma: 'stalker_anomaly',
  anomaly: 'stalker_anomaly',
};

export interface ModFeatures {
  web_chat: boolean;
  reasoning_low: boolean;
  reasoning_high: boolean;
  game_mod: boolean;
  game_context: boolean;
  game_voice: boolean;
  game_memory: boolean;
  character_profiles: number;
}

export const EMPTY_FEATURES: ModFeatures = {
  web_chat: false,
  reasoning_low: false,
  reasoning_high: false,
  game_mod: false,
  game_context: false,
  game_voice: false,
  game_memory: false,
  character_profiles: 0,
};

export interface ReasoningOption {
  code: ReasoningCode;
  label: string;
  allowed: boolean;
  thinking?: boolean;
  effort?: string | null;
}

export interface ModPackInfo {
  slug: string;
  short: string;
  ready: boolean;
}

export interface ModPlanInfo {
  code: string;
  name: string;
  until: string | null;
}

export interface ModBalanceInfo {
  charges: number;
  total: number;
  percent: number;
  debit?: number;
}

export interface ModUserInfo {
  id: number;
  nick: string;
}

export interface ModDeviceInfo {
  id: number;
  name: string;
  limit?: number;
}

export interface ModMeResponse {
  ok: boolean;
  site: SiteId;
  user: ModUserInfo;
  device: ModDeviceInfo;
  plan: ModPlanInfo | null;
  balance: ModBalanceInfo;
  announcement?: string | null;
  features: ModFeatures;
  reasoning_options: ReasoningOption[];
  packs: ModPackInfo[];
}

export interface ModAuthDeviceResponse {
  ok: boolean;
  token: {
    type: 'Bearer';
    value: string;
    expires_in_days: number;
  };
  user: ModUserInfo;
  device: ModDeviceInfo;
  site: SiteId;
  access?: {
    active: boolean;
    plan_code: string | null;
    plan_name: string | null;
    ends_at: string | null;
    charges: number;
  };
}

export interface ModEntitlementResponse {
  ok: boolean;
  site: SiteId;
  user: ModUserInfo;
  device: ModDeviceInfo;
  access: {
    active: boolean;
    plan_code: string | null;
    plan_name: string | null;
    ends_at: string | null;
    charges: number;
  };
  ticket: {
    ticket: string;
    expires_at: number;
    ttl: number;
  } | null;
}

export interface GameContextPayload {
  game: GameFamily;
  pack: PackSlug;
  character_name?: string;
  race_or_faction?: string;
  level_or_rank?: string;
  location?: string;
  save_time?: string;
  notes?: string;
}

export interface ParsedSaveSnapshot {
  game: GameFamily;
  sourceFile: string;
  characterName: string;
  raceOrFaction: string;
  levelOrRank: string;
  location: string;
  saveTime: string;
  modifiedAtMs: number;
}

export interface DetectedGameStatus {
  runningProcess: string | null;
  detectedSite: SiteId | null;
  detectedGame: GameFamily | null;
  skyrimSave: ParsedSaveSnapshot | null;
  anomalySave: ParsedSaveSnapshot | null;
}

export interface ChatEntityStatBadge {
  value: string;
  label: string;
  tint?: string;
}

export interface ChatEntityRef {
  slug: string;
  name: string;
  entity_type?: string;
  type_label?: string;
  url: string;
  snippet?: string;
  stat_badges?: ChatEntityStatBadge[];
  attributes?: Record<string, unknown>;
}

export interface ChatSourceRef {
  title?: string;
  name?: string;
  url: string;
}

export interface ChatAnswerPayload {
  session_id?: string;
  answer_markdown: string;
  answer_html?: string;
  entities?: Record<string, ChatEntityRef> | ChatEntityRef[];
  sources?: ChatSourceRef[];
  follow_ups?: string[];
  balance?: ModBalanceInfo;
  meta?: {
    pack?: string;
    locale?: string;
    model?: string;
    reasoning?: string;
    cached?: boolean;
    degraded?: boolean;
    memory_saved?: boolean;
    sync_failed?: boolean;
    latency_ms?: number;
  };
}

export interface ModThreadSummary {
  id: string;
  pack: string;
  locale: string;
  title: string;
  profile_slot: number | null;
  updated_at: string;
  message_count: number;
}

export interface ModThreadTurn {
  role: 'user' | 'assistant';
  content: string;
  locale?: string;
  data?: ChatAnswerPayload | null;
  created_at: string;
}

export interface ModThreadDetail {
  id: string;
  title: string;
  pack: string;
  locale: string;
  profile_slot: number | null;
  messages: ModThreadTurn[];
}

export interface ModCharacterProfile {
  slot: 1 | 2 | 3;
  name: string;
  archetype: string;
  level: string;
  gear: string;
  notes: string;
  is_active: number | boolean;
  updated_at?: string;
}

export interface ModMemoryItem {
  id: number;
  content: string;
  profile_slot: number | null;
  source: 'user' | 'auto' | string;
  updated_at: string;
}

export interface OverlaySettings {
  locale: LocaleCode;
  hostEnv: HostEnv;
  site: SiteId;
  pack: PackSlug;
  autoSwitchByProcess: boolean;
  hotkey: string;
  opacity: number;
  compactMode: boolean;
  skyrimSavesDir: string;
  skyrimInstallDir: string;
  anomalyDir: string;
  autoFillFromSave: boolean;
  autoSpeak: boolean;
  voiceURI: string;
  speechRate: number;
  autoUpdate: boolean;
  launchAtLogin: boolean;
  onboardingCompleted: boolean;
  voiceEnabled: boolean;
  voiceHotkey: string;
  voiceAutoSend: boolean;
  hotkeyMigrated?: boolean;
  windowBounds: {
    x?: number;
    y?: number;
    width: number;
    height: number;
  };
}

export interface DeviceInfoPayload {
  deviceHash: string;
  deviceName: string;
}

export interface RuntimeFlags {
  allowLocalHost: boolean;
  defaultHostEnv: HostEnv;
  singleSiteRequiem: boolean;
  appVersion: string;
  isPackaged: boolean;
}

export interface WindowBoundsPayload {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElectronBridgeApi {
  getRuntimeFlags(): Promise<RuntimeFlags>;
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  installUpdate(): Promise<UpdateState>;
  onUpdateState(callback: (state: UpdateState) => void): () => void;
  getHotkeyStatus(): Promise<HotkeyStatus>;
  onHotkeyStatus(callback: (status: HotkeyStatus) => void): () => void;
  copyDiagnostics(): Promise<{ ok: boolean; length: number }>;
  logEvent(source: string, message: string): Promise<void>;
  getSettings(): Promise<OverlaySettings>;
  updateSettings(patch: Partial<OverlaySettings>): Promise<OverlaySettings>;
  getDeviceInfo(): Promise<DeviceInfoPayload>;
  getToken(hostEnv: HostEnv, site: SiteId): Promise<string | null>;
  setToken(hostEnv: HostEnv, site: SiteId, token: string | null): Promise<boolean>;
  detectGameAndSaves(): Promise<DetectedGameStatus>;
  discoverSkyrim(): Promise<SkyrimDiscoveryResult>;
  getVoiceStatus(): Promise<VoiceStatus>;
  onVoiceStatus(callback: (status: VoiceStatus) => void): () => void;
  onVoiceToggleRecord(callback: () => void): () => void;
  installVoiceModel(): Promise<VoiceStatus>;
  setVoiceEnabled(enabled: boolean): Promise<VoiceStatus>;
  setVoiceHotkey(accelerator: string): Promise<{ ok: boolean; hotkey: string; error?: string }>;
  transcribeVoice(wavBuffer: ArrayBuffer): Promise<VoiceTranscribeResult>;
  pickDirectory(currentPath?: string): Promise<string | null>;
  setCompactMode(compact: boolean): Promise<OverlaySettings>;
  toggleMaximize(): Promise<boolean>;
  onMaximizedChange(callback: (maximized: boolean) => void): () => void;
  setHotkey(accelerator: string): Promise<{ ok: boolean; hotkey: string; error?: string }>;
  getWindowBounds(): Promise<WindowBoundsPayload | null>;
  setWindowBounds(bounds: Partial<WindowBoundsPayload>): Promise<void>;
  hideOverlay(): Promise<void>;
  quitApp(): Promise<void>;
  openExternal(url: string): Promise<boolean>;
  onOpenSettings(callback: () => void): () => void;
  onSettingsSync(callback: (settings: OverlaySettings) => void): () => void;
  onGameStatusUpdate(callback: (status: DetectedGameStatus) => void): () => void;
}
