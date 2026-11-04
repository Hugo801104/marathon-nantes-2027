// Estimation du temps marathon à partir du VDOT, avec corrections prudentes pour le coureur amateur.
//
// Les tables d'équivalence (Daniels, Riegel) supposent un entraînement spécifique marathon complet.
// En pratique, les coureurs récréatifs ralentissent davantage sur marathon, d'autant plus que leur volume
// hebdomadaire est faible et qu'ils n'ont jamais couru la distance (cf. Vickers & Vertosick, 2016,
// « An empirical study of race times in recreational endurance runners », BMC Sports Sci Med Rehabil).
// Les coefficients ci-dessous sont des heuristiques assumées et documentées, pas une loi physiologique.

import { predictTimeSec } from './vdot';

export interface MarathonModelInput {
  vdot: number;
  /** Kilométrage hebdomadaire moyen récent (réel si disponible, sinon déclaré). */
  weeklyKm: number;
  marathonsDone: boolean;
  /** Plus longue sortie récente (km). */
  longestKm: number;
}

export interface MarathonModelResult {
  rawSec: number;
  adjustedSec: number;
  penaltyPct: number;
  notes: string[];
}

export function volumePenaltyPct(weeklyKm: number): number {
  if (weeklyKm >= 70) return 1;
  if (weeklyKm >= 55) return 2.5;
  if (weeklyKm >= 40) return 4;
  if (weeklyKm >= 30) return 6;
  if (weeklyKm >= 20) return 8;
  return 11;
}

export function marathonModel(input: MarathonModelInput): MarathonModelResult {
  const rawSec = predictTimeSec(input.vdot, 42195);
  const notes: string[] = [];
  let penalty = volumePenaltyPct(input.weeklyKm);
  notes.push(`Volume moyen de ${Math.round(input.weeklyKm)} km/semaine : correction de +${penalty} % par rapport aux tables d'équivalence.`);
  if (!input.marathonsDone) {
    penalty += 2;
    notes.push('Premier marathon : +2 % (gestion de course, ravitaillement et fin de course encore inconnus).');
  }
  if (input.longestKm < 25) {
    penalty += 2;
    notes.push(`Plus longue sortie récente de ${Math.round(input.longestKm)} km : +2 % tant que l'endurance spécifique n'est pas construite.`);
  }
  return { rawSec, adjustedSec: rawSec * (1 + penalty / 100), penaltyPct: penalty, notes };
}
