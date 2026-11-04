// Client Strava côté navigateur.
//
// Sécurité : le secret OAuth n'est JAMAIS dans l'application. Les échanges « code → jetons » et le
// renouvellement passent par un petit service sans base de données (Cloudflare Worker, dossier worker/)
// qui détient le secret dans ses variables d'environnement chiffrées. Les jetons de l'utilisateur
// restent dans IndexedDB sur son appareil et ne sont jamais journalisés ni exportés.
// Documentation : https://developers.strava.com/docs/reference/ et https://developers.strava.com/docs/authentication/

export const STRAVA_SCOPE = 'read,activity:read_all';
const API = 'https://www.strava.com/api/v3';

export class StravaError extends Error {
  constructor(message: string, readonly status?: number, readonly kind: 'auth' | 'rate' | 'network' | 'config' | 'other' = 'other') {
    super(message);
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  athlete?: { id: number; firstname?: string; lastname?: string };
}

type FetchFn = typeof fetch;

function cleanBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function call<T>(f: FetchFn, url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await f(url, init);
  } catch {
    throw new StravaError('Service injoignable : vérifiez votre connexion Internet et l’adresse du service d’authentification.', undefined, 'network');
  }
  if (!res.ok) {
    let msg = '';
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      msg = body.error ?? body.message ?? '';
    } catch {
      /* corps vide */
    }
    if (res.status === 429) throw new StravaError('Limite de requêtes Strava atteinte. Réessayez dans 15 minutes.', 429, 'rate');
    if (res.status === 401 || res.status === 403) throw new StravaError(msg || 'Autorisation Strava refusée ou expirée.', res.status, 'auth');
    throw new StravaError(msg || `Erreur ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export async function fetchClientId(authUrl: string, f: FetchFn = fetch): Promise<string> {
  if (!authUrl) throw new StravaError('Adresse du service d’authentification non configurée.', undefined, 'config');
  const r = await call<{ clientId?: string }>(f, `${cleanBase(authUrl)}/config`, { method: 'GET' });
  if (!r.clientId) throw new StravaError('Le service d’authentification n’a pas d’identifiant d’application Strava configuré.', undefined, 'config');
  return r.clientId;
}

export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const u = new URL('https://www.strava.com/oauth/authorize');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('approval_prompt', 'auto');
  u.searchParams.set('scope', STRAVA_SCOPE);
  u.searchParams.set('state', state);
  return u.toString();
}

/** URL de retour : la page de l'application elle-même (sans ancre ni paramètres). */
export function currentRedirectUri(loc: Location = window.location): string {
  return `${loc.origin}${loc.pathname}`;
}

export function randomState(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

interface RawTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string; lastname?: string };
}
const toTokens = (r: RawTokens): TokenSet => ({ accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: r.expires_at, athlete: r.athlete });

export async function exchangeCode(authUrl: string, code: string, f: FetchFn = fetch): Promise<TokenSet> {
  return toTokens(await call<RawTokens>(f, `${cleanBase(authUrl)}/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }));
}

export async function refreshTokens(authUrl: string, refreshToken: string, f: FetchFn = fetch): Promise<TokenSet> {
  return toTokens(await call<RawTokens>(f, `${cleanBase(authUrl)}/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }) }));
}

export async function deauthorize(authUrl: string, accessToken: string, f: FetchFn = fetch): Promise<void> {
  await call<unknown>(f, `${cleanBase(authUrl)}/deauthorize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ access_token: accessToken }) });
}

/** Accès à l'API Strava avec renouvellement automatique du jeton. */
export class StravaApi {
  private proxied = false;
  constructor(
    private readonly getAccessToken: (forceRefresh?: boolean) => Promise<string>,
    private readonly authUrl: string,
    private readonly f: FetchFn = fetch,
  ) {}

  private async get<T>(path: string): Promise<T> {
    const attempt = async (force: boolean): Promise<T> => {
      const token = await this.getAccessToken(force);
      const init = { method: 'GET', headers: { Authorization: `Bearer ${token}` } };
      if (!this.proxied) {
        try {
          return await call<T>(this.f, `${API}${path}`, init);
        } catch (e) {
          // Si le navigateur bloque l'appel direct (CORS), on passe par le service d'authentification.
          if (e instanceof StravaError && e.kind === 'network' && this.authUrl) this.proxied = true;
          else throw e;
        }
      }
      return call<T>(this.f, `${cleanBase(this.authUrl)}/proxy/api/v3${path}`, init);
    };
    try {
      return await attempt(false);
    } catch (e) {
      if (e instanceof StravaError && e.status === 401) return attempt(true);
      throw e;
    }
  }

  listActivities(afterEpoch: number, page: number, perPage = 200) {
    return this.get<any[]>(`/athlete/activities?after=${afterEpoch}&page=${page}&per_page=${perPage}`);
  }
  getActivity(id: number) {
    return this.get<any>(`/activities/${id}?include_all_efforts=false`);
  }
  getStreams(id: number) {
    return this.get<Record<string, { data: number[] }>>(`/activities/${id}/streams?keys=time,distance,heartrate,altitude&key_by_type=true`);
  }
}
