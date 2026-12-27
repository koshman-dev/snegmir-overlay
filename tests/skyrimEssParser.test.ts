import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  humanizeSkyrimRace,
  parseSkyrimEssHeaderBuffer,
  readLatestSkyrimSave,
} from '../src/main/parsers/skyrimEssParser';

function writeWString(text: string, encoding: 'utf8' | 'win1251' = 'utf8'): Buffer {
  let strBytes: Buffer;
  if (encoding === 'utf8') {
    strBytes = Buffer.from(text, 'utf8');
  } else {
    // Minimal Windows-1251 encoder for Cyrillic test strings
    const out: number[] = [];
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      if (code === 0x0401) out.push(0xa8); // Ё
      else if (code === 0x0451) out.push(0xb8); // ё
      else if (code >= 0x0410 && code <= 0x044f) out.push(code - 0x0410 + 0xc0);
      else out.push(code & 0xff);
    }
    strBytes = Buffer.from(out);
  }
  const lenBuf = Buffer.alloc(2);
  lenBuf.writeUInt16LE(strBytes.length, 0);
  return Buffer.concat([lenBuf, strBytes]);
}

function buildSyntheticEssBuffer(opts: {
  version?: number;
  saveNumber?: number;
  playerName: string;
  playerLevel: number;
  playerLocation: string;
  gameDate?: string;
  raceEditorId: string;
  encoding?: 'utf8' | 'win1251';
  timestampMs?: number;
}): Buffer {
  const enc = opts.encoding ?? 'utf8';
  const magic = Buffer.from('TESV_SAVEGAME', 'ascii');

  const versionBuf = Buffer.alloc(4);
  versionBuf.writeUInt32LE(opts.version ?? 12, 0);

  const saveNumBuf = Buffer.alloc(4);
  saveNumBuf.writeUInt32LE(opts.saveNumber ?? 42, 0);

  const nameBuf = writeWString(opts.playerName, enc);

  const levelBuf = Buffer.alloc(4);
  levelBuf.writeUInt32LE(opts.playerLevel, 0);

  const locBuf = writeWString(opts.playerLocation, enc);
  const dateBuf = writeWString(opts.gameDate ?? '014.02.4E201', enc);
  const raceBuf = writeWString(opts.raceEditorId, enc);

  const sexAndExpBuf = Buffer.alloc(2 + 4 + 4);
  sexAndExpBuf.writeUInt16LE(0, 0);
  sexAndExpBuf.writeFloatLE(120.5, 2);
  sexAndExpBuf.writeFloatLE(500.0, 6);

  const ftBuf = Buffer.alloc(8);
  if (opts.timestampMs) {
    const unixEpochTicks = 116444736000000000n;
    const ticks = unixEpochTicks + BigInt(opts.timestampMs) * 10000n;
    ftBuf.writeUInt32LE(Number(ticks & 0xffffffffn), 0);
    ftBuf.writeUInt32LE(Number((ticks >> 32n) & 0xffffffffn), 4);
  }

  const headerBody = Buffer.concat([
    versionBuf,
    saveNumBuf,
    nameBuf,
    levelBuf,
    locBuf,
    dateBuf,
    raceBuf,
    sexAndExpBuf,
    ftBuf,
  ]);

  const headerSizeBuf = Buffer.alloc(4);
  headerSizeBuf.writeUInt32LE(headerBody.length, 0);

  // Add synthetic screenshot header tail so total > 64 bytes
  const tail = Buffer.alloc(32, 0xaa);
  return Buffer.concat([magic, headerSizeBuf, headerBody, tail]);
}

describe('Skyrim .ess TESV_SAVEGAME Read-Only Parser', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses UTF-8 TESV_SAVEGAME binary header accurately', () => {
    const ts = Date.UTC(2026, 11, 26, 10, 15, 0);
    const buf = buildSyntheticEssBuffer({
      playerName: 'Рагнар Рыжий',
      playerLevel: 24,
      playerLocation: 'Вайтран — Драконий Предел',
      raceEditorId: 'NordRace',
      timestampMs: ts,
    });

    const parsed = parseSkyrimEssHeaderBuffer(buf, { fileName: 'Save42_Ragnar.ess' });
    expect(parsed.game).toBe('skyrim_se');
    expect(parsed.sourceFile).toBe('Save42_Ragnar.ess');
    expect(parsed.characterName).toBe('Рагнар Рыжий');
    expect(parsed.levelOrRank).toBe('24');
    expect(parsed.location).toBe('Вайтран — Драконий Предел');
    expect(parsed.raceOrFaction).toBe('Норд');
    expect(parsed.saveTime).toMatch(/^2026-12-26 \d{2}:15:00$/);
  });

  it('supports Windows-1251 Cyrillic strings in localized Skyrim saves', () => {
    const buf = buildSyntheticEssBuffer({
      playerName: 'Серана',
      playerLevel: 38,
      playerLocation: 'Замок Волкихар',
      raceEditorId: 'BretonRaceVampire',
      encoding: 'win1251',
    });

    const parsed = parseSkyrimEssHeaderBuffer(buf);
    expect(parsed.characterName).toBe('Серана');
    expect(parsed.location).toBe('Замок Волкихар');
    expect(parsed.levelOrRank).toBe('38');
    expect(parsed.raceOrFaction).toBe('Бретонец (Вампир)');
  });

  it('rejects non-Skyrim buffers cleanly without crashing', () => {
    const bad = Buffer.from('NOT_A_SKYRIM_SAVE_FILE_00000000000000000000', 'ascii');
    expect(() => parseSkyrimEssHeaderBuffer(bad)).toThrow(/Invalid Skyrim save signature/);
    expect(humanizeSkyrimRace('SnowElfRace')).toBe('Снежный эльф');
  });

  it('reads latest valid .ess from directory in read-only mode and skips broken newest file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosh-ess-test-'));
    tmpDirs.push(dir);

    const olderValidPath = path.join(dir, 'Save1_Valid.ess');
    const newerCorruptPath = path.join(dir, 'Save2_MidWrite.ess');

    const validBuf = buildSyntheticEssBuffer({
      playerName: 'Архимаг Савос',
      playerLevel: 45,
      playerLocation: 'Коллегия Винтерхолда',
      raceEditorId: 'DarkElfRace',
    });
    fs.writeFileSync(olderValidPath, validBuf);
    const oldTime = new Date(Date.now() - 10_000);
    fs.utimesSync(olderValidPath, oldTime, oldTime);

    // Corrupt file with newer mtime (>=64 bytes so stat passes, but magic is corrupt)
    fs.writeFileSync(newerCorruptPath, Buffer.alloc(128, 0x00));

    const beforeHash = fs.readFileSync(olderValidPath).toString('hex');
    const snap = readLatestSkyrimSave(dir);
    const afterHash = fs.readFileSync(olderValidPath).toString('hex');

    expect(snap).not.toBeNull();
    expect(snap?.characterName).toBe('Архимаг Савос');
    expect(snap?.levelOrRank).toBe('45');
    expect(snap?.raceOrFaction).toBe('Данмер');
    // Verify 100% byte-identical read-only safety
    expect(afterHash).toBe(beforeHash);
  });
});
