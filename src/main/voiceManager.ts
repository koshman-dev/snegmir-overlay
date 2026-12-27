import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { VoiceStatus, VoiceTranscribeResult } from '../shared/voiceTypes';
import { sha256Matches, sha256OfFile } from './updater';

export const WHISPER_MODEL_FILE = 'ggml-base.bin';
export const WHISPER_MODEL_SIZE_MB = 141;
export const WHISPER_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin';
export const WHISPER_MODEL_SHA256 =
  '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe';

export const WHISPER_ENGINE_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip';

export const SKYRIM_VOICE_PROMPT =
  'Снегмир, Скайрим, Реквием, Requiem, RFAB, RFAD, Respect, Альтмер, Бретонец, Данмер, Норд, Орк, Редгард, Каджит, Аргонианин, Босмер, Имперец, Снежный эльф, ' +
  'Камень Лорда, Камень Воина, Камень Мага, Камень Атронаха, Камень Леди, Камень Коня, Туум, Разрушение, Колдовство, Иллюзия, Восстановление, Изменение, ' +
  'Алхимия, Зачарование, Кузнечное дело, Блокирование, Двуручное оружие, Одноручное оружие, Скрытность, Стрельба, Тяжёлая броня, Лёгкая броня, ' +
  'Вайтран, Виндхельм, Солитьюд, Рифтен, Маркарт, Винтерхолд, Лабиринтиан, Каирн Душ, Алдуин, Харкон, Мирак, Даэдра, Эбонит, ' +
  'Адепт, Эксперт, Мастер, некромант, паладин, вампир, оборотень, сопротивление магии, кап, перк, билд, босс, артефакт, Стендарр, Акатош, Джулианос, Талос.';

export interface VoiceManagerDeps {
  modelsDir: string;
  tempDir: string;
  getEnabled(): boolean;
  getHotkey(): string;
  getHotkeyState(): { registered: boolean; conflict: boolean };
  extractZip(zipPath: string, destDir: string): Promise<void>;
  fetchImpl?: typeof fetch;
  log(source: string, message: unknown): void;
  onStatus(status: VoiceStatus): void;
}

export function findWhisperExecutable(rootDir: string, maxDepth = 3): string | null {
  if (!fs.existsSync(rootDir)) return null;
  const preferred = ['whisper-cli.exe', 'main.exe'];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const target of preferred) {
      const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === target);
      if (hit) {
        return path.join(current.dir, hit.name);
      }
    }
    if (current.depth < maxDepth) {
      for (const entry of entries) {
        if (entry.isDirectory()) {
          queue.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 });
        }
      }
    }
  }
  return null;
}

export function cleanWhisperOutput(raw: string): string {
  return raw
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\([^)]*музык[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class VoiceManager {
  private readonly fetchImpl: typeof fetch;
  private status: VoiceStatus;
  private downloading = false;

  constructor(private readonly deps: VoiceManagerDeps) {
    this.fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
    const hk = deps.getHotkeyState();
    this.status = {
      enabled: deps.getEnabled(),
      installed: this.isInstalled(),
      downloading: false,
      phase: this.isInstalled() ? 'ready' : 'idle',
      progress: this.isInstalled() ? 1 : 0,
      error: null,
      modelName: WHISPER_MODEL_FILE,
      modelSizeMb: WHISPER_MODEL_SIZE_MB,
      hotkey: deps.getHotkey(),
      hotkeyRegistered: hk.registered,
      hotkeyConflict: hk.conflict,
    };
  }

  public getModelPath(): string {
    return path.join(this.deps.modelsDir, WHISPER_MODEL_FILE);
  }

  public getEngineDir(): string {
    return path.join(this.deps.modelsDir, 'whisper-bin');
  }

  public getEngineExe(): string | null {
    return findWhisperExecutable(this.getEngineDir());
  }

  public isInstalled(): boolean {
    return fs.existsSync(this.getModelPath()) && this.getEngineExe() !== null;
  }

  public getStatus(): VoiceStatus {
    const hk = this.deps.getHotkeyState();
    const installed = this.isInstalled();
    return {
      ...this.status,
      enabled: this.deps.getEnabled(),
      installed,
      hotkey: this.deps.getHotkey(),
      hotkeyRegistered: hk.registered,
      hotkeyConflict: hk.conflict,
    };
  }

  private emit(patch: Partial<VoiceStatus>): void {
    const hk = this.deps.getHotkeyState();
    this.status = {
      ...this.status,
      ...patch,
      enabled: this.deps.getEnabled(),
      installed: this.isInstalled(),
      hotkey: this.deps.getHotkey(),
      hotkeyRegistered: hk.registered,
      hotkeyConflict: hk.conflict,
    };
    try {
      this.deps.onStatus(this.getStatus());
    } catch {
      // window may be closed
    }
  }

  public notifyStateChanged(): void {
    this.emit({});
  }

  private async downloadFile(
    url: string,
    destPath: string,
    onProgress: (ratio: number) => void,
  ): Promise<string> {
    const res = await this.fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15 * 60 * 1000),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Ошибка загрузки (${res.status}) с ${url}`);
    }
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const tmpPath = `${destPath}.part`;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const out = fs.createWriteStream(tmpPath);
    let received = 0;

    const nodeStream = Readable.fromWeb(
      res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>,
    );
    try {
      await new Promise<void>((resolve, reject) => {
        nodeStream.on('data', (chunk: Buffer) => {
          hash.update(chunk);
          received += chunk.length;
          if (total > 0) {
            onProgress(Math.min(0.99, received / total));
          }
        });
        nodeStream.on('error', reject);
        out.on('error', reject);
        out.on('finish', () => resolve());
        nodeStream.pipe(out);
      });
      if (received === 0) {
        throw new Error('Загружен пустой файл');
      }
      fs.renameSync(tmpPath, destPath);
      return hash.digest('hex');
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      throw err;
    }
  }

  public async install(): Promise<VoiceStatus> {
    if (this.downloading) return this.getStatus();
    this.downloading = true;
    fs.mkdirSync(this.deps.modelsDir, { recursive: true });

    try {
      // 1. Download whisper.cpp CPU binary if missing
      if (!this.getEngineExe()) {
        this.emit({ downloading: true, phase: 'downloading_engine', progress: 0.02, error: null });
        const engineZip = path.join(this.deps.modelsDir, 'whisper-bin-x64.zip');
        await this.downloadFile(WHISPER_ENGINE_URL, engineZip, (ratio) => {
          this.emit({ downloading: true, phase: 'downloading_engine', progress: ratio * 0.15 });
        });
        const engineDir = this.getEngineDir();
        fs.rmSync(engineDir, { recursive: true, force: true });
        fs.mkdirSync(engineDir, { recursive: true });
        await this.deps.extractZip(engineZip, engineDir);
        try {
          fs.unlinkSync(engineZip);
        } catch {
          // ignore
        }
        if (!this.getEngineExe()) {
          throw new Error('В архиве whisper.cpp не найден whisper-cli.exe.');
        }
      }

      // 2. Download ggml-base.bin if missing or corrupted
      const modelPath = this.getModelPath();
      let needModel = !fs.existsSync(modelPath);
      if (!needModel) {
        this.emit({ downloading: true, phase: 'verifying', progress: 0.95, error: null });
        const existingHash = await sha256OfFile(modelPath);
        if (!sha256Matches(WHISPER_MODEL_SHA256, existingHash)) {
          needModel = true;
          try {
            fs.unlinkSync(modelPath);
          } catch {
            // ignore
          }
        }
      }

      if (needModel) {
        this.emit({ downloading: true, phase: 'downloading_model', progress: 0.15, error: null });
        const actualHash = await this.downloadFile(WHISPER_MODEL_URL, modelPath, (ratio) => {
          this.emit({ downloading: true, phase: 'downloading_model', progress: 0.15 + ratio * 0.8 });
        });
        this.emit({ downloading: true, phase: 'verifying', progress: 0.98, error: null });
        if (!sha256Matches(WHISPER_MODEL_SHA256, actualHash)) {
          try {
            fs.unlinkSync(modelPath);
          } catch {
            // ignore
          }
          throw new Error('Контрольная сумма модели ggml-base.bin не совпала (SHA-256).');
        }
      }

      this.deps.log('voice', 'Модель ggml-base.bin и whisper.cpp готовы к работе');
      this.emit({ downloading: false, phase: 'ready', progress: 1, error: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.deps.log('voice', `Ошибка установки голосового модуля: ${msg}`);
      this.emit({ downloading: false, phase: 'error', progress: 0, error: msg });
    } finally {
      this.downloading = false;
    }

    return this.getStatus();
  }

  public async transcribeWav(wavBuffer: Buffer): Promise<VoiceTranscribeResult> {
    if (!wavBuffer || wavBuffer.length < 100) {
      return { ok: false, error: 'Запись слишком короткая — удерживайте кнопку чуть дольше.' };
    }
    const exePath = this.getEngineExe();
    const modelPath = this.getModelPath();
    if (!exePath || !fs.existsSync(modelPath)) {
      return { ok: false, error: 'Голосовая модель не установлена. Включите голос в настройках.' };
    }

    const started = Date.now();
    fs.mkdirSync(this.deps.tempDir, { recursive: true });
    const wavPath = path.join(this.deps.tempDir, `ptt-${Date.now()}-${process.pid}.wav`);
    fs.writeFileSync(wavPath, wavBuffer);

    const threads = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2) || 4));
    const args = [
      '-m',
      modelPath,
      '-l',
      'ru',
      '--prompt',
      SKYRIM_VOICE_PROMPT,
      '--no-timestamps',
      '-nt',
      '-t',
      String(threads),
      '-f',
      wavPath,
    ];

    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        execFile(
          exePath,
          args,
          {
            cwd: path.dirname(exePath),
            windowsHide: true,
            timeout: 45_000,
            maxBuffer: 2 * 1024 * 1024,
          },
          (error, out, errOut) => {
            if (error) {
              reject(new Error(errOut?.trim() || error.message));
              return;
            }
            resolve(out);
          },
        );
      });

      const text = cleanWhisperOutput(stdout);
      if (!text) {
        return { ok: false, error: 'Речь не распознана — попробуйте говорить чуть громче.' };
      }
      return { ok: true, text, durationMs: Date.now() - started };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.deps.log('voice', `Ошибка распознавания: ${msg}`);
      return { ok: false, error: 'Не удалось распознать речь. Проверьте микрофон и повторите.' };
    } finally {
      try {
        if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
      } catch {
        // ignore
      }
    }
  }
}
