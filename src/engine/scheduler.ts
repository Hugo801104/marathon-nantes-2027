// Répartition des séances dans la semaine : choix des jours de course, du jour de sortie longue
// et des jours de séance exigeante, de façon à ne jamais enchaîner deux jours difficiles.
import type { Weekday } from '../domain/types';

export interface WeekLayout {
  runDays: Weekday[];
  longDay: Weekday;
  qualityDays: Weekday[];
  warnings: string[];
}

/** Écart circulaire entre deux jours (dimanche et lundi sont voisins d'une semaine à l'autre). */
export function dayGap(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 7 - d);
}

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...rest] = items;
  return [...combinations(rest, k - 1).map((c) => [head, ...c]), ...combinations(rest, k)];
}

export function chooseLongDay(days: Weekday[], preferred: Weekday | null, maxWeekday: number, maxWeekend: number): Weekday {
  if (preferred !== null && days.includes(preferred)) return preferred;
  const weekendFirst = maxWeekend >= maxWeekday;
  const order: Weekday[] = weekendFirst ? [6, 5, 4, 3, 2, 1, 0] : [3, 2, 4, 1, 5, 6, 0];
  return order.find((d) => days.includes(d)) ?? days[days.length - 1];
}

/**
 * @param days jours disponibles
 * @param sessions nombre de sorties souhaitées
 * @param qualityWanted nombre de séances de qualité souhaitées (hors sortie longue)
 */
export function layoutWeek(days: Weekday[], sessions: number, qualityWanted: number, longDay: Weekday): WeekLayout {
  const warnings: string[] = [];
  const available = [...new Set(days)].sort((a, b) => a - b) as Weekday[];
  const n = Math.min(sessions, available.length);
  if (n < sessions) warnings.push(`Seulement ${available.length} jour(s) disponible(s) pour ${sessions} séances souhaitées : ${n} séances retenues.`);

  const others = available.filter((d) => d !== longDay);
  // 1. Jours de course : on minimise les jours consécutifs et on évite de coller la sortie longue.
  let bestRun: Weekday[] = [];
  let bestScore = Infinity;
  for (const combo of combinations(others, n - 1)) {
    const all = [...combo, longDay].sort((a, b) => a - b);
    let adjacent = 0;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (dayGap(all[i], all[j]) === 1) adjacent++;
    const nearLong = combo.filter((d) => dayGap(d, longDay) === 1).length;
    const score = adjacent * 10 + nearLong * 3 + combo.reduce<number>((s, d) => s + d, 0) * 0.001;
    if (score < bestScore) {
      bestScore = score;
      bestRun = combo;
    }
  }
  const runDays = [...bestRun, longDay].sort((a, b) => a - b) as Weekday[];

  // 2. Jours de qualité : jamais la veille ni le lendemain de la sortie longue, ni d'une autre séance de qualité.
  let qualityDays: Weekday[] = [];
  for (let q = Math.min(qualityWanted, bestRun.length); q >= 0; q--) {
    let best: Weekday[] | null = null;
    let bestSpread = -1;
    for (const combo of combinations(bestRun, q)) {
      const hard = [...combo, longDay];
      let ok = true;
      let spread = 99;
      for (let i = 0; i < hard.length; i++)
        for (let j = i + 1; j < hard.length; j++) {
          const g = dayGap(hard[i], hard[j]);
          if (g < 2) ok = false;
          spread = Math.min(spread, g);
        }
      if (!ok) continue;
      // À écart égal, préférer le milieu de semaine (mardi/jeudi).
      const midweek = combo.reduce<number>((s, d) => s - Math.abs(d - 2.5), 0) * 0.01;
      if (spread + midweek > bestSpread) {
        bestSpread = spread + midweek;
        best = combo;
      }
    }
    if (best) {
      qualityDays = best.sort((a, b) => a - b) as Weekday[];
      if (q < qualityWanted) warnings.push('Vos jours disponibles ne permettent pas d’espacer suffisamment les séances exigeantes : une séance de qualité est remplacée par de l’endurance.');
      break;
    }
  }
  return { runDays, longDay, qualityDays, warnings };
}
