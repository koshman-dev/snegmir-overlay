import { describe, expect, it } from 'vitest';
import { formatDiagnostics, redactSecrets } from '../src/shared/diagnostics';

const TOKEN = '12|AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd';

describe('diagnostics', () => {
  it('вырезает Bearer-токены, пароли и длинные ключи', () => {
    const text = redactSecrets(`Authorization: Bearer ${TOKEN} password=hunter2 {"token":"supersecretvalue"} ${TOKEN}`);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('supersecretvalue');
    expect(text).toContain('[скрыто]');
  });

  it('formatDiagnostics содержит нужные поля и не утекает токен', () => {
    const text = formatDiagnostics({
      appVersion: '0.9.0-beta.3',
      isPackaged: true,
      osRelease: 'Windows_NT 10.0.19045',
      arch: 'x64',
      hotkey: 'Alt+O',
      hotkeyRegistered: true,
      hotkeyConflict: false,
      gameProcess: 'SkyrimSE.exe',
      saveStatus: 'найден: Хрофгар, ур. 12',
      host: 'https://requiembase.ru',
      autoUpdate: true,
      recentErrors: [
        { ts: '2026-12-26T10:00:00.000Z', source: 'network', message: `HTTP 401 Bearer ${TOKEN}` },
      ],
      generatedAt: new Date('2026-12-26T10:05:00Z'),
    });
    expect(text).toContain('0.9.0-beta.3');
    expect(text).toContain('Alt+O');
    expect(text).toContain('SkyrimSE.exe');
    expect(text).toContain('Хрофгар');
    expect(text).toContain('network');
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('AbCdEfGhIjKlMnOp');
  });

  it('показывает «нет» при пустом списке ошибок и занятый хоткей', () => {
    const text = formatDiagnostics({
      appVersion: '1.0.0',
      isPackaged: true,
      osRelease: 'Windows',
      arch: 'x64',
      hotkey: 'Alt+O',
      hotkeyRegistered: false,
      hotkeyConflict: true,
      gameProcess: null,
      saveStatus: 'не найден',
      host: 'x',
      autoUpdate: false,
      recentErrors: [],
    });
    expect(text).toContain('— нет —');
    expect(text).toContain('НЕ зарегистрирован');
    expect(text).toContain('не запущен');
  });
});
