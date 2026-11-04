// Pipeline d'importation : détection du format, lecture, filtrage des courses, dédoublonnage, rapport.
import { gunzipSync, unzipSync } from 'fflate';
import type { Activity } from '../domain/types';
import { mergeActivity, sameActivity } from './dedup';
import type { ParseOutcome } from './parsers';
import { parseCsv, parseFit, parseGpx, parseJson, parseTcx } from './parsers';

export interface InputFile {
  name: string;
  data: Uint8Array;
}

export interface ImportReport {
  filesRead: number;
  imported: number;
  updated: number;
  duplicates: number;
  ignored: number;
  errors: number;
  ignoredDetails: { name: string; reason: string }[];
  errorDetails: { name: string; reason: string }[];
  activities: Activity[];
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

/** Lit un fichier unitaire (éventuellement compressé .gz) et renvoie ses résultats. */
export function parseSingle(name: string, data: Uint8Array): ParseOutcome[] {
  let n = name.toLowerCase();
  let bytes = data;
  if (n.endsWith('.gz')) {
    try {
      bytes = gunzipSync(data);
    } catch {
      return [{ kind: 'error', name, reason: 'Archive .gz illisible' }];
    }
    n = n.slice(0, -3);
  }
  const base = name.split('/').pop() ?? name;
  if (n.endsWith('.gpx')) return [parseGpx(decode(bytes), base)];
  if (n.endsWith('.tcx')) return [parseTcx(decode(bytes), base)];
  if (n.endsWith('.fit')) return [parseFit(bytes, base)];
  if (n.endsWith('.json')) return parseJson(decode(bytes), base);
  if (n.endsWith('.csv')) {
    const { rows, error } = parseCsv(decode(bytes), base);
    return error ? [{ kind: 'error', name: base, reason: error }] : rows.map((r) => r.outcome);
  }
  return [{ kind: 'error', name: base, reason: 'Format non pris en charge (ZIP, CSV, JSON, GPX, TCX, FIT acceptés)' }];
}

const TRACK = /\.(gpx|tcx|fit)(\.gz)?$/i;

/** Export complet Strava : activities.csv + dossier activities/ contenant les traces. */
export function parseStravaZip(name: string, data: Uint8Array): ParseOutcome[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, { filter: (f) => /(^|\/)activities\.csv$/i.test(f.name) || (/(^|\/)activities\//i.test(f.name) && TRACK.test(f.name)) || (!f.name.includes('/') && (TRACK.test(f.name) || /\.(csv|json)$/i.test(f.name))) });
  } catch {
    return [{ kind: 'error', name, reason: 'Archive ZIP illisible ou corrompue' }];
  }
  const csvKey = Object.keys(files).find((k) => /(^|\/)activities\.csv$/i.test(k));
  const out: ParseOutcome[] = [];
  const usedTracks = new Set<string>();
  if (csvKey) {
    const { rows, error } = parseCsv(decode(files[csvKey]), 'activities.csv');
    if (error) out.push({ kind: 'error', name: 'activities.csv', reason: error });
    for (const row of rows) {
      if (row.outcome.kind !== 'activity' || !row.filename) {
        if (row.filename) usedTracks.add(normalizeKey(row.filename));
        out.push(row.outcome);
        continue;
      }
      const key = Object.keys(files).find((k) => normalizeKey(k) === normalizeKey(row.filename!));
      if (key) {
        usedTracks.add(normalizeKey(key));
        const track = parseSingle(key, files[key])[0];
        if (track?.kind === 'activity') {
          // La synthèse Strava (CSV) fait foi ; la trace apporte tours, temps au km et séries.
          const a = row.outcome.activity;
          out.push({ kind: 'activity', activity: { ...a, laps: track.activity.laps, splitsKm: track.activity.splitsKm, streams: track.activity.streams, avgHr: a.avgHr ?? track.activity.avgHr, maxHr: a.maxHr ?? track.activity.maxHr, avgCadenceSpm: a.avgCadenceSpm ?? track.activity.avgCadenceSpm, elevationGainM: a.elevationGainM ?? track.activity.elevationGainM, detailed: true } });
          continue;
        }
      }
      out.push(row.outcome);
    }
  }
  for (const [k, v] of Object.entries(files)) {
    if (k === csvKey || usedTracks.has(normalizeKey(k))) continue;
    // Sans CSV, chaque trace est lue seule ; avec CSV, seules les traces non référencées.
    if (TRACK.test(k) || (!k.includes('/') && /\.(csv|json)$/i.test(k))) out.push(...parseSingle(k, v));
  }
  if (!out.length) out.push({ kind: 'error', name, reason: 'Aucune activité trouvée : est-ce bien un export Strava (activities.csv et dossier activities/) ?' });
  return out;
}

function normalizeKey(k: string): string {
  return k.toLowerCase().replace(/^.*?(activities\/)/, '$1').replace(/^\.?\//, '');
}

/** Importe des fichiers et dédoublonne par rapport aux activités existantes et entre eux. */
export function importFiles(inputs: InputFile[], existing: Activity[]): ImportReport {
  const report: ImportReport = { filesRead: inputs.length, imported: 0, updated: 0, duplicates: 0, ignored: 0, errors: 0, ignoredDetails: [], errorDetails: [], activities: [] };
  const pool = [...existing];
  const touched = new Map<string, Activity>();
  for (const f of inputs) {
    const outcomes = f.name.toLowerCase().endsWith('.zip') ? parseStravaZip(f.name, f.data) : parseSingle(f.name, f.data);
    for (const o of outcomes) {
      if (o.kind === 'error') {
        report.errors++;
        report.errorDetails.push({ name: o.name, reason: o.reason });
        continue;
      }
      if (o.kind === 'ignored') {
        report.ignored++;
        if (report.ignoredDetails.length < 200) report.ignoredDetails.push({ name: o.name, reason: o.reason });
        continue;
      }
      const incoming = o.activity;
      const idx = pool.findIndex((a) => sameActivity(a, incoming));
      if (idx >= 0) {
        const { merged, changed } = mergeActivity(pool[idx], incoming);
        if (changed) {
          pool[idx] = merged;
          const wasNew = touched.has(merged.id) && !existing.some((e) => e.id === merged.id);
          touched.set(merged.id, merged);
          if (!wasNew) report.updated++;
        }
        report.duplicates++;
      } else {
        pool.push(incoming);
        touched.set(incoming.id, incoming);
        report.imported++;
      }
    }
  }
  report.activities = [...touched.values()];
  return report;
}

