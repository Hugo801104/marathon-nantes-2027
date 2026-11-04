// Accès aux données de l'application : chargement, enregistrement, sauvegarde, restauration, suppression.
import type { Activity, Adaptation, CheckIn, Feedback, Plan, Profile, Settings, StravaConnection } from '../domain/types';
import { DEFAULT_SETTINGS } from '../domain/types';
import type { BackupData, BackupFile } from './backup';
import { buildBackup } from './backup';
import { addSnapshot, clearAll, db, delKv, getAll, getKv, listSnapshots, putMany, setKv } from './db';

export interface AppData {
  profile: Profile | null;
  plan: Plan | null;
  settings: Settings;
  strava: StravaConnection | null;
  planArchive: Plan[];
  activities: Activity[];
  feedback: Feedback[];
  checkins: CheckIn[];
  adaptations: Adaptation[];
}

export async function loadAppData(): Promise<AppData> {
  const [profile, plan, settings, strava, planArchive, activities, feedback, checkins, adaptations] = await Promise.all([
    getKv('profile'),
    getKv('plan'),
    getKv('settings'),
    getKv('strava'),
    getKv('planArchive'),
    getAll('activities'),
    getAll('feedback'),
    getAll('checkins'),
    getAll('adaptations'),
  ]);
  return {
    profile: profile ?? null,
    plan: plan ?? null,
    settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
    strava: strava ?? null,
    planArchive: planArchive ?? [],
    activities: activities.sort((a, b) => b.startDate.localeCompare(a.startDate)),
    feedback,
    checkins,
    adaptations: adaptations.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export function toBackupData(d: AppData): BackupData {
  return {
    profile: d.profile,
    settings: d.settings,
    plan: d.plan,
    planArchive: d.planArchive,
    activities: d.activities,
    feedback: d.feedback,
    checkins: d.checkins,
    adaptations: d.adaptations,
    strava: d.strava ? { athleteId: d.strava.athleteId, athleteName: d.strava.athleteName, lastSyncAt: d.strava.lastSyncAt } : null,
  };
}

export function exportBackup(d: AppData, appVersion: string): BackupFile {
  return buildBackup(toBackupData(d), appVersion);
}

/** Sauvegarde locale automatique (instantané) après une modification importante. */
export async function snapshot(reason: string, d: AppData, appVersion: string): Promise<void> {
  try {
    await addSnapshot(reason, JSON.stringify(exportBackup(d, appVersion)));
  } catch {
    // L'instantané est une sécurité supplémentaire : son échec ne doit pas bloquer l'action.
  }
}

/**
 * Restaure une sauvegarde validée. Remplace les données actuelles : l'interface DOIT avoir demandé confirmation
 * et un instantané des données actuelles est créé juste avant (annulation possible depuis « Données »).
 * La connexion Strava existante (jetons) est conservée si elle concerne le même athlète.
 */
export async function restoreBackup(b: BackupFile, current: AppData, appVersion: string): Promise<AppData> {
  await snapshot('Avant restauration', current, appVersion);
  const keepStrava = current.strava && b.data.strava && current.strava.athleteId === b.data.strava.athleteId ? current.strava : null;
  const snapshots = await listSnapshots();
  await clearAll();
  // Les instantanés sont conservés malgré l'effacement.
  const d = await db();
  for (const s of snapshots) await d.put('snapshots', s);
  const data = b.data;
  if (data.profile) await setKv('profile', data.profile);
  if (data.plan) await setKv('plan', data.plan);
  await setKv('settings', data.settings);
  await setKv('planArchive', data.planArchive);
  if (keepStrava) await setKv('strava', keepStrava);
  await putMany('activities', data.activities);
  await putMany('feedback', data.feedback);
  await putMany('checkins', data.checkins);
  await putMany('adaptations', data.adaptations);
  return loadAppData();
}

export async function wipeAll(): Promise<void> {
  await clearAll();
}

export async function saveProfile(p: Profile) { await setKv('profile', p); }
export async function savePlan(p: Plan) { await setKv('plan', p); }
export async function saveSettings(s: Settings) { await setKv('settings', s); }
export async function savePlanArchive(a: Plan[]) { await setKv('planArchive', a); }
export async function saveStrava(s: StravaConnection | null) { if (s) await setKv('strava', s); else await delKv('strava'); }
export async function saveActivities(a: Activity[]) { await putMany('activities', a); }
export async function saveFeedback(f: Feedback[]) { await putMany('feedback', f); }
export async function saveCheckins(c: CheckIn[]) { await putMany('checkins', c); }
export async function saveAdaptations(a: Adaptation[]) { await putMany('adaptations', a); }
export { deleteOne } from './db';
