import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { isNewerVersion } from '../shared/semver';
import type { ManualReason, UpdateInfo, UpdateState } from '../shared/updateTypes';

export const UPDATE_TIMEOUT_MS = 8000;
export const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

export function sha256OfFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function sha256Matches(expected: string, actual: string): boolean {
  return expected.trim().toLowerCase() === actual.trim().toLowerCase();
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Нормализует ответ `/api/v1/mod/update`. Возвращает null, если ответ не по контракту. */
export function parseUpdateResponse(payload: unknown, currentVersion: string): UpdateInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (p.ok === false) return null;
  const version = str(p.version);
  const availableFlag = typeof p.update_available === 'boolean' ? p.update_available : null;
  const updateAvailable = availableFlag ?? Boolean(p.available && version && isNewerVersion(version, currentVersion));
  const size = Number(p.size);
  return {
    version: version ?? '',
    minVersion: str(p.min_version),
    updateAvailable: updateAvailable === true,
    forceUpdate: p.force_update === true,
    notes: str(p.notes) ?? '',
    sha256: str(p.sha256),
    size: Number.isFinite(size) && size > 0 ? size : null,
    updatedAt: str(p.updated_at),
    downloadUrl: str(p.download_url),
    pageUrl: str(p.page_url),
    announcement: str(p.announcement),
  };
}

/**
 * Скрипт-помощник: ждёт завершения оверлея, копирует новые файлы поверх каталога установки
 * (настройки и токен в %APPDATA% не затрагиваются), чистит временную папку и запускает новую версию.
 */
export const HELPER_SCRIPT = `param(
  [Parameter(Mandatory=$true)][int]$ProcessId,
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$Target,
  [Parameter(Mandatory=$true)][string]$ExeName,
  [Parameter(Mandatory=$true)][string]$TempRoot
)
$ErrorActionPreference = 'Continue'
$log = Join-Path $TempRoot 'helper.log'
function Write-Log([string]$m) { try { Add-Content -LiteralPath $log -Value ("[{0}] {1}" -f (Get-Date -Format s), $m) -Encoding UTF8 } catch {} }
Write-Log "Ожидание завершения PID $ProcessId"
try { Wait-Process -Id $ProcessId -Timeout 60 -ErrorAction SilentlyContinue } catch {}
Start-Sleep -Milliseconds 700
$code = 1
for ($i = 0; $i -lt 5; $i++) {
  & robocopy.exe $Source $Target /E /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  $code = $LASTEXITCODE
  if ($code -lt 8) { break }
  Start-Sleep -Seconds 2
}
Write-Log "robocopy exit code $code"
$exe = Join-Path $Target $ExeName
if (Test-Path -LiteralPath $exe) { Start-Process -FilePath $exe -WorkingDirectory $Target }
if ($code -lt 8) {
  Start-Sleep -Seconds 2
  try { Remove-Item -LiteralPath $Source -Recurse -Force -ErrorAction SilentlyContinue } catch {}
  Get-ChildItem -LiteralPath $TempRoot -File -Filter '*.zip' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
`;

export interface UpdaterDeps {
  currentVersion: string;
  isPackaged: boolean;
  /** Базовый URL сайта, например https://requiembase.ru */
  getBaseUrl(): string;
  getToken(): string | null;
  getAutoUpdate(): boolean;
  fetchImpl?: typeof fetch;
  installDir: string;
  exeName: string;
  pid: number;
  tempRoot: string;
  canWriteDir(dir: string): boolean;
  /** Распаковка ZIP в каталог. */
  extractZip(zipPath: string, destDir: string): Promise<void>;
  /** Запуск отвязанного helper-скрипта. */
  launchHelper(scriptPath: string, args: { pid: number; source: string; target: string; exeName: string; tempRoot: string }): void;
  quit(): void;
  log(source: string, message: unknown): void;
  onState(state: UpdateState): void;
}

export class Updater {
  private state: UpdateState;
  private info: UpdateInfo | null = null;
  private busy = false;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly deps: UpdaterDeps) {
    this.fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.state = {
      phase: 'idle',
      currentVersion: deps.currentVersion,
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
  }

  public getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    try {
      this.deps.onState(this.getState());
    } catch {
      // окно может быть уже закрыто
    }
  }

  private headers(withAuth: boolean): Record<string, string> {
    const h: Record<string, string> = {
      Accept: 'application/json',
      'X-Overlay-Version': this.deps.currentVersion,
    };
    const token = this.deps.getToken();
    if (withAuth && token) h.Authorization = `Bearer ${token}`;
    return h;
  }

  /** Определяет, можно ли ставить обновление автоматически. */
  public manualReason(): ManualReason | null {
    if (!this.deps.isPackaged) return 'not_packaged';
    if (!this.deps.getToken()) return 'no_token';
    if (!this.deps.canWriteDir(this.deps.installDir)) return 'no_write_access';
    return null;
  }

  public async check(options: { manual?: boolean } = {}): Promise<UpdateState> {
    if (this.busy) return this.getState();
    this.busy = true;
    this.setState({ phase: 'checking', message: null });
    try {
      const url = `${this.deps.getBaseUrl()}/api/v1/mod/update?current=${encodeURIComponent(this.deps.currentVersion)}`;
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: this.headers(false),
        cache: 'no-store',
        signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const info = parseUpdateResponse(await res.json(), this.deps.currentVersion);
      if (!info) throw new Error('Некорректный ответ сервера обновлений');
      this.info = info;

      const common = {
        latestVersion: info.version || null,
        force: info.forceUpdate,
        notes: info.notes,
        pageUrl: info.pageUrl,
        announcement: info.announcement,
        checkedAt: Date.now(),
        progress: 0,
      };

      if (!info.updateAvailable) {
        this.setState({ ...common, phase: 'uptodate', manualReason: null, message: null, force: false });
        return this.getState();
      }

      const reason = this.manualReason();
      if (reason) {
        this.setState({
          ...common,
          phase: 'manual',
          manualReason: reason,
          message: manualMessage(reason, info.version),
        });
        return this.getState();
      }

      this.setState({ ...common, phase: 'available', manualReason: null, message: null });
    } catch (err) {
      this.deps.log('updater', `Проверка обновлений не удалась: ${err instanceof Error ? err.message : String(err)}`);
      if (options.manual) {
        this.setState({ phase: 'error', message: 'Не удалось проверить обновления. Проверьте интернет и повторите.' });
      } else {
        // тихо: запуск не ломаем, прежнее состояние восстанавливаем
        this.setState({ phase: 'idle', message: null });
      }
    } finally {
      this.busy = false;
    }
    return this.getState();
  }

  public async install(): Promise<UpdateState> {
    if (this.busy) return this.getState();
    const info = this.info;
    if (!info || !info.updateAvailable) return this.getState();

    const reason = this.manualReason();
    if (reason) {
      this.setState({ phase: 'manual', manualReason: reason, message: manualMessage(reason, info.version) });
      return this.getState();
    }

    this.busy = true;
    const workDir = this.deps.tempRoot;
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
      fs.mkdirSync(workDir, { recursive: true });

      this.setState({ phase: 'downloading', progress: 0, message: null });
      const zipPath = path.join(workDir, `SnegmirOverlay-${info.version}-win-x64.zip`);
      const { actualHash, headerHash } = await this.download(zipPath, info.size);

      this.setState({ phase: 'verifying', progress: 1 });
      const expectedHash = info.sha256 || headerHash;
      if (!expectedHash || !/^[0-9a-f]{64}$/i.test(expectedHash)) {
        fs.rmSync(workDir, { recursive: true, force: true });
        throw new UpdaterUserError('Сервер не передал контрольную сумму SHA-256 — установка отменена из соображений безопасности.');
      }
      if (!sha256Matches(expectedHash, actualHash)) {
        fs.rmSync(workDir, { recursive: true, force: true });
        throw new UpdaterUserError('Контрольная сумма архива не совпала — установка отменена. Скачайте обновление вручную со страницы загрузки.');
      }

      const extractDir = path.join(workDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      await this.deps.extractZip(zipPath, extractDir);
      const sourceDir = path.join(extractDir, 'SnegmirOverlay');
      if (!fs.existsSync(path.join(sourceDir, this.deps.exeName))) {
        throw new UpdaterUserError('В архиве нет SnegmirOverlay.exe — установка отменена.');
      }

      this.setState({ phase: 'installing', message: 'Устанавливаю обновление, оверлей перезапустится…' });
      const scriptPath = path.join(workDir, 'apply-update.ps1');
      fs.writeFileSync(scriptPath, `\uFEFF${HELPER_SCRIPT}`, 'utf8');
      this.deps.launchHelper(scriptPath, {
        pid: this.deps.pid,
        source: sourceDir,
        target: this.deps.installDir,
        exeName: this.deps.exeName,
        tempRoot: workDir,
      });
      this.deps.log('updater', `Запущена установка версии ${info.version}`);
      setTimeout(() => this.deps.quit(), 400);
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      this.deps.log('updater', `Установка обновления не удалась: ${text}`);
      this.setState({
        phase: 'error',
        progress: 0,
        message: err instanceof UpdaterUserError ? text : 'Не удалось установить обновление. Скачайте его вручную со страницы загрузки.',
      });
    } finally {
      this.busy = false;
    }
    return this.getState();
  }

  private async download(zipPath: string, expectedSize: number | null): Promise<{ actualHash: string; headerHash: string | null }> {
    const url = `${this.deps.getBaseUrl()}/api/v1/mod/update/download`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: { ...this.headers(true), Accept: 'application/zip, application/octet-stream, */*' },
      cache: 'no-store',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      throw new UpdaterUserError('Для скачивания обновления нужен вход в аккаунт и тариф «Адепт» или выше. Откройте страницу загрузки.');
    }
    if (!res.ok || !res.body) throw new Error(`Скачивание: HTTP ${res.status}`);

    const headerHash = str(res.headers.get('x-overlay-sha256'));
    const total = Number(res.headers.get('content-length')) || expectedSize || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(zipPath);
    let received = 0;
    const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        hash.update(chunk);
        received += chunk.length;
        if (total > 0) this.setState({ progress: Math.min(0.99, received / total) });
      });
      nodeStream.on('error', reject);
      out.on('error', reject);
      out.on('finish', () => resolve());
      nodeStream.pipe(out);
    });
    if (received === 0) throw new Error('Скачан пустой файл');
    return { actualHash: hash.digest('hex'), headerHash };
  }
}

export class UpdaterUserError extends Error {}

export function manualMessage(reason: ManualReason, version: string): string {
  switch (reason) {
    case 'no_token':
      return `Доступна версия ${version}. Войдите в аккаунт, чтобы обновиться автоматически, или скачайте её на странице загрузки.`;
    case 'no_write_access':
      return `Доступна версия ${version}. У оверлея нет прав записи в свою папку (например, Program Files) — скачайте обновление вручную.`;
    case 'not_packaged':
      return `Доступна версия ${version}. Автоустановка работает только в собранной версии — откройте страницу загрузки.`;
    default:
      return `Доступна версия ${version}. Откройте страницу загрузки.`;
  }
}

/** Проверка прав записи: создаём и удаляем временный файл. */
export function canWriteToDir(dir: string): boolean {
  try {
    const probe = path.join(dir, `.write-test-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}
