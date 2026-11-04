// Lecteurs de fichiers d'activité : GPX, TCX, FIT, CSV (export Strava ou générique) et JSON (API Strava).
import { Decoder, Stream } from '@garmin/fitsdk';
import { XMLParser } from 'fast-xml-parser';
import Papa from 'papaparse';
import type { Activity, ActivitySource } from '../domain/types';
import { localDateOfInstant } from '../engine/calendar';
import type { StravaActivityLike } from '../strava/mapping';
import { mapStravaActivity } from '../strava/mapping';
import type { SportGuess, TrackPoint } from './track';
import { classifySport, inferSportFromSpeed, lapsFrom, normalizeText, num, summarizeTrack } from './track';

export type ParseOutcome =
  | { kind: 'activity'; activity: Activity }
  | { kind: 'ignored'; name: string; reason: string }
  | { kind: 'error'; name: string; reason: string };

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: true,
  isArray: (name) => ['trk', 'trkseg', 'trkpt', 'Activity', 'Lap', 'Track', 'Trackpoint'].includes(name),
});

const arr = <T,>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

function buildActivity(fileName: string, source: ActivitySource, sportRaw: string | undefined, name: string | undefined, points: TrackPoint[], laps?: Activity['laps'], overrides: Partial<Activity> = {}): ParseOutcome {
  const sum = summarizeTrack(points);
  if (!sum && !overrides.distanceM) return { kind: 'error', name: fileName, reason: 'Aucun point de trace exploitable' };
  let sport: SportGuess = classifySport(sportRaw);
  let inferred = false;
  const distanceM = overrides.distanceM ?? sum!.distanceM;
  const movingTimeSec = overrides.movingTimeSec ?? sum!.movingTimeSec;
  if (sport === 'inconnu') {
    sport = inferSportFromSpeed(distanceM, movingTimeSec);
    inferred = true;
  }
  if (sport === 'autre' || sport === 'inconnu') {
    return { kind: 'ignored', name: name ?? fileName, reason: inferred ? 'Type non précisé et vitesse incompatible avec la course à pied' : `Type « ${sportRaw} » : pas une course à pied` };
  }
  const now = new Date().toISOString();
  const startDate = overrides.startDate ?? sum!.startDate;
  return {
    kind: 'activity',
    activity: {
      id: `${source}:${Date.parse(startDate)}:${Math.round(distanceM)}`,
      source,
      sport,
      sportInferred: inferred || undefined,
      name: name?.trim() || fileName.replace(/\.(gpx|tcx|fit)(\.gz)?$/i, ''),
      startDate,
      localDate: localDateOfInstant(startDate),
      distanceM,
      movingTimeSec,
      elapsedTimeSec: overrides.elapsedTimeSec ?? sum?.elapsedTimeSec ?? movingTimeSec,
      avgHr: overrides.avgHr ?? sum?.avgHr,
      maxHr: overrides.maxHr ?? sum?.maxHr,
      elevationGainM: overrides.elevationGainM ?? sum?.elevationGainM,
      avgCadenceSpm: overrides.avgCadenceSpm ?? sum?.avgCadenceSpm,
      laps,
      splitsKm: sum?.splitsKm,
      streams: sum?.streams,
      detailed: true,
      importedAt: now,
      updatedAt: now,
    },
  };
}

// ---------------------------------------------------------------------------
// GPX
// ---------------------------------------------------------------------------
export function parseGpx(text: string, fileName: string): ParseOutcome {
  let doc: any;
  try {
    doc = xml.parse(text.trim());
  } catch {
    return { kind: 'error', name: fileName, reason: 'Fichier GPX illisible (XML invalide)' };
  }
  const gpx = doc?.gpx;
  if (!gpx) return { kind: 'error', name: fileName, reason: 'Ce fichier n’est pas un GPX' };
  const trk = arr(gpx.trk)[0];
  if (!trk) return { kind: 'error', name: fileName, reason: 'Aucune trace dans le fichier GPX' };
  const points: TrackPoint[] = [];
  for (const seg of arr(trk.trkseg))
    for (const p of arr<any>(seg.trkpt)) {
      const t = Date.parse(p.time);
      if (!Number.isFinite(t)) continue;
      const ext = p.extensions ?? {};
      const tpe = ext.TrackPointExtension ?? ext;
      points.push({ t, lat: num(p['@_lat']), lon: num(p['@_lon']), ele: num(p.ele), hr: num(tpe.hr ?? tpe.heartrate ?? ext.hr), cad: num(tpe.cad ?? tpe.cadence ?? ext.cadence) });
    }
  if (points.length < 2) return { kind: 'error', name: fileName, reason: 'Trace GPX sans horodatage : impossible de calculer durée et allure' };
  return buildActivity(fileName, 'gpx', trk.type !== undefined ? String(trk.type) : undefined, trk.name ?? gpx.metadata?.name, points);
}

// ---------------------------------------------------------------------------
// TCX
// ---------------------------------------------------------------------------
export function parseTcx(text: string, fileName: string): ParseOutcome {
  let doc: any;
  try {
    doc = xml.parse(text.trim());
  } catch {
    return { kind: 'error', name: fileName, reason: 'Fichier TCX illisible (XML invalide)' };
  }
  const act = arr(doc?.TrainingCenterDatabase?.Activities?.Activity)[0] as any;
  if (!act) return { kind: 'error', name: fileName, reason: 'Aucune activité dans le fichier TCX' };
  const points: TrackPoint[] = [];
  const rawLaps: { distanceM?: number; timeSec?: number; avgHr?: number; maxHr?: number; avgCadence?: number }[] = [];
  let totalDist = 0;
  let totalTime = 0;
  for (const lap of arr<any>(act.Lap)) {
    const d = num(lap.DistanceMeters) ?? 0;
    const t = num(lap.TotalTimeSeconds) ?? 0;
    totalDist += d;
    totalTime += t;
    rawLaps.push({ distanceM: d, timeSec: t, avgHr: num(lap.AverageHeartRateBpm?.Value), maxHr: num(lap.MaximumHeartRateBpm?.Value), avgCadence: num(lap.Cadence ?? lap.Extensions?.LX?.AvgRunCadence) });
    for (const tr of arr<any>(lap.Track))
      for (const p of arr<any>(tr.Trackpoint)) {
        const t2 = Date.parse(p.Time);
        if (!Number.isFinite(t2)) continue;
        points.push({ t: t2, lat: num(p.Position?.LatitudeDegrees), lon: num(p.Position?.LongitudeDegrees), ele: num(p.AltitudeMeters), dist: num(p.DistanceMeters), hr: num(p.HeartRateBpm?.Value), cad: num(p.Cadence ?? p.Extensions?.TPX?.RunCadence) });
      }
  }
  const sport = act['@_Sport'] as string | undefined;
  const overrides: Partial<Activity> = {};
  if (totalDist > 0) overrides.distanceM = Math.round(totalDist);
  if (totalTime > 0) overrides.movingTimeSec = Math.round(totalTime);
  if (!points.length && act.Id) overrides.startDate = new Date(act.Id).toISOString();
  return buildActivity(fileName, 'tcx', sport === 'Other' ? undefined : sport, act.Notes ?? undefined, points, lapsFrom(rawLaps), overrides);
}

// ---------------------------------------------------------------------------
// FIT (SDK officiel Garmin)
// ---------------------------------------------------------------------------
export function parseFit(bytes: Uint8Array, fileName: string): ParseOutcome {
  try {
    const stream = Stream.fromByteArray(bytes);
    if (!Decoder.isFIT(stream)) return { kind: 'error', name: fileName, reason: 'Ce fichier n’est pas un FIT valide' };
    const decoder = new Decoder(stream);
    const { messages, errors } = decoder.read({ convertDateTimesToDates: true, applyScaleAndOffset: true, expandComponents: true });
    const session = (messages.sessionMesgs ?? [])[0] as any;
    const records = (messages.recordMesgs ?? []) as any[];
    if (!session && !records.length) return { kind: 'error', name: fileName, reason: errors?.length ? `Fichier FIT incomplet : ${errors[0]?.message ?? 'erreur de lecture'}` : 'Aucune activité dans le fichier FIT' };
    const semi = 180 / 2 ** 31;
    const points: TrackPoint[] = records
      .filter((r) => r.timestamp)
      .map((r) => ({ t: new Date(r.timestamp).getTime(), lat: r.positionLat !== undefined ? r.positionLat * semi : undefined, lon: r.positionLong !== undefined ? r.positionLong * semi : undefined, ele: r.enhancedAltitude ?? r.altitude, hr: r.heartRate, cad: r.cadence, dist: r.distance }));
    const sportRaw = session ? [session.sport, session.subSport].filter(Boolean).join(' ') : undefined;
    let sport = session?.sport ? String(session.sport) : undefined;
    if (sport === 'running' && session?.subSport) {
      const sub = String(session.subSport);
      if (sub === 'trail') sport = 'trail';
      else if (sub === 'treadmill' || sub === 'virtualActivity' || sub === 'indoorRunning') sport = 'virtual run';
    }
    const laps = lapsFrom(((messages.lapMesgs ?? []) as any[]).map((l) => ({ distanceM: l.totalDistance, timeSec: l.totalTimerTime, avgHr: l.avgHeartRate, maxHr: l.maxHeartRate, avgCadence: l.avgCadence ?? l.avgRunningCadence })));
    const overrides: Partial<Activity> = {};
    if (session) {
      if (session.startTime) overrides.startDate = new Date(session.startTime).toISOString();
      if (session.totalDistance) overrides.distanceM = Math.round(session.totalDistance);
      if (session.totalTimerTime) overrides.movingTimeSec = Math.round(session.totalTimerTime);
      if (session.totalElapsedTime) overrides.elapsedTimeSec = Math.round(session.totalElapsedTime);
      if (session.avgHeartRate) overrides.avgHr = session.avgHeartRate;
      if (session.maxHeartRate) overrides.maxHr = session.maxHeartRate;
      if (session.totalAscent !== undefined) overrides.elevationGainM = session.totalAscent;
      const c = session.avgCadence ?? session.avgRunningCadence;
      if (c) overrides.avgCadenceSpm = Math.round(c < 120 ? c * 2 : c);
    }
    void sportRaw;
    return buildActivity(fileName, 'fit', sport, undefined, points, laps, overrides);
  } catch (e) {
    return { kind: 'error', name: fileName, reason: `Fichier FIT illisible (${(e as Error).message})` };
  }
}

// ---------------------------------------------------------------------------
// CSV : export Strava (activities.csv, en anglais ou en français) ou fichier simple
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = {
  jan: 0, january: 0, janv: 0, janvier: 0, feb: 1, february: 1, fevr: 1, fevrier: 1, fev: 1, mar: 2, march: 2, mars: 2, apr: 3, april: 3, avr: 3, avril: 3,
  may: 4, mai: 4, jun: 5, june: 5, juin: 5, jul: 6, july: 6, juil: 6, juillet: 6, aug: 7, august: 7, aout: 7, sep: 8, sept: 8, september: 8, septembre: 8,
  oct: 9, october: 9, octobre: 9, nov: 10, november: 10, novembre: 10, dec: 11, december: 11, decembre: 11,
};

/** Dates des exports Strava (UTC) : « Nov 3, 2026, 7:12:45 AM », « 3 nov. 2026, 07:12:45 », ISO, « 03/11/2026 07:12 ». */
export function parseFlexibleDate(raw: string): Date | null {
  const s = normalizeText(raw).replace(/\./g, '');
  const iso = Date.parse(raw);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw.trim()) && Number.isFinite(iso)) return new Date(iso);
  const time = (h: string, m: string, sec = '0', ampm?: string) => {
    let hh = Number(h);
    if (ampm === 'pm' && hh < 12) hh += 12;
    if (ampm === 'am' && hh === 12) hh = 0;
    return [hh, Number(m), Number(sec)];
  };
  let m = s.match(/^([a-z]+) (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))? ?(am|pm)?/);
  if (m && MONTHS[m[1]] !== undefined) {
    const [h, mi, se] = time(m[4], m[5], m[6], m[7]);
    return new Date(Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2]), h, mi, se));
  }
  m = s.match(/^(\d{1,2}) ([a-z]+),? (\d{4}),?(?: a)? (\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m && MONTHS[m[2]] !== undefined) {
    const [h, mi, se] = time(m[4], m[5], m[6]);
    return new Date(Date.UTC(Number(m[3]), MONTHS[m[2]], Number(m[1]), h, mi, se));
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 12), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return Number.isFinite(iso) ? new Date(iso) : null;
}

/** Durée « 1:02:03 », « 45:10 », « 3723 » (s) ou « 62 min ». */
export function parseDuration(raw: string | undefined, plainNumberUnit: 's' | 'min' = 's'): number | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  const parts = s.split(':').map(Number);
  if (parts.length >= 2 && parts.every(Number.isFinite)) return parts.reduce((acc, x) => acc * 60 + x, 0);
  const mm = s.match(/^(\d+(?:[.,]\d+)?) ?min/i);
  if (mm) return num(mm[1])! * 60;
  const n = num(s);
  return n === undefined ? undefined : plainNumberUnit === 'min' ? n * 60 : n;
}

type Field = 'id' | 'date' | 'name' | 'type' | 'elapsed' | 'moving' | 'distance' | 'avgHr' | 'maxHr' | 'elev' | 'cadence' | 'filename' | 'duration';
const FIELD_PATTERNS: [Field, RegExp][] = [
  ['id', /^(activity id|id de l activite|identifiant de l activite|id)$/],
  ['date', /^(activity date|date de l activite|date|start date|start time|date de debut)$/],
  ['name', /^(activity name|nom de l activite|name|nom|titre)$/],
  ['type', /^(activity type|type d activite|type de l activite|type|sport)$/],
  ['elapsed', /^(elapsed time|temps ecoule|duree ecoulee)$/],
  ['moving', /^(moving time|temps de deplacement|duree de deplacement|temps en mouvement)$/],
  ['duration', /^(duration|duree|time|temps|duree min|duree \(min\)|duration min)$/],
  ['distance', /^(distance|distance km|distance \(km\)|distance m)$/],
  ['avgHr', /^(average heart rate|frequence cardiaque moyenne|fc moyenne|avg hr|fc moy)$/],
  ['maxHr', /^(max heart rate|frequence cardiaque max|frequence cardiaque maximale|fc max|max hr)$/],
  ['elev', /^(elevation gain|denivele positif|d\+|denivele)$/],
  ['cadence', /^(average cadence|cadence moyenne|cadence)$/],
  ['filename', /^(filename|nom du fichier|fichier)$/],
];

export interface CsvRow {
  outcome: ParseOutcome;
  /** Fichier de trace associé (export Strava), à lire pour enrichir l'activité. */
  filename?: string;
}

export function parseCsv(text: string, fileName: string): { rows: CsvRow[]; error?: string } {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true });
  const data = parsed.data;
  if (data.length < 2) return { rows: [], error: 'CSV vide ou sans en-tête' };
  const headers = data[0].map((h) => normalizeText(h).replace(/[.]/g, ''));
  const idx: Partial<Record<Field, number[]>> = {};
  headers.forEach((h, i) => {
    const f = FIELD_PATTERNS.find(([, re]) => re.test(h))?.[0];
    if (f) (idx[f] ??= []).push(i);
  });
  if (!idx.date || (!idx.distance && !idx.moving && !idx.elapsed && !idx.duration)) return { rows: [], error: 'Colonnes non reconnues : il faut au moins une date et une distance ou une durée' };
  const strava = !!idx.id && !!idx.type && headers.some((h) => h.includes('activit'));
  const rows: CsvRow[] = [];
  data.slice(1).forEach((r, line) => {
    const get = (f: Field, occurrence = 0) => {
      const list = idx[f];
      if (!list || list[occurrence] === undefined) return undefined;
      const v = r[list[occurrence]];
      return v === undefined || v.trim() === '' ? undefined : v.trim();
    };
    const label = get('name') ?? `${fileName} ligne ${line + 2}`;
    const date = get('date') ? parseFlexibleDate(get('date')!) : null;
    if (!date) {
      rows.push({ outcome: { kind: 'error', name: label, reason: `Date illisible : « ${get('date') ?? ''} »` } });
      return;
    }
    // Distance : l'export Strava contient deux colonnes « Distance » (km puis m).
    let distanceM: number | undefined;
    const dCols = idx.distance ?? [];
    const metersCol = dCols.length > 1 ? num(get('distance', 1)) : undefined;
    const first = num(get('distance', 0));
    const headerDist = dCols.length ? headers[dCols[0]] : '';
    if (metersCol !== undefined && metersCol > 0) distanceM = metersCol;
    else if (first !== undefined) distanceM = headerDist.endsWith(' m') || first > 300 ? first : first * 1000;
    const moving = parseDuration(get('moving')) ?? parseDuration(get('duration'), strava ? 's' : 'min') ?? parseDuration(get('elapsed', idx.elapsed && idx.elapsed.length > 1 ? 1 : 0));
    const elapsed = parseDuration(get('elapsed', idx.elapsed && idx.elapsed.length > 1 ? 1 : 0)) ?? parseDuration(get('elapsed')) ?? moving;
    const typeRaw = get('type');
    const stravaLike: StravaActivityLike = {
      id: strava && get('id') ? Number(get('id')) : NaN,
      name: get('name'),
      type: typeRaw ?? undefined,
      start_date: date.toISOString(),
      start_date_local: undefined,
      distance: distanceM,
      moving_time: moving,
      elapsed_time: elapsed,
      average_heartrate: num(get('avgHr')),
      max_heartrate: num(get('maxHr')),
      total_elevation_gain: num(get('elev')),
      average_cadence: num(get('cadence')),
    };
    let sportRaw = typeRaw;
    if (!sportRaw && distanceM && moving) sportRaw = inferSportFromSpeed(distanceM, moving) === 'run' ? 'Run' : undefined;
    const res = mapStravaActivity({ ...stravaLike, type: sportRaw }, strava ? 'strava_export' : 'csv');
    if (!res.ok) {
      const incomplete = res.reason.startsWith('Données');
      rows.push({ outcome: incomplete ? { kind: 'error', name: label, reason: res.reason } : { kind: 'ignored', name: label, reason: res.reason } });
      return;
    }
    const a = res.activity;
    a.localDate = localDateOfInstant(a.startDate);
    if (!strava || !a.stravaId) a.id = `csv:${Date.parse(a.startDate)}:${a.distanceM}`;
    if (!typeRaw) a.sportInferred = true;
    rows.push({ outcome: { kind: 'activity', activity: a }, filename: get('filename') });
  });
  return { rows };
}

// ---------------------------------------------------------------------------
// JSON : activités au format de l'API Strava (tableau ou objet unique)
// ---------------------------------------------------------------------------
export function parseJson(text: string, fileName: string): ParseOutcome[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [{ kind: 'error', name: fileName, reason: 'JSON invalide' }];
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && (data as any).app === 'marathon-nantes-2027') {
    return [{ kind: 'error', name: fileName, reason: 'Ce fichier est une sauvegarde de l’application : utilisez « Restaurer une sauvegarde ».' }];
  }
  const list = Array.isArray(data) ? data : (data as any)?.activities ?? [data];
  if (!Array.isArray(list) || !list.length) return [{ kind: 'error', name: fileName, reason: 'Aucune activité trouvée dans le JSON' }];
  return list.map((raw: any, i: number): ParseOutcome => {
    if (!raw || typeof raw !== 'object' || raw.id === undefined) return { kind: 'error', name: `${fileName} #${i + 1}`, reason: 'Objet sans identifiant d’activité Strava' };
    const r = mapStravaActivity(raw, 'json');
    if (r.ok) return { kind: 'activity', activity: r.activity };
    return r.reason.startsWith('Données') ? { kind: 'error', name: r.name, reason: r.reason } : { kind: 'ignored', name: r.name, reason: r.reason };
  });
}
