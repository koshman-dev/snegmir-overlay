import { ModApiError } from '../api/modApiClient';

export type ChatErrorAction = 'topup' | 'relogin' | 'retry' | null;

export interface ClassifiedChatError {
  message: string;
  action: ChatErrorAction;
}

/** Превращает ошибку чата в понятное сообщение и кнопку действия. */
export function classifyChatError(err: unknown): ClassifiedChatError {
  if (err instanceof ModApiError) {
    if (err.status === 402) {
      return {
        message: 'Тариф закончился или заряды исчерпаны. Пополните баланс на сайте, чтобы продолжить.',
        action: 'topup',
      };
    }
    if (err.status === 401) {
      return {
        message: 'Это устройство отключено от аккаунта или сессия истекла. Войдите заново.',
        action: 'relogin',
      };
    }
    if (err.status >= 500 || err.code === 'incomplete_stream' || err.code === 'empty_stream') {
      return { message: `Сервер временно недоступен (${err.status}). Попробуйте ещё раз.`, action: 'retry' };
    }
    return { message: err.message, action: null };
  }
  const name = (err as { name?: string } | null)?.name;
  const text = err instanceof Error ? err.message : String(err ?? '');
  if (
    name === 'TypeError' ||
    name === 'TimeoutError' ||
    /failed to fetch|network|load failed|terminated|ECONN|socket/i.test(text)
  ) {
    return { message: 'Нет связи с сервером. Проверьте интернет и повторите запрос.', action: 'retry' };
  }
  return { message: text || 'Не удалось выполнить запрос', action: null };
}
