// Détection des doublons : identifiant Strava d'abord, sinon combinaison date de départ + distance + durée.
import type { Activity } from '../domain/types';

export function sameActivity(a: Activity, b: Activity): boolean {
  if (a.stravaId && b.stravaId) return a.stravaId === b.stravaId;
  if (a.id === b.id) return true;
  const dt = Math.abs(Date.parse(a.startDate) - Date.parse(b.startDate)) / 1000;
  if (dt > 180) return false;
  const dd = Math.abs(a.distanceM - b.distanceM);
  const dm = Math.abs(a.movingTimeSec - b.movingTimeSec);
  return dd <= Math.max(150, 0.03 * Math.max(a.distanceM, b.distanceM)) && dm <= Math.max(120, 0.06 * Math.max(a.movingTimeSec, b.movingTimeSec));
}

const PRIORITY: Record<Activity['source'], number> = { strava_api: 6, fit: 5, tcx: 4, gpx: 3, strava_export: 2, json: 2, csv: 1, manuel: 0 };

/**
 * Fusionne une activité entrante dans une activité existante.
 * - Les données récupérées via l'API Strava (plus récentes, éventuellement corrigées) mettent à jour les champs de synthèse.
 * - Les champs détaillés (tours, temps au km, séries) sont complétés s'ils manquaient.
 * L'identifiant existant est conservé (les liaisons séance ↔ activité restent valides).
 */
export function mergeActivity(existing: Activity, incoming: Activity): { merged: Activity; changed: boolean } {
  const preferIncoming = PRIORITY[incoming.source] >= PRIORITY[existing.source] && incoming.source !== 'manuel';
  const merged: Activity = { ...existing };
  const summary: (keyof Activity)[] = ['name', 'distanceM', 'movingTimeSec', 'elapsedTimeSec', 'avgHr', 'maxHr', 'elevationGainM', 'avgCadenceSpm', 'isRace', 'sport', 'startDate', 'localDate'];
  for (const k of summary) {
    const v = incoming[k];
    if (v === undefined) continue;
    if (merged[k] === undefined || (preferIncoming && existing.source !== 'manuel')) (merged as any)[k] = v;
  }
  for (const k of ['laps', 'splitsKm', 'streams'] as const) if (!merged[k] && incoming[k]) (merged as any)[k] = incoming[k];
  if (incoming.stravaId && !merged.stravaId) merged.stravaId = incoming.stravaId;
  if (incoming.detailed) merged.detailed = true;
  if (preferIncoming && PRIORITY[incoming.source] > PRIORITY[existing.source]) merged.source = incoming.source;
  const changed = JSON.stringify({ ...merged, updatedAt: '' }) !== JSON.stringify({ ...existing, updatedAt: '' });
  if (changed) merged.updatedAt = new Date().toISOString();
  return { merged, changed };
}
