// État de l'application et actions. Toute action qui modifie des données les enregistre aussitôt dans
// IndexedDB ; les modifications importantes déclenchent aussi un instantané local (sauvegarde automatique).
import { useSyncExternalStore } from 'react';
import type { Activity, Adaptation, CheckIn, Feedback, ISODate, Performance, Plan, Profile, Settings, StravaConnection } from '../domain/types';
import { RACE } from '../domain/types';
import { acceptProposal, evaluateAdaptations, revertChanges } from '../engine/adaptation';
import { todayISO } from '../engine/calendar';
import { buildLoadEntries, loadState, recentTraining } from '../engine/load';
import { matchActivities } from '../engine/matching';
import { moveSession as moveInPlan, regeneratePlan } from '../engine/moves';
import { computePaces } from '../engine/paces';
import { generatePlan } from '../engine/planner';
import { performancesFromActivities } from '../engine/prediction';
import type { ImportReport, InputFile } from '../import/importer';
import type { BackupFile } from '../storage/backup';
import { backupFileName } from '../storage/backup';
import type { AppData } from '../storage/repo';
import * as repo from '../storage/repo';
import type { SyncReport } from '../strava/sync';

declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export interface State extends AppData {
  loaded: boolean;
  today: ISODate;
  notice: { kind: 'info' | 'succes' | 'erreur'; text: string } | null;
}

const empty: State = {
  loaded: false,
  today: todayISO(),
  notice: null,
  profile: null,
  plan: null,
  settings: { autoAdapt: true, stravaAuthUrl: '', theme: 'auto' },
  strava: null,
  planArchive: [],
  activities: [],
  feedback: [],
  checkins: [],
  adaptations: [],
};

let state: State = empty;
const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function getState() {
  return state;
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(state),
    () => sel(state),
  );
}

export function notify(kind: 'info' | 'succes' | 'erreur', text: string) {
  set({ notice: { kind, text } });
}
export function clearNotice() {
  set({ notice: null });
}

const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function snap(reason: string) {
  await repo.snapshot(reason, state, APP_VERSION);
}

// ---------------------------------------------------------------------------
// Dérivés
// ---------------------------------------------------------------------------

export function allPerformances(s: State): Performance[] {
  return [...(s.profile?.performances ?? []), ...performancesFromActivities(s.activities)];
}

function recentOrDeclared(s: State) {
  const r = recentTraining(s.activities, s.today, 4);
  return r ? { weeklyKm: r.weeklyKm, longestKm: r.longestKm } : undefined;
}

/** Réévalue les adaptations (déclenchée après chaque saisie, import ou synchronisation). */
export async function evaluate() {
  const s = state;
  if (!s.plan || !s.profile) return;
  const matches = matchActivities(s.plan, s.activities);
  const entries = buildLoadEntries(s.activities, s.feedback, s.plan, matches, s.profile.current.maxHr);
  const latest = computePaces({ profile: s.profile, today: s.today, extraPerformances: performancesFromActivities(s.activities), recentWeeklyKm: recentOrDeclared(s)?.weeklyKm, recentLongestKm: recentOrDeclared(s)?.longestKm });
  const { notes: _n, estimateSec: _e, ...latestPaces } = latest;
  const out = evaluateAdaptations({ plan: s.plan, activities: s.activities, feedback: s.feedback, checkins: s.checkins, existing: s.adaptations, matches, load: loadState(entries, s.today), today: s.today, autoApply: s.settings.autoAdapt, latestPaces });
  if (!out.created.length) return;
  await repo.saveAdaptations(out.created);
  if (out.plan !== s.plan) await repo.savePlan(out.plan);
  set({ plan: out.plan, adaptations: [...out.created, ...s.adaptations] });
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

export async function init() {
  try {
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => undefined);
  } catch {
    /* non disponible */
  }
  const data = await repo.loadAppData();
  const envUrl = (import.meta.env.VITE_STRAVA_AUTH_URL as string | undefined) ?? '';
  if (!data.settings.stravaAuthUrl && envUrl) data.settings.stravaAuthUrl = envUrl;
  set({ ...data, loaded: true, today: todayISO() });
  const { handleOAuthReturn } = await import('./strava-actions');
  await handleOAuthReturn();
  await evaluate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayISO() !== state.today) {
      set({ today: todayISO() });
      void evaluate();
    }
  });
}

// ---------------------------------------------------------------------------
// Profil et programme
// ---------------------------------------------------------------------------

export async function validateProfileAndGenerate(profile: Profile) {
  const p: Profile = { ...profile, validatedAt: new Date().toISOString() };
  const plan = generatePlan({ profile: p, today: state.today, recent: recentOrDeclared(state), extraPerformances: performancesFromActivities(state.activities) });
  await repo.saveProfile(p);
  if (state.plan) await archivePlan(state.plan);
  await repo.savePlan(plan);
  set({ profile: p, plan });
  await snap('Programme généré');
  await evaluate();
}

async function archivePlan(old: Plan) {
  const archive = [...state.planArchive, old].slice(-5);
  await repo.savePlanArchive(archive);
  set({ planArchive: archive });
}

export async function saveProfileOnly(profile: Profile) {
  await repo.saveProfile(profile);
  set({ profile });
  await snap('Profil modifié');
}

/** Recalcule les semaines à venir depuis la situation actuelle, sans toucher à l'historique. */
export async function recalculatePlan(reason = 'Recalcul du programme') {
  const { profile, plan } = state;
  if (!profile || !plan) return;
  const next = regeneratePlan(plan, { profile, today: state.today, recent: recentOrDeclared(state), extraPerformances: performancesFromActivities(state.activities) });
  await archivePlan(plan);
  await repo.savePlan(next);
  const ad: Adaptation = { id: uid('ad'), createdAt: new Date().toISOString(), triggerKey: uid('recalcul-manuel'), rule: 'recalcul', severity: 'info', title: 'Programme recalculé', reason: `${reason}. Les semaines passées et la semaine en cours sont conservées ; le programme est reconstruit à partir du ${next.weeks[next.regeneratedFromWeek ?? 0]?.startDate ?? ''} selon votre profil et vos données récentes.`, changes: [], status: 'appliquee' };
  await repo.saveAdaptations([ad]);
  set({ plan: next, adaptations: [ad, ...state.adaptations] });
  await snap(reason);
}

// ---------------------------------------------------------------------------
// Séances
// ---------------------------------------------------------------------------

async function updatePlan(plan: Plan) {
  await repo.savePlan(plan);
  set({ plan });
}

export async function moveSession(sessionId: string, target: ISODate) {
  if (!state.plan) return;
  const { plan, changes } = moveInPlan(state.plan, sessionId, target, state.today);
  const s = changes[0].before!;
  const ad: Adaptation = { id: uid('ad'), createdAt: new Date().toISOString(), triggerKey: uid('deplacement'), rule: 'deplacement', severity: 'info', title: `${s.title} déplacée`, reason: `Séance déplacée du ${s.date} au ${target} à votre demande${changes.length > 1 ? ' (échangée avec la séance de ce jour)' : ''}. La règle des 48 h entre séances exigeantes est respectée.`, changes, status: 'appliquee' };
  await repo.saveAdaptations([ad]);
  set({ adaptations: [ad, ...state.adaptations] });
  await updatePlan(plan);
}

export async function setSkipped(sessionId: string, skipped: boolean) {
  if (!state.plan) return;
  await updatePlan({ ...state.plan, sessions: state.plan.sessions.map((s) => (s.id === sessionId ? { ...s, skipped } : s)) });
  await evaluate();
}

export async function linkActivity(sessionId: string, activityId: string | undefined) {
  if (!state.plan) return;
  await updatePlan({ ...state.plan, sessions: state.plan.sessions.map((s) => (s.id === sessionId ? { ...s, linkedActivityId: activityId, skipped: false } : s.linkedActivityId === activityId && activityId ? { ...s, linkedActivityId: undefined } : s)) });
  await evaluate();
}

export interface FeedbackInput extends Omit<Feedback, 'id' | 'createdAt'> {
  /** Saisie manuelle quand aucune activité n'est importée. */
  manual?: { distanceKm: number; durationMin: number; avgHr?: number };
  /** Résultat chronométré d'un test de terrain. */
  testResult?: { distanceM: number; timeSec: number };
}

export async function saveFeedback(input: FeedbackInput) {
  const { manual, testResult, ...fbData } = input;
  let activityId = fbData.activityId;
  if (manual && manual.distanceKm > 0 && manual.durationMin > 0) {
    const a: Activity = { id: uid('manuel'), source: 'manuel', sport: 'run', name: 'Saisie manuelle', startDate: new Date(`${fbData.date}T12:00:00`).toISOString(), localDate: fbData.date, distanceM: Math.round(manual.distanceKm * 1000), movingTimeSec: Math.round(manual.durationMin * 60), elapsedTimeSec: Math.round(manual.durationMin * 60), avgHr: manual.avgHr, importedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await repo.saveActivities([a]);
    activityId = a.id;
    set({ activities: [a, ...state.activities] });
    if (fbData.sessionId && state.plan) await updatePlan({ ...state.plan, sessions: state.plan.sessions.map((s) => (s.id === fbData.sessionId ? { ...s, linkedActivityId: a.id, skipped: false } : s)) });
  }
  const existing = state.feedback.find((f) => (fbData.sessionId && f.sessionId === fbData.sessionId) || (activityId && f.activityId === activityId));
  const fb: Feedback = { ...fbData, activityId, id: existing?.id ?? uid('fb'), createdAt: existing?.createdAt ?? new Date().toISOString() };
  await repo.saveFeedback([fb]);
  set({ feedback: [...state.feedback.filter((f) => f.id !== fb.id), fb] });
  if (testResult && state.profile) {
    const perf: Performance = { id: uid('perf'), date: fbData.date, distanceM: testResult.distanceM, timeSec: testResult.timeSec, kind: 'test', source: 'seance', label: 'Test de terrain' };
    const profile = { ...state.profile, performances: [...state.profile.performances, perf] };
    await repo.saveProfile(profile);
    set({ profile });
  }
  await snap('Séance renseignée');
  await evaluate();
}

export async function saveCheckin(c: CheckIn) {
  await repo.saveCheckins([c]);
  set({ checkins: [...state.checkins.filter((x) => x.date !== c.date), c] });
  await evaluate();
}

// ---------------------------------------------------------------------------
// Adaptations
// ---------------------------------------------------------------------------

export async function acceptAdaptation(id: string) {
  const ad = state.adaptations.find((a) => a.id === id);
  if (!ad || !state.plan) return;
  if (ad.rule === 'recalcul' && ad.changes.length === 0) {
    await repo.saveAdaptations([{ ...ad, status: 'appliquee' }]);
    set({ adaptations: state.adaptations.map((a) => (a.id === id ? { ...a, status: 'appliquee' } : a)) });
    await recalculatePlan('Recalcul après interruption');
    return;
  }
  const { plan, adaptation } = acceptProposal(state.plan, ad);
  await repo.saveAdaptations([adaptation]);
  set({ adaptations: state.adaptations.map((a) => (a.id === id ? adaptation : a)) });
  await updatePlan(plan);
  await snap('Adaptation appliquée');
}

export async function rejectAdaptation(id: string) {
  const ad = state.adaptations.find((a) => a.id === id);
  if (!ad) return;
  const upd = { ...ad, status: 'refusee' as const };
  await repo.saveAdaptations([upd]);
  set({ adaptations: state.adaptations.map((a) => (a.id === id ? upd : a)) });
}

export async function revertAdaptation(id: string) {
  const ad = state.adaptations.find((a) => a.id === id);
  if (!ad || !state.plan || ad.status !== 'appliquee') return;
  const plan = revertChanges(state.plan, ad);
  const upd = { ...ad, status: 'annulee' as const };
  await repo.saveAdaptations([upd]);
  set({ adaptations: state.adaptations.map((a) => (a.id === id ? upd : a)) });
  await updatePlan(plan);
}

// ---------------------------------------------------------------------------
// Activités et import
// ---------------------------------------------------------------------------

export async function mergeImported(activities: Activity[]) {
  if (!activities.length) return;
  await repo.saveActivities(activities);
  const ids = new Set(activities.map((a) => a.id));
  set({ activities: [...activities, ...state.activities.filter((a) => !ids.has(a.id))].sort((a, b) => b.startDate.localeCompare(a.startDate)) });
}

export async function importUserFiles(files: File[]): Promise<ImportReport> {
  const { importFiles } = await import('../import/importer');
  const inputs: InputFile[] = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const report = importFiles(inputs, state.activities);
  await mergeImported(report.activities);
  if (report.imported || report.updated) {
    await snap(`Import de ${report.imported} activité(s)`);
    await evaluate();
  }
  return report;
}

export async function updateActivity(a: Activity) {
  await repo.saveActivities([a]);
  set({ activities: state.activities.map((x) => (x.id === a.id ? a : x)) });
  await evaluate();
}

export async function deleteActivity(id: string) {
  await repo.deleteOne('activities', id);
  set({ activities: state.activities.filter((a) => a.id !== id) });
}

export async function deleteActivitiesWhere(pred: (a: Activity) => boolean) {
  const del = state.activities.filter(pred);
  for (const a of del) await repo.deleteOne('activities', a.id);
  set({ activities: state.activities.filter((a) => !pred(a)) });
  return del.length;
}

export function applySyncReport(r: SyncReport) {
  return mergeImported(r.activities);
}

// ---------------------------------------------------------------------------
// Paramètres, Strava, sauvegarde
// ---------------------------------------------------------------------------

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  await repo.saveSettings(settings);
  set({ settings });
}

export async function setStrava(conn: StravaConnection | null) {
  await repo.saveStrava(conn);
  set({ strava: conn });
}

export function downloadBackup() {
  const b = repo.exportBackup(state, APP_VERSION);
  const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  void updateSettings({ lastExportAt: new Date().toISOString() });
}

export async function restoreFromBackup(b: BackupFile) {
  const data = await repo.restoreBackup(b, state, APP_VERSION);
  set({ ...data, today: todayISO() });
}

export async function restoreSnapshot(json: string) {
  const { parseBackupText } = await import('../storage/backup');
  const v = parseBackupText(json);
  if (!v.ok || !v.backup) throw new Error(v.errors.join(' '));
  await restoreFromBackup(v.backup);
}

export async function wipeEverything() {
  await repo.wipeAll();
  set({ ...empty, loaded: true, today: todayISO() });
}

export const RACE_INFO = RACE;
