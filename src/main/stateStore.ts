import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import type { DeviceInfoPayload, HostEnv, OverlaySettings, SiteId } from '../shared/types';

interface StoredState {
  deviceSeed: string;
  settings: OverlaySettings;
  encryptedTokens: Record<string, string>;
}

function getDefaultSkyrimSavesDir(): string {
  try {
    const docs = app.getPath('documents');
    return path.join(docs, 'My Games', 'Skyrim Special Edition', 'Saves');
  } catch {
    return path.join(os.homedir(), 'Documents', 'My Games', 'Skyrim Special Edition', 'Saves');
  }
}

export const DEFAULT_HOTKEY = 'Alt+R';
export const DEFAULT_VOICE_HOTKEY = 'Alt+V';
export const STATE_FILE_NAME = 'snegmir-overlay-state.json';
export const LEGACY_STATE_FILE_NAME = 'kosh-chat-mod-state.json';

/** Старый дефолт Alt+Space конфликтует со Skyrim и Windows → Alt+R. */
export function migrateHotkey(hotkey: string | undefined | null): string {
  const value = (hotkey ?? '').trim();
  if (!value || value === 'Alt+Space') return DEFAULT_HOTKEY;
  return value;
}
export const DEFAULT_OPACITY = 0.98;

export function createDefaultSettings(): OverlaySettings {
  return {
    locale: 'ru',
    hostEnv: 'prod',
    site: 'requiembase',
    pack: 'rfab',
    autoSwitchByProcess: false,
    hotkey: DEFAULT_HOTKEY,
    opacity: DEFAULT_OPACITY,
    compactMode: false,
    skyrimSavesDir: getDefaultSkyrimSavesDir(),
    skyrimInstallDir: '',
    anomalyDir: '',
    autoFillFromSave: true,
    autoSpeak: false,
    voiceURI: '',
    speechRate: 1.0,
    autoUpdate: false,
    hotkeyMigrated: true,
    launchAtLogin: false,
    onboardingCompleted: false,
    voiceEnabled: false,
    voiceHotkey: DEFAULT_VOICE_HOTKEY,
    voiceAutoSend: false,
    windowBounds: {
      width: 460,
      height: 646,
    },
  };
}

export class StateStore {
  private readonly filePath: string;
  private readonly legacyPath: string;
  private state: StoredState;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(customDir?: string) {
    const dir = customDir ?? app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, STATE_FILE_NAME);
    this.legacyPath = path.join(dir, LEGACY_STATE_FILE_NAME);
    this.state = this.load();
  }

  private load(): StoredState {
    const defaults = createDefaultSettings();
    let sourcePath = this.filePath;
    let migratedFromLegacy = false;
    if (!fs.existsSync(sourcePath) && fs.existsSync(this.legacyPath)) {
      // прозрачный подхват старого файла настроек (оригинал не удаляем — откат безопасен)
      sourcePath = this.legacyPath;
      migratedFromLegacy = true;
    }
    if (!fs.existsSync(sourcePath)) {
      const initial: StoredState = {
        deviceSeed: crypto.randomUUID(),
        settings: defaults,
        encryptedTokens: {},
      };
      this.persistNow(initial);
      return initial;
    }

    try {
      const raw = JSON.parse(fs.readFileSync(sourcePath, 'utf8')) as Partial<StoredState>;
      const mergedSettings: OverlaySettings = {
        ...defaults,
        ...(raw.settings ?? {}),
        windowBounds: {
          ...defaults.windowBounds,
          ...(raw.settings?.windowBounds ?? {}),
        },
      };
      mergedSettings.opacity = Math.max(0.5, Math.min(1, Number(mergedSettings.opacity) || DEFAULT_OPACITY));
      // Always start expanded rather than stuck in compact bar mode
      mergedSettings.compactMode = false;
      if (raw.settings?.hotkeyMigrated !== true) {
        // разовая миграция старого дефолта; после неё выбор пользователя (в том числе Alt+R) не трогаем
        mergedSettings.hotkey = migrateHotkey(mergedSettings.hotkey);
      } else if (!mergedSettings.hotkey) {
        mergedSettings.hotkey = DEFAULT_HOTKEY;
      }
      mergedSettings.hotkeyMigrated = true;
      delete (mergedSettings as unknown as Record<string, unknown>).pushToTalkKey;
      mergedSettings.autoUpdate = false;
      mergedSettings.launchAtLogin = mergedSettings.launchAtLogin === true;
      mergedSettings.voiceEnabled = mergedSettings.voiceEnabled === true;
      mergedSettings.voiceAutoSend = mergedSettings.voiceAutoSend === true;
      mergedSettings.voiceHotkey = (mergedSettings.voiceHotkey || '').trim() || DEFAULT_VOICE_HOTKEY;
      mergedSettings.skyrimInstallDir = typeof mergedSettings.skyrimInstallDir === 'string' ? mergedSettings.skyrimInstallDir : '';
      // Если пользователь уже входил ранее, не навязываем мастер повторно
      if (typeof raw.settings?.onboardingCompleted === 'boolean') {
        mergedSettings.onboardingCompleted = raw.settings.onboardingCompleted;
      } else {
        const hasAnyToken = Boolean(raw.encryptedTokens && Object.keys(raw.encryptedTokens).length > 0);
        mergedSettings.onboardingCompleted = hasAnyToken;
      }
      const loaded: StoredState = {
        deviceSeed: typeof raw.deviceSeed === 'string' && raw.deviceSeed.length >= 16 ? raw.deviceSeed : crypto.randomUUID(),
        settings: mergedSettings,
        encryptedTokens: raw.encryptedTokens && typeof raw.encryptedTokens === 'object' ? raw.encryptedTokens : {},
      };
      if (migratedFromLegacy) {
        this.persistNow(loaded);
      }
      return loaded;
    } catch {
      return {
        deviceSeed: crypto.randomUUID(),
        settings: defaults,
        encryptedTokens: {},
      };
    }
  }

  private persistNow(nextState: StoredState = this.state): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const serialized = JSON.stringify(nextState, null, 2);
    const tmpPath = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Fallback on Windows when Defender temporarily holds a lock during renameSync
      try {
        fs.writeFileSync(this.filePath, serialized, { encoding: 'utf8', mode: 0o600 });
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath);
        }
      } catch {
        // ignore transient I/O contention
      }
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow(this.state);
    }, 240);
  }

  public flush(): void {
    if (this.persistTimer) {
      this.persistNow(this.state);
    }
  }

  public getSettings(): OverlaySettings {
    return { ...this.state.settings, windowBounds: { ...this.state.settings.windowBounds } };
  }

  public updateSettings(patch: Partial<OverlaySettings>): OverlaySettings {
    const next: OverlaySettings = {
      ...this.state.settings,
      ...patch,
      windowBounds: {
        ...this.state.settings.windowBounds,
        ...(patch.windowBounds ?? {}),
      },
    };
    next.opacity = Math.max(0.5, Math.min(1, Number(next.opacity) || DEFAULT_OPACITY));
    this.state.settings = next;
    this.schedulePersist();
    return this.getSettings();
  }

  public getDeviceInfo(): DeviceInfoPayload {
    const hostname = os.hostname() || 'Windows-PC';
    const hash = crypto
      .createHash('sha256')
      .update(`kosh-chat-mod|${hostname}|${os.platform()}|${os.arch()}|${this.state.deviceSeed}`)
      .digest('hex');

    return {
      deviceHash: hash,
      deviceName: `SnegmirOverlay (${hostname})`.slice(0, 64),
    };
  }

  private tokenKey(hostEnv: HostEnv, site: SiteId): string {
    return `${hostEnv}:${site}`;
  }

  public getToken(hostEnv: HostEnv, site: SiteId): string | null {
    const key = this.tokenKey(hostEnv, site);
    const stored = this.state.encryptedTokens[key];
    if (!stored) return null;

    if (stored.startsWith('dpapi:')) {
      if (!safeStorage.isEncryptionAvailable()) {
        return null;
      }
      try {
        const buf = Buffer.from(stored.slice('dpapi:'.length), 'base64');
        return safeStorage.decryptString(buf);
      } catch {
        return null;
      }
    }

    return null;
  }

  public setToken(hostEnv: HostEnv, site: SiteId, token: string | null): boolean {
    const key = this.tokenKey(hostEnv, site);
    if (!token) {
      delete this.state.encryptedTokens[key];
      this.persistNow();
      return true;
    }

    if (!safeStorage.isEncryptionAvailable()) {
      return false;
    }

    const encrypted = safeStorage.encryptString(token);
    this.state.encryptedTokens[key] = `dpapi:${encrypted.toString('base64')}`;
    this.persistNow();
    return true;
  }
}
