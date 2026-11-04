// Service d'authentification Strava minimal (Cloudflare Worker).
//
// Rôle unique : garder le secret OAuth Strava hors du navigateur.
//  - GET  /config       → identifiant public de l'application Strava (client_id)
//  - POST /token        → échange { code } contre des jetons (grant_type=authorization_code)
//  - POST /refresh      → renouvelle { refresh_token } (grant_type=refresh_token)
//  - POST /deauthorize  → révoque l'accès { access_token }
//  - GET  /proxy/api/v3/... → relais en lecture seule (secours si le navigateur bloque l'appel direct)
//
// Aucune base de données, aucun stockage, aucune journalisation des jetons ou des corps de requête.
// Seules les origines listées dans ALLOWED_ORIGINS peuvent l'appeler.

export interface Env {
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  /** Origines autorisées, séparées par des virgules (ex. « https://hugo801104.github.io,http://localhost:5173 »). */
  ALLOWED_ORIGINS: string;
}

const STRAVA_OAUTH = 'https://www.strava.com/oauth';
const STRAVA_API = 'https://www.strava.com/api/v3';
const PROXY_ALLOWED = [/^\/athlete\/activities$/, /^\/activities\/\d+$/, /^\/activities\/\d+\/streams$/, /^\/athlete$/];

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) } });
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Ne renvoie au navigateur que les champs utiles (jamais d'autres données Strava). */
function tokenResponse(r: any) {
  return {
    access_token: r.access_token,
    refresh_token: r.refresh_token,
    expires_at: r.expires_at,
    athlete: r.athlete ? { id: r.athlete.id, firstname: r.athlete.firstname, lastname: r.athlete.lastname } : undefined,
  };
}

export async function handle(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return new Response('Origine non autorisée', { status: 403 });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET) return json({ error: 'Service non configuré (STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET manquants).' }, 500, origin);

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'GET' && path === '/config') return json({ clientId: env.STRAVA_CLIENT_ID }, 200, origin);

  if (req.method === 'POST' && (path === '/token' || path === '/refresh')) {
    const body = await readJson(req);
    const isRefresh = path === '/refresh';
    const value = body?.[isRefresh ? 'refresh_token' : 'code'];
    if (typeof value !== 'string' || value.length < 10 || value.length > 200 || !/^[A-Za-z0-9]+$/.test(value)) return json({ error: 'Paramètre invalide.' }, 400, origin);
    const form = new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, grant_type: isRefresh ? 'refresh_token' : 'authorization_code' });
    form.set(isRefresh ? 'refresh_token' : 'code', value);
    const r = await f(`${STRAVA_OAUTH}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const data = (await r.json().catch(() => ({}))) as any;
    if (!r.ok) return json({ error: data?.message === 'Bad Request' ? 'Code d’autorisation invalide ou expiré.' : 'Strava a refusé la demande.' }, r.status === 429 ? 429 : 400, origin);
    return json(tokenResponse(data), 200, origin);
  }

  if (req.method === 'POST' && path === '/deauthorize') {
    const body = await readJson(req);
    const token = body?.access_token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9]{10,200}$/.test(token)) return json({ error: 'Paramètre invalide.' }, 400, origin);
    const r = await f(`${STRAVA_OAUTH}/deauthorize`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ access_token: token }) });
    return json({ ok: r.ok }, r.ok ? 200 : 400, origin);
  }

  if (req.method === 'GET' && path.startsWith('/proxy/api/v3/')) {
    const apiPath = path.slice('/proxy/api/v3'.length);
    if (!PROXY_ALLOWED.some((re) => re.test(apiPath))) return json({ error: 'Chemin non autorisé.' }, 403, origin);
    const auth = req.headers.get('Authorization');
    if (!auth || !/^Bearer [A-Za-z0-9]{10,200}$/.test(auth)) return json({ error: 'Jeton manquant.' }, 401, origin);
    const r = await f(`${STRAVA_API}${apiPath}${url.search}`, { headers: { Authorization: auth } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) } });
  }

  return json({ error: 'Introuvable.' }, 404, origin);
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env);
  },
};
