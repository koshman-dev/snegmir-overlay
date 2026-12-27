import fs from 'node:fs';
import path from 'node:path';
import { nativeImage, NativeImage } from 'electron';

function resolveAssetPath(filename: string): string | null {
  const candidates = [
    path.join(__dirname, '../../build', filename),
    path.join(process.resourcesPath ?? '', filename),
    path.join(process.cwd(), 'build', filename),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

/**
 * Loads the official RequiemBase dragon icon for the system tray.
 */
export function createTrayIcon(): NativeImage {
  const iconPath = resolveAssetPath('tray-icon.png') ?? resolveAssetPath('icon.png');
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img.resize({ width: 16, height: 16, quality: 'best' });
    }
  }
  return nativeImage.createEmpty();
}

/**
 * Loads the official RequiemBase dragon icon for BrowserWindow / taskbar.
 */
export function createWindowIcon(): NativeImage | undefined {
  const iconPath = resolveAssetPath('icon.png') ?? resolveAssetPath('icon.ico');
  if (iconPath) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img;
    }
  }
  return undefined;
}
