import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets, type LogEntry } from '../shared/diagnostics';

const MAX_ENTRIES = 200;
const MAX_FILE_BYTES = 512 * 1024;

/** Кольцевой буфер ошибок + файл userData/logs/overlay.log. Секреты вырезаются при записи. */
export class OverlayLogger {
  private readonly entries: LogEntry[] = [];
  private readonly logFile: string | null;

  constructor(logDir?: string) {
    if (logDir) {
      try {
        fs.mkdirSync(logDir, { recursive: true });
        this.logFile = path.join(logDir, 'overlay.log');
      } catch {
        this.logFile = null;
      }
    } else {
      this.logFile = null;
    }
  }

  public log(source: string, message: unknown): void {
    const text = redactSecrets(message instanceof Error ? message.message : String(message)).slice(0, 600);
    const entry: LogEntry = { ts: new Date().toISOString(), source: source.slice(0, 40), message: text };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
    this.appendToFile(entry);
  }

  public recent(limit = 30): LogEntry[] {
    return this.entries.slice(-limit);
  }

  private appendToFile(entry: LogEntry): void {
    if (!this.logFile) return;
    try {
      try {
        if (fs.statSync(this.logFile).size > MAX_FILE_BYTES) {
          fs.renameSync(this.logFile, `${this.logFile}.1`);
        }
      } catch {
        // файла ещё нет
      }
      fs.appendFileSync(this.logFile, `[${entry.ts}] ${entry.source}: ${entry.message}\n`, 'utf8');
    } catch {
      // лог не должен ломать приложение
    }
  }
}
