export type VoiceDownloadPhase =
  | 'idle'
  | 'downloading_engine'
  | 'downloading_model'
  | 'verifying'
  | 'ready'
  | 'error';

export interface VoiceStatus {
  enabled: boolean;
  installed: boolean;
  downloading: boolean;
  phase: VoiceDownloadPhase;
  /** 0..1 */
  progress: number;
  error: string | null;
  modelName: string;
  modelSizeMb: number;
  hotkey: string;
  hotkeyRegistered: boolean;
  hotkeyConflict: boolean;
}

export interface VoiceTranscribeResult {
  ok: boolean;
  text?: string;
  error?: string;
  durationMs?: number;
}

export interface SkyrimDiscoveryResult {
  skyrimInstallDir: string | null;
  savesDir: string | null;
  saveCandidates: Array<{ path: string; hasEss: boolean; label: string }>;
  suggestedPack: 'rfab' | 'rfab-respect' | 'rfad' | null;
}
