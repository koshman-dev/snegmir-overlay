import { describe, expect, it, vi } from 'vitest';
import { ModApiClient, ModApiError, humanizeApiErrorCode } from '../src/renderer/api/modApiClient';
import {
  normalizeReplyLinks,
  stripCustomBuilderTags,
  stripMarkdownForSpeech,
} from '../src/renderer/utils/markdown';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of chunks) {
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

describe('ModApiClient (/api/v1/mod/* contract)', () => {
  it('switches hosts between prod and local stand and authenticates device', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === 'http://127.0.0.1:8351/api/v1/mod/auth/device') {
        const parsed = JSON.parse(String(init?.body));
        expect(parsed.device_hash.length).toBeGreaterThanOrEqual(16);
        return jsonResponse({
          ok: true,
          token: { type: 'Bearer', value: 'tok_secret_123', expires_in_days: 365 },
          user: { id: 7, nick: 'Dovahkiin' },
          device: { id: 2, name: 'KoshChatMod PC', limit: 3 },
          site: 'requiembase',
        });
      }
      if (url === 'http://127.0.0.1:8351/api/v1/mod/me?locale=ru') {
        const headers = init?.headers as Record<string, string>;
        expect(headers.Authorization).toBe('Bearer tok_secret_123');
        return jsonResponse({
          ok: true,
          site: 'requiembase',
          user: { id: 7, nick: 'Dovahkiin' },
          device: { id: 2, name: 'KoshChatMod PC' },
          plan: { code: 'dragon_pro', name: 'Эксперт', until: '2027-01-25 12:00:00' },
          balance: { charges: 480.5, total: 1000, percent: 48 },
          features: {
            web_chat: true,
            reasoning_low: true,
            reasoning_high: true,
            game_mod: true,
            game_context: true,
            game_voice: true,
            game_memory: true,
            character_profiles: 3,
          },
          reasoning_options: [
            { code: 'none', label: 'Обычный режим', allowed: true },
            { code: 'low', label: 'Лёгкое рассуждение', allowed: true },
            { code: 'high', label: 'Глубокое рассуждение', allowed: true },
          ],
          packs: [{ slug: 'rfab', short: 'RFAB', ready: true }],
        });
      }
      if (url === 'http://127.0.0.1:8351/api/v1/mod/auth/logout') {
        return jsonResponse({ ok: true });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const client = new ModApiClient({
      hostEnv: 'local',
      site: 'requiembase',
      fetchImpl: mockFetch,
    });

    expect(client.getBaseUrl()).toBe('http://127.0.0.1:8351');
    expect(client.resolveSiteUrl('/rfab/bosses/grom')).toBe('http://127.0.0.1:8351/rfab/bosses/grom');

    const auth = await client.loginDevice({
      login: 'Dovahkiin',
      password: 'secret',
      device_hash: '0123456789abcdef0123456789abcdef',
      device_name: 'KoshChatMod PC',
    });
    expect(auth.token.value).toBe('tok_secret_123');

    const me = await client.getMe('ru');
    expect(me.plan?.code).toBe('dragon_pro');
    expect(me.features.character_profiles).toBe(3);

    await client.logout();
    client.configure({ hostEnv: 'prod', site: 'anomalybase' });
    expect(client.getBaseUrl()).toBe('https://anomalybase.ru');
  });

  it('streams SSE events (progress, ping, done) with real PHP associative entities object and handles event: error', async () => {
    const progressSteps: string[] = [];
    const pings: number[] = [];

    let returnErrorStream = false;
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe('http://127.0.0.1:8350/api/v1/mod/chat/stream');
      if (returnErrorStream) {
        return sseResponse([
          'event: ping\ndata: {"elapsed":0.1}\n\n',
          'event: error\ndata: {"error":"Generation limit reached","status":429}\n\n',
        ]);
      }

      const body = JSON.parse(String(init?.body));
      expect(body.pack).toBe('gamma');
      expect(body.profile_slot).toBe(1);
      expect(body.game_context.location).toBe('Янтарь (Yantar)');

      return sseResponse([
        'event: ping\ndata: {"elapsed":0.1}\n\nevent: prog',
        'ress\ndata: {"label":"Ищу снаряжение в базе GAMMA…","step":"search"}\n\n',
        'event: done\ndata: {"session_id":"thr-1","answer_markdown":"Возьмите [Пси-блокаду](/gamma/items/psy-block).","entities":{"psy-block":{"slug":"psy-block","name":"Пси-блокада","url":"/gamma/items/psy-block"}},"sources":[{"title":"Пси-блокада","url":"/gamma/items/psy-block"},{"title":"Янтарь","url":"/gamma/locations/yantar"}],"balance":{"charges":479.8,"total":1000,"percent":48,"debit":0.7}}\n\n',
      ]);
    });

    const client = new ModApiClient({
      hostEnv: 'local',
      site: 'anomalybase',
      token: 'bearer_ab_1',
      fetchImpl: mockFetch,
    });

    const res = await client.streamChat({
      pack: 'gamma',
      message: 'Что взять в X-16?',
      session_id: 'thr-1',
      reasoning: 'low',
      locale: 'ru',
      profile_slot: 1,
      game_context: {
        game: 'stalker_anomaly',
        pack: 'gamma',
        character_name: 'Стрелок',
        location: 'Янтарь (Yantar)',
      },
      onProgress: (p) => progressSteps.push(p.label),
      onPing: (p) => pings.push(p.elapsed),
    });

    expect(pings).toEqual([0.1]);
    expect(progressSteps).toEqual(['Ищу снаряжение в базе GAMMA…']);
    expect(res.answer_markdown).toContain('Пси-блокаду');
    expect(res.balance?.charges).toBe(479.8);

    // Deduplicate associative entities map + sources array
    const links = normalizeReplyLinks(res.entities, res.sources, (u) => client.resolveSiteUrl(u));
    expect(links).toEqual([
      {
        key: 'psy-block',
        label: 'Пси-блокада',
        url: 'http://127.0.0.1:8350/gamma/items/psy-block',
      },
      {
        key: 'http://127.0.0.1:8350/gamma/locations/yantar',
        label: 'Янтарь',
        url: 'http://127.0.0.1:8350/gamma/locations/yantar',
      },
    ]);

    // Test SSE event: error handling
    returnErrorStream = true;
    await expect(
      client.streamChat({
        pack: 'gamma',
        message: 'Повтор',
        session_id: 'thr-1',
        reasoning: 'none',
        locale: 'ru',
      }),
    ).rejects.toMatchObject({
      status: 429,
      message: 'Generation limit reached',
    } satisfies Partial<ModApiError>);
  });

  it('humanizes bare AnomalyBase error codes (credentials / too_many_requests) and cleans markdown for TTS', async () => {
    expect(humanizeApiErrorCode('credentials', 'credentials', 'ru')).toBe('Ник, e-mail или пароль не подошли.');
    expect(humanizeApiErrorCode('too_many_requests', undefined, 'en')).toBe('Too many attempts: please wait a minute.');

    const rawMd = '[[tabs]][[tab:Оружие]]Возьмите **Вутрад** ([карточка](/rfab/items/wuuthrad)).[[/tab]][[/tabs]]';
    expect(stripCustomBuilderTags(rawMd)).toContain('#### Оружие');
    expect(stripMarkdownForSpeech(rawMd)).toBe('Оружие Возьмите Вутрад (карточка).');
  });

  it('surfaces 403 plan_required and supports threads, profiles and memory CRUD', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/chat/stream')) {
        return jsonResponse(
          {
            ok: false,
            error: 'plan_required',
            required_plan: 'dragon_plus',
            message: 'Нужен тариф «Адепт» или выше.',
          },
          403,
        );
      }
      if (url.includes('/threads?pack=rfab') && method === 'GET') {
        return jsonResponse({
          ok: true,
          threads: [
            {
              id: 't-1',
              pack: 'rfab',
              locale: 'ru',
              title: 'Как пробить Грома?',
              profile_slot: 1,
              updated_at: '2026-12-26 12:00:00',
              message_count: 2,
            },
          ],
        });
      }
      if (url.includes('/profiles?pack=rfab') && method === 'POST') {
        return jsonResponse({
          ok: true,
          profiles: [
            {
              slot: 1,
              name: 'Рагнар',
              archetype: 'Норд',
              level: '24',
              gear: 'Вутрад',
              notes: '',
              is_active: 1,
            },
          ],
        });
      }
      if (url.includes('/memory?pack=rfab') && method === 'POST') {
        return jsonResponse({
          ok: true,
          items: [
            {
              id: 10,
              content: 'Играю без магии',
              profile_slot: 1,
              source: 'user',
              updated_at: '2026-12-26 12:01:00',
            },
          ],
        });
      }
      return jsonResponse({ ok: true, items: [], profiles: [] });
    });

    const client = new ModApiClient({
      hostEnv: 'local',
      site: 'requiembase',
      token: 'tok_1',
      fetchImpl: mockFetch,
    });

    await expect(
      client.streamChat({
        pack: 'rfab',
        message: 'Тест',
        session_id: 's1',
        reasoning: 'none',
        locale: 'ru',
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'plan_required',
      requiredPlan: 'dragon_plus',
    } satisfies Partial<ModApiError>);

    const threads = await client.listThreads('rfab');
    expect(threads).toHaveLength(1);
    expect(threads[0].title).toBe('Как пробить Грома?');

    const profiles = await client.saveProfile({
      pack: 'rfab',
      slot: 1,
      name: 'Рагнар',
      archetype: 'Норд',
      level: '24',
      gear: 'Вутрад',
      activate: true,
    });
    expect(profiles[0].name).toBe('Рагнар');

    const mem = await client.addMemory({
      pack: 'rfab',
      content: 'Играю без магии',
      profile_slot: 1,
    });
    expect(mem[0].content).toBe('Играю без магии');
  });
});
