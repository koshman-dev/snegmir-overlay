import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir() },
  safeStorage: { isEncryptionAvailable: () => false },
}));

import {
  DEFAULT_HOTKEY,
  LEGACY_STATE_FILE_NAME,
  STATE_FILE_NAME,
  StateStore,
  migrateHotkey,
} from '../src/main/stateStore';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snegmir-state-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('migrateHotkey', () => {
  it('Alt+Space и пустое → Alt+R, пользовательские сохраняются', () => {
    expect(DEFAULT_HOTKEY).toBe('Alt+R');
    expect(migrateHotkey('Alt+Space')).toBe('Alt+R');
    expect(migrateHotkey('')).toBe('Alt+R');
    expect(migrateHotkey(undefined)).toBe('Alt+R');
    expect(migrateHotkey('Alt+R')).toBe('Alt+R');
    expect(migrateHotkey('Alt+O')).toBe('Alt+O');
    expect(migrateHotkey('F8')).toBe('F8');
  });
});

describe('StateStore', () => {
  it('выбранный пользователем хоткей не сбрасывается при следующем запуске', () => {
    const first = new StateStore(dir);
    first.updateSettings({ hotkey: 'Alt+O' });
    first.flush();
    const second = new StateStore(dir);
    expect(second.getSettings().hotkey).toBe('Alt+O');
  });

  it('новая установка: Alt+R, автоустановка выкл, автозапуск выкл, новый файл', () => {
    const store = new StateStore(dir);
    const s = store.getSettings();
    expect(s.hotkey).toBe('Alt+R');
    expect(s.autoUpdate).toBe(false);
    expect(s.launchAtLogin).toBe(false);
    expect(s.windowBounds).toEqual({ width: 460, height: 646 });
    expect(fs.existsSync(path.join(dir, STATE_FILE_NAME))).toBe(true);
  });

  it('подхватывает старый kosh-chat-mod-state.json и мигрирует Alt+Space → Alt+R', () => {
    const legacy = {
      deviceSeed: 'seed-seed-seed-seed-1234',
      settings: { hotkey: 'Alt+Space', opacity: 0.8, pushToTalkKey: 'F4', skyrimSavesDir: 'D:\\saves' },
      encryptedTokens: { 'prod:requiembase': 'dpapi:abc' },
    };
    fs.writeFileSync(path.join(dir, LEGACY_STATE_FILE_NAME), JSON.stringify(legacy));
    const store = new StateStore(dir);
    const s = store.getSettings();
    expect(s.hotkey).toBe('Alt+R');
    expect(s.opacity).toBe(0.8);
    expect(s.skyrimSavesDir).toBe('D:\\saves');
    expect((s as unknown as Record<string, unknown>).pushToTalkKey).toBeUndefined();
    expect(store.getDeviceInfo().deviceHash).toHaveLength(64);
    const migrated = JSON.parse(fs.readFileSync(path.join(dir, STATE_FILE_NAME), 'utf8'));
    expect(migrated.deviceSeed).toBe('seed-seed-seed-seed-1234');
    expect(migrated.encryptedTokens['prod:requiembase']).toBe('dpapi:abc');
    expect(fs.existsSync(path.join(dir, LEGACY_STATE_FILE_NAME))).toBe(true);
  });

  it('новый файл приоритетнее старого', () => {
    fs.writeFileSync(
      path.join(dir, LEGACY_STATE_FILE_NAME),
      JSON.stringify({ deviceSeed: 'x'.repeat(20), settings: { hotkey: 'F9' }, encryptedTokens: {} }),
    );
    fs.writeFileSync(
      path.join(dir, STATE_FILE_NAME),
      JSON.stringify({ deviceSeed: 'y'.repeat(20), settings: { hotkey: 'Insert', autoUpdate: false }, encryptedTokens: {} }),
    );
    const s = new StateStore(dir).getSettings();
    expect(s.hotkey).toBe('Insert');
    expect(s.autoUpdate).toBe(false);
  });
});
