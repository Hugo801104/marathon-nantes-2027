// Coaching adaptatif : règles explicites, déterministes et prudentes.
//
// Garde-fous (exigences du programme) :
//  - aucune règle n'AUGMENTE la charge : réussir une séance ne déclenche jamais de surcharge ;
//  - une séance manquée n'est jamais rattrapée en empilant les entraînements ;
//  - douleur inhabituelle ou persistante → arrêt et avis médical, avant toute logique de performance ;
//  - les changements d'allures et les recalculs sont seulement PROPOSÉS (validation de l'utilisateur).
//
// Chaque déclencheur possède une clé unique (triggerKey) : une même situation ne produit qu'une adaptation.

import type { Activity, Adaptation, CheckIn, Feedback, ISODate, PaceSet, Plan, Session, SessionChange } from '../domain/types';
import { addDays, daysBetween, mondayOf } from './calendar';
import type { LoadState } from './load';
import { isRunSession } from './matching';
import type { BuildCtx } from './workouts';
import { endurance, recomputeMetrics, recuperation, rest } from './workouts';

export interface AdaptationInput {
  plan: Plan;
  activities: Activity[];
  feedback: Feedback[];
  checkins: CheckIn[];
  existing: Adaptation[];
  matches: Map<string, Activity>;
  load: LoadState;
  today: ISODate;
  autoApply: boolean;
  /** Allures recalculées avec les dernières performances (si différentes du programme). */
  latestPaces?: PaceSet;
}

export interface AdaptationOutput {
  plan: Plan;
  created: Adaptation[];
}

const HARD_EASY = new Set(['endurance', 'recuperation', 'sortie_longue']);

function ctxFor(plan: Plan, s: Session): BuildCtx {
  const week = plan.weeks.find((w) => w.index === s.weekIndex);
  return { paces: plan.paces, level: plan.level, phase: week?.phase ?? 'fondamental', recovery: !!week?.recovery, maxMinutes: 600, weekKm: week?.targetKm ?? 30 };
}

function adapted(before: Session, after: Omit<Session, 'id' | 'date' | 'weekIndex' | 'status'>, note: string): Session {
  const original = before.original ?? (({ original: _o, ...rest }) => rest)(before);
  return {
    ...after,
    id: before.id,
    date: before.date,
    weekIndex: before.weekIndex,
    status: 'adaptee',
    original,
    adaptationIds: before.adaptationIds,
    linkedActivityId: before.linkedActivityId,
    why: `${note} ${after.why}`.trim(),
  };
}

export function toEasy(plan: Plan, s: Session, factor: number, note: string): Session {
  const p = plan.paces;
  const easyPace = (p.zones.endurance.min + p.zones.endurance.max) / 2;
  const km = Math.max(3, Math.round(((s.durationMin * factor * 60) / easyPace) * 2) / 2);
  return adapted(s, { ...endurance(ctxFor(plan, s), km), title: 'Endurance fondamentale (adaptée)' }, note);
}

export function toRest(s: Session, note: string): Session {
  return adapted(s, rest(note), '');
}

export function toRecovery(plan: Plan, s: Session, maxMin: number, note: string): Session {
  const p = plan.paces;
  const km = Math.round(((maxMin * 60) / ((p.zones.recuperation.min + p.zones.recuperation.max) / 2)) * 2) / 2;
  return adapted(s, recuperation(ctxFor(plan, s), km), note);
}

/** Réduit une séance d'un facteur (répétitions ou durées), sans modifier sa nature. */
export function scaleSession(plan: Plan, s: Session, factor: number, note: string): Session {
  if (s.type === 'repos' || s.type === 'renforcement' || s.type === 'course') return s;
  const blocks = s.blocks.map((b) => {
    if (b.kind !== 'corps') return b;
    if (b.reps && b.reps > 2) return { ...b, reps: Math.max(2, Math.round(b.reps * factor)), label: b.label.replace(/^\d+ ×/, `${Math.max(2, Math.round(b.reps * factor))} ×`) };
    if (b.distanceM) return { ...b, distanceM: Math.round((b.distanceM * factor) / 100) * 100 };
    if (b.durationSec) return { ...b, durationSec: Math.round(b.durationSec * factor) };
    return b;
  });
  const after = recomputeMetrics({ ...s, blocks }, plan.paces);
  const { id: _i, date: _d, weekIndex: _w, status: _s, ...draft } = after;
  return adapted(s, { ...draft, title: s.title.includes('(allégée)') ? s.title : `${s.title} (allégée)` }, note);
}

function upcoming(plan: Plan, today: ISODate, days: number, matches: Map<string, Activity>): Session[] {
  const end = addDays(today, days - 1);
  return plan.sessions
    .filter((s) => isRunSession(s) && s.type !== 'course' && !s.skipped && s.date >= today && s.date <= end && !matches.has(s.id))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Tente de reporter une séance exigeante de 1-2 jours dans la même semaine, en l'échangeant avec un footing. */
export function tryPostpone(plan: Plan, hard: Session, today: ISODate): SessionChange[] | null {
  const weekEnd = addDays(mondayOf(hard.date), 6);
  const hardDates = plan.sessions.filter((s) => s.hard && s.id !== hard.id && isRunSession(s)).map((s) => s.date);
  for (const delta of [1, 2]) {
    const target = addDays(hard.date, delta);
    if (target > weekEnd || target < today) continue;
    if (hardDates.some((d) => Math.abs(daysBetween(d, target)) < 2)) continue;
    const there = plan.sessions.filter((s) => s.date === target && isRunSession(s));
    if (there.length > 1 || (there[0] && there[0].hard)) continue;
    const moved: Session = { ...hard, date: target, movedFrom: hard.date, status: 'adaptee', original: hard.original ?? (({ original: _o, ...r }) => r)(hard) };
    const changes: SessionChange[] = [{ sessionId: hard.id, before: hard, after: moved }];
    if (there[0]) changes.push({ sessionId: there[0].id, before: there[0], after: { ...there[0], date: hard.date, movedFrom: target } });
    return changes;
  }
  return null;
}

interface Proposal {
  triggerKey: string;
  rule: Adaptation['rule'];
  severity: Adaptation['severity'];
  title: string;
  reason: string;
  advice?: string;
  changes: (plan: Plan) => SessionChange[];
  auto: boolean;
  paces?: PaceSet;
}

const MEDICAL_ADVICE =
  'Arrêtez toute séance pendant laquelle la douleur apparaît ou augmente. Consultez un médecin ou un kinésithérapeute si la douleur persiste plus de 48 à 72 h, si elle vous fait boiter, s’accompagne d’un gonflement ou est présente au repos ou la nuit. Ne reprenez la course qu’une fois la douleur disparue.';

export function evaluateAdaptations(input: AdaptationInput): AdaptationOutput {
  const { today, feedback, checkins, matches } = input;
  const known = new Set(input.existing.map((a) => a.triggerKey));
  const proposals: Proposal[] = [];
  const recentFb = feedback.filter((f) => f.date <= today && daysBetween(f.date, today) <= 3).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const sessionById = new Map(input.plan.sessions.map((s) => [s.id, s]));

  // R1 — Douleur.
  for (const f of recentFb) {
    if (f.pain >= 4 || (f.painPersistent && f.pain >= 2)) {
      const severe = f.pain >= 7;
      proposals.push({
        triggerKey: `douleur:${f.id}`,
        rule: 'douleur',
        severity: 'alerte',
        title: severe ? 'Douleur importante : arrêt de la course' : 'Douleur signalée : séances suspendues',
        reason: `Vous avez signalé une douleur de ${f.pain}/10${f.painLocation ? ` (${f.painLocation})` : ''}${f.painPersistent ? ', déjà présente lors des séances précédentes' : ''}. Poursuivre l’entraînement avec une douleur expose à une blessure plus longue.`,
        advice: MEDICAL_ADVICE,
        auto: true,
        changes: (plan) => {
          const days = severe ? 5 : 3;
          return upcoming(plan, addDays(f.date, 1), days, matches).map((s) => {
            const dayIdx = daysBetween(f.date, s.date);
            const after = !severe && dayIdx >= 3 && !s.hard ? toRecovery(plan, s, 25, 'Seulement en l’absence totale de douleur ; sinon repos.') : toRest(s, 'Séance remplacée par du repos suite à la douleur signalée.');
            return { sessionId: s.id, before: s, after };
          });
        },
      });
      break; // la douleur la plus récente suffit
    }
  }
  // Douleur légère récurrente au même endroit.
  const since14 = addDays(today, -13);
  const mild = feedback.filter((f) => f.date >= since14 && f.date <= today && f.pain >= 2 && f.painLocation);
  const byLoc = new Map<string, Feedback[]>();
  for (const f of mild) {
    const k = f.painLocation!.trim().toLowerCase();
    byLoc.set(k, [...(byLoc.get(k) ?? []), f]);
  }
  byLoc.forEach((list, loc) => {
    if (list.length < 3) return;
    const last = list.sort((a, b) => b.date.localeCompare(a.date))[0];
    proposals.push({
      triggerKey: `douleur-recurrente:${loc}:${last.id}`,
      rule: 'douleur',
      severity: 'alerte',
      title: `Douleur récurrente (${loc})`,
      reason: `Une douleur au même endroit (${loc}) a été signalée ${list.length} fois en 14 jours. Même légère, une douleur qui revient est un signal d’alerte de blessure de surcharge.`,
      advice: MEDICAL_ADVICE,
      auto: true,
      changes: (plan) => upcoming(plan, addDays(today, 0), 7, matches).filter((s) => s.hard).map((s) => ({ sessionId: s.id, before: s, after: toEasy(plan, s, 0.7, 'Intensité supprimée cette semaine en raison d’une douleur récurrente.') })),
    });
  });

  // R2 — Fatigue élevée ou séance facile ressentie comme difficile.
  for (const f of recentFb.slice(0, 1)) {
    const s = f.sessionId ? sessionById.get(f.sessionId) : undefined;
    const easyTooHard = s && HARD_EASY.has(s.type) && f.rpe >= 7;
    if (f.fatigue >= 4 || easyTooHard) {
      proposals.push({
        triggerKey: `fatigue:${f.id}`,
        rule: 'fatigue',
        severity: 'attention',
        title: 'Fatigue élevée : prochaine séance exigeante allégée',
        reason: easyTooHard
          ? `Une séance facile a été ressentie à ${f.rpe}/10 : c’est le signe d’une fatigue accumulée (ou d’une allure trop rapide).`
          : `Vous avez indiqué une fatigue de ${f.fatigue}/5. Enchaîner une séance intense dans cet état augmente le risque de blessure sans bénéfice.`,
        auto: true,
        changes: (plan) => fatigueChanges(plan, today, matches, 'Fatigue signalée : séance exigeante remplacée par de l’endurance facile.'),
      });
    }
  }
  const lastTwo = checkins.filter((c) => c.date <= today && daysBetween(c.date, today) <= 1).sort((a, b) => b.date.localeCompare(a.date));
  const badCheck = (c: CheckIn) => c.fatigue >= 4 || c.sleep <= 2 || c.soreness >= 4;
  if (lastTwo.length && (lastTwo[0].fatigue >= 5 || (lastTwo[0].fatigue >= 4 && lastTwo[0].sleep <= 2))) {
    const c = lastTwo[0];
    proposals.push({
      triggerKey: `checkin-repos:${c.date}`,
      rule: 'fatigue',
      severity: 'attention',
      title: 'Journée de repos supplémentaire',
      reason: `Bilan du jour : fatigue ${c.fatigue}/5, sommeil ${c.sleep}/5. Le repos est aujourd’hui plus utile qu’un entraînement.`,
      auto: true,
      changes: (plan) => upcoming(plan, c.date, 1, matches).map((s) => ({ sessionId: s.id, before: s, after: toRest(s, 'Repos supplémentaire suite à votre bilan de forme.') })),
    });
  } else if (lastTwo.length === 2 && lastTwo.every(badCheck)) {
    proposals.push({
      triggerKey: `checkin:${lastTwo[0].date}`,
      rule: 'fatigue',
      severity: 'attention',
      title: 'Bilans de forme dégradés deux jours de suite',
      reason: 'Fatigue, sommeil ou courbatures dégradés deux jours consécutifs : la prochaine séance exigeante est reportée ou allégée.',
      auto: true,
      changes: (plan) => fatigueChanges(plan, today, matches, 'Bilans de forme dégradés : séance allégée.'),
    });
  }

  // R3 — Pic de charge (ratio aigu/chronique).
  if (input.load.acwr !== null && input.load.acwr > 1.5) {
    proposals.push({
      triggerKey: `charge:${mondayOf(today)}`,
      rule: 'charge',
      severity: 'attention',
      title: 'Hausse rapide de la charge d’entraînement',
      reason: `Votre charge des 7 derniers jours est ${Math.round((input.load.acwr - 1) * 100)} % au-dessus de votre moyenne des 4 dernières semaines (estimation par durée × difficulté ressentie). Une hausse aussi rapide est associée à un risque accru de blessure : les 7 prochains jours sont allégés.`,
      auto: true,
      changes: (plan) => {
        let firstQualityDone = false;
        return upcoming(plan, today, 7, matches).map((s) => {
          if (s.hard && s.type !== 'sortie_longue' && s.type !== 'sortie_longue_am' && !firstQualityDone) {
            firstQualityDone = true;
            return { sessionId: s.id, before: s, after: toEasy(plan, s, 0.8, 'Charge récente élevée : intensité remplacée par de l’endurance.') };
          }
          const f = s.type.startsWith('sortie_longue') ? 0.85 : 0.8;
          return { sessionId: s.id, before: s, after: scaleSession(plan, s, f, 'Charge récente élevée : séance raccourcie.') };
        });
      },
    });
  }

  // R4 — Semaine précédente incomplète (pas de rattrapage).
  const thisMonday = mondayOf(today);
  const prevWeek = input.plan.weeks.find((w) => w.startDate === addDays(thisMonday, -7));
  if (prevWeek) {
    const prevSessions = input.plan.sessions.filter((s) => s.weekIndex === prevWeek.index && isRunSession(s) && s.type !== 'course' && !s.optional);
    const missed = prevSessions.filter((s) => !matches.has(s.id));
    const doneKm = prevSessions.reduce((sum, s) => sum + (matches.get(s.id)?.distanceM ?? 0) / 1000, 0);
    const planned = prevSessions.reduce((sum, s) => sum + s.distanceKm, 0);
    if (planned > 0 && (missed.length >= 2 || doneKm < planned * 0.6)) {
      const curWeek = input.plan.weeks.find((w) => w.startDate === thisMonday);
      const curPlanned = curWeek ? input.plan.sessions.filter((s) => s.weekIndex === curWeek.index && isRunSession(s)).reduce((s, x) => s + x.distanceKm, 0) : 0;
      const factor = curPlanned > 0 ? Math.min(1, Math.max(0.7, (Math.max(doneKm, planned * 0.5) * 1.1) / curPlanned)) : 1;
      if (factor < 0.97) {
        proposals.push({
          triggerKey: `manquees:w${prevWeek.index}`,
          rule: 'seances_manquees',
          severity: 'info',
          title: 'Semaine précédente incomplète : progression mise en pause',
          reason: `La semaine dernière, ${missed.length} séance(s) sur ${prevSessions.length} n’ont pas été réalisées (${doneKm.toFixed(1)} km sur ${planned.toFixed(1)} prévus). Les séances manquées ne sont pas rattrapées : cette semaine est réduite d’environ ${Math.round((1 - factor) * 100)} % pour éviter une hausse brutale du volume.`,
          auto: true,
          changes: (plan) => upcoming(plan, today, 7 - daysBetween(thisMonday, today), matches).map((s) => ({ sessionId: s.id, before: s, after: scaleSession(plan, s, factor, 'Volume réduit après une semaine incomplète.') })),
        });
      }
    }
  }

  // R5 — Interruption de l'entraînement.
  const lastRun = input.activities.filter((a) => a.localDate <= today).map((a) => a.localDate).sort().pop();
  const planStarted = input.plan.startDate <= addDays(today, -10);
  if (planStarted) {
    const ref = lastRun && lastRun >= input.plan.startDate ? lastRun : addDays(input.plan.startDate, -1);
    const gap = daysBetween(ref, today);
    if (gap >= 10) {
      proposals.push({
        triggerKey: `interruption:${ref}`,
        rule: 'interruption',
        severity: 'attention',
        title: `Reprise après ${gap} jours sans course`,
        reason: `Aucune course enregistrée depuis ${gap} jours. Après une interruption, la reprise doit être progressive : la semaine à venir ne comporte que de l’endurance, avec un volume réduit.`,
        auto: true,
        changes: (plan) => upcoming(plan, today, 7, matches).map((s) => ({
          sessionId: s.id,
          before: s,
          after: s.hard && !s.type.startsWith('sortie_longue') ? toEasy(plan, s, 0.7, 'Reprise progressive après interruption.') : scaleSession(plan, s, s.type.startsWith('sortie_longue') ? 0.7 : 0.8, 'Reprise progressive après interruption.'),
        })),
      });
      if (gap >= 21) {
        proposals.push({
          triggerKey: `recalcul:${ref}`,
          rule: 'recalcul',
          severity: 'attention',
          title: 'Recalcul du programme conseillé',
          reason: `Après ${gap} jours d’arrêt, votre forme a probablement baissé. Recalculez le programme depuis votre niveau actuel (l’historique est conservé).`,
          auto: false,
          changes: () => [],
        });
      }
    }
  }

  // R6 — Évolution des performances : proposition de mise à jour des allures (jamais automatique).
  if (input.latestPaces && input.latestPaces.vdot !== null) {
    const cur = input.plan.paces.vdot ?? input.plan.paces.workingVdot;
    const next = input.latestPaces.vdot;
    const diff = next - cur;
    const wasProvisional = input.plan.paces.vdot === null;
    if (wasProvisional || diff >= 1 || diff <= -1.5) {
      const np = input.latestPaces;
      proposals.push({
        triggerKey: `allures:${next.toFixed(1)}`,
        rule: 'allures',
        severity: 'info',
        title: wasProvisional ? 'Allures calibrées sur votre test' : diff > 0 ? 'Progression détectée : allures à réviser' : 'Allures trop ambitieuses : révision conseillée',
        reason: wasProvisional
          ? `Nouvelle référence : ${np.source}. Les allures des séances à venir peuvent être calculées sur cette base au lieu de l’estimation provisoire.`
          : `Nouvelle référence (${np.source}) : indice VDOT ${next.toFixed(1)} contre ${cur.toFixed(1)} actuellement. ${diff > 0 ? 'Les allures cibles peuvent être accélérées. Le volume, lui, ne change pas : progresser n’est pas une raison d’augmenter la charge.' : 'Les allures cibles sont ralenties pour rester adaptées à votre forme actuelle.'}`,
        auto: false,
        paces: np,
        changes: (plan) => plan.sessions.filter((s) => s.date >= today && isRunSession(s) && !matches.has(s.id)).map((s) => ({ sessionId: s.id, before: s, after: recomputeMetrics(s, np) })),
      });
    }
  }

  // R8 — Séance de qualité trop difficile ou non terminée.
  for (const f of recentFb) {
    const s = f.sessionId ? sessionById.get(f.sessionId) : undefined;
    if (!s || !s.hard || s.type.startsWith('sortie_longue') || s.type === 'course' || s.type === 'test') continue;
    if (f.compliance === 'non' || f.rpe >= s.expectedRpe[1] + 2 || f.rpe >= 10) {
      proposals.push({
        triggerKey: `difficile:${f.id}`,
        rule: 'seance_difficile',
        severity: 'info',
        title: `${s.title} trop difficile : la prochaine sera allégée`,
        reason: f.compliance === 'non'
          ? 'La séance n’a pas pu être réalisée comme prévu. La prochaine séance du même type est allégée plutôt que d’insister.'
          : `Difficulté ressentie de ${f.rpe}/10 pour un objectif de ${s.expectedRpe[0]}-${s.expectedRpe[1]}/10. La prochaine séance du même type est allégée.`,
        auto: true,
        changes: (plan) => {
          const next = plan.sessions.filter((x) => x.type === s.type && x.date > f.date && x.date >= today && !matches.has(x.id)).sort((a, b) => a.date.localeCompare(b.date))[0];
          return next ? [{ sessionId: next.id, before: next, after: scaleSession(plan, next, 0.75, 'Allégée car la séance précédente du même type a été trop difficile.') }] : [];
        },
      });
    }
  }

  // Application.
  let plan = input.plan;
  const created: Adaptation[] = [];
  for (const p of proposals) {
    if (known.has(p.triggerKey)) continue;
    known.add(p.triggerKey);
    const id = `ad-${today}-${p.rule}-${created.length}-${Math.random().toString(36).slice(2, 7)}`;
    const changes = p.changes(plan).filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    const apply = p.auto && input.autoApply;
    const ad: Adaptation = {
      id,
      createdAt: new Date().toISOString(),
      triggerKey: p.triggerKey,
      rule: p.rule,
      severity: p.severity,
      title: p.title,
      reason: p.reason,
      advice: p.advice,
      changes,
      status: apply ? 'appliquee' : 'proposee',
      paces: p.paces,
    };
    if (!changes.length && p.rule !== 'recalcul' && p.rule !== 'douleur') continue;
    if (apply) {
      if (ad.paces) ad.previousPaces = plan.paces;
      plan = applyChanges(plan, ad);
    }
    created.push(ad);
  }
  return { plan, created };
}

function fatigueChanges(plan: Plan, today: ISODate, matches: Map<string, Activity>, note: string): SessionChange[] {
  const next = upcoming(plan, today, 3, matches).find((s) => s.hard);
  if (!next) return [];
  const isLong = next.type.startsWith('sortie_longue');
  if (!isLong) {
    const post = tryPostpone(plan, next, today);
    if (post) return post.map((c) => ({ ...c, after: c.after && c.sessionId === next.id ? { ...c.after, why: `Séance reportée en raison de la fatigue signalée. ${c.after.why}` } : c.after }));
    return [{ sessionId: next.id, before: next, after: toEasy(plan, next, 0.8, note) }];
  }
  return [{ sessionId: next.id, before: next, after: scaleSession(plan, next, 0.8, 'Fatigue signalée : sortie longue raccourcie et sans portion rapide.') }];
}

export function applyChanges(plan: Plan, ad: Adaptation): Plan {
  const map = new Map(plan.sessions.map((s) => [s.id, s]));
  for (const c of ad.changes) {
    if (c.after) map.set(c.sessionId, { ...c.after, adaptationIds: [...new Set([...(c.after.adaptationIds ?? []), ad.id])] });
    else map.delete(c.sessionId);
  }
  const sessions = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { ...plan, sessions, paces: ad.paces ?? plan.paces };
}

/** Applique une adaptation proposée en conservant les allures précédentes pour l'annulation. */
export function acceptProposal(plan: Plan, ad: Adaptation): { plan: Plan; adaptation: Adaptation } {
  const updated: Adaptation = { ...ad, status: 'appliquee', previousPaces: ad.paces ? plan.paces : undefined };
  return { plan: applyChanges(plan, updated), adaptation: updated };
}

/** Annule une adaptation : restaure l'état « avant » des séances qui n'ont pas été modifiées depuis. */
export function revertChanges(plan: Plan, ad: Adaptation): Plan {
  const map = new Map(plan.sessions.map((s) => [s.id, s]));
  for (const c of [...ad.changes].reverse()) {
    if (c.before) map.set(c.sessionId, c.before);
    else map.delete(c.sessionId);
  }
  return { ...plan, sessions: [...map.values()].sort((a, b) => a.date.localeCompare(b.date)), paces: ad.previousPaces ?? plan.paces };
}
