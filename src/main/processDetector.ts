import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GameFamily, SiteId } from '../shared/types';

const execFileAsync = promisify(execFile);

export interface ProcessMatch {
  processName: string | null;
  site: SiteId | null;
  game: GameFamily | null;
}

export function matchGameFromProcessList(rawOutput: string): ProcessMatch {
  const lower = rawOutput.toLowerCase();

  // Check Skyrim SE / AE
  if (/\bskyrimse\.exe\b/.test(lower) || /\bskyrimvr\.exe\b/.test(lower)) {
    const match = rawOutput.match(/\b(Skyrim(?:SE|VR)\.exe)\b/i);
    return {
      processName: match ? match[1] : 'SkyrimSE.exe',
      site: 'requiembase',
      game: 'skyrim_se',
    };
  }

  // Check S.T.A.L.K.E.R. Anomaly / GAMMA (AnomalyDX11AVX.exe, AnomalyDX11.exe, AnomalyDX9.exe, AnomalyDX8.exe, AnomalyDX10.exe)
  const anomalyMatch = rawOutput.match(/\b(AnomalyDX[0-9A-Za-z_]*\.exe)\b/i);
  if (anomalyMatch) {
    return {
      processName: anomalyMatch[1],
      site: 'anomalybase',
      game: 'stalker_anomaly',
    };
  }

  return {
    processName: null,
    site: null,
    game: null,
  };
}

/**
 * Safe read-only process list check via Windows `tasklist` (no memory injection, no hooks, zero anti-cheat risk).
 */
export async function detectRunningGameProcess(): Promise<ProcessMatch> {
  if (process.platform !== 'win32') {
    return { processName: null, site: null, game: null };
  }

  try {
    const { stdout } = await execFileAsync('tasklist.exe', ['/NH', '/FO', 'CSV'], {
      timeout: 3500,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    return matchGameFromProcessList(stdout);
  } catch {
    return { processName: null, site: null, game: null };
  }
}
