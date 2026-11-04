import { describe, expect, it, vi } from 'vitest';
import { handle } from '../../worker/src/index';
import type { Activity } from '../domain/types';
import { buildAuthorizeUrl, exchangeCode, StravaApi, StravaError } from './client';
import { mapStravaActivity } from './mapping';
import { syncStrava } from './sync';

const run = (id: number, date: string, km = 10, extra: Record<string, unknown> = {}) => ({ id, name: `Course ${id}`, sport_type: 'Run', type: 'Run', start_date: `${date}T07:00:00Z`, start_date_local: `${date}T08:00:00Z`, distance: km * 1000, moving_time: km * 330, elapsed_time: km * 340, average_heartrate: 150, max_heartrate: 170, total_elevation_gain: 40, ...extra });

function fakeApi(pages: any[][], details: Record<number, any> = {}) {
  const calls: string[] = [];
  const f = vi.fn(async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    if (u.pathname.endsWith('/athlete/activities')) {
      const page = Number(u.searchParams.get('page'));
      return new Response(JSON.stringify(pages[page - 1] ?? []), { status: 200 });
    }
    const m = u.pathname.match(/activities\/(\d+)$/);
    if (m) return new Response(JSON.stringify(details[Number(m[1])] ?? {}), { status: 200 });
    return new Response('{}', { status: 404 });
  });
  return { api: new StravaApi(async () => 'tok', 'https://auth.example', f as unknown as typeof fetch), calls, f };
}

describe('mapping Strava', () => {
  it('convertit une course et ignore les autres sports', () => {
    const r = mapStravaActivity(run(1, '2026-10-01', 12, { workout_type: 1, average_cadence: 86 }), 'strava_api');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.activity.id).toBe('strava:1');
    expect(r.activity.isRace).toBe(true);
    expect(r.activity.avgCadenceSpm).toBe(172);
    expect(r.activity.localDate).toBe('2026-10-01');
    expect(mapStravaActivity({ ...run(2, '2026-10-01'), sport_type: 'Ride', type: 'Ride' }, 'strava_api').ok).toBe(false);
    expect(mapStravaActivity({ ...run(3, '2026-10-01'), sport_type: 'Walk', type: 'Walk' }, 'strava_api').ok).toBe(false);
  });
});

describe('OAuth', () => {
  it('construit l’URL d’autorisation sans secret', () => {
    const u = new URL(buildAuthorizeUrl('12345', 'https://hugo801104.github.io/marathon-nantes-2027/', 'abc'));
    expect(u.searchParams.get('scope')).toBe('read,activity:read_all');
    expect(u.searchParams.get('client_id')).toBe('12345');
    expect(u.toString()).not.toMatch(/secret/i);
  });
  it('échange le code via le service d’authentification', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 99, athlete: { id: 7 } }), { status: 200 }));
    const t = await exchangeCode('https://auth.example/', 'code123', f as unknown as typeof fetch);
    expect(t.athlete?.id).toBe(7);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://auth.example/token');
  });
  it('renouvelle le jeton une fois en cas de 401', async () => {
    let n = 0;
    const tokens: boolean[] = [];
    const f = vi.fn(async () => (n++ === 0 ? new Response('{}', { status: 401 }) : new Response('[]', { status: 200 })));
    const api = new StravaApi(async (force) => { tokens.push(!!force); return 'tok'; }, 'https://auth.example', f as unknown as typeof fetch);
    await api.listActivities(0, 1);
    expect(tokens).toEqual([false, true]);
  });
});

describe('synchronisation', () => {
  it('importe les courses, ignore le vélo, récupère les détails', async () => {
    const { api } = fakeApi([[run(1, '2026-10-01'), { ...run(2, '2026-10-02'), sport_type: 'Ride', type: 'Ride' }, run(3, '2026-10-03')]], {
      1: run(1, '2026-10-01', 10, { laps: [{ distance: 5000, moving_time: 1650 }, { distance: 5000, moving_time: 1650 }], splits_metric: [{ split: 1, distance: 1000, moving_time: 330 }] }),
      3: run(3, '2026-10-03'),
    });
    const r = await syncStrava({ api, existing: [] });
    expect(r.imported).toBe(2);
    expect(r.ignored).toBe(1);
    expect(r.activities.find((a) => a.stravaId === 1)?.laps).toHaveLength(2);
  });
  it('évite les doublons et met à jour une activité modifiée', async () => {
    const existing = mapStravaActivity(run(1, '2026-10-01'), 'strava_api');
    const prev = existing.ok ? ({ ...existing.activity, detailed: true } as Activity) : null;
    const { api } = fakeApi([[{ ...run(1, '2026-10-01'), name: 'Nom corrigé' }]]);
    const r = await syncStrava({ api, existing: [prev!], lastSyncAt: '2026-10-05T00:00:00Z' });
    expect(r.imported).toBe(0);
    expect(r.duplicates).toBe(1);
    expect(r.updated).toBe(1);
    expect(r.activities[0].name).toBe('Nom corrigé');
  });
  it('reconnaît une sortie déjà importée par fichier', async () => {
    const fileAct: Activity = { id: 'gpx:1', source: 'gpx', sport: 'run', name: 'GPX', startDate: '2026-10-01T07:00:20.000Z', localDate: '2026-10-01', distanceM: 10040, movingTimeSec: 3310, elapsedTimeSec: 3400, importedAt: '', updatedAt: '', detailed: true };
    const { api } = fakeApi([[run(1, '2026-10-01')]], { 1: run(1, '2026-10-01') });
    const r = await syncStrava({ api, existing: [fileAct] });
    expect(r.imported).toBe(0);
    expect(r.activities[0].id).toBe('gpx:1');
    expect(r.activities[0].stravaId).toBe(1);
  });
  it('s’arrête proprement sur la limite de requêtes', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 429 }));
    const api = new StravaApi(async () => 'tok', '', f as unknown as typeof fetch);
    const r = await syncStrava({ api, existing: [] });
    expect(r.stoppedByRateLimit).toBe(true);
  });
  it('remonte une erreur d’autorisation', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 403 }));
    const api = new StravaApi(async () => 'tok', '', f as unknown as typeof fetch);
    await expect(syncStrava({ api, existing: [] })).rejects.toBeInstanceOf(StravaError);
  });
});

describe('service d’authentification (Worker)', () => {
  const env = { STRAVA_CLIENT_ID: '12345', STRAVA_CLIENT_SECRET: 'super-secret-value', ALLOWED_ORIGINS: 'https://hugo801104.github.io' };
  const req = (path: string, init: RequestInit & { origin?: string } = {}) => new Request(`https://w.example${path}`, { ...init, headers: { Origin: init.origin ?? 'https://hugo801104.github.io', 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) } });

  it('refuse les origines non autorisées', async () => {
    expect((await handle(req('/config', { origin: 'https://evil.example' }), env)).status).toBe(403);
  });
  it('donne l’identifiant public mais jamais le secret', async () => {
    const r = await handle(req('/config'), env);
    const text = await r.text();
    expect(text).toContain('12345');
    expect(text).not.toContain('super-secret');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://hugo801104.github.io');
  });
  it('échange un code en ajoutant le secret côté serveur et filtre la réponse', async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      expect(String(init.body)).toContain('client_secret=super-secret-value');
      return new Response(JSON.stringify({ access_token: 'aaaaaaaaaaaa', refresh_token: 'bbbbbbbbbbbb', expires_at: 1, athlete: { id: 9, firstname: 'A', email: 'x@y.z', city: 'Nantes' } }), { status: 200 });
    });
    const r = await handle(req('/token', { method: 'POST', body: JSON.stringify({ code: 'abcdef123456' }) }), env, f as unknown as typeof fetch);
    const body = await r.json() as any;
    expect(body.access_token).toBe('aaaaaaaaaaaa');
    expect(body.athlete.city).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('super-secret');
  });
  it('valide les paramètres et limite le relais aux lectures d’activités', async () => {
    expect((await handle(req('/token', { method: 'POST', body: JSON.stringify({ code: 'x' }) }), env)).status).toBe(400);
    expect((await handle(req('/proxy/api/v3/athlete/activities', { headers: { Authorization: 'Bearer abcdefabcdef' } }), env, (async () => new Response('[]')) as unknown as typeof fetch)).status).toBe(200);
    expect((await handle(req('/proxy/api/v3/uploads', { headers: { Authorization: 'Bearer abcdefabcdef' } }), env)).status).toBe(403);
  });
});
