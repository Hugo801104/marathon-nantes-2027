// Estimation du temps marathon, réalisme de l'objectif et état de préparation.
// Toutes les sorties sont des estimations, présentées avec leur niveau de confiance.
import type { Activity, Feedback, ISODate, Performance, Plan, Profile } from '../domain/types';
import { addDays, daysBetween } from './calendar';
import { recentTraining } from './load';
import { referenceVdot, vdotFromEasyPace } from './paces';
import { marathonModel } from './prediction-model';
import { isUsablePerformance, predictTimeSec, vdotFromPerformance } from './vdot';

export type Confidence = 'elevee' | 'moyenne' | 'faible' | 'insuffisante';

/** Performances issues de l'historique : activités marquées « course » sur Strava ou dans l'appli. */
export function performancesFromActivities(activities: Activity[]): Performance[] {
  return activities
    .filter((a) => a.isRace && isUsablePerformance(a.distanceM, a.movingTimeSec))
    .map((a) => ({ id: `act-${a.id}`, date: a.localDate, distanceM: a.distanceM, timeSec: a.movingTimeSec, kind: 'course' as const, source: 'strava' as const, label: a.name }));
}

export interface GoalAssessment {
  status: 'sans_objectif' | 'prudent' | 'realiste' | 'ambitieux' | 'tres_ambitieux' | 'irrealiste' | 'non_evaluable';
  gapPct: number | null;
  message: string;
}

export function assessGoal(targetSec: number | undefined, estimateSec: number | null, provisionalEstimateSec?: number | null): GoalAssessment {
  if (!targetSec) return { status: 'sans_objectif', gapPct: null, message: 'Pas d’objectif chronométrique : l’allure de course sera déduite de votre forme au fil de la préparation.' };
  if (targetSec < 2 * 3600 + 30 * 60) return { status: 'irrealiste', gapPct: null, message: 'Un temps inférieur à 2 h 30 relève du très haut niveau : vérifiez la saisie.' };
  const est = estimateSec ?? provisionalEstimateSec ?? null;
  if (!est) return { status: 'non_evaluable', gapPct: null, message: 'Objectif non évaluable sans performance de référence. Il sera vérifié après votre premier test.' };
  const gap = ((est - targetSec) / est) * 100; // > 0 : objectif plus rapide que l'estimation
  const prefix = estimateSec ? '' : 'Estimation très provisoire (aucune course chronométrée) : ';
  if (gap <= -5) return { status: 'prudent', gapPct: gap, message: `${prefix}Objectif prudent, plus lent que votre potentiel estimé. Il pourra être révisé en cours de préparation.` };
  if (gap <= 1) return { status: 'realiste', gapPct: gap, message: `${prefix}Objectif réaliste au regard de votre niveau actuel.` };
  if (gap <= 4) return { status: 'ambitieux', gapPct: gap, message: `${prefix}Objectif ambitieux : il suppose une progression réelle pendant la préparation (environ ${gap.toFixed(1)} % plus rapide que l’estimation actuelle).` };
  if (gap <= 8) return { status: 'tres_ambitieux', gapPct: gap, message: `${prefix}Objectif très ambitieux (${gap.toFixed(1)} % plus rapide que votre niveau estimé). Le viser dès le départ expose à une défaillance après le 30e km.` };
  return { status: 'irrealiste', gapPct: gap, message: `${prefix}Objectif irréaliste en l’état (${gap.toFixed(1)} % plus rapide que votre niveau estimé). Il est fortement déconseillé de construire votre course sur ce temps.` };
}

export interface MarathonEstimate {
  available: boolean;
  timeSec: number | null;
  rangeSec: [number, number] | null;
  paceSecPerKm: number | null;
  confidence: Confidence;
  confidenceReasons: string[];
  modelNotes: string[];
  references: { performance: Performance; vdot: number; equivalentSec: number; ageDays: number }[];
  provisionalSec: number | null;
  goal: GoalAssessment;
}

export function estimateMarathon(profile: Profile, activities: Activity[], extraPerformances: Performance[], today: ISODate): MarathonEstimate {
  const perfs = [...profile.performances, ...extraPerformances];
  const ref = referenceVdot(perfs, today);
  const recent = recentTraining(activities, today, 6);
  const weeklyKm = recent?.weeklyKm ?? profile.current.weeklyKm;
  const longest = Math.max(recent?.longestKm ?? 0, activities.filter((a) => a.localDate >= addDays(today, -56)).reduce((m, a) => Math.max(m, a.distanceM / 1000), 0)) || profile.current.longestRecentKm;
  const references = perfs
    .filter((p) => isUsablePerformance(p.distanceM, p.timeSec) && daysBetween(p.date, today) <= 548 && daysBetween(p.date, today) >= 0)
    .map((p) => {
      const vdot = vdotFromPerformance(p.distanceM, p.timeSec);
      return { performance: p, vdot, equivalentSec: predictTimeSec(vdot, 42195), ageDays: daysBetween(p.date, today) };
    })
    .sort((a, b) => b.performance.date.localeCompare(a.performance.date));

  const provisional = marathonModel({ vdot: vdotFromEasyPace(profile.current.easyPaceSecPerKm), weeklyKm, marathonsDone: profile.racesDone.marathon, longestKm: longest }).adjustedSec;
  if (!ref) {
    return {
      available: false,
      timeSec: null,
      rangeSec: null,
      paceSecPerKm: null,
      confidence: 'insuffisante',
      confidenceReasons: ['Aucune course ni test chronométré dans les 18 derniers mois. Réalisez le test de terrain prévu, ou indiquez une course récente dans votre profil.'],
      modelNotes: [],
      references,
      provisionalSec: provisional,
      goal: assessGoal(profile.goal.type === 'temps' ? profile.goal.targetTimeSec : undefined, null, provisional),
    };
  }
  const model = marathonModel({ vdot: ref.vdot, weeklyKm, marathonsDone: profile.racesDone.marathon, longestKm: longest });
  const reasons: string[] = [];
  let points = 0;
  const d = ref.performance.distanceM;
  if (d >= 20000) { points += 2; reasons.push('Référence sur semi-marathon ou plus : bonne base de prédiction.'); }
  else if (d >= 9500) { points += 1; reasons.push('Référence sur 10 km : prédiction correcte, moins précise qu’avec un semi-marathon.'); }
  else reasons.push('Référence sur une distance courte : l’extrapolation au marathon est incertaine.');
  if (ref.ageDays <= 90) { points += 1; reasons.push('Performance récente (moins de 3 mois).'); }
  else reasons.push(`Performance datant de ${Math.round(ref.ageDays / 30)} mois : la forme a pu évoluer.`);
  if (recent) { points += 1; reasons.push('Volume d’entraînement réel connu grâce à l’historique.'); }
  else reasons.push('Volume d’entraînement basé sur vos déclarations (aucun historique importé).');
  if (longest >= 28) points += 1;
  const confidence: Confidence = points >= 4 ? 'elevee' : points >= 2 ? 'moyenne' : 'faible';
  const spread = { elevee: 0.025, moyenne: 0.045, faible: 0.07, insuffisante: 0.1 }[confidence];
  const t = model.adjustedSec;
  return {
    available: true,
    timeSec: t,
    rangeSec: [t * (1 - spread * 0.6), t * (1 + spread)],
    paceSecPerKm: t / 42.195,
    confidence,
    confidenceReasons: reasons,
    modelNotes: [`Équivalence brute (tables de Daniels) : ${fmtH(model.rawSec)}.`, ...model.notes],
    references,
    provisionalSec: null,
    goal: assessGoal(profile.goal.type === 'temps' ? profile.goal.targetTimeSec : undefined, t),
  };
}

function fmtH(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return `${h} h ${String(m).padStart(2, '0')}`;
}

export interface Readiness {
  status: 'non_commence' | 'en_avance' | 'conforme' | 'en_retard' | 'insuffisant';
  label: string;
  plannedKmToDate: number;
  doneKmToDate: number;
  adherencePct: number | null;
  longestDoneKm: number;
  mpSessionsDone: number;
  strengths: string[];
  improvements: string[];
}

export function readiness(plan: Plan | null, activities: Activity[], matches: Map<string, Activity>, feedback: Feedback[], today: ISODate): Readiness {
  const empty: Readiness = { status: 'non_commence', label: 'Préparation non commencée', plannedKmToDate: 0, doneKmToDate: 0, adherencePct: null, longestDoneKm: 0, mpSessionsDone: 0, strengths: [], improvements: [] };
  if (!plan || today < plan.startDate) return empty;
  const past = plan.sessions.filter((s) => s.date < today && s.type !== 'renforcement' && s.type !== 'repos' && !s.optional);
  if (!past.length) return empty;
  const plannedKm = past.reduce((s, x) => s + x.distanceKm, 0);
  const inPlan = activities.filter((a) => a.localDate >= plan.startDate && a.localDate < today);
  const doneKm = inPlan.reduce((s, a) => s + a.distanceM / 1000, 0);
  const done = past.filter((s) => matches.has(s.id)).length;
  const adherence = (done / past.length) * 100;
  const longest = inPlan.reduce((m, a) => Math.max(m, a.distanceM / 1000), 0);
  const plannedLongest = past.reduce((m, s) => (s.type.startsWith('sortie_longue') ? Math.max(m, s.distanceKm) : m), 0);
  const mpDone = past.filter((s) => (s.type === 'allure_marathon' || s.type === 'sortie_longue_am') && matches.has(s.id)).length;
  const strengths: string[] = [];
  const improvements: string[] = [];
  const ratio = plannedKm > 0 ? doneKm / plannedKm : 1;
  if (adherence >= 85) strengths.push(`Grande régularité : ${Math.round(adherence)} % des séances réalisées.`);
  else if (adherence < 65) improvements.push(`Régularité à améliorer : ${Math.round(adherence)} % des séances réalisées. La régularité compte plus que n’importe quelle séance isolée.`);
  if (plannedLongest > 0 && longest >= plannedLongest * 0.95) strengths.push(`Sorties longues assurées (jusqu’à ${longest.toFixed(1)} km).`);
  else if (plannedLongest > 0) improvements.push(`Sortie longue en retard : ${longest.toFixed(1)} km réalisés pour ${plannedLongest.toFixed(1)} km prévus à ce stade.`);
  if (mpDone >= 3) strengths.push(`${mpDone} séances à allure marathon réalisées : l’allure de course se construit.`);
  const recentFb = feedback.filter((f) => f.date >= addDays(today, -14));
  const easyHard = recentFb.filter((f) => {
    const s = plan.sessions.find((x) => x.id === f.sessionId);
    return s && (s.type === 'endurance' || s.type === 'recuperation') && f.rpe >= 6;
  }).length;
  if (easyHard >= 2) improvements.push('Plusieurs footings ressentis comme difficiles : ralentissez les séances faciles.');
  if (recentFb.some((f) => f.pain >= 3)) improvements.push('Douleurs signalées récemment : priorité à la récupération.');
  if (ratio > 1.15) improvements.push('Volume réalisé nettement supérieur au programme : ce surplus augmente le risque de blessure sans bénéfice garanti.');
  let status: Readiness['status'];
  if (ratio >= 0.9 && adherence >= 80) status = ratio > 1.1 ? 'en_avance' : 'conforme';
  else if (ratio >= 0.65) status = 'en_retard';
  else status = 'insuffisant';
  const label = { non_commence: 'Préparation non commencée', en_avance: 'Volume au-dessus du programme', conforme: 'Préparation conforme au programme', en_retard: 'Légèrement en retard', insuffisant: 'Préparation insuffisante à ce stade' }[status];
  return { status, label, plannedKmToDate: plannedKm, doneKmToDate: doneKm, adherencePct: adherence, longestDoneKm: longest, mpSessionsDone: mpDone, strengths, improvements };
}
