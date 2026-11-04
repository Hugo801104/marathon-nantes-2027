// Charge d'entraînement interne (méthode « session-RPE » de Foster, 2001) : durée (min) × difficulté ressentie (1-10).
// Indicateurs dérivés : charge aiguë (7 j), chronique (moyenne hebdomadaire sur 28 j), ratio aigu/chronique,
// monotonie (Foster, 1998). Ce sont des ESTIMATIONS d'aide à la décision, pas des mesures physiologiques.
import type { Activity, CheckIn, Feedback, ISODate, Plan } from '../domain/types';
import { addDays, daysBetween, mondayOf } from './calendar';

export interface LoadEntry {
  date: ISODate;
  load: number;
  durationMin: number;
  rpe: number;
  estimated: boolean;
  activityId?: string;
}

/** RPE estimé à partir de la FC moyenne (% FCmax) quand aucun ressenti n'a été saisi. */
export function rpeFromHr(avgHr: number | undefined, maxHr: number | undefined): number | null {
  if (!avgHr || !maxHr) return null;
  const pct = avgHr / maxHr;
  if (pct < 0.7) return 3;
  if (pct < 0.78) return 4;
  if (pct < 0.85) return 6;
  if (pct < 0.9) return 7;
  return 8;
}

export function buildLoadEntries(activities: Activity[], feedback: Feedback[], plan: Plan | null, matches: Map<string, Activity>, maxHr?: number): LoadEntry[] {
  const fbByActivity = new Map<string, Feedback>();
  const fbBySession = new Map<string, Feedback>();
  for (const f of feedback) {
    if (f.activityId) fbByActivity.set(f.activityId, f);
    if (f.sessionId) fbBySession.set(f.sessionId, f);
  }
  const sessionByActivity = new Map<string, string>();
  matches.forEach((a, sid) => sessionByActivity.set(a.id, sid));
  const sessionById = new Map(plan?.sessions.map((s) => [s.id, s]) ?? []);

  const entries: LoadEntry[] = [];
  for (const a of activities) {
    const sid = sessionByActivity.get(a.id);
    const fb = fbByActivity.get(a.id) ?? (sid ? fbBySession.get(sid) : undefined);
    const durationMin = a.movingTimeSec / 60;
    if (fb) {
      entries.push({ date: a.localDate, load: durationMin * fb.rpe, durationMin, rpe: fb.rpe, estimated: false, activityId: a.id });
      continue;
    }
    const hrRpe = rpeFromHr(a.avgHr, maxHr);
    const s = sid ? sessionById.get(sid) : undefined;
    const rpe = hrRpe ?? (s ? (s.expectedRpe[0] + s.expectedRpe[1]) / 2 : a.isRace ? 8 : 4);
    entries.push({ date: a.localDate, load: durationMin * rpe, durationMin, rpe, estimated: true, activityId: a.id });
  }
  // Renforcement musculaire et séances saisies sans activité (feedback seul).
  for (const f of feedback) {
    if (f.activityId) continue;
    const s = f.sessionId ? sessionById.get(f.sessionId) : undefined;
    if (s && s.type !== 'renforcement' && matches.has(s.id)) continue;
    entries.push({ date: f.date, load: f.durationMin * f.rpe, durationMin: f.durationMin, rpe: f.rpe, estimated: false });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date));
}

export interface LoadState {
  acute: number;
  chronicWeekly: number;
  acwr: number | null;
  monotony: number | null;
  /** Nombre de jours d'historique disponibles (le ratio n'est fiable qu'après ~3 semaines). */
  historyDays: number;
}

export function loadState(entries: LoadEntry[], today: ISODate): LoadState {
  const daily = new Map<ISODate, number>();
  for (const e of entries) daily.set(e.date, (daily.get(e.date) ?? 0) + e.load);
  const sum = (from: number, to: number) => {
    let t = 0;
    for (let i = from; i <= to; i++) t += daily.get(addDays(today, -i)) ?? 0;
    return t;
  };
  const acute = sum(0, 6);
  const chronic28 = sum(0, 27);
  const chronicWeekly = chronic28 / 4;
  const first = entries[0]?.date;
  const historyDays = first ? Math.max(0, daysBetween(first, today) + 1) : 0;
  const week = Array.from({ length: 7 }, (_, i) => daily.get(addDays(today, -i)) ?? 0);
  const mean = week.reduce((a, b) => a + b, 0) / 7;
  const sd = Math.sqrt(week.reduce((a, b) => a + (b - mean) ** 2, 0) / 7);
  return {
    acute,
    chronicWeekly,
    acwr: historyDays >= 21 && chronicWeekly > 0 ? acute / chronicWeekly : null,
    monotony: mean > 0 && sd > 0 ? mean / sd : null,
    historyDays,
  };
}

export interface WeeklyLoad {
  weekStart: ISODate;
  load: number;
  km: number;
  sessions: number;
  longestKm: number;
}

export function weeklyAggregates(activities: Activity[], entries: LoadEntry[]): WeeklyLoad[] {
  const map = new Map<ISODate, WeeklyLoad>();
  const get = (d: ISODate) => {
    const k = mondayOf(d);
    let w = map.get(k);
    if (!w) map.set(k, (w = { weekStart: k, load: 0, km: 0, sessions: 0, longestKm: 0 }));
    return w;
  };
  for (const a of activities) {
    const w = get(a.localDate);
    w.km += a.distanceM / 1000;
    w.sessions++;
    w.longestKm = Math.max(w.longestKm, a.distanceM / 1000);
  }
  for (const e of entries) get(e.date).load += e.load;
  return [...map.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

/** Volume moyen et plus longue sortie sur les dernières semaines complètes (données réelles). */
export function recentTraining(activities: Activity[], today: ISODate, weeks = 4): { weeklyKm: number; longestKm: number; runs: number } | null {
  const from = addDays(mondayOf(today), -7 * weeks);
  const to = addDays(mondayOf(today), -1);
  const recent = activities.filter((a) => a.localDate >= from && a.localDate <= to);
  if (recent.length < 3) return null;
  const km = recent.reduce((s, a) => s + a.distanceM / 1000, 0);
  return { weeklyKm: km / weeks, longestKm: Math.max(...recent.map((a) => a.distanceM / 1000)), runs: recent.length / weeks };
}

export interface FatigueIndicator {
  level: 'basse' | 'moderee' | 'elevee' | 'inconnue';
  score: number | null;
  reasons: string[];
}

/** Indicateur de fatigue combinant ressentis récents et charge. Estimation, pas un diagnostic. */
export function fatigueIndicator(load: LoadState, feedback: Feedback[], checkins: CheckIn[], today: ISODate): FatigueIndicator {
  const reasons: string[] = [];
  const since = addDays(today, -6);
  const fb = feedback.filter((f) => f.date >= since && f.date <= today);
  const ci = checkins.filter((c) => c.date >= since && c.date <= today);
  if (!fb.length && !ci.length && load.acwr === null) return { level: 'inconnue', score: null, reasons: ['Pas assez de données : renseignez vos ressentis après les séances.'] };
  let score = 0;
  let n = 0;
  if (fb.length) {
    const f = fb.reduce((s, x) => s + x.fatigue, 0) / fb.length;
    score += (f - 1) / 4;
    n++;
    if (f >= 3.5) reasons.push(`Fatigue ressentie élevée après les séances (${f.toFixed(1)}/5).`);
  }
  if (ci.length) {
    const c = ci.reduce((s, x) => s + (x.fatigue + (6 - x.sleep) + x.soreness + x.stress) / 4, 0) / ci.length;
    score += (c - 1) / 4;
    n++;
    if (c >= 3.5) reasons.push('Bilans quotidiens dégradés (fatigue, sommeil, courbatures, stress).');
  }
  if (load.acwr !== null) {
    const a = Math.min(1, Math.max(0, (load.acwr - 0.8) / 0.8));
    score += a;
    n++;
    if (load.acwr > 1.3) reasons.push(`Charge des 7 derniers jours supérieure de ${Math.round((load.acwr - 1) * 100)} % à votre moyenne.`);
  }
  const s = score / n;
  const level = s >= 0.6 ? 'elevee' : s >= 0.35 ? 'moderee' : 'basse';
  if (!reasons.length) reasons.push(level === 'basse' ? 'Ressentis et charge cohérents avec une bonne récupération.' : 'Fatigue modérée, normale en période de charge.');
  return { level, score: s, reasons };
}
