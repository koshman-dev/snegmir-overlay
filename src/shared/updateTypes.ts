/** Ответ `GET /api/v1/mod/update` (единый контракт с RequiemBase). */
export interface UpdateInfo {
  version: string;
  minVersion: string | null;
  updateAvailable: boolean;
  forceUpdate: boolean;
  notes: string;
  sha256: string | null;
  size: number | null;
  updatedAt: string | null;
  downloadUrl: string | null;
  pageUrl: string | null;
  announcement: string | null;
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'uptodate'
  | 'available' // есть обновление, ждём нажатия «Обновить сейчас»
  | 'manual' // автоустановка невозможна — только страница загрузки
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'error';

export type ManualReason = 'no_token' | 'no_write_access' | 'not_packaged' | 'no_download';

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  /** Последняя версия на сервере (если известна). */
  latestVersion: string | null;
  force: boolean;
  notes: string;
  /** 0..1 при скачивании. */
  progress: number;
  pageUrl: string | null;
  manualReason: ManualReason | null;
  /** Понятное сообщение для пользователя (ошибка или пояснение). */
  message: string | null;
  /** Серверный баннер. */
  announcement: string | null;
  checkedAt: number | null;
}

export interface HotkeyStatus {
  /** Хоткей, который сейчас реально зарегистрирован (или пытались). */
  hotkey: string;
  registered: boolean;
  /** Хоткей занят другой программой. */
  conflict: boolean;
  /** Что запрашивал пользователь до отката на дефолт. */
  requested: string;
}

export const HOTKEY_CONFLICT_MESSAGE = 'Хоткей занят другой программой — выберите другой в настройках.';
