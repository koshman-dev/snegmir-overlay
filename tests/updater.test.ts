import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELPER_SCRIPT, Updater, parseUpdateResponse, sha256Matches, sha256OfFile, type UpdaterDeps } from '../src/main/updater';
import type { UpdateState } from '../src/shared/updateTypes';

const ZIP_BYTES = Buffer.from('PK-fake-zip-content-for-tests');
const ZIP_SHA = crypto.createHash('sha256').update(ZIP_BYTES).digest('hex');

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snegmir-updater-test-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function updateJson(extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    available: true,
    version: '0.9.1',
    min_version: '0.9.0',
    update_available: true,
    force_update: false,
    notes: 'Исправления',
    sha256: ZIP_SHA,
    size: ZIP_BYTES.length,
    updated_at: '2026-12-26T10:00:00Z',
    download_url: 'https://requiembase.ru/api/v1/mod/update/download',
    page_url: 'https://requiembase.ru/mod',
    announcement: null,
    ...extra,
  };
}

function makeDeps(overrides: Partial<UpdaterDeps> & { json?: Record<string, unknown>; zip?: Buffer; downloadStatus?: number } = {}) {
  const states: UpdateState[] = [];
  const launches: unknown[] = [];
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    if (String(url).includes('/update/download')) {
      return new Response(overrides.zip ?? ZIP_BYTES, {
        status: overrides.downloadStatus ?? 200,
        headers: { 'content-length': String((overrides.zip ?? ZIP_BYTES).length) },
      });
    }
    return new Response(JSON.stringify(overrides.json ?? updateJson()), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const installDir = path.join(tmp, 'install');
  fs.mkdirSync(installDir, { recursive: true });
  const quit = vi.fn();
  const deps: UpdaterDeps = {
    currentVersion: '0.9.0-beta.2',
    isPackaged: true,
    getBaseUrl: () => 'https://requiembase.ru',
    getToken: () => 'secret-token-123',
    getAutoUpdate: () => true,
    fetchImpl,
    installDir,
    exeName: 'SnegmirOverlay.exe',
    pid: 4242,
    tempRoot: path.join(tmp, 'SnegmirOverlay-update'),
    canWriteDir: () => true,
    extractZip: async (_zip, dest) => {
      const root = path.join(dest, 'SnegmirOverlay');
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, 'SnegmirOverlay.exe'), 'exe');
    },
    launchHelper: (scriptPath, args) => {
      launches.push({ scriptPath, ...args });
    },
    quit,
    log: vi.fn(),
    onState: (s) => states.push(s),
    ...overrides,
  };
  return { deps, states, launches, requests, quit, fetchImpl };
}

describe('parseUpdateResponse', () => {
  it('разбирает контракт', () => {
    const info = parseUpdateResponse(updateJson({ announcement: ' Техработы ' }), '0.9.0-beta.2');
    expect(info).toMatchObject({
      version: '0.9.1',
      minVersion: '0.9.0',
      updateAvailable: true,
      forceUpdate: false,
      sha256: ZIP_SHA,
      pageUrl: 'https://requiembase.ru/mod',
      announcement: 'Техработы',
    });
  });

  it('без update_available сравнивает версии сам', () => {
    const info = parseUpdateResponse({ ok: true, available: true, version: '0.9.0' }, '0.9.0-beta.2');
    expect(info?.updateAvailable).toBe(true);
    expect(parseUpdateResponse({ ok: true, available: true, version: '0.9.0-beta.2' }, '0.9.0-beta.2')?.updateAvailable).toBe(false);
  });

  it('ok:false и мусор → null', () => {
    expect(parseUpdateResponse({ ok: false }, '1.0.0')).toBeNull();
    expect(parseUpdateResponse(null, '1.0.0')).toBeNull();
  });
});

describe('sha256', () => {
  it('считает хеш файла и сравнивает без учёта регистра', async () => {
    const f = path.join(tmp, 'a.bin');
    fs.writeFileSync(f, ZIP_BYTES);
    expect(await sha256OfFile(f)).toBe(ZIP_SHA);
    expect(sha256Matches(ZIP_SHA.toUpperCase(), ZIP_SHA)).toBe(true);
    expect(sha256Matches('deadbeef', ZIP_SHA)).toBe(false);
  });
});

describe('helper script', () => {
  it('ждёт PID, копирует поверх каталога и запускает exe, не трогая %APPDATA%', () => {
    expect(HELPER_SCRIPT).toContain('Wait-Process -Id $ProcessId');
    expect(HELPER_SCRIPT).toContain('robocopy.exe $Source $Target /E');
    expect(HELPER_SCRIPT).toContain('Start-Process');
    expect(HELPER_SCRIPT).not.toMatch(/APPDATA/i);
    expect(HELPER_SCRIPT).not.toContain('/MIR');
  });
});

describe('Updater', () => {
  it('нет обновления → uptodate, заголовки версии и без токена на /update', async () => {
    const { deps, requests } = makeDeps({ json: updateJson({ update_available: false }) });
    const state = await new Updater(deps).check();
    expect(state.phase).toBe('uptodate');
    expect(requests[0].url).toContain('/api/v1/mod/update?current=0.9.0-beta.2');
    expect(requests[0].headers['X-Overlay-Version']).toBe('0.9.0-beta.2');
    expect(requests[0].headers.Authorization).toBeUndefined();
  });

  it('проверка НЕ ставит обновление сама — переводит в available, установка только по явному install()', async () => {
    vi.useFakeTimers();
    try {
      const { deps, states, launches, requests, quit } = makeDeps();
      const updater = new Updater(deps);
      const checked = await updater.check();
      expect(checked.phase).toBe('available');
      expect(launches).toHaveLength(0);
      expect(requests.some((r) => r.url.includes('/download'))).toBe(false);

      const installed = await updater.install();
      expect(requests[1].url).toContain('/api/v1/mod/update/download');
      expect(requests[1].headers.Authorization).toBe('Bearer secret-token-123');
      expect(states.map((s) => s.phase)).toEqual(expect.arrayContaining(['available', 'downloading', 'verifying', 'installing']));
      expect(installed.phase).toBe('installing');
      expect(launches).toHaveLength(1);
      expect(launches[0]).toMatchObject({ pid: 4242, target: deps.installDir, exeName: 'SnegmirOverlay.exe' });
      expect(fs.existsSync(path.join(deps.tempRoot, 'apply-update.ps1'))).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
      expect(quit).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('SHA-256 не совпал → установка отменена, helper не запущен, архив удалён', async () => {
    const { deps, launches, quit } = makeDeps({ json: updateJson({ sha256: 'f'.repeat(64) }) });
    const updater = new Updater(deps);
    await updater.check();
    const state = await updater.install();
    expect(state.phase).toBe('error');
    expect(state.message).toContain('Контрольная сумма');
    expect(launches).toHaveLength(0);
    expect(quit).not.toHaveBeenCalled();
    expect(fs.existsSync(deps.tempRoot)).toBe(false);
  });

  it('нет токена → manual без скачивания', async () => {
    const { deps, requests } = makeDeps({ getToken: () => null });
    const state = await new Updater(deps).check();
    expect(state.phase).toBe('manual');
    expect(state.manualReason).toBe('no_token');
    expect(state.pageUrl).toBe('https://requiembase.ru/mod');
    expect(requests.some((r) => r.url.includes('/download'))).toBe(false);
  });

  it('нет прав записи (Program Files) → manual', async () => {
    const { deps } = makeDeps({ canWriteDir: () => false });
    const state = await new Updater(deps).check();
    expect(state.phase).toBe('manual');
    expect(state.manualReason).toBe('no_write_access');
  });

  it('даже при force_update не ставит молча — ждёт клика по кнопке «Обновить»', async () => {
    const forced = makeDeps({ getAutoUpdate: () => true, json: updateJson({ force_update: true }) });
    const s = await new Updater(forced.deps).check();
    expect(s.phase).toBe('available');
    expect(s.force).toBe(true);
    expect(forced.launches).toHaveLength(0);
  });

  it('сетевая ошибка при автопроверке тихая; при ручной — понятная', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const silent = makeDeps({ fetchImpl: failing });
    const s1 = await new Updater(silent.deps).check();
    expect(s1.phase).toBe('idle');
    expect(silent.deps.log).toHaveBeenCalled();

    const manual = makeDeps({ fetchImpl: failing });
    const s2 = await new Updater(manual.deps).check({ manual: true });
    expect(s2.phase).toBe('error');
    expect(s2.message).toContain('Не удалось проверить');
  });

  it('403 на скачивании → понятная ошибка про тариф', async () => {
    const { deps } = makeDeps({ downloadStatus: 403 });
    const updater = new Updater(deps);
    await updater.check();
    const state = await updater.install();
    expect(state.phase).toBe('error');
    expect(state.message).toContain('тариф');
  });

  it('передаёт серверный announcement', async () => {
    const { deps } = makeDeps({ json: updateJson({ update_available: false, announcement: 'Завтра техработы' }) });
    const state = await new Updater(deps).check();
    expect(state.announcement).toBe('Завтра техработы');
  });
});
