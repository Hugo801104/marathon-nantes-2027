// Synchronisation des activités Strava : liste paginée, filtrage des courses, dédoublonnage,
// mise à jour des activités déjà connues, détails (tours, temps au km) dans la limite des quotas.
import type { Activity, Streams } from '../domain/types';
import { mergeActivity, sameActivity } from '../import/dedup';
import type { StravaApi } from './client';
import { StravaError } from './client';
import { mapStravaActivity } from './mapping';

export interface SyncReport {
  fetched: number;
  imported: number;
  updated: number;
  ignored: number;
  duplicates: number;
  errors: number;
  errorDetails: { name: string; reason: string }[];
  detailsFetched: number;
  detailsPending: number;
  activities: Activity[];
  stoppedByRateLimit: boolean;
}

export interface SyncOptions {
  api: StravaApi;
  existing: Activity[];
  /** Date de la dernière synchronisation (ISO). Les 14 jours précédents sont relus pour prendre en compte les modifications. */
  lastSyncAt?: string;
  /** Nombre maximal d'appels « détail » par synchronisation (quota Strava : 100 requêtes / 15 min). */
  maxDetails?: number;
  maxPages?: number;
  onProgress?: (msg: string) => void;
}

export async function syncStrava(o: SyncOptions): Promise<SyncReport> {
  const rep: SyncReport = { fetched: 0, imported: 0, updated: 0, ignored: 0, duplicates: 0, errors: 0, errorDetails: [], detailsFetched: 0, detailsPending: 0, activities: [], stoppedByRateLimit: false };
  const after = o.lastSyncAt ? Math.floor(Date.parse(o.lastSyncAt) / 1000) - 14 * 86400 : 0;
  const pool = [...o.existing];
  const touched = new Map<string, Activity>();
  const maxPages = o.maxPages ?? 25;
  try {
    for (let page = 1; page <= maxPages; page++) {
      o.onProgress?.(`Lecture des activités Strava (page ${page})…`);
      const list = await o.api.listActivities(after, page);
      if (!list.length) break;
      rep.fetched += list.length;
      for (const raw of list) {
        const r = mapStravaActivity(raw, 'strava_api');
        if (!r.ok) {
          if (r.reason.startsWith('Données')) {
            rep.errors++;
            rep.errorDetails.push({ name: r.name, reason: r.reason });
          } else rep.ignored++;
          continue;
        }
        const idx = pool.findIndex((a) => sameActivity(a, r.activity));
        if (idx >= 0) {
          rep.duplicates++;
          const { merged, changed } = mergeActivity(pool[idx], r.activity);
          if (changed) {
            pool[idx] = merged;
            touched.set(merged.id, merged);
            rep.updated++;
          }
        } else {
          pool.push(r.activity);
          touched.set(r.activity.id, r.activity);
          rep.imported++;
        }
      }
      if (list.length < 200) break;
    }
    // Détails (tours, temps au km, cadence, type « course ») pour les sorties récentes non détaillées.
    const oneYearAgo = new Date(Date.now() - 365 * 86400_000).toISOString();
    const pending = pool.filter((a) => a.stravaId && !a.detailed && a.startDate >= oneYearAgo).sort((a, b) => b.startDate.localeCompare(a.startDate));
    const max = o.maxDetails ?? 40;
    for (const a of pending.slice(0, max)) {
      o.onProgress?.(`Détails des sorties (${rep.detailsFetched + 1}/${Math.min(max, pending.length)})…`);
      const raw = await o.api.getActivity(a.stravaId!);
      const r = mapStravaActivity(raw, 'strava_api');
      if (!r.ok) continue;
      const idx = pool.findIndex((x) => x.id === a.id);
      const { merged } = mergeActivity(pool[idx], { ...r.activity, detailed: true });
      merged.detailed = true;
      if (r.activity.laps) merged.laps = r.activity.laps;
      if (r.activity.splitsKm) merged.splitsKm = r.activity.splitsKm;
      pool[idx] = merged;
      touched.set(merged.id, merged);
      rep.detailsFetched++;
    }
    rep.detailsPending = Math.max(0, pending.length - max);
  } catch (e) {
    if (e instanceof StravaError && e.kind === 'rate') {
      rep.stoppedByRateLimit = true;
    } else throw e;
  }
  rep.activities = [...touched.values()];
  return rep;
}

/** Récupère et simplifie les séries détaillées d'une activité (FC, allure, altitude). */
export async function fetchStreams(api: StravaApi, stravaId: number): Promise<Streams | undefined> {
  const s = await api.getStreams(stravaId);
  const t = s.time?.data;
  const d = s.distance?.data;
  if (!t || !d || t.length < 2) return undefined;
  const step = Math.max(1, Math.ceil(t.length / 600));
  const pick = (arr?: number[]) => (arr ? arr.filter((_, i) => i % step === 0) : undefined);
  return { t: pick(t)!, d: pick(d)!.map(Math.round), hr: pick(s.heartrate?.data), alt: pick(s.altitude?.data) };
}
