// Évaluation du niveau de départ et de la faisabilité. Règles explicites, sans boîte noire.
import type { ISODate, Level, Profile } from '../domain/types';
import { daysBetween, mondayOf } from './calendar';

export interface LevelAssessment {
  level: Level;
  score: number;
  reasons: string[];
  warnings: string[];
  /** Bloquant : contre-indication sans avis médical. */
  blocked: string | null;
}

export function assessLevel(p: Profile, today: ISODate, raceDate: ISODate): LevelAssessment {
  const c = p.current;
  const reasons: string[] = [];
  const warnings: string[] = [];
  let score = 0;

  score += { moins6mois: 0, '6a12mois': 1, '1a3ans': 2, plus3ans: 3 }[p.experience];
  score += c.weeklyKm >= 50 ? 3 : c.weeklyKm >= 30 ? 2 : c.weeklyKm >= 15 ? 1 : 0;
  score += c.longestRecentKm >= 22 ? 3 : c.longestRecentKm >= 16 ? 2 : c.longestRecentKm >= 10 ? 1 : 0;
  score += c.runsPerWeek >= 5 ? 3 : c.runsPerWeek >= 4 ? 2 : c.runsPerWeek >= 3 ? 1 : 0;
  if (p.racesDone.half) score += 1;
  if (p.racesDone.marathon) score += 1;

  let level: Level = score <= 4 ? 'debutant' : score <= 9 ? 'intermediaire' : 'confirme';
  if (!c.canRun30min || c.weeklyKm < 15) {
    level = 'debutant';
    reasons.push(!c.canRun30min ? 'Vous ne courez pas encore 30 minutes sans arrêt : le programme commence par une reprise en course-marche.' : 'Volume actuel inférieur à 15 km par semaine.');
  }
  if (level === 'confirme' && (c.weeklyKm < 40 || p.experience === 'moins6mois' || p.experience === '6a12mois')) level = 'intermediaire';

  reasons.push(
    `Expérience : ${{ moins6mois: 'moins de 6 mois', '6a12mois': '6 à 12 mois', '1a3ans': '1 à 3 ans', plus3ans: 'plus de 3 ans' }[p.experience]}.`,
    `Volume actuel : ${c.weeklyKm} km/semaine en ${c.runsPerWeek} sortie(s), plus longue sortie récente ${c.longestRecentKm} km.`,
  );
  if (p.racesDone.marathon) reasons.push('Vous avez déjà couru un marathon.');
  else if (p.racesDone.half) reasons.push('Vous avez déjà couru un semi-marathon.');

  const weeks = Math.floor(daysBetween(mondayOf(today), raceDate) / 7);
  if (level === 'debutant' && weeks < 20) warnings.push(`Seulement ${weeks} semaines avant le marathon pour un niveau débutant : l'objectif doit rester de finir, en acceptant éventuellement des passages en marche.`);
  if (weeks < 12) warnings.push(`Délai très court (${weeks} semaines) : une préparation complète n'est pas possible ; le programme se concentre sur l'essentiel.`);
  if (p.availability.sessionsPerWeek < 3) warnings.push('Moins de 3 séances par semaine : c’est le strict minimum pour un marathon. Visez 3 séances dès que possible.');
  if (p.availability.maxMinutesWeekend < 120 && p.availability.maxMinutesWeekday < 120) warnings.push('Aucun créneau de 2 h ou plus : la sortie longue sera limitée, ce qui pénalise la préparation marathon.');
  if (p.injuries.recent) warnings.push('Blessure récente : la progression est volontairement ralentie. En cas de doute, faites valider la reprise par un professionnel de santé.');
  if (p.injuries.recurring) warnings.push('Blessures récurrentes : progression ralentie et semaines allégées plus fréquentes.');
  if (p.age >= 40 && !p.racesDone.marathon) warnings.push('Avant une première préparation marathon après 40 ans, un bilan médical (avec ECG d’effort si votre médecin le juge utile) est recommandé.');

  const blocked = p.medicalContraindication && !p.medicalClearance
    ? 'Vous avez indiqué une contre-indication médicale. Le programme ne peut être généré qu’après un avis médical favorable.'
    : null;

  return { level, score, reasons, warnings, blocked };
}

export const LEVEL_LABEL: Record<Level, string> = {
  debutant: 'Débutant',
  intermediaire: 'Intermédiaire',
  confirme: 'Confirmé',
};
