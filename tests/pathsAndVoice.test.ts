import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateLegacyUserData, resolveOverlayPaths } from '../src/main/paths';
import { cleanWhisperOutput, findWhisperExecutable, VoiceManager } from '../src/main/voiceManager';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snegmir-paths-voice-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('paths separation (app / data)', () => {
  it('resolves separate app and data directories under LOCALAPPDATA on Windows', () => {
    const p = resolveOverlayPaths({
      LOCALAPPDATA: path.join(tmp, 'Local'),
      APPDATA: path.join(tmp, 'Roaming'),
    });
    expect(p.appDir).toContain(path.join('SnegmirOverlay', 'app'));
    expect(p.dataDir).toContain(path.join('SnegmirOverlay', 'data'));
    expect(p.modelsDir).toBe(path.join(p.dataDir, 'models'));
    expect(p.logsDir).toBe(path.join(p.dataDir, 'logs'));
    expect(p.appDir).not.toBe(p.dataDir);
  });

  it('migrates legacy state from Roaming to LocalAppData/data without deleting original', () => {
    const dataDir = path.join(tmp, 'data');
    const legacyDir = path.join(tmp, 'roaming');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'snegmir-overlay-state.json'), '{"deviceSeed":"1234567890123456"}');

    const migrated = migrateLegacyUserData(dataDir, legacyDir);
    expect(migrated).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'snegmir-overlay-state.json'))).toBe(true);
    expect(fs.existsSync(path.join(legacyDir, 'snegmir-overlay-state.json'))).toBe(true);
  });
});

describe('VoiceManager', () => {
  it('cleans whisper timestamps and noise markers', () => {
    expect(cleanWhisperOutput('[00:00:00.000 --> 00:00:02.000]  Какой камень   лучше для норда? (музыка)')).toBe(
      'Какой камень лучше для норда?',
    );
  });

  it('finds nested whisper-cli.exe', () => {
    const binDir = path.join(tmp, 'whisper-bin', 'Release');
    fs.mkdirSync(binDir, { recursive: true });
    const exe = path.join(binDir, 'whisper-cli.exe');
    fs.writeFileSync(exe, 'stub');
    expect(findWhisperExecutable(path.join(tmp, 'whisper-bin'))).toBe(exe);
  });

  it('rejects ggml-base.bin when SHA-256 does not match', async () => {
    const modelsDir = path.join(tmp, 'models');
    const engineDir = path.join(modelsDir, 'whisper-bin');
    fs.mkdirSync(engineDir, { recursive: true });
    fs.writeFileSync(path.join(engineDir, 'whisper-cli.exe'), 'stub');

    const fakeFetch = vi.fn(async () => new Response(Buffer.from('corrupted-model-bytes'), { status: 200 })) as unknown as typeof fetch;

    const vm = new VoiceManager({
      modelsDir,
      tempDir: path.join(tmp, 'temp'),
      getEnabled: () => true,
      getHotkey: () => 'Alt+V',
      getHotkeyState: () => ({ registered: true, conflict: false }),
      extractZip: async () => {},
      fetchImpl: fakeFetch,
      log: vi.fn(),
      onStatus: vi.fn(),
    });

    const status = await vm.install();
    expect(status.phase).toBe('error');
    expect(status.installed).toBe(false);
    expect(status.error).toContain('SHA-256');
    expect(fs.existsSync(path.join(modelsDir, 'ggml-base.bin'))).toBe(false);
  });
});
