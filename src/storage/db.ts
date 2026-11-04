// Stockage local (IndexedDB). Aucune donnée ne quitte l'appareil sans action explicite de l'utilisateur.
import type { DBSchema, IDBPDatabase } from 'idb';
import { openDB } from 'idb';
import type { Activity, Adaptation, CheckIn, Feedback, Plan, Profile, Settings, StravaConnection } from '../domain/types';

export const DB_NAME = 'coach-marathon-nantes';
export const DB_VERSION = 1;

export interface KvRecords {
  profile: Profile;
  plan: Plan;
  settings: Settings;
  strava: StravaConnection;
  /** Programmes remplacés lors d'un recalcul (historique des versions). */
  planArchive: Plan[];
  /** Brouillon du questionnaire de profil. */
  onboardingDraft: unknown;
}

interface CoachDB extends DBSchema {
  kv: { key: string; value: unknown };
  activities: { key: string; value: Activity; indexes: { byDate: string } };
  feedback: { key: string; value: Feedback; indexes: { byDate: string } };
  checkins: { key: string; value: CheckIn };
  adaptations: { key: string; value: Adaptation };
  snapshots: { key: string; value: { id: string; createdAt: string; reason: string; json: string } };
}

let dbPromise: Promise<IDBPDatabase<CoachDB>> | null = null;

export function db(): Promise<IDBPDatabase<CoachDB>> {
  dbPromise ??= openDB<CoachDB>(DB_NAME, DB_VERSION, {
    upgrade(d) {
      d.createObjectStore('kv');
      d.createObjectStore('activities', { keyPath: 'id' }).createIndex('byDate', 'localDate');
      d.createObjectStore('feedback', { keyPath: 'id' }).createIndex('byDate', 'date');
      d.createObjectStore('checkins', { keyPath: 'date' });
      d.createObjectStore('adaptations', { keyPath: 'id' });
      d.createObjectStore('snapshots', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

/** Pour les tests : ferme et oublie la connexion. */
export async function resetDbConnection() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export async function getKv<K extends keyof KvRecords>(key: K): Promise<KvRecords[K] | undefined> {
  return (await (await db()).get('kv', key)) as KvRecords[K] | undefined;
}

export async function setKv<K extends keyof KvRecords>(key: K, value: KvRecords[K]): Promise<void> {
  await (await db()).put('kv', value, key);
}

export async function delKv(key: keyof KvRecords): Promise<void> {
  await (await db()).delete('kv', key);
}

export type ListStore = 'activities' | 'feedback' | 'checkins' | 'adaptations';

export async function getAll<S extends ListStore>(store: S): Promise<CoachDB[S]['value'][]> {
  return (await db()).getAll(store);
}

export async function putMany<S extends ListStore>(store: S, values: CoachDB[S]['value'][]): Promise<void> {
  if (!values.length) return;
  const tx = (await db()).transaction(store, 'readwrite');
  await Promise.all([...values.map((v) => tx.store.put(v as never)), tx.done]);
}

export async function deleteOne(store: ListStore, key: string): Promise<void> {
  await (await db()).delete(store, key);
}

export async function clearAll(): Promise<void> {
  const d = await db();
  const tx = d.transaction(['kv', 'activities', 'feedback', 'checkins', 'adaptations', 'snapshots'], 'readwrite');
  await Promise.all([tx.objectStore('kv').clear(), tx.objectStore('activities').clear(), tx.objectStore('feedback').clear(), tx.objectStore('checkins').clear(), tx.objectStore('adaptations').clear(), tx.objectStore('snapshots').clear(), tx.done]);
}

// Instantanés automatiques (sauvegarde locale après les modifications importantes), 10 derniers conservés.
const MAX_SNAPSHOTS = 10;

export async function addSnapshot(reason: string, json: string): Promise<void> {
  const d = await db();
  const id = new Date().toISOString();
  await d.put('snapshots', { id, createdAt: id, reason, json });
  const keys = (await d.getAllKeys('snapshots')).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SNAPSHOTS))) await d.delete('snapshots', k);
}

export async function listSnapshots() {
  return ((await (await db()).getAll('snapshots')) ?? []).sort((a, b) => b.id.localeCompare(a.id));
}
