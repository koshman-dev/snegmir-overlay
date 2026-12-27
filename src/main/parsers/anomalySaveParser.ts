import fs from 'node:fs';
import path from 'node:path';
import type { ParsedSaveSnapshot } from '../../shared/types';
import { formatTimestamp } from './skyrimEssParser';

const ANOMALY_LEVEL_MAP: Record<string, string> = {
  k00_marsh: 'Болота (Great Swamps)',
  l01_escape: 'Кордон (Cordon)',
  k01_darkscape: 'Тёмная лощина (Darkscape)',
  l02_garbage: 'Свалка (Garbage)',
  l03_agroprom: 'НИИ «Агропром» (Agroprom)',
  l03u_agr_underground: 'Подземелья «Агропрома»',
  l04_darkvalley: 'Тёмная долина (Dark Valley)',
  l04u_labx18: 'Лаборатория X-18',
  l05_bar: 'Бар «100 рентген» / Росток (Rostok)',
  l06_rostok: 'Дикая территория (Wild Territory)',
  l07_military: 'Армейские склады (Army Warehouses)',
  l08_yantar: 'Янтарь (Yantar)',
  l08u_brainlab: 'Лаборатория X-16',
  l09_deadcity: 'Мёртвый город (Dead City)',
  l10_limansk: 'Лиманск (Limansk)',
  l10_radar: 'Радар (Radar)',
  l10u_bunker: 'Лаборатория X-19 (Бункер Радара)',
  l10_red_forest: 'Рыжий лес (Red Forest)',
  l11_hospital: 'Госпиталь (Deserted Hospital)',
  l11_pripyat: 'Центральная Припять (Pripyat)',
  l12_stancia: 'ЧАЭС — Юг (CNPP South)',
  l12_stancia_2: 'ЧАЭС — Север (CNPP North)',
  l12u_sarcofag: 'Саркофаг (Sarcophagus)',
  l12u_control_monolith: 'Управление Монолитом',
  l13_generators: 'Генераторы (Generators)',
  l13u_warlab: 'Военная лаборатория',
  zaton: 'Затон (Zaton)',
  jupiter: 'Окрестности «Юпитера» (Jupiter)',
  jupiter_underground: 'Путепровод «Припять-1»',
  pripyat: 'Восточная Припять (Outskirts)',
  labx8: 'Лаборатория X-8',
  k02_trucks_cemetery: 'Кладбище техники (Truck Cemetery)',
  y04_pole: 'Поляна (Meadow)',
  fake_start: 'Меню создания персонажа',
};

const ANOMALY_FACTION_MAP: Record<string, string> = {
  stalker: 'Одиночки (Loners)',
  actor_stalker: 'Одиночки (Loners)',
  dolg: 'Долг (Duty)',
  actor_dolg: 'Долг (Duty)',
  freedom: 'Свобода (Freedom)',
  actor_freedom: 'Свобода (Freedom)',
  csky: 'Чистое Небо (Clear Sky)',
  actor_csky: 'Чистое Небо (Clear Sky)',
  ecolog: 'Экологи (Ecologists)',
  actor_ecolog: 'Экологи (Ecologists)',
  killer: 'Наёмники (Mercenaries)',
  actor_killer: 'Наёмники (Mercenaries)',
  army: 'Военные (Military)',
  actor_army: 'Военные (Military)',
  bandit: 'Бандиты (Bandits)',
  actor_bandit: 'Бандиты (Bandits)',
  monolith: 'Монолит (Monolith)',
  actor_monolith: 'Монолит (Monolith)',
  renegade: 'Ренегаты (Renegades)',
  actor_renegade: 'Ренегаты (Renegades)',
  greh: 'Грех (Sin)',
  actor_greh: 'Грех (Sin)',
  isg: 'ИИГ (UNISG)',
  actor_isg: 'ИИГ (UNISG)',
  zombied: 'Зомбированные',
};

export function humanizeAnomalyLocation(rawLevel: string): string {
  const key = rawLevel.trim().toLowerCase();
  if (!key) return '';
  return ANOMALY_LEVEL_MAP[key] ?? rawLevel.trim();
}

export function humanizeAnomalyFaction(rawFaction: string): string {
  const key = rawFaction.trim().toLowerCase();
  if (!key) return '';
  return ANOMALY_FACTION_MAP[key] ?? rawFaction.trim();
}

export interface RawAnomalyData {
  characterName?: string;
  faction?: string;
  rank?: string;
  location?: string;
  saveFile?: string;
  modifiedAtMs?: number;
}

/**
 * Pure parser for Anomaly / GAMMA `.scoc` companion text/binary metadata, `.scop` strings and X-Ray `.log` content.
 * Strictly deterministic and safe on arbitrary binary/text buffers.
 */
export function parseAnomalyMetadataInputs(inputs: {
  logText?: string;
  scocBuffer?: Buffer;
  scopFileName?: string;
  modifiedAtMs?: number;
}): ParsedSaveSnapshot | null {
  let characterName = '';
  let faction = '';
  let rank = '';
  let location = '';
  let sourceFile = inputs.scopFileName ?? '';

  // 1. Inspect companion .scoc buffer (Anomaly writes Lua/key-value metadata or printable tokens in .scoc)
  if (inputs.scocBuffer && inputs.scocBuffer.length > 0) {
    const text = decodePrintableText(inputs.scocBuffer);
    characterName = matchFirst(text, [
      /(?:character_name|player_name|actor_name|user_name|name)\s*[=:]\s*["']?([^"'\r\n,;]{2,48})["']?/i,
    ]) || characterName;

    const rawFaction = matchFirst(text, [
      /(?:faction|community|player_community|actor_community)\s*[=:]\s*["']?([a-z_]{3,32})["']?/i,
      /\b(actor_(?:stalker|dolg|freedom|csky|ecolog|killer|army|bandit|monolith|renegade|greh|isg))\b/i,
    ]);
    if (rawFaction) faction = humanizeAnomalyFaction(rawFaction);

    const rawLevel = matchFirst(text, [
      /(?:level_name|level|location)\s*[=:]\s*["']?([a-z0-9_]{3,40})["']?/i,
      /\b(k00_marsh|k01_darkscape|k02_trucks_cemetery|l\d{2}u?_[a-z0-9_]+|zaton|jupiter|jupiter_underground|pripyat|labx8|y04_pole)\b/i,
    ]);
    if (rawLevel) location = humanizeAnomalyLocation(rawLevel);

    rank = matchFirst(text, [
      /(?:rank_name|rank)\s*[=:]\s*["']?([a-zA-Zа-яА-ЯёЁ0-9 _-]{1,32})["']?/i,
    ]) || rank;
  }

  // 2. Inspect X-Ray / Anomaly console log (take the LAST occurrences in session log!)
  if (inputs.logText) {
    const log = inputs.logText;

    // Extract loaded/saved .scop file name from log if not provided
    const lastScopInLog = matchLast(
      log,
      /(?:Saving game|Loading game|load_game|save_game|savedgames[\\/]|["'])\s*([a-zA-Z0-9а-яА-ЯёЁ _.-]+\.scop)/gi,
      1,
    ) || matchLast(log, /([a-zA-Z0-9а-яА-ЯёЁ_.-]+\.scop)/gi, 1);
    if (!sourceFile && lastScopInLog) {
      sourceFile = path.basename(lastScopInLog.trim());
    }

    // Extract level transitions: `level_weathers: level: l01_escape`, `Loading level l05_bar`, `Changing level to ...`
    const lastLevelInLog = matchLast(
      log,
      /\b(k00_marsh|k01_darkscape|k02_trucks_cemetery|l\d{2}u?_[a-z0-9_]+|zaton|jupiter|jupiter_underground|pripyat|labx8|y04_pole)\b/gi,
    );
    if (!location && lastLevelInLog) {
      location = humanizeAnomalyLocation(lastLevelInLog);
    }

    // Extract actor faction from Anomaly/GAMMA script logs (`actor_community = stalker`, `community: dolg`, etc.)
    const lastFactionInLog = matchLast(
      log,
      /(?:actor_community|player_community|faction|community)\s*[=:]\s*["']?(actor_[a-z]+|stalker|dolg|freedom|csky|ecolog|killer|army|bandit|monolith|renegade|greh|isg)["']?/gi,
      1,
    );
    if (!faction && lastFactionInLog) {
      faction = humanizeAnomalyFaction(lastFactionInLog);
    }

    // Extract character name from Anomaly log (`character_name = ...`, `Actor name: ...`, or user_name)
    const lastNameInLog = matchLast(
      log,
      /(?:character_name|actor_name|player_name)\s*[=:]\s*["']?([^"'\r\n[\]]{2,48})["']?/gi,
      1,
    );
    if (!characterName && lastNameInLog) {
      characterName = lastNameInLog.trim();
    }
  }

  // 3. Extract hints from `.scop` filename (e.g., `strelok - autosave - cordon.scop` or `ivan_quicksave_1.scop`)
  if (sourceFile) {
    const base = sourceFile.replace(/\.(scop|scoc)$/i, '').trim();

    if (!location) {
      for (const code of Object.keys(ANOMALY_LEVEL_MAP)) {
        if (base.toLowerCase().includes(code)) {
          location = humanizeAnomalyLocation(code);
          break;
        }
      }
    }

    if (!faction) {
      for (const code of Object.keys(ANOMALY_FACTION_MAP)) {
        if (new RegExp(`(?:^|[\\s_-])${code}(?:$|[\\s_-])`, 'i').test(base)) {
          faction = humanizeAnomalyFaction(code);
          break;
        }
      }
    }

    if (!characterName) {
      // Common Anomaly save format: `<user_or_char> - <type>` or `<char>_autosave`
      const parts = base.split(/\s+-\s+/);
      if (parts.length >= 2 && !/^(autosave|quicksave|save|ironman)$/i.test(parts[0].trim())) {
        characterName = parts[0].trim();
      } else {
        const prefixMatch = base.match(/^([a-zA-Zа-яА-ЯёЁ0-9 ]{2,32}?)[_-](?:autosave|quicksave|sleep|campfire|save)/i);
        if (prefixMatch && prefixMatch[1]) {
          characterName = prefixMatch[1].trim();
        }
      }
    }
  }

  if (!sourceFile && !location && !characterName && !faction) {
    return null;
  }

  const modifiedAtMs = inputs.modifiedAtMs ?? Date.now();
  return {
    game: 'stalker_anomaly',
    sourceFile: sourceFile || 'anomaly.log',
    characterName: characterName || 'Сталкер',
    raceOrFaction: faction,
    levelOrRank: rank,
    location,
    saveTime: formatTimestamp(modifiedAtMs),
    modifiedAtMs,
  };
}

function decodePrintableText(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(buf).replace(/\0+/g, ' ');
  } catch {
    return buf.toString('utf8').replace(/\0+/g, ' ');
  }
}

function matchFirst(text: string, patterns: RegExp[]): string {
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && m[1]) {
      return m[1].trim();
    }
  }
  return '';
}

function matchLast(text: string, rxGlobal: RegExp, groupIdx = 1): string {
  let last = '';
  let match: RegExpExecArray | null;
  const clone = new RegExp(rxGlobal.source, rxGlobal.flags.includes('g') ? rxGlobal.flags : `${rxGlobal.flags}g`);
  while ((match = clone.exec(text)) !== null) {
    const candidate = match[groupIdx] ?? match[0];
    if (candidate) last = candidate.trim();
  }
  return last;
}

/**
 * Strictly READ-ONLY inspection of Anomaly / GAMMA directory.
 * Accepts either root Anomaly folder (containing `appdata/savedgames` & `appdata/logs`),
 * `appdata` folder directly, or `savedgames` folder directly.
 */
export function readLatestAnomalyState(configuredDir: string): ParsedSaveSnapshot | null {
  if (!configuredDir || !fs.existsSync(configuredDir)) {
    return null;
  }

  const { savesDir, logsDir } = resolveAnomalySubdirs(configuredDir);

  let newestScop: { fullPath: string; name: string; mtimeMs: number } | null = null;
  if (savesDir && fs.existsSync(savesDir)) {
    try {
      const entries = fs.readdirSync(savesDir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile() || !e.name.toLowerCase().endsWith('.scop')) continue;
        const fullPath = path.join(savesDir, e.name);
        const stat = fs.statSync(fullPath);
        if (stat.size > 0 && (!newestScop || stat.mtimeMs > newestScop.mtimeMs)) {
          newestScop = { fullPath, name: e.name, mtimeMs: stat.mtimeMs };
        }
      }
    } catch {
      // ignore
    }
  }

  let scocBuffer: Buffer | undefined;
  if (newestScop) {
    const scocPath = newestScop.fullPath.replace(/\.scop$/i, '.scoc');
    if (fs.existsSync(scocPath)) {
      scocBuffer = readTailReadOnly(scocPath, 64 * 1024);
    } else {
      // Read first 16 KB of .scop read-only for printable tokens if .scoc is absent
      scocBuffer = readHeadReadOnly(newestScop.fullPath, 16 * 1024);
    }
  }

  let logText: string | undefined;
  let newestLogMtime = 0;
  if (logsDir && fs.existsSync(logsDir)) {
    try {
      const entries = fs.readdirSync(logsDir, { withFileTypes: true });
      let newestLog: { fullPath: string; mtimeMs: number } | null = null;
      for (const e of entries) {
        if (!e.isFile() || !e.name.toLowerCase().endsWith('.log')) continue;
        const fullPath = path.join(logsDir, e.name);
        const stat = fs.statSync(fullPath);
        if (stat.size > 0 && (!newestLog || stat.mtimeMs > newestLog.mtimeMs)) {
          newestLog = { fullPath, mtimeMs: stat.mtimeMs };
        }
      }
      if (newestLog) {
        newestLogMtime = newestLog.mtimeMs;
        const tail = readTailReadOnly(newestLog.fullPath, 128 * 1024);
        if (tail) {
          logText = decodePrintableText(tail);
        }
      }
    } catch {
      // ignore
    }
  }

  const modifiedAtMs = Math.max(newestScop?.mtimeMs ?? 0, newestLogMtime) || Date.now();
  return parseAnomalyMetadataInputs({
    logText,
    scocBuffer,
    scopFileName: newestScop?.name,
    modifiedAtMs,
  });
}

function resolveAnomalySubdirs(dir: string): { savesDir: string | null; logsDir: string | null } {
  const baseName = path.basename(dir).toLowerCase();
  if (baseName === 'savedgames') {
    const parent = path.dirname(dir);
    return {
      savesDir: dir,
      logsDir: path.join(parent, 'logs'),
    };
  }
  if (baseName === 'logs') {
    const parent = path.dirname(dir);
    return {
      savesDir: path.join(parent, 'savedgames'),
      logsDir: dir,
    };
  }
  if (baseName === 'appdata') {
    return {
      savesDir: path.join(dir, 'savedgames'),
      logsDir: path.join(dir, 'logs'),
    };
  }
  return {
    savesDir: path.join(dir, 'appdata', 'savedgames'),
    logsDir: path.join(dir, 'appdata', 'logs'),
  };
}

function readHeadReadOnly(filePath: string, maxBytes: number): Buffer | undefined {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(filePath);
    const len = Math.min(stat.size, maxBytes);
    if (len <= 0) return undefined;
    fd = fs.openSync(filePath, fs.constants.O_RDONLY);
    const buf = Buffer.alloc(len);
    const read = fs.readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, read);
  } catch {
    return undefined;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

function readTailReadOnly(filePath: string, maxBytes: number): Buffer | undefined {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(filePath);
    const len = Math.min(stat.size, maxBytes);
    if (len <= 0) return undefined;
    const start = Math.max(0, stat.size - len);
    fd = fs.openSync(filePath, fs.constants.O_RDONLY);
    const buf = Buffer.alloc(len);
    const read = fs.readSync(fd, buf, 0, len, start);
    return buf.subarray(0, read);
  } catch {
    return undefined;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}
