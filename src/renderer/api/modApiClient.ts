import {
  HOST_MAP,
  type ChatAnswerPayload,
  type GameContextPayload,
  type HostEnv,
  type LocaleCode,
  type ModAuthDeviceResponse,
  type ModCharacterProfile,
  type ModEntitlementResponse,
  type ModMemoryItem,
  type ModMeResponse,
  type ModThreadDetail,
  type ModThreadSummary,
  type PackSlug,
  type ReasoningCode,
  type SiteId,
} from '../../shared/types';

export class ModApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requiredPlan?: string;

  constructor(message: string, status: number, code = 'api_error', requiredPlan?: string) {
    super(message);
    this.name = 'ModApiError';
    this.status = status;
    this.code = code;
    this.requiredPlan = requiredPlan;
  }
}

export interface ModApiClientOptions {
  hostEnv: HostEnv;
  site: SiteId;
  token?: string | null;
  overlayVersion?: string;
  fetchImpl?: typeof fetch;
}

export interface StreamChatParams {
  pack: PackSlug;
  message: string;
  session_id: string;
  reasoning: ReasoningCode;
  locale: LocaleCode;
  profile_slot?: number | null;
  game_context?: GameContextPayload | null;
  signal?: AbortSignal;
  onProgress?: (data: { label: string; step?: string; reasoning?: string }) => void;
  onPing?: (data: { elapsed: number }) => void;
}

export interface SaveProfileInput {
  pack: PackSlug;
  slot: 1 | 2 | 3;
  name: string;
  archetype?: string;
  level?: string;
  gear?: string;
  notes?: string;
  activate?: boolean;
}

/**
 * Pure SSE block parser supporting chunked boundaries across `event:` and `data:` lines.
 */
export function parseSseBlock(rawBlock: string): { event: string; data: unknown } | null {
  const lines = rawBlock.split(/\r?\n/);
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventName = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  const joined = dataLines.join('\n');
  try {
    return {
      event: eventName,
      data: JSON.parse(joined),
    };
  } catch {
    return {
      event: eventName,
      data: joined,
    };
  }
}

const API_ERROR_MESSAGES: Record<string, { ru: string; en: string }> = {
  credentials: {
    ru: 'Ник, e-mail или пароль не подошли.',
    en: 'Incorrect username, email, or password.',
  },
  too_many_requests: {
    ru: 'Слишком много попыток: подождите минуту.',
    en: 'Too many attempts: please wait a minute.',
  },
  forbidden: {
    ru: 'Доступ к аккаунту или устройству закрыт.',
    en: 'Access to this account or device is restricted.',
  },
  device_limit: {
    ru: 'Достигнут лимит привязанных устройств (3). Отвяжите старое устройство в Личном кабинете на сайте.',
    en: 'Linked device limit reached (3). Unlink an old device in your website Account Cabinet.',
  },
  plan_required: {
    ru: 'Нужен активный тариф «Адепт» или выше и остаток зарядов.',
    en: 'An active Adept or Expert plan with positive charge balance is required.',
  },
};

export function humanizeApiErrorCode(code: string, fallbackMessage: string | undefined, locale: LocaleCode = 'ru'): string {
  if (fallbackMessage && fallbackMessage !== code) {
    return fallbackMessage;
  }
  const entry = API_ERROR_MESSAGES[code];
  if (entry) {
    return locale === 'en' ? entry.en : entry.ru;
  }
  return fallbackMessage || code;
}

export class ModApiClient {
  private hostEnv: HostEnv;
  private site: SiteId;
  private token: string | null;
  private locale: LocaleCode;
  private overlayVersion: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ModApiClientOptions & { locale?: LocaleCode }) {
    this.hostEnv = options.hostEnv;
    this.site = options.site;
    this.token = options.token ?? null;
    this.locale = options.locale ?? 'ru';
    this.overlayVersion = options.overlayVersion ?? null;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  public configure(next: Partial<Omit<ModApiClientOptions, 'fetchImpl'> & { locale: LocaleCode }>): void {
    if (next.hostEnv) this.hostEnv = next.hostEnv;
    if (next.site) this.site = next.site;
    if (next.locale) this.locale = next.locale;
    if (next.token !== undefined) this.token = next.token;
    if (next.overlayVersion) this.overlayVersion = next.overlayVersion;
  }

  public getBaseUrl(): string {
    return HOST_MAP[this.hostEnv][this.site];
  }

  public resolveSiteUrl(relativeOrAbsolute: string): string {
    if (!relativeOrAbsolute) return this.getBaseUrl();
    if (/^https?:\/\//i.test(relativeOrAbsolute)) {
      return relativeOrAbsolute;
    }
    const base = this.getBaseUrl().replace(/\/+$/, '');
    const pathPart = relativeOrAbsolute.startsWith('/') ? relativeOrAbsolute : `/${relativeOrAbsolute}`;
    return `${base}${pathPart}`;
  }

  private buildHeaders(withAuth = true, extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extra,
    };
    if (this.overlayVersion) {
      headers['X-Overlay-Version'] = this.overlayVersion;
    }
    if (withAuth && this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    return headers;
  }

  private async requestJson<T>(
    endpoint: string,
    init: RequestInit = {},
    withAuth = true,
  ): Promise<T> {
    const url = `${this.getBaseUrl()}/api/v1/mod${endpoint}`;
    const hasBody = init.body !== undefined;
    const headers = this.buildHeaders(withAuth, {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    });

    const response = await this.fetchImpl(url, {
      ...init,
      headers,
      cache: 'no-store',
    });

    let payload: Record<string, unknown> | null = null;
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }

    if (!response.ok || (payload && payload.ok === false)) {
      const code = typeof payload?.error === 'string' ? payload.error : `http_${response.status}`;
      const rawMsg =
        (typeof payload?.message === 'string' && payload.message) ||
        (typeof payload?.error === 'string' && payload.error) ||
        `HTTP ${response.status}`;
      const message = humanizeApiErrorCode(code, rawMsg, this.locale);
      const requiredPlan = typeof payload?.required_plan === 'string' ? payload.required_plan : undefined;
      throw new ModApiError(message, response.status, code, requiredPlan);
    }

    return (payload ?? {}) as T;
  }

  /**
   * 1. POST /api/v1/mod/auth/device
   */
  public async loginDevice(params: {
    login: string;
    password: string;
    device_hash: string;
    device_name: string;
  }): Promise<ModAuthDeviceResponse> {
    const res = await this.requestJson<ModAuthDeviceResponse>(
      '/auth/device',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      false,
    );
    if (res.token?.value) {
      this.token = res.token.value;
    }
    return res;
  }

  /**
   * 2. POST /api/v1/mod/auth/logout
   */
  public async logout(): Promise<{ ok: boolean }> {
    try {
      return await this.requestJson<{ ok: boolean }>('/auth/logout', { method: 'POST' }, true);
    } finally {
      this.token = null;
    }
  }

  /**
   * 3. GET /api/v1/mod/me
   */
  public async getMe(locale: LocaleCode = 'ru'): Promise<ModMeResponse> {
    return this.requestJson<ModMeResponse>(`/me?locale=${encodeURIComponent(locale)}`, { method: 'GET' });
  }

  /**
   * 4. GET /api/v1/mod/entitlement
   */
  public async getEntitlement(): Promise<ModEntitlementResponse> {
    return this.requestJson<ModEntitlementResponse>('/entitlement', { method: 'GET' });
  }

  /**
   * 5a. POST /api/v1/mod/chat (non-streaming JSON fallback)
   */
  public async chatOnce(params: Omit<StreamChatParams, 'onProgress' | 'onPing'>): Promise<ChatAnswerPayload> {
    const body: Record<string, unknown> = {
      pack: params.pack,
      message: params.message,
      session_id: params.session_id,
      reasoning: params.reasoning,
      locale: params.locale,
    };
    if (params.profile_slot) {
      body.profile_slot = params.profile_slot;
    }
    if (params.game_context) {
      body.game_context = params.game_context;
    }

    return this.requestJson<ChatAnswerPayload>('/chat', {
      method: 'POST',
      body: JSON.stringify(body),
      signal: params.signal,
    });
  }

  /**
   * 5b. POST /api/v1/mod/chat/stream (SSE live stream with progress, ping, done, error)
   */
  public async streamChat(params: StreamChatParams): Promise<ChatAnswerPayload> {
    const url = `${this.getBaseUrl()}/api/v1/mod/chat/stream`;
    const body: Record<string, unknown> = {
      pack: params.pack,
      message: params.message,
      session_id: params.session_id,
      reasoning: params.reasoning,
      locale: params.locale,
    };
    if (params.profile_slot) {
      body.profile_slot = params.profile_slot;
    }
    if (params.game_context) {
      body.game_context = params.game_context;
    }

    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: this.buildHeaders(true, {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      }),
      body: JSON.stringify(body),
      signal: params.signal,
      cache: 'no-store',
    });

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || contentType.includes('application/json')) {
      const text = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }
      if (!response.ok || (parsed && parsed.ok === false) || (parsed && typeof parsed.error === 'string')) {
        const code = typeof parsed?.error === 'string' ? parsed.error : `http_${response.status}`;
        const rawMsg =
          (typeof parsed?.message === 'string' && parsed.message) ||
          (typeof parsed?.error === 'string' && parsed.error) ||
          `HTTP ${response.status}`;
        const msg = humanizeApiErrorCode(code, rawMsg, this.locale);
        const reqPlan = typeof parsed?.required_plan === 'string' ? parsed.required_plan : undefined;
        throw new ModApiError(msg, response.status || 400, code, reqPlan);
      }
      if (parsed && typeof parsed.answer_markdown === 'string') {
        return parsed as unknown as ChatAnswerPayload;
      }
    }

    if (!response.body) {
      throw new ModApiError('Empty SSE stream body', 502, 'empty_stream');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalPayload: ChatAnswerPayload | null = null;

    const processRawBlock = (block: string) => {
      const evt = parseSseBlock(block);
      if (!evt) return;

      if (evt.event === 'progress' && evt.data && typeof evt.data === 'object') {
        const d = evt.data as { label?: string; step?: string; reasoning?: string };
        params.onProgress?.({
          label: String(d.label || ''),
          step: d.step,
          reasoning: d.reasoning,
        });
      } else if (evt.event === 'ping' && evt.data && typeof evt.data === 'object') {
        const d = evt.data as { elapsed?: number };
        params.onPing?.({ elapsed: Number(d.elapsed || 0) });
      } else if (evt.event === 'done' && evt.data && typeof evt.data === 'object') {
        finalPayload = evt.data as ChatAnswerPayload;
      } else if (evt.event === 'error') {
        const d = (evt.data && typeof evt.data === 'object' ? evt.data : {}) as {
          error?: string;
          message?: string;
          status?: number;
        };
        const msg = d.message || d.error || 'Assistant stream error';
        const status = Number(d.status) || 502;
        throw new ModApiError(msg, status, d.error || 'stream_error');
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundaryMatch: RegExpExecArray | null;
        while ((boundaryMatch = /\r?\n\r?\n/.exec(buffer)) !== null) {
          const rawBlock = buffer.slice(0, boundaryMatch.index);
          buffer = buffer.slice(boundaryMatch.index + boundaryMatch[0].length);
          if (rawBlock.trim()) {
            processRawBlock(rawBlock);
          }
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processRawBlock(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    if (!finalPayload) {
      throw new ModApiError('Stream ended before final answer', 502, 'incomplete_stream');
    }

    return finalPayload;
  }

  /**
   * 6a. Threads synchronization (/api/v1/mod/threads*)
   */
  public async listThreads(pack: PackSlug): Promise<ModThreadSummary[]> {
    const res = await this.requestJson<{ ok: boolean; threads: ModThreadSummary[] }>(
      `/threads?pack=${encodeURIComponent(pack)}`,
      { method: 'GET' },
    );
    return Array.isArray(res.threads) ? res.threads : [];
  }

  public async getThread(pack: PackSlug, threadId: string): Promise<ModThreadDetail> {
    const res = await this.requestJson<{ ok: boolean; thread: ModThreadDetail }>(
      `/threads/${encodeURIComponent(threadId)}?pack=${encodeURIComponent(pack)}`,
      { method: 'GET' },
    );
    return res.thread;
  }

  public async deleteThread(pack: PackSlug, threadId: string): Promise<void> {
    await this.requestJson<{ ok: boolean }>(
      `/threads/${encodeURIComponent(threadId)}?pack=${encodeURIComponent(pack)}`,
      { method: 'DELETE' },
    );
  }

  /**
   * 6b. Character profiles (3 slots, Expert tier) (/api/v1/mod/profiles*)
   */
  public async listProfiles(pack: PackSlug): Promise<{
    allowed: boolean;
    max_slots: number;
    profiles: ModCharacterProfile[];
  }> {
    const res = await this.requestJson<{
      ok: boolean;
      allowed: boolean;
      max_slots: number;
      profiles: ModCharacterProfile[];
    }>(`/profiles?pack=${encodeURIComponent(pack)}`, { method: 'GET' });
    return {
      allowed: Boolean(res.allowed),
      max_slots: res.max_slots ?? 3,
      profiles: Array.isArray(res.profiles) ? res.profiles : [],
    };
  }

  public async saveProfile(input: SaveProfileInput): Promise<ModCharacterProfile[]> {
    const res = await this.requestJson<{
      ok: boolean;
      profiles: ModCharacterProfile[];
    }>(`/profiles?pack=${encodeURIComponent(input.pack)}`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return Array.isArray(res.profiles) ? res.profiles : [];
  }

  public async activateProfile(pack: PackSlug, slot: 0 | 1 | 2 | 3): Promise<ModCharacterProfile[]> {
    const res = await this.requestJson<{
      ok: boolean;
      profiles: ModCharacterProfile[];
    }>(`/profiles/${slot}/activate?pack=${encodeURIComponent(pack)}`, {
      method: 'POST',
      body: JSON.stringify({ pack }),
    });
    return Array.isArray(res.profiles) ? res.profiles : [];
  }

  public async deleteProfile(pack: PackSlug, slot: 1 | 2 | 3): Promise<ModCharacterProfile[]> {
    const res = await this.requestJson<{
      ok: boolean;
      profiles: ModCharacterProfile[];
    }>(`/profiles/${slot}?pack=${encodeURIComponent(pack)}`, {
      method: 'DELETE',
    });
    return Array.isArray(res.profiles) ? res.profiles : [];
  }

  /**
   * 6c. Cross-session memory (/api/v1/mod/memory*)
   */
  public async listMemory(pack: PackSlug): Promise<{
    allowed: boolean;
    max_items: number;
    items: ModMemoryItem[];
  }> {
    const res = await this.requestJson<{
      ok: boolean;
      allowed: boolean;
      max_items: number;
      items: ModMemoryItem[];
    }>(`/memory?pack=${encodeURIComponent(pack)}`, { method: 'GET' });
    return {
      allowed: Boolean(res.allowed),
      max_items: res.max_items ?? 25,
      items: Array.isArray(res.items) ? res.items : [],
    };
  }

  public async addMemory(params: {
    pack: PackSlug;
    content: string;
    profile_slot?: number | null;
  }): Promise<ModMemoryItem[]> {
    const body: Record<string, unknown> = {
      pack: params.pack,
      content: params.content,
    };
    if (params.profile_slot) {
      body.profile_slot = params.profile_slot;
    }
    const res = await this.requestJson<{
      ok: boolean;
      items: ModMemoryItem[];
    }>(`/memory?pack=${encodeURIComponent(params.pack)}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return Array.isArray(res.items) ? res.items : [];
  }

  public async deleteMemory(pack: PackSlug, id: number): Promise<ModMemoryItem[]> {
    const res = await this.requestJson<{
      ok: boolean;
      items: ModMemoryItem[];
    }>(`/memory/${id}?pack=${encodeURIComponent(pack)}`, {
      method: 'DELETE',
    });
    return Array.isArray(res.items) ? res.items : [];
  }
}
