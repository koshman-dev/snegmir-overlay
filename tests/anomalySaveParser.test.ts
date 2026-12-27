import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  humanizeAnomalyFaction,
  humanizeAnomalyLocation,
  parseAnomalyMetadataInputs,
  readLatestAnomalyState,
} from '../src/main/parsers/anomalySaveParser';
import { matchGameFromProcessList } from '../src/main/processDetector';

describe('Anomaly / GAMMA Read-Only Save & Log Parser', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts character, faction, rank and latest location from .scoc + X-Ray log', () => {
    const scoc = Buffer.from(
      'character_name = "Стрелок"\nactor_community = "actor_killer"\nrank_name = "Veteran"\nlevel_name = "l01_escape"\n',
      'utf8',
    );
    const logText = [
      '* Loading spawn registry...',
      'level_weathers: level: l01_escape',
      'Changing level...',
      'level_weathers: level: l08_yantar',
      '* Saving game strelok_quicksave_3.scop',
    ].join('\n');

    // When .scoc explicitly sets level_name, it resolves Cordon; without .scoc level, log's LAST level wins
    const withScoc = parseAnomalyMetadataInputs({
      scocBuffer: scoc,
      logText,
      scopFileName: 'strelok_quicksave_3.scop',
    });

    expect(withScoc).not.toBeNull();
    expect(withScoc?.characterName).toBe('Стрелок');
    expect(withScoc?.raceOrFaction).toBe('Наёмники (Mercenaries)');
    expect(withScoc?.levelOrRank).toBe('Veteran');
    expect(withScoc?.location).toBe('Кордон (Cordon)');

    const fromLogOnly = parseAnomalyMetadataInputs({ logText });
    expect(fromLogOnly?.sourceFile).toBe('strelok_quicksave_3.scop');
    expect(fromLogOnly?.location).toBe('Янтарь (Yantar)');
  });

  it('reads Anomaly root folder (appdata/savedgames + appdata/logs) strictly read-only', () => {
    const anomalyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kosh-anomaly-test-'));
    tmpDirs.push(anomalyRoot);

    const savesDir = path.join(anomalyRoot, 'appdata', 'savedgames');
    const logsDir = path.join(anomalyRoot, 'appdata', 'logs');
    fs.mkdirSync(savesDir, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });

    const scopPath = path.join(savesDir, 'Волк - autosave - l07_military.scop');
    fs.writeFileSync(scopPath, Buffer.from('SCOP_BINARY_DATA_PAYLOAD', 'utf8'));

    const logPath = path.join(logsDir, 'xray_raven.log');
    fs.writeFileSync(
      logPath,
      [
        'Starting engine...',
        'actor_community = dolg',
        'level_weathers: level: l07_military',
      ].join('\n'),
      'utf8',
    );

    const snap = readLatestAnomalyState(anomalyRoot);
    expect(snap).not.toBeNull();
    expect(snap?.characterName).toBe('Волк');
    expect(snap?.raceOrFaction).toBe('Долг (Duty)');
    expect(snap?.location).toBe('Армейские склады (Army Warehouses)');
    expect(humanizeAnomalyFaction('monolith')).toBe('Монолит (Monolith)');
    expect(humanizeAnomalyLocation('l10_radar')).toBe('Радар (Radar)');
  });

  it('detects running SkyrimSE.exe and AnomalyDX11AVX.exe from process list', () => {
    const skyrimCsv = '"explorer.exe","1200"\n"SkyrimSE.exe","9420","Console","1","4,120,000 K"';
    expect(matchGameFromProcessList(skyrimCsv)).toEqual({
      processName: 'SkyrimSE.exe',
      site: 'requiembase',
      game: 'skyrim_se',
    });

    const anomalyCsv = '"steam.exe","2100"\n"AnomalyDX11AVX.exe","8812","Console","1","6,500,000 K"';
    expect(matchGameFromProcessList(anomalyCsv)).toEqual({
      processName: 'AnomalyDX11AVX.exe',
      site: 'anomalybase',
      game: 'stalker_anomaly',
    });

    expect(matchGameFromProcessList('"notepad.exe","100"').site).toBeNull();
  });
});
