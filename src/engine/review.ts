// Bilan hebdomadaire : comparaison prévu / réalisé, ressentis, points positifs, vigilance, recommandations.
// Ton recherché : objectif, précis, constructif — ni encouragement systématique, ni minimisation des difficultés.
import type { Activity, CheckIn, Feedback, ISODate, Plan, PlanWeek } from '../domain/types';
import { addDays } from './calendar';
import { isRunSession } from './matching';
import { SESSION_TYPE_LABEL } from './workouts';

export interface WeekReview {
  week: PlanWeek;
  complete: boolean;
  plannedKm: number;
  doneKm: number;
  plannedSessions: number;
  doneSessions: number;
  missed: string[];
  extraRuns: number;
  avgRpe: number | null;
  avgFatigue: number | null;
  maxPain: number;
  easyPaceSec: number | null;
  prevEasyPaceSec: number | null;
  positives: string[];
  vigilance: string[];
  recommendations: string[];
}

function easyPace(acts: Activity[]): number | null {
  const list = acts.filter((a) => a.distanceM >= 4000 && !a.isRace);
  if (!list.length) return null;
  const d = list.reduce((s, a) => s + a.distanceM, 0);
  const t = list.reduce((s, a) => s + a.movingTimeSec, 0);
  return t / (d / 1000);
}

export function weekReview(plan: Plan, weekIndex: number, activities: Activity[], matches: Map<string, Activity>, feedback: Feedback[], checkins: CheckIn[], today: ISODate): WeekReview | null {
  const week = plan.weeks.find((w) => w.index === weekIndex);
  if (!week) return null;
  const end = addDays(week.startDate, 6);
  const sessions = plan.sessions.filter((s) => s.weekIndex === weekIndex && isRunSession(s) && !s.optional);
  const weekActs = activities.filter((a) => a.localDate >= week.startDate && a.localDate <= end);
  const matchedIds = new Set(sessions.map((s) => matches.get(s.id)?.id).filter(Boolean));
  const plannedKm = sessions.filter((s) => s.type !== 'course').reduce((s, x) => s + x.distanceKm, 0);
  const doneKm = weekActs.reduce((s, a) => s + a.distanceM / 1000, 0);
  const done = sessions.filter((s) => matches.has(s.id));
  const missed = sessions.filter((s) => !matches.has(s.id) && s.date < today && !s.skipped).map((s) => `${SESSION_TYPE_LABEL[s.type]} du ${s.date.slice(8)}/${s.date.slice(5, 7)}`);
  const fb = feedback.filter((f) => f.date >= week.startDate && f.date <= end);
  const ci = checkins.filter((c) => c.date >= week.startDate && c.date <= end);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const avgRpe = avg(fb.map((f) => f.rpe));
  const avgFatigue = avg([...fb.map((f) => f.fatigue), ...ci.map((c) => c.fatigue)]);
  const maxPain = Math.max(0, ...fb.map((f) => f.pain));
  const prevStart = addDays(week.startDate, -21);
  const pace = easyPace(weekActs.filter((a) => {
    const s = sessions.find((x) => matches.get(x.id)?.id === a.id);
    return !s || s.type === 'endurance' || s.type === 'sortie_longue' || s.type === 'recuperation';
  }));
  const prevPace = easyPace(activities.filter((a) => a.localDate >= prevStart && a.localDate < week.startDate));

  const positives: string[] = [];
  const vigilance: string[] = [];
  const recommendations: string[] = [];
  const ratio = plannedKm > 0 ? doneKm / plannedKm : 0;
  if (sessions.length && done.length === sessions.length) positives.push('Toutes les séances prévues ont été réalisées.');
  else if (done.length) positives.push(`${done.length} séance(s) sur ${sessions.length} réalisée(s).`);
  if (ratio >= 0.9 && ratio <= 1.1) positives.push('Volume conforme au programme.');
  if (ratio > 1.15) vigilance.push(`Volume supérieur de ${Math.round((ratio - 1) * 100)} % au programme : en faire plus n’accélère pas la progression et augmente le risque de blessure.`);
  if (ratio < 0.7 && plannedKm > 0 && end < today) vigilance.push(`Volume réalisé à ${Math.round(ratio * 100)} % du programme.`);
  const long = sessions.find((s) => s.type.startsWith('sortie_longue'));
  if (long && matches.has(long.id)) positives.push(`Sortie longue réalisée (${(matches.get(long.id)!.distanceM / 1000).toFixed(1)} km).`);
  else if (long && long.date < today) vigilance.push('Sortie longue non réalisée : c’est la séance la plus importante de la semaine.');
  if (pace && prevPace && pace < prevPace - 5) positives.push(`Allure moyenne des footings en amélioration (${Math.round(prevPace - pace)} s/km plus rapide que les 3 semaines précédentes, à vérifier avec la fréquence cardiaque).`);
  if (avgFatigue !== null && avgFatigue >= 3.5) vigilance.push(`Fatigue moyenne élevée (${avgFatigue.toFixed(1)}/5).`);
  if (maxPain >= 3) vigilance.push(`Douleur signalée (jusqu’à ${maxPain}/10) : ne courez pas avec une douleur qui s’aggrave ; consultez si elle persiste.`);
  const easyHard = fb.filter((f) => {
    const s = sessions.find((x) => x.id === f.sessionId);
    return s && (s.type === 'endurance' || s.type === 'recuperation') && f.rpe >= 6;
  });
  if (easyHard.length) vigilance.push('Des footings ont été ressentis comme difficiles : ils doivent rester faciles (3-4/10).');
  const extraRuns = weekActs.filter((a) => !matchedIds.has(a.id)).length;
  if (extraRuns >= 2) vigilance.push(`${extraRuns} sorties non prévues au programme cette semaine.`);
  if (!fb.length && done.length) recommendations.push('Renseignez vos ressentis après chaque séance : sans eux, le coach ne peut pas détecter la fatigue.');

  const next = plan.weeks.find((w) => w.index === weekIndex + 1);
  if (next) {
    if (vigilance.some((v) => v.includes('Douleur'))) recommendations.push('Priorité à la disparition de la douleur avant de reprendre l’intensité.');
    if (avgFatigue !== null && avgFatigue >= 3.5) recommendations.push('Semaine prochaine : soignez le sommeil et n’hésitez pas à remplacer une séance intense par un footing si la fatigue persiste.');
    if (missed.length) recommendations.push('Ne cherchez pas à rattraper les séances manquées : reprenez simplement le programme là où il en est.');
    if (next.recovery) recommendations.push('La semaine prochaine est allégée : respectez la baisse de volume, elle fait partie de la progression.');
    else if (next.phase !== week.phase) recommendations.push(`Changement de phase la semaine prochaine : ${next.focus.toLowerCase()}.`);
    else recommendations.push(`Semaine prochaine : ${next.focus.toLowerCase()} (${next.targetKm} km prévus).`);
  }
  if (!positives.length && end < today) positives.push('Aucune séance enregistrée cette semaine.');
  return {
    week,
    complete: end < today,
    plannedKm,
    doneKm,
    plannedSessions: sessions.length,
    doneSessions: done.length,
    missed,
    extraRuns,
    avgRpe,
    avgFatigue,
    maxPain,
    easyPaceSec: pace,
    prevEasyPaceSec: prevPace,
    positives,
    vigilance,
    recommendations,
  };
}
