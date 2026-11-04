// Calculs communs à partir d'une trace (GPX, TCX, FIT) : distance, temps en mouvement, dénivelé,
// FC, cadence, temps au kilomètre et séries simplifiées.
import type { Activity, Lap, Split, Streams } from '../domain/types';
import { localDateOfInstant } from '../engine/calendar';

export interface TrackPoint {
  /** epoch ms */
  t: number;
  lat?: number;
  lon?: number;
  ele?: number;
  hr?: number;
  cad?: number;
  /** distance cumulée fournie par l'appareil (m) */
  dist?: number;
}

export type SportGuess = Activity['sport'] | 'autre' | 'inconnu';

const RUN = /^(run|running|course|course a pied|footing|jogging|9|treadmill|tapis|street running|track running|trail)$/;
const TRAIL = /trail/;
const VIRTUAL = /(virtual|virtuel|treadmill|tapis|indoor)/;

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_\-']/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Classe un type d'activité. Les vélos, marches, randonnées, natation… ne sont jamais des courses. */
export function classifySport(raw: string | undefined | null): SportGuess {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 'inconnu';
  const n = normalizeText(String(raw)).replace(/\s/g, ' ');
  const compact = n.replace(/\s/g, '');
  if (compact === 'trailrun' || compact === 'trailrunning' || compact === 'trail') return 'trail';
  if (compact === 'virtualrun' || compact === 'treadmillrunning' || compact === 'indoorrunning') return 'virtual_run';
  if (RUN.test(n) || compact === 'run' || compact === 'running') return VIRTUAL.test(n) ? 'virtual_run' : TRAIL.test(n) ? 'trail' : 'run';
  return 'autre';
}

/** Sans type explicite : déduction prudente par la vitesse moyenne (course ≈ 7 à 23 km/h). */
export function inferSportFromSpeed(distanceM: number, movingSec: number): SportGuess {
  if (!(distanceM > 0 && movingSec > 0)) return 'inconnu';
  const v = distanceM / movingSec;
  return v >= 1.95 && v <= 6.4 ? 'run' : 'autre';
}

export function haversine(a: TrackPoint, b: TrackPoint): number {
  if (a.lat === undefined || a.lon === undefined || b.lat === undefined || b.lon === undefined) return 0;
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface TrackSummary {
  startDate: string;
  localDate: string;
  distanceM: number;
  movingTimeSec: number;
  elapsedTimeSec: number;
  avgHr?: number;
  maxHr?: number;
  elevationGainM?: number;
  avgCadenceSpm?: number;
  splitsKm?: Split[];
  streams?: Streams;
}

export function summarizeTrack(points: TrackPoint[]): TrackSummary | null {
  const pts = points.filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  const hasDeviceDist = pts.filter((p) => p.dist !== undefined).length > pts.length * 0.8;
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const d = hasDeviceDist && pts[i].dist !== undefined && pts[i - 1].dist !== undefined ? Math.max(0, pts[i].dist! - pts[i - 1].dist!) : haversine(pts[i - 1], pts[i]);
    cum.push(cum[i - 1] + d);
  }
  const distanceM = cum[cum.length - 1];
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = (pts[i].t - pts[i - 1].t) / 1000;
    const dd = cum[i] - cum[i - 1];
    if (dt > 0 && dd / dt >= 0.5 && dt <= 60) moving += dt;
  }
  const elapsed = (pts[pts.length - 1].t - pts[0].t) / 1000;
  const hrs = pts.map((p) => p.hr).filter((x): x is number => typeof x === 'number' && x > 30 && x < 240);
  const cads = pts.map((p) => p.cad).filter((x): x is number => typeof x === 'number' && x > 20);
  let gain = 0;
  let anchor: number | undefined;
  for (const p of pts) {
    if (p.ele === undefined || !Number.isFinite(p.ele)) continue;
    if (anchor === undefined) anchor = p.ele;
    else if (p.ele - anchor >= 2) { gain += p.ele - anchor; anchor = p.ele; }
    else if (anchor - p.ele >= 2) anchor = p.ele;
  }
  const avgCad = cads.length ? cads.reduce((a, b) => a + b, 0) / cads.length : undefined;

  // Temps au kilomètre.
  const splits: Split[] = [];
  let kmStartIdx = 0;
  let nextKm = 1000;
  let splitEndT = pts[0].t;
  for (let i = 1; i < pts.length; i++) {
    while (cum[i] >= nextKm) {
      const frac = (nextKm - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      const tAt = pts[i - 1].t + frac * (pts[i].t - pts[i - 1].t);
      const startT = splitEndT;
      const segHr = pts.slice(kmStartIdx, i + 1).map((p) => p.hr).filter((x): x is number => !!x);
      const eleA = pts[kmStartIdx].ele;
      const eleB = pts[i].ele;
      splits.push({ index: splits.length + 1, distanceM: 1000, timeSec: Math.round((tAt - startT) / 1000), avgHr: segHr.length ? Math.round(segHr.reduce((a, b) => a + b, 0) / segHr.length) : undefined, elevDiffM: eleA !== undefined && eleB !== undefined ? Math.round(eleB - eleA) : undefined });
      splitEndT = tAt;
      kmStartIdx = i;
      nextKm += 1000;
    }
  }
  const step = Math.max(1, Math.ceil(pts.length / 600));
  const streams: Streams = { t: [], d: [] };
  const hasHr = hrs.length > pts.length * 0.5;
  const hasAlt = pts.some((p) => p.ele !== undefined);
  if (hasHr) streams.hr = [];
  if (hasAlt) streams.alt = [];
  for (let i = 0; i < pts.length; i += step) {
    streams.t.push(Math.round((pts[i].t - pts[0].t) / 1000));
    streams.d.push(Math.round(cum[i]));
    if (hasHr) streams.hr!.push(pts[i].hr ?? 0);
    if (hasAlt) streams.alt!.push(Math.round((pts[i].ele ?? 0) * 10) / 10);
  }
  const startDate = new Date(pts[0].t).toISOString();
  return {
    startDate,
    localDate: localDateOfInstant(startDate),
    distanceM: Math.round(distanceM),
    movingTimeSec: Math.round(moving || elapsed),
    elapsedTimeSec: Math.round(elapsed),
    avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : undefined,
    maxHr: hrs.length ? Math.max(...hrs) : undefined,
    elevationGainM: hasAlt ? Math.round(gain) : undefined,
    // Les montres enregistrent souvent la cadence d'une seule jambe (< 120) : on la double.
    avgCadenceSpm: avgCad ? Math.round(avgCad < 120 ? avgCad * 2 : avgCad) : undefined,
    splitsKm: splits.length ? splits : undefined,
    streams,
  };
}

export function lapsFrom(raw: { distanceM?: number; timeSec?: number; avgHr?: number; maxHr?: number; avgCadence?: number }[]): Lap[] | undefined {
  const laps = raw.filter((l) => (l.distanceM ?? 0) > 0 && (l.timeSec ?? 0) > 0).map((l) => ({ distanceM: Math.round(l.distanceM!), timeSec: Math.round(l.timeSec!), avgHr: l.avgHr ? Math.round(l.avgHr) : undefined, maxHr: l.maxHr ? Math.round(l.maxHr) : undefined, avgCadence: l.avgCadence ? Math.round(l.avgCadence < 120 ? l.avgCadence * 2 : l.avgCadence) : undefined }));
  return laps.length > 1 ? laps : undefined;
}

/** Nombre décimal tolérant (virgule française, espaces, unités). */
export function num(v: unknown): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  const s = String(v).replace(/ |\s/g, '').replace(',', '.').replace(/[^0-9.+-eE]/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : undefined;
}
