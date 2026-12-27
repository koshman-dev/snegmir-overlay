import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APP_FOLDER_NAME = 'SnegmirOverlay';

export interface AppPaths {
  baseDir: string;
  appDir: string;
  dataDir: string;
  logsDir: string;
  modelsDir: string;
  legacyRoamingDir: string;
}

/**
 * Разделение бинарников и пользовательских данных на Windows:
 *   %LocalAppData%\SnegmirOverlay\app\   — исполняемые файлы (перезаписываются при обновлении)
 *   %LocalAppData%\SnegmirOverlay\data\  — настройки, DPAPI-токены, кэш, логи, модели whisper.cpp
 */
export function resolveOverlayPaths(env: NodeJS.ProcessEnv = process.env): AppPaths {
  const localAppData =
    env.LOCALAPPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Local');
  const roamingAppData =
    env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');

  const baseDir =
    process.platform === 'win32'
      ? path.join(localAppData, APP_FOLDER_NAME)
      : path.join(os.homedir(), '.local', 'share', APP_FOLDER_NAME);

  const appDir = path.join(baseDir, 'app');
  const dataDir = path.join(baseDir, 'data');

  return {
    baseDir,
    appDir,
    dataDir,
    logsDir: path.join(dataDir, 'logs'),
    modelsDir: path.join(dataDir, 'models'),
    legacyRoamingDir: path.join(roamingAppData, APP_FOLDER_NAME),
  };
}

/**
 * Прозрачная разовая миграция файла состояния из прежнего %AppData%\SnegmirOverlay
 * в новый %LocalAppData%\SnegmirOverlay\data\. Исходный файл не удаляется.
 */
export function migrateLegacyUserData(
  dataDir: string,
  legacyRoamingDir: string,
  stateFileNames: string[] = ['snegmir-overlay-state.json', 'kosh-chat-mod-state.json'],
): boolean {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const fileName of stateFileNames) {
      if (fs.existsSync(path.join(dataDir, fileName))) {
        return false;
      }
    }
    for (const fileName of stateFileNames) {
      const legacyPath = path.join(legacyRoamingDir, fileName);
      if (fs.existsSync(legacyPath)) {
        const targetPath = path.join(dataDir, fileName);
        fs.copyFileSync(legacyPath, targetPath);
        return true;
      }
    }
  } catch {
    // non-fatal: user starts with fresh state
  }
  return false;
}
