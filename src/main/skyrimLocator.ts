import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SkyrimDiscoveryResult } from '../shared/voiceTypes';

const COMMON_DRIVES = ['C:', 'D:', 'E:', 'F:', 'G:'];

function safeExists(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function hasEssFiles(dir: string): boolean {
  try {
    if (!fs.existsSync(dir)) return false;
    const entries = fs.readdirSync(dir);
    return entries.some((name) => name.toLowerCase().endsWith('.ess'));
  } catch {
    return false;
  }
}

function readSteamLibraryFolders(): string[] {
  const libs = new Set<string>();
  const vdfCandidates = [
    path.join('C:', 'Program Files (x86)', 'Steam', 'steamapps', 'libraryfolders.vdf'),
    path.join('C:', 'Program Files', 'Steam', 'steamapps', 'libraryfolders.vdf'),
    path.join('D:', 'Steam', 'steamapps', 'libraryfolders.vdf'),
    path.join('D:', 'SteamLibrary', 'steamapps', 'libraryfolders.vdf'),
  ];

  for (const vdfPath of vdfCandidates) {
    if (!safeExists(vdfPath)) continue;
    try {
      const content = fs.readFileSync(vdfPath, 'utf8');
      const regex = /"path"\s+"([^"]+)"/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) {
        const raw = match[1].replace(/\\\\/g, '\\').trim();
        if (raw) libs.add(raw);
      }
    } catch {
      // ignore
    }
  }
  return Array.from(libs);
}

function detectPackFromString(input: string): 'rfab' | 'rfab-respect' | 'rfad' | null {
  const lower = input.toLowerCase();
  if (lower.includes('rfad')) return 'rfad';
  if (lower.includes('respect')) return 'rfab-respect';
  if (lower.includes('rfab')) return 'rfab';
  return null;
}

export function discoverSkyrimEnvironment(documentsDir?: string): SkyrimDiscoveryResult {
  let skyrimInstallDir: string | null = null;
  let suggestedPack: 'rfab' | 'rfab-respect' | 'rfad' | null = null;

  // 1. Search SkyrimSE.exe in Steam libraries and common paths
  const installCandidates: string[] = [];
  for (const lib of readSteamLibraryFolders()) {
    installCandidates.push(path.join(lib, 'steamapps', 'common', 'Skyrim Special Edition'));
  }
  for (const drive of COMMON_DRIVES) {
    installCandidates.push(
      path.join(drive, '\\Program Files (x86)', 'Steam', 'steamapps', 'common', 'Skyrim Special Edition'),
      path.join(drive, '\\SteamLibrary', 'steamapps', 'common', 'Skyrim Special Edition'),
      path.join(drive, '\\The Elder Scrolls V Skyrim - Special Edition'),
      path.join(drive, '\\Games', 'Skyrim Special Edition'),
      path.join(drive, '\\Skyrim Special Edition'),
    );
  }

  for (const candidate of installCandidates) {
    if (safeExists(path.join(candidate, 'SkyrimSE.exe'))) {
      skyrimInstallDir = candidate;
      break;
    }
  }

  // 2. Search save folders: Documents, OneDrive Documents, and MO2 profiles
  const docs = documentsDir || path.join(os.homedir(), 'Documents');
  const saveCandidateMap = new Map<string, { path: string; hasEss: boolean; label: string }>();

  const addSaveCandidate = (dir: string, label: string) => {
    const normalized = path.normalize(dir);
    if (saveCandidateMap.has(normalized.toLowerCase())) return;
    if (!safeExists(normalized)) return;
    const hasEss = hasEssFiles(normalized);
    saveCandidateMap.set(normalized.toLowerCase(), { path: normalized, hasEss, label });
    if (!suggestedPack) {
      suggestedPack = detectPackFromString(normalized);
    }
  };

  addSaveCandidate(
    path.join(docs, 'My Games', 'Skyrim Special Edition', 'Saves'),
    'Документы (Skyrim SE)',
  );
  addSaveCandidate(
    path.join(os.homedir(), 'OneDrive', 'Documents', 'My Games', 'Skyrim Special Edition', 'Saves'),
    'OneDrive / Документы',
  );

  // Check %LocalAppData%\ModOrganizer\*\profiles\*\saves
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const mo2Root = path.join(localAppData, 'ModOrganizer');
  if (safeExists(mo2Root)) {
    try {
      for (const instance of fs.readdirSync(mo2Root)) {
        const profilesDir = path.join(mo2Root, instance, 'profiles');
        if (!safeExists(profilesDir)) continue;
        for (const profile of fs.readdirSync(profilesDir)) {
          const savesDir = path.join(profilesDir, profile, 'saves');
          addSaveCandidate(savesDir, `MO2: ${instance} / ${profile}`);
        }
      }
    } catch {
      // ignore
    }
  }

  const saveCandidates = Array.from(saveCandidateMap.values()).sort((a, b) => Number(b.hasEss) - Number(a.hasEss));
  const bestSave = saveCandidates[0]?.path ?? null;

  return {
    skyrimInstallDir,
    savesDir: bestSave,
    saveCandidates,
    suggestedPack,
  };
}
