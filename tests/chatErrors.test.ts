import { describe, expect, it } from 'vitest';
import { ModApiError } from '../src/renderer/api/modApiClient';
import { classifyChatError } from '../src/renderer/utils/chatErrors';

describe('classifyChatError', () => {
  it('402 → пополнить', () => {
    expect(classifyChatError(new ModApiError('x', 402, 'payment')).action).toBe('topup');
  });
  it('401 → войти заново', () => {
    expect(classifyChatError(new ModApiError('x', 401, 'unauthorized')).action).toBe('relogin');
  });
  it('обрыв сети → повторить', () => {
    expect(classifyChatError(new TypeError('Failed to fetch')).action).toBe('retry');
    expect(classifyChatError(new ModApiError('boom', 502, 'bad_gateway')).action).toBe('retry');
  });
  it('прочее без действия', () => {
    const res = classifyChatError(new ModApiError('Слишком длинный вопрос', 422, 'validation'));
    expect(res.action).toBeNull();
    expect(res.message).toBe('Слишком длинный вопрос');
  });
});
