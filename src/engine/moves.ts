// Déplacement d'une séance dans sa semaine, sans casser la cohérence du programme,
// et recalcul du programme en conservant l'historique.
import type { ISODate, Plan, Session, SessionChange } from '../domain/types';
import { addDays, daysBetween, mondayOf } from './calendar';
import { isRunSession } from './matching';
import type { GenerateInput } from './planner';
import { generatePlan, planStartDate } from './planner';

export interface MoveCheck {
  ok: boolean;
  reason?: string;
  /** Séance déjà présente ce jour-là, échangée avec la séance déplacée. */
  swapWith?: Session;
}

export function checkMove(plan: Plan, sessionId: string, target: ISODate, today: ISODate): MoveCheck {
  const s = plan.sessions.find((x) => x.id === sessionId);
  if (!s) return { ok: false, reason: 'Séance introuvable.' };
  if (s.type === 'course') return { ok: false, reason: 'La date du marathon ne peut pas être modifiée.' };
  if (target === s.date) return { ok: false, reason: 'La séance est déjà prévue ce jour-là.' };
  if (mondayOf(target) !== mondayOf(s.date)) return { ok: false, reason: 'Une séance ne peut être déplacée qu’à l’intérieur de sa semaine, pour ne pas perturber la progression.' };
  if (target < today || s.date < today) return { ok: false, reason: 'Impossible de déplacer une séance vers ou depuis un jour passé.' };
  const race = plan.sessions.find((x) => x.type === 'course');
  if (race && target === race.date) return { ok: false, reason: 'Le jour du marathon est réservé à la course.' };
  if (s.type === 'renforcement') {
    const hardNext = plan.sessions.some((x) => x.hard && x.date === addDays(target, 1));
    return hardNext ? { ok: false, reason: 'Évitez le renforcement la veille d’une séance exigeante ou de la sortie longue.' } : { ok: true };
  }
  const there = plan.sessions.filter((x) => x.date === target && isRunSession(x) && x.id !== s.id);
  if (there.length > 1) return { ok: false, reason: 'Plusieurs séances sont déjà prévues ce jour-là.' };
  const swap = there[0];
  // Après déplacement (et échange éventuel), aucune paire de séances exigeantes ne doit être à moins de 48 h.
  const positions = new Map<string, ISODate>();
  for (const x of plan.sessions) if (isRunSession(x)) positions.set(x.id, x.date);
  positions.set(s.id, target);
  if (swap) positions.set(swap.id, s.date);
  const hard = plan.sessions.filter((x) => x.hard && isRunSession(x));
  for (let i = 0; i < hard.length; i++)
    for (let j = i + 1; j < hard.length; j++) {
      const a = positions.get(hard[i].id)!;
      const b = positions.get(hard[j].id)!;
      if (Math.abs(daysBetween(a, b)) < 2 && (hard[i].id === s.id || hard[j].id === s.id || hard[i].id === swap?.id || hard[j].id === swap?.id)) {
        return { ok: false, reason: 'Ce déplacement placerait deux séances exigeantes (qualité ou sortie longue) à moins de 48 h d’intervalle. Choisissez un autre jour.' };
      }
    }
  return { ok: true, swapWith: swap };
}

export function moveSession(plan: Plan, sessionId: string, target: ISODate, today: ISODate): { plan: Plan; changes: SessionChange[] } {
  const check = checkMove(plan, sessionId, target, today);
  if (!check.ok) throw new Error(check.reason);
  const s = plan.sessions.find((x) => x.id === sessionId)!;
  const changes: SessionChange[] = [{ sessionId: s.id, before: s, after: { ...s, date: target, movedFrom: s.movedFrom ?? s.date } }];
  if (check.swapWith) changes.push({ sessionId: check.swapWith.id, before: check.swapWith, after: { ...check.swapWith, date: s.date, movedFrom: check.swapWith.movedFrom ?? check.swapWith.date } });
  const map = new Map(plan.sessions.map((x) => [x.id, x]));
  for (const c of changes) map.set(c.sessionId, c.after!);
  return { plan: { ...plan, sessions: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)) }, changes };
}

/**
 * Recalcule le programme à partir du lundi suivant (ou d'aujourd'hui si lundi) :
 * les semaines passées et la semaine en cours sont conservées telles quelles (historique intact).
 */
export function regeneratePlan(old: Plan, input: GenerateInput): Plan {
  const start = planStartDate(input.today);
  const fresh = generatePlan({ ...input, startDate: start });
  const keptWeeks = old.weeks.filter((w) => w.startDate < start);
  const offset = keptWeeks.length;
  const keptSessions = old.sessions.filter((s) => s.date < start);
  return {
    ...fresh,
    startDate: old.startDate,
    weeks: [...keptWeeks, ...fresh.weeks.map((w) => ({ ...w, index: w.index + offset }))],
    sessions: [...keptSessions, ...fresh.sessions.map((s) => ({ ...s, weekIndex: s.weekIndex + offset, id: `r${offset}-${s.id}` }))],
    phases: [
      ...old.phases.filter((p) => p.startWeek < offset).map((p) => ({ ...p, endWeek: Math.min(p.endWeek, offset - 1) })),
      ...fresh.phases.map((p) => ({ ...p, startWeek: p.startWeek + offset, endWeek: p.endWeek + offset })),
    ],
    regeneratedFromWeek: offset,
  };
}
