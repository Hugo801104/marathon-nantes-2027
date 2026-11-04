// Conversion d'une activité au format de l'API Strava (SummaryActivity / DetailedActivity) vers le modèle local.
// Référence : https://developers.strava.com/docs/reference/
import type { Activity, ActivitySource, Lap, Split } from '../domain/types';
import { classifySport } from '../import/track';

export interface StravaActivityLike {
  id: number | string;
  name?: string;
  type?: string;
  sport_type?: string;
  start_date?: string;
  start_date_local?: string;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  total_elevation_gain?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  workout_type?: number | null;
  trainer?: boolean;
  laps?: { distance?: number; moving_time?: number; elapsed_time?: number; average_heartrate?: number; max_heartrate?: number; average_cadence?: number }[];
  splits_metric?: { split?: number; distance?: number; elapsed_time?: number; moving_time?: number; average_heartrate?: number; elevation_difference?: number }[];
}

export type MapResult = { ok: true; activity: Activity } | { ok: false; reason: string; name: string };

export function mapStravaActivity(a: StravaActivityLike, source: ActivitySource, now = new Date().toISOString()): MapResult {
  const name = a.name ?? `Activité ${a.id}`;
  const rawType = a.sport_type ?? a.type;
  const sport = classifySport(rawType);
  if (sport === 'autre' || sport === 'inconnu') return { ok: false, reason: `Type « ${rawType ?? 'inconnu'} » : pas une course à pied`, name };
  if (!a.start_date || !(Number(a.distance) >= 0) || !(Number(a.moving_time) > 0)) return { ok: false, reason: 'Données incomplètes (date, distance ou durée manquante)', name };
  const id = Number(a.id);
  // Pour la course à pied, Strava renvoie la cadence d'une jambe (foulées/min) : ×2 pour les pas/min.
  const cad = a.average_cadence ? Math.round(a.average_cadence < 120 ? a.average_cadence * 2 : a.average_cadence) : undefined;
  const laps: Lap[] | undefined = a.laps && a.laps.length > 1
    ? a.laps.map((l) => ({ distanceM: Math.round(l.distance ?? 0), timeSec: Math.round(l.moving_time ?? l.elapsed_time ?? 0), avgHr: l.average_heartrate ? Math.round(l.average_heartrate) : undefined, maxHr: l.max_heartrate ? Math.round(l.max_heartrate) : undefined, avgCadence: l.average_cadence ? Math.round(l.average_cadence * 2) : undefined }))
    : undefined;
  const splits: Split[] | undefined = a.splits_metric?.length
    ? a.splits_metric.map((s, i) => ({ index: s.split ?? i + 1, distanceM: Math.round(s.distance ?? 0), timeSec: Math.round(s.moving_time ?? s.elapsed_time ?? 0), avgHr: s.average_heartrate ? Math.round(s.average_heartrate) : undefined, elevDiffM: s.elevation_difference !== undefined ? Math.round(s.elevation_difference) : undefined }))
    : undefined;
  const activity: Activity = {
    id: Number.isFinite(id) ? `strava:${id}` : `${source}:${a.start_date}`,
    stravaId: Number.isFinite(id) ? id : undefined,
    source,
    sport: a.trainer && sport === 'run' ? 'virtual_run' : sport,
    name,
    startDate: new Date(a.start_date).toISOString(),
    localDate: (a.start_date_local ?? a.start_date).slice(0, 10),
    distanceM: Math.round(Number(a.distance)),
    movingTimeSec: Math.round(Number(a.moving_time)),
    elapsedTimeSec: Math.round(Number(a.elapsed_time ?? a.moving_time)),
    avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : undefined,
    maxHr: a.max_heartrate ? Math.round(a.max_heartrate) : undefined,
    elevationGainM: a.total_elevation_gain !== undefined ? Math.round(a.total_elevation_gain) : undefined,
    avgCadenceSpm: cad,
    isRace: a.workout_type === 1,
    laps,
    splitsKm: splits,
    detailed: !!(laps || splits),
    importedAt: now,
    updatedAt: now,
  };
  return { ok: true, activity };
}
