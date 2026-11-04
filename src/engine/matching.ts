// Association des activités réalisées aux séances prévues, et statut de chaque séance.
import type { Activity, ISODate, Plan, Session } from '../domain/types';
import { addDays } from './calendar';

export type SessionStatus = 'prevue' | 'realisee' | 'adaptee' | 'manquee' | 'annulee' | 'repos';

export const isRunSession = (s: Session) => s.type !== 'renforcement' && s.type !== 'repos';

/**
 * Associe au plus une activité à chaque séance de course :
 *  1. liaisons manuelles ;
 *  2. même jour (activité la plus proche en distance) ;
 *  3. à défaut, la veille ou le lendemain si l'activité n'est liée à rien (séance décalée).
 */
export function matchActivities(plan: Plan | null, activities: Activity[]): Map<string, Activity> {
  const result = new Map<string, Activity>();
  if (!plan) return result;
  const used = new Set<string>();
  const byId = new Map(activities.map((a) => [a.id, a]));
  const byDate = new Map<ISODate, Activity[]>();
  for (const a of activities) {
    const list = byDate.get(a.localDate) ?? [];
    list.push(a);
    byDate.set(a.localDate, list);
  }
  const runSessions = plan.sessions.filter(isRunSession);

  for (const s of runSessions) {
    if (s.linkedActivityId && byId.has(s.linkedActivityId)) {
      result.set(s.id, byId.get(s.linkedActivityId)!);
      used.add(s.linkedActivityId);
    }
  }
  const pick = (s: Session, date: ISODate) => {
    const cands = (byDate.get(date) ?? []).filter((a) => !used.has(a.id));
    if (!cands.length) return null;
    return cands.reduce((best, a) => (Math.abs(a.distanceM / 1000 - s.distanceKm) < Math.abs(best.distanceM / 1000 - s.distanceKm) ? a : best));
  };
  for (const s of runSessions) {
    if (result.has(s.id) || s.skipped) continue;
    const a = pick(s, s.date);
    if (a) {
      result.set(s.id, a);
      used.add(a.id);
    }
  }
  for (const s of runSessions) {
    if (result.has(s.id) || s.skipped) continue;
    // Pas d'association décalée si une autre séance est prévue le jour de l'activité.
    for (const d of [addDays(s.date, 1), addDays(s.date, -1)]) {
      if (runSessions.some((o) => o.date === d && o.id !== s.id)) continue;
      const a = pick(s, d);
      if (a) {
        result.set(s.id, a);
        used.add(a.id);
        break;
      }
    }
  }
  return result;
}

export function sessionStatus(s: Session, matched: Activity | undefined, today: ISODate, completedStrength?: boolean): SessionStatus {
  if (s.type === 'repos') return 'repos';
  if (s.skipped) return 'annulee';
  if (s.type === 'renforcement') return completedStrength ? 'realisee' : s.date < today ? 'manquee' : 'prevue';
  if (matched) return 'realisee';
  if (s.date < today) return s.optional ? 'annulee' : 'manquee';
  return s.status === 'adaptee' ? 'adaptee' : 'prevue';
}

export const STATUS_LABEL: Record<SessionStatus, string> = {
  prevue: 'Prévue',
  realisee: 'Réalisée',
  adaptee: 'Adaptée',
  manquee: 'Manquée',
  annulee: 'Non réalisée',
  repos: 'Repos',
};
