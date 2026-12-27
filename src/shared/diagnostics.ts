export interface LogEntry {
  ts: string;
  source: string;
  message: string;
}

/** Вырезает токены, пароли и заголовки авторизации из произвольного текста. */
export function redactSecrets(input: string): string {
  let text = String(input ?? '');
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=|-]+/gi, '$1[скрыто]');
  text = text.replace(/(["']?(?:token|access_token|password|passwd|pass|secret|authorization|api[_-]?key)["']?\s*[:=]\s*)(["']?)[^"'\s,;&}]+\2/gi, '$1[скрыто]');
  // Sanctum-подобные токены «123|abcdef…» и длинные hex/base64 строки
  text = text.replace(/\b\d{1,9}\|[A-Za-z0-9]{20,}\b/g, '[скрыто]');
  text = text.replace(/\b[A-Fa-f0-9]{40,}\b/g, '[скрыто]');
  text = text.replace(/\b[A-Za-z0-9_-]{48,}\b/g, '[скрыто]');
  return text;
}

export interface DiagnosticsInput {
  appVersion: string;
  isPackaged: boolean;
  osRelease: string;
  arch: string;
  hotkey: string;
  hotkeyRegistered: boolean;
  hotkeyConflict: boolean;
  gameProcess: string | null;
  saveStatus: string;
  host: string;
  autoUpdate: boolean;
  recentErrors: LogEntry[];
  generatedAt?: Date;
}

export function formatDiagnostics(input: DiagnosticsInput): string {
  const when = (input.generatedAt ?? new Date()).toISOString();
  const lines = [
    'SnegmirOverlay — диагностика',
    `Сформирована: ${when}`,
    `Версия оверлея: ${input.appVersion}${input.isPackaged ? '' : ' (не упакована)'}`,
    `Windows: ${input.osRelease} (${input.arch})`,
    `Сервер: ${input.host}`,
    `Хоткей: ${input.hotkey} — ${
      input.hotkeyRegistered ? (input.hotkeyConflict ? 'запасной, выбранный занят' : 'зарегистрирован') : 'НЕ зарегистрирован (занят)'
    }`,
    `Автообновление при запуске: ${input.autoUpdate ? 'вкл' : 'выкл'}`,
    `SkyrimSE.exe: ${input.gameProcess ? `запущен (${input.gameProcess})` : 'не запущен'}`,
    `Сейв: ${input.saveStatus}`,
    '',
    `Последние ошибки (${input.recentErrors.length}):`,
  ];
  if (input.recentErrors.length === 0) {
    lines.push('— нет —');
  } else {
    for (const e of input.recentErrors.slice(-30)) {
      lines.push(`[${e.ts}] ${e.source}: ${redactSecrets(e.message)}`);
    }
  }
  return redactSecrets(lines.join('\n'));
}
