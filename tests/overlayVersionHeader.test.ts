import { describe, expect, it, vi } from 'vitest';
import { ModApiClient } from '../src/renderer/api/modApiClient';

describe('X-Overlay-Version', () => {
  it('передаётся в каждом запросе, включая логин и стрим', async () => {
    const calls: Array<Record<string, string>> = [];
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(init?.headers as Record<string, string>);
      return new Response(JSON.stringify({ ok: true, threads: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const client = new ModApiClient({ hostEnv: 'prod', site: 'requiembase', token: 't', overlayVersion: '0.9.0-beta.3', fetchImpl });
    await client.listThreads('rfab');
    await client.loginDevice({ login: 'a', password: 'b', device_hash: 'h'.repeat(32), device_name: 'x' });
    expect(calls).toHaveLength(2);
    for (const h of calls) {
      expect(h['X-Overlay-Version']).toBe('0.9.0-beta.3');
    }
  });

  it('configure обновляет версию', async () => {
    let seen = '';
    const fetchImpl = (async (_u: string, init?: RequestInit) => {
      seen = (init?.headers as Record<string, string>)['X-Overlay-Version'];
      return new Response('{"ok":true,"threads":[]}', { status: 200 });
    }) as unknown as typeof fetch;
    const client = new ModApiClient({ hostEnv: 'prod', site: 'requiembase', fetchImpl });
    client.configure({ overlayVersion: '1.2.3' });
    await client.listThreads('rfab');
    expect(seen).toBe('1.2.3');
  });
});
