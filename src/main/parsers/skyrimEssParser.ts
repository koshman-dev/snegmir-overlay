import fs from 'node:fs';
import path from 'node:path';
import type { ParsedSaveSnapshot } from '../../shared/types';

const TESV_MAGIC = 'TESV_SAVEGAME';

interface BinaryCursor {
  buf: Buffer;
  offset: number;
}

function ensureRemaining(cursor: BinaryCursor, bytes: number, field: string): void {
  if (cursor.offset + bytes > cursor.buf.length) {
    throw new Error(`Truncated Skyrim .ess header while reading ${field}`);
  }
}

function readUInt8(cursor: BinaryCursor, field: string): number {
  ensureRemaining(cursor, 1, field);
  const val = cursor.buf.readUInt8(cursor.offset);
  cursor.offset += 1;
  return val;
}

function readUInt16LE(cursor: BinaryCursor, field: string): number {
  ensureRemaining(cursor, 2, field);
  const val = cursor.buf.readUInt16LE(cursor.offset);
  cursor.offset += 2;
  return val;
}

function readUInt32LE(cursor: BinaryCursor, field: string): number {
  ensureRemaining(cursor, 4, field);
  const val = cursor.buf.readUInt32LE(cursor.offset);
  cursor.offset += 4;
  return val;
}

function readWString(cursor: BinaryCursor, field: string): string {
  const len = readUInt16LE(cursor, `${field}.length`);
  if (len === 0) return '';
  if (len > 4096) {
    throw new Error(`Invalid wstring length (${len}) in ${field}`);
  }
  ensureRemaining(cursor, len, `${field}.data`);
  const slice = cursor.buf.subarray(cursor.offset, cursor.offset + len);
  cursor.offset += len;
  return decodeSkyrimText(slice);
}

/**
 * Skyrim SE writes UTF-8 in most localised saves, while some Russian builds write Windows-1251.
 * Decode UTF-8 strictly first, and fall back to Windows-1251 when invalid UTF-8 sequences appear.
 */
function decodeSkyrimText(bytes: Buffer): string {
  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    return cleanString(utf8Decoder.decode(bytes));
  } catch {
    try {
      const win1251Decoder = new TextDecoder('windows-1251');
      return cleanString(win1251Decoder.decode(bytes));
    } catch {
      return cleanString(bytes.toString('utf8'));
    }
  }
}

function cleanString(raw: string): string {
  return raw.replace(/\0+/g, '').replace(/[\r\n\t]+/g, ' ').trim();
}

const SKYRIM_RACE_MAP: Record<string, string> = {
  nordrace: 'Норд',
  nordracevampire: 'Норд (Вампир)',
  bretonrace: 'Бретонец',
  bretonracevampire: 'Бретонец (Вампир)',
  imperialrace: 'Имперец',
  imperialracevampire: 'Имперец (Вампир)',
  redguardrace: 'Редгард',
  redguardracevampire: 'Редгард (Вампир)',
  darkelfrace: 'Данмер',
  darkelfracevampire: 'Данмер (Вампир)',
  highelfrace: 'Альтмер',
  highelfracevampire: 'Альтмер (Вампир)',
  woodelfrace: 'Босмер',
  woodelfracevampire: 'Босмер (Вампир)',
  orcrace: 'Орк',
  orcracevampire: 'Орк (Вампир)',
  argonianrace: 'Аргонианин',
  argonianracevampire: 'Аргонианин (Вампир)',
  khajiitrace: 'Каджит',
  khajiitracevampire: 'Каджит (Вампир)',
  snowelfrace: 'Снежный эльф',
};

export function humanizeSkyrimRace(rawRace: string): string {
  const trimmed = cleanString(rawRace);
  if (!trimmed) return '';
  const key = trimmed.toLowerCase();
  if (SKYRIM_RACE_MAP[key]) {
    return SKYRIM_RACE_MAP[key];
  }
  return trimmed.replace(/Race$/i, '').trim() || trimmed;
}

/**
 * Windows FILETIME (100-ns intervals since 1601-01-01 UTC) -> YYYY-MM-DD HH:mm:ss
 */
export function filetimeToIsoString(low: number, high: number): string | null {
  if (low === 0 && high === 0) return null;
  const ticks = (BigInt(high) << 32n) | BigInt(low >>> 0);
  const unixEpochTicks = 116444736000000000n;
  if (ticks <= unixEpochTicks) return null;
  const ms = Number((ticks - unixEpochTicks) / 10000n);
  if (!Number.isFinite(ms) || ms <= 0 || ms > 4102444800000) return null;
  return formatTimestamp(ms);
}

export function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Pure read-only parser of TESV_SAVEGAME binary header buffer.
 * Reads only the fixed header block before screenshot data; never decompresses or modifies anything.
 */
export function parseSkyrimEssHeaderBuffer(
  buffer: Buffer,
  meta: { fileName?: string; modifiedAtMs?: number } = {},
): ParsedSaveSnapshot {
  if (buffer.length < 32) {
    throw new Error('Buffer is too small to be a TESV_SAVEGAME file');
  }

  const magic = buffer.subarray(0, TESV_MAGIC.length).toString('ascii');
  if (magic !== TESV_MAGIC) {
    throw new Error(`Invalid Skyrim save signature: expected ${TESV_MAGIC}`);
  }

  const cursor: BinaryCursor = {
    buf: buffer,
    offset: TESV_MAGIC.length,
  };

  const headerSize = readUInt32LE(cursor, 'headerSize');
  if (headerSize < 16 || headerSize > 1024 * 1024) {
    throw new Error(`Invalid TESV_SAVEGAME headerSize: ${headerSize}`);
  }

  const headerEnd = cursor.offset + headerSize;
  const version = readUInt32LE(cursor, 'version');
  if (version < 7 || version > 30) {
    throw new Error(`Unsupported Skyrim save version: ${version}`);
  }

  /* saveNumber */ readUInt32LE(cursor, 'saveNumber');
  const playerName = readWString(cursor, 'playerName');
  const playerLevel = readUInt32LE(cursor, 'playerLevel');
  const playerLocation = readWString(cursor, 'playerLocation');
  const gameDate = readWString(cursor, 'gameDate');
  const playerRaceEditorId = readWString(cursor, 'playerRaceEditorId');

  // Optional fields inside header block: playerSex (uint16), playerCurExp (float32), playerLvlUpExp (float32), filetime (8 bytes)
  let filetimeStr: string | null = null;
  if (cursor.offset + 2 + 4 + 4 + 8 <= Math.min(headerEnd, buffer.length)) {
    readUInt16LE(cursor, 'playerSex');
    cursor.offset += 8; // skip 2 floats (curExp, lvlUpExp)
    const ftLow = readUInt32LE(cursor, 'filetimeLow');
    const ftHigh = readUInt32LE(cursor, 'filetimeHigh');
    filetimeStr = filetimeToIsoString(ftLow, ftHigh);
  } else {
    // Ensure buffer isn't completely malformed if smaller
    if (cursor.offset > headerEnd) {
      throw new Error('Header fields overflowed declared headerSize');
    }
  }

  // Optional check of shotWidth byte availability just to keep readUInt8 used cleanly if present
  if (headerEnd < buffer.length && buffer.length - headerEnd >= 1) {
    const peekCursor: BinaryCursor = { buf: buffer, offset: headerEnd };
    readUInt8(peekCursor, 'postHeaderPeek');
  }

  const modifiedAtMs = meta.modifiedAtMs ?? Date.now();
  const saveTime = filetimeStr ?? (meta.modifiedAtMs ? formatTimestamp(meta.modifiedAtMs) : gameDate);

  return {
    game: 'skyrim_se',
    sourceFile: meta.fileName ?? 'save.ess',
    characterName: playerName || 'Довакин',
    raceOrFaction: humanizeSkyrimRace(playerRaceEditorId),
    levelOrRank: playerLevel > 0 ? String(playerLevel) : '',
    location: playerLocation,
    saveTime,
    modifiedAtMs,
  };
}

/**
 * Strictly READ-ONLY file reader: opens only the first 4096 bytes of the latest .ess save with 'r' flag.
 * Skips temporary/incomplete files (0 bytes or .tmp) and never opens files for writing.
 */
export function readLatestSkyrimSave(savesDir: string): ParsedSaveSnapshot | null {
  if (!savesDir || !fs.existsSync(savesDir)) {
    return null;
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(savesDir, { withFileTypes: true });
  } catch {
    return null;
  }

  const candidates: Array<{ fullPath: string; name: string; mtimeMs: number; size: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.toLowerCase().endsWith('.ess')) continue;
    const fullPath = path.join(savesDir, entry.name);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.size >= 64) {
        candidates.push({
          fullPath,
          name: entry.name,
          mtimeMs: stat.mtimeMs,
          size: stat.size,
        });
      }
    } catch {
      // ignore inaccessible file
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

  // Try up to 3 most recent .ess files in case the newest one is mid-write by the game
  for (const item of candidates.slice(0, 3)) {
    let fd: number | null = null;
    try {
      fd = fs.openSync(item.fullPath, fs.constants.O_RDONLY);
      const readLen = Math.min(4096, item.size);
      const chunk = Buffer.alloc(readLen);
      const bytesRead = fs.readSync(fd, chunk, 0, readLen, 0);
      if (bytesRead >= 32) {
        return parseSkyrimEssHeaderBuffer(chunk.subarray(0, bytesRead), {
          fileName: item.name,
          modifiedAtMs: item.mtimeMs,
        });
      }
    } catch {
      // try previous save cleanly
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore close error
        }
      }
    }
  }

  return null;
}
