// Calcul des zones d'allure et de fréquence cardiaque.
// Les fractions de VO2max correspondent aux zones de Daniels :
//   récupération ≈ 57-62 %, endurance fondamentale (E) ≈ 62-72 %, seuil (T) ≈ 86-89 %,
//   fractionné (I, proche de VMA) ≈ 96-100 %, vitesse (R) ≈ allure 1 500 m.
// L'allure marathon n'est pas une fraction fixe : elle vient de la prédiction marathon corrigée,
// ou de l'objectif chronométrique quand celui-ci est réaliste.

import type { ISODate, PaceConfidence, PaceSet, Performance, Profile } from '../domain/types';
import { daysBetween } from './calendar';
import { marathonModel } from './prediction-model';
import { isUsablePerformance, paceAtFraction, predictTimeSec, vdotFromPerformance, vo2AtVelocity } from './vdot';

export interface ReferenceVdot {
  vdot: number;
  rawVdot: number;
  performance: Performance;
  ageDays: number;
  confidence: PaceConfidence;
}

/** Perte de forme supposée avec l'ancienneté d'une performance (points de VDOT). */
export function recencyDecay(ageDays: number): number {
  if (ageDays <= 120) return 0;
  return Math.min(3, ((ageDays - 120) / 30) * 0.15);
}

/** Meilleure référence récente (≤ 18 mois), pondérée par l'ancienneté. */
export function referenceVdot(performances: Performance[], today: ISODate): ReferenceVdot | null {
  let best: ReferenceVdot | null = null;
  for (const p of performances) {
    const age = daysBetween(p.date, today);
    if (age < 0 || age > 548 || !isUsablePerformance(p.distanceM, p.timeSec)) continue;
    const raw = vdotFromPerformance(p.distanceM, p.timeSec);
    const vdot = raw - recencyDecay(age);
    if (!best || vdot > best.vdot) {
      const confidence: PaceConfidence =
        age <= 120 && p.distanceM >= 9500 ? 'bonne' : age <= 240 && p.distanceM >= 4900 ? 'moyenne' : 'faible';
      best = { vdot, rawVdot: raw, performance: p, ageDays: age, confidence };
    }
  }
  return best;
}

/** VDOT de travail déduit de l'allure d'endurance déclarée (≈ 66 % de VO2max). Purement indicatif. */
export function vdotFromEasyPace(easyPaceSecPerKm: number): number {
  const v = 60_000 / easyPaceSecPerKm;
  return Math.min(70, Math.max(18, vo2AtVelocity(v) / 0.66));
}

function range(vdot: number, fast: number, slow: number) {
  return { min: Math.round(paceAtFraction(vdot, fast)), max: Math.round(paceAtFraction(vdot, slow)) };
}

export interface PaceContext {
  profile: Profile;
  today: ISODate;
  /** Volume hebdomadaire moyen réel récent si connu. */
  recentWeeklyKm?: number;
  recentLongestKm?: number;
  extraPerformances?: Performance[];
}

export function computePaces(ctx: PaceContext): PaceSet & { notes: string[]; estimateSec: number | null } {
  const { profile } = ctx;
  const perfs = [...profile.performances, ...(ctx.extraPerformances ?? [])];
  const ref = referenceVdot(perfs, ctx.today);
  const notes: string[] = [];
  let workingVdot: number;
  let vdot: number | null = null;
  let confidence: PaceConfidence;
  let source: string;

  if (ref) {
    vdot = Math.round(ref.vdot * 10) / 10;
    workingVdot = vdot;
    confidence = ref.confidence;
    source = `${(ref.performance.distanceM / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} km en ${formatDuration(ref.performance.timeSec)} le ${ref.performance.date}`;
    if (ref.ageDays > 120) notes.push(`Performance de référence ancienne (${Math.round(ref.ageDays / 30)} mois) : allures légèrement ralenties par prudence.`);
  } else {
    workingVdot = Math.round(vdotFromEasyPace(profile.current.easyPaceSecPerKm) * 10) / 10;
    confidence = 'provisoire';
    source = 'allure d’endurance déclarée (aucune performance chronométrée récente)';
    notes.push('Aucune performance récente : les allures sont provisoires. Fiez-vous d’abord à l’effort perçu, et réalisez le test de terrain prévu dans le programme.');
  }

  const zones = {
    recuperation: range(workingVdot, 0.62, 0.57),
    endurance: range(workingVdot, 0.72, 0.62),
    marathon: { min: 0, max: 0 },
    seuil: range(workingVdot, 0.89, 0.86),
    fractionne: range(workingVdot, 1.0, 0.96),
    vitesse: { min: 0, max: 0 },
  };
  // Vitesse : allure prédite sur 1 500 m (±2 s/km).
  const r = predictTimeSec(workingVdot, 1500) / 1.5;
  zones.vitesse = { min: Math.round(r - 2), max: Math.round(r + 3) };

  // L'allure d'endurance ne doit jamais être plus rapide que ce que le coureur pratique réellement en facile
  // si ses footings sont déjà lents : on élargit la borne lente pour inclure son allure habituelle (+10 s).
  const declaredEasy = profile.current.easyPaceSecPerKm;
  if (declaredEasy > zones.endurance.max) zones.endurance.max = Math.round(Math.min(declaredEasy + 10, zones.endurance.max + 45));
  if (ref && declaredEasy < zones.endurance.min - 10) {
    notes.push('Votre allure habituelle « facile » est plus rapide que votre zone d’endurance calculée : ralentir vos footings améliorera la récupération.');
  }

  const weeklyKm = ctx.recentWeeklyKm ?? profile.current.weeklyKm;
  const longest = ctx.recentLongestKm ?? profile.current.longestRecentKm;
  const model = marathonModel({ vdot: workingVdot, weeklyKm, marathonsDone: profile.racesDone.marathon, longestKm: longest });
  let mp = model.adjustedSec / 42.195;
  if (profile.goal.type === 'temps' && profile.goal.targetTimeSec) {
    const targetPace = profile.goal.targetTimeSec / 42.195;
    if (!ref) {
      notes.push('Objectif chronométrique : l’allure cible sera calibrée après votre premier test de terrain.');
    } else if (targetPace >= mp * 0.97) {
      mp = targetPace;
    } else {
      notes.push('Votre objectif chronométrique est plus rapide que vos performances actuelles ne le permettent : les séances spécifiques utilisent votre allure estimée, plus prudente.');
    }
  }
  zones.marathon = { min: Math.round(mp - 4), max: Math.round(mp + 4) };

  return {
    vdot,
    workingVdot,
    source,
    confidence,
    zones,
    hr: hrZones(profile.current.maxHr, profile.current.restingHr),
    marathonPace: Math.round(mp),
    computedAt: new Date().toISOString(),
    notes,
    estimateSec: ref ? model.adjustedSec : null,
  };
}

/** Zones de FC uniquement si la FC max est connue (jamais estimée par 220 - âge, trop imprécise). */
export function hrZones(maxHr?: number, restHr?: number): PaceSet['hr'] {
  if (!maxHr || maxHr < 120 || maxHr > 230) return undefined;
  if (restHr && restHr > 30 && restHr < 100) {
    const hrr = maxHr - restHr;
    const z = (a: number, b: number) => ({ min: Math.round(restHr + a * hrr), max: Math.round(restHr + b * hrr) });
    return { recuperation: z(0.5, 0.6), endurance: z(0.6, 0.72), marathon: z(0.72, 0.82), seuil: z(0.82, 0.89), fractionne: z(0.9, 0.97) };
  }
  const z = (a: number, b: number) => ({ min: Math.round(a * maxHr), max: Math.round(b * maxHr) });
  return { recuperation: z(0.6, 0.7), endurance: z(0.68, 0.78), marathon: z(0.78, 0.86), seuil: z(0.86, 0.91), fractionne: z(0.92, 0.98) };
}

export function formatDuration(totalSec: number): string {
  const s = Math.round(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min ${String(sec).padStart(2, '0')}`.replace(/ min 00$/, ' min');
  return `${m} min ${String(sec).padStart(2, '0')} s`;
}

export function formatPace(secPerKm: number): string {
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"/km`;
}

export function formatPaceRange(r: { min: number; max: number }): string {
  if (!r.min) return '—';
  const f = (s: number) => `${Math.floor(s / 60)}'${String(Math.round(s) % 60).padStart(2, '0')}`;
  return `${f(r.min)} – ${f(r.max)}"/km`;
}
