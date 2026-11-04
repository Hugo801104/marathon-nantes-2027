// Actions Strava : connexion OAuth (via le service d'authentification), retour d'autorisation,
// synchronisation, détails d'une activité, déconnexion et révocation.
import type { StravaConnection } from '../domain/types';
import { buildAuthorizeUrl, currentRedirectUri, deauthorize, exchangeCode, fetchClientId, randomState, refreshTokens, StravaApi, StravaError } from '../strava/client';
import { fetchStreams, syncStrava } from '../strava/sync';
import { evaluate, getState, mergeImported, notify, setStrava, updateActivity } from './store';

const STATE_KEY = 'strava-oauth-state';

export async function startStravaConnect() {
  const { settings } = getState();
  const clientId = await fetchClientId(settings.stravaAuthUrl);
  const st = randomState();
  sessionStorage.setItem(STATE_KEY, st);
  window.location.assign(buildAuthorizeUrl(clientId, currentRedirectUri(), st));
}

/** Traite le retour de Strava (?code=…&state=…&scope=…) puis nettoie l'adresse. */
export async function handleOAuthReturn() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('code') && !params.has('error')) return;
  const clean = () => window.history.replaceState(null, '', `${window.location.pathname}#/donnees`);
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  if (params.get('error')) {
    clean();
    notify('erreur', 'Connexion Strava annulée.');
    return;
  }
  if (!expected || expected !== params.get('state')) {
    clean();
    notify('erreur', 'Réponse Strava invalide (contrôle de sécurité). Recommencez la connexion.');
    return;
  }
  const scope = params.get('scope') ?? '';
  const code = params.get('code')!;
  clean();
  try {
    const t = await exchangeCode(getState().settings.stravaAuthUrl, code);
    const conn: StravaConnection = {
      athleteId: t.athlete?.id ?? 0,
      athleteName: [t.athlete?.firstname, t.athlete?.lastname].filter(Boolean).join(' ') || 'Athlète Strava',
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresAt: t.expiresAt,
      scope,
      connectedAt: new Date().toISOString(),
    };
    await setStrava(conn);
    if (!scope.includes('activity:read')) notify('erreur', 'Strava est connecté, mais l’accès aux activités n’a pas été accordé. Reconnectez-vous en cochant « Voir les données de vos activités ».');
    else notify('succes', 'Strava est connecté. Lancez une synchronisation pour récupérer vos courses.');
  } catch (e) {
    notify('erreur', `Échec de la connexion Strava : ${(e as Error).message}`);
  }
}

function api(): StravaApi {
  const { settings } = getState();
  return new StravaApi(async (force) => {
    const conn = getState().strava;
    if (!conn) throw new StravaError('Strava n’est pas connecté.', undefined, 'auth');
    if (!force && conn.expiresAt - 300 > Date.now() / 1000) return conn.accessToken;
    const t = await refreshTokens(settings.stravaAuthUrl, conn.refreshToken);
    await setStrava({ ...conn, accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt });
    return t.accessToken;
  }, settings.stravaAuthUrl);
}

export async function runStravaSync(onProgress: (m: string) => void) {
  const conn = getState().strava;
  if (!conn) throw new Error('Strava n’est pas connecté.');
  const report = await syncStrava({ api: api(), existing: getState().activities, lastSyncAt: conn.lastSyncAt, onProgress });
  await mergeImported(report.activities);
  const latest = getState().strava;
  if (latest) await setStrava({ ...latest, lastSyncAt: new Date().toISOString() });
  await evaluate();
  return report;
}

export async function loadActivityStreams(activityId: string) {
  const a = getState().activities.find((x) => x.id === activityId);
  if (!a?.stravaId) return;
  const streams = await fetchStreams(api(), a.stravaId);
  if (streams) await updateActivity({ ...a, streams });
}

/** Révoque l'accès chez Strava puis supprime les jetons locaux (même si la révocation échoue). */
export async function disconnectStrava(): Promise<{ revoked: boolean }> {
  const { strava, settings } = getState();
  let revoked = false;
  if (strava) {
    try {
      let token = strava.accessToken;
      if (strava.expiresAt - 60 < Date.now() / 1000) token = (await refreshTokens(settings.stravaAuthUrl, strava.refreshToken)).accessToken;
      await deauthorize(settings.stravaAuthUrl, token);
      revoked = true;
    } catch {
      revoked = false;
    }
  }
  await setStrava(null);
  return { revoked };
}
