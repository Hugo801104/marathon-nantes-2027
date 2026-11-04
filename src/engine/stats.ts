// Agrégats hebdomadaires pour les graphiques de progression. Tous les indicateurs sont des estimations.
import type { Activity, Plan, Profile } from '../domain/types';
import { addDays, mondayOf } from './calendar';
import type { LoadEntry } from './load';
import { isRunSession } from './matching';
import { vdotFromPerformance, isUsablePerformance } from './vdot';

export interface WeekStat {
  weekStart: string;
  label: string;
  plannedKm: number | null;
  doneKm: number;
  sessions: number;
  plannedSessions: number | null;
  longestKm: number;
  plannedLongKm: number | null;
  easyPace: number | null;
  /** Vitesse (m/min) par battement cardiaque sur les footings : hausse = meilleure efficacité. */
  efficiency: number | null;
  load: number;
  acwr: number | null;
  easyMin: number;
  moderateMin: number;
  hardMin: number;
}

export function weeklyStats(plan: Plan | null, activities: Activity[], entries: LoadEntry[], matches: Map<string, Activity>, profile: Profile | null, fromMonday: string, toMonday: string): WeekStat[] {
  const out: WeekStat[] = [];
  const sessionByAct = new Map<string, NonNullable<Plan['sessions']>[number]>();
  matches.forEach((a, sid) => {
    const s = plan?.sessions.find((x) => x.id === sid);
    if (s) sessionByAct.set(a.id, s);
  });
  const ef = plan?.paces.zones.endurance;
  const mp = plan?.paces.marathonPace ?? 0;
  const hr = plan?.paces.hr;
  const loadByDate = new Map<string, number>();
  for (const e of entries) loadByDate.set(e.date, (loadByDate.get(e.date) ?? 0) + e.load);
  const sumLoad = (end: string, days: number) => {
    let t = 0;
    for (let i = 0; i < days; i++) t += loadByDate.get(addDays(end, -i)) ?? 0;
    return t;
  };
  for (let m = fromMonday; m <= toMonday; m = addDays(m, 7)) {
    const end = addDays(m, 6);
    const acts = activities.filter((a) => a.localDate >= m && a.localDate <= end);
    const week = plan?.weeks.find((w) => w.startDate === m);
    const ps = week ? plan!.sessions.filter((s) => s.weekIndex === week.index && isRunSession(s) && s.type !== 'course' && !s.optional) : [];
    const easyActs = acts.filter((a) => {
      const s = sessionByAct.get(a.id);
      if (a.isRace || a.distanceM < 4000) return false;
      if (s) return s.intensity === 'facile';
      const p = a.movingTimeSec / (a.distanceM / 1000);
      return ef ? p >= ef.min - 15 : true;
    });
    const dist = easyActs.reduce((s, a) => s + a.distanceM, 0);
    const time = easyActs.reduce((s, a) => s + a.movingTimeSec, 0);
    const withHr = easyActs.filter((a) => a.avgHr && a.avgHr > 80);
    const eff = withHr.length ? withHr.reduce((s, a) => s + a.distanceM / (a.movingTimeSec / 60) / a.avgHr!, 0) / withHr.length : null;
    let easyMin = 0;
    let moderateMin = 0;
    let hardMin = 0;
    for (const a of acts) {
      const min = a.movingTimeSec / 60;
      const s = sessionByAct.get(a.id);
      let cls: 'facile' | 'modere' | 'difficile';
      if (hr?.endurance && hr.seuil && a.avgHr) cls = a.avgHr < hr.endurance.max + 3 ? 'facile' : a.avgHr < hr.seuil.min ? 'modere' : 'difficile';
      else if (s) cls = s.intensity === 'repos' ? 'facile' : s.intensity;
      else if (a.isRace) cls = 'difficile';
      else cls = mp && a.movingTimeSec / (a.distanceM / 1000) < mp + 10 ? 'modere' : 'facile';
      if (cls === 'facile') easyMin += min;
      else if (cls === 'modere') moderateMin += min;
      else hardMin += min;
    }
    const acute = sumLoad(end, 7);
    const chronic = sumLoad(end, 28) / 4;
    const hasHistory = entries.some((e) => e.date <= addDays(end, -21));
    out.push({
      weekStart: m,
      label: `${m.slice(8)}/${m.slice(5, 7)}`,
      plannedKm: week ? Math.round(ps.reduce((s, x) => s + x.distanceKm, 0) * 10) / 10 : null,
      doneKm: Math.round(acts.reduce((s, a) => s + a.distanceM, 0) / 100) / 10,
      sessions: acts.length,
      plannedSessions: week ? ps.length : null,
      longestKm: Math.round(Math.max(0, ...acts.map((a) => a.distanceM / 1000)) * 10) / 10,
      plannedLongKm: week ? week.longRunKm || null : null,
      easyPace: dist > 0 ? Math.round(time / (dist / 1000)) : null,
      efficiency: eff ? Math.round(eff * 1000) / 1000 : null,
      load: Math.round(acts.length ? sumLoad(end, 7) : 0),
      acwr: hasHistory && chronic > 0 ? Math.round((acute / chronic) * 100) / 100 : null,
      easyMin: Math.round(easyMin),
      moderateMin: Math.round(moderateMin),
      hardMin: Math.round(hardMin),
    });
  }
  void profile;
  return out;
}

export function performanceTimeline(perfs: { date: string; distanceM: number; timeSec: number; label?: string }[]) {
  return perfs
    .filter((p) => isUsablePerformance(p.distanceM, p.timeSec))
    .map((p) => ({ date: p.date, vdot: Math.round(vdotFromPerformance(p.distanceM, p.timeSec) * 10) / 10, distanceM: p.distanceM, timeSec: p.timeSec, label: p.label }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function defaultRange(plan: Plan | null, today: string, weeksBack: number): [string, string] {
  const end = mondayOf(today);
  const start = addDays(end, -7 * weeksBack);
  return [plan && plan.startDate < start && weeksBack > 900 ? plan.startDate : start, end];
}
