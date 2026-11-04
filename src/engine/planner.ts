// Générateur de programme : déterministe (mêmes entrées → même programme), sans aléatoire ni IA.
//
// Principes appliqués :
//  - périodisation : (reprise) → endurance fondamentale → développement aérobie → spécifique marathon → affûtage ;
//  - progression individualisée du volume (taux selon niveau, âge, antécédents ; plafonnée en valeur absolue) ;
//  - semaine allégée toutes les 3 ou 4 semaines (-28 % environ) ;
//  - sortie longue progressive, plafonnée en distance, en durée (≤ 3 h environ) et en part du volume hebdomadaire ;
//  - répartition des intensités proche de 80/20, deux jours exigeants jamais consécutifs ;
//  - séances tenant dans le temps disponible de chaque jour ;
//  - affûtage de 2 à 3 semaines avec maintien d'un peu d'allure marathon.

import type { ISODate, Level, PaceSet, Phase, PhaseInfo, Plan, PlanWeek, Profile, Session, Weekday } from '../domain/types';
import { RACE } from '../domain/types';
import { addDays, daysBetween, mondayOf, weekdayOf } from './calendar';
import { assessLevel } from './level';
import { computePaces } from './paces';
import { chooseLongDay, dayGap, layoutWeek } from './scheduler';
import type { BuildCtx, SessionDraft, TestKind } from './workouts';
import { blockMetrics, courseMarche, endurance, fieldTest, longRun, quality, race, recuperation, strength } from './workouts';

export const GENERATOR_VERSION = 1;

interface LevelParams {
  peakKm: number;
  longPeakKm: number;
  longCapMin: number;
  rate: number;
  minInc: number;
  longInc: number;
  longShare: number;
  cycle: number;
  maxQuality: number;
  easyCapMin: number;
  mpSteps: number[];
}

const LEVEL_PARAMS: Record<Level, LevelParams> = {
  debutant: { peakKm: 42, longPeakKm: 28, longCapMin: 180, rate: 0.1, minInc: 2, longInc: 1.5, longShare: 0.6, cycle: 3, maxQuality: 1, easyCapMin: 60, mpSteps: [3, 4, 5, 6, 8] },
  intermediaire: { peakKm: 55, longPeakKm: 30, longCapMin: 180, rate: 0.08, minInc: 2, longInc: 2, longShare: 0.5, cycle: 4, maxQuality: 2, easyCapMin: 70, mpSteps: [4, 6, 8, 10, 12] },
  confirme: { peakKm: 70, longPeakKm: 32, longCapMin: 195, rate: 0.08, minInc: 3, longInc: 2, longShare: 0.42, cycle: 4, maxQuality: 2, easyCapMin: 90, mpSteps: [6, 8, 10, 12, 14, 16] },
};

export interface GenerateInput {
  profile: Profile;
  today: ISODate;
  raceDate?: ISODate;
  /** Données réelles récentes (Strava / historique), prioritaires sur les déclarations. */
  recent?: { weeklyKm: number; longestKm: number };
  /** Performances supplémentaires (courses et tests issus de l'historique). */
  extraPerformances?: Profile['performances'];
  /** Premier lundi du programme (par défaut : lundi de la semaine en cours si on est lundi, sinon lundi suivant). */
  startDate?: ISODate;
}

export function planStartDate(today: ISODate): ISODate {
  return weekdayOf(today) === 0 ? today : addDays(mondayOf(today), 7);
}

export function allocatePhases(totalWeeks: number, level: Level, canRun30: boolean): Phase[] {
  const reprise = canRun30 ? 0 : Math.min(7, Math.max(4, Math.floor(totalWeeks * 0.25)));
  const taper = totalWeeks >= 14 ? 3 : 2;
  const rest = Math.max(0, totalWeeks - reprise - taper);
  let spec = Math.min(level === 'debutant' ? 7 : 8, Math.max(3, Math.round(rest * 0.4)));
  let aero = Math.min(6, Math.max(2, Math.round(rest * 0.3)));
  let fond = rest - spec - aero;
  while (fond < 2 && aero > 2) { aero--; fond++; }
  while (fond < 2 && spec > 3) { spec--; fond++; }
  if (fond < 0) { spec = Math.max(1, spec + fond); fond = 0; }
  if (level !== 'debutant') while (fond > 6 && aero < 6) { fond--; aero++; }
  const out: Phase[] = [];
  const push = (p: Phase, n: number) => { for (let i = 0; i < n; i++) out.push(p); };
  push('reprise', reprise);
  push('fondamental', fond);
  push('aerobie', aero);
  push('specifique', spec);
  push('affutage', taper);
  return out.slice(0, totalWeeks);
}

const round1 = (x: number) => Math.round(x * 2) / 2;

function maxMinutesFor(profile: Profile, d: Weekday): number {
  return d >= 5 ? profile.availability.maxMinutesWeekend : profile.availability.maxMinutesWeekday;
}

interface WeekSkeleton {
  phase: Phase;
  recovery: boolean;
  km: number;
  longKm: number;
  longMpKm: number;
  taperIndex: number; // 0 = hors affûtage, sinon 1..n (n = semaine de course)
}

export function generatePlan(input: GenerateInput): Plan {
  const { profile, today } = input;
  const raceDate = input.raceDate ?? RACE.date;
  const assessment = assessLevel(profile, today, raceDate);
  if (assessment.blocked) throw new Error(assessment.blocked);
  const level = assessment.level;
  const P: LevelParams = { ...LEVEL_PARAMS[level] };
  const warnings = [...assessment.warnings];

  // Individualisation de la progression.
  if (profile.age >= 50) { P.cycle = 3; P.rate -= 0.01; }
  if (profile.injuries.recent || profile.injuries.recurring) { P.cycle = 3; P.rate -= 0.02; P.peakKm *= 0.9; }

  const paces = computePaces({ profile, today, recentWeeklyKm: input.recent?.weeklyKm, recentLongestKm: input.recent?.longestKm, extraPerformances: input.extraPerformances });
  const { notes: paceNotes, estimateSec: _estimate, ...paceSet } = paces;
  void _estimate;
  const startDate = input.startDate ?? planStartDate(today);
  const raceMonday = mondayOf(raceDate);
  const totalWeeks = Math.floor(daysBetween(startDate, raceMonday) / 7) + 1;
  if (totalWeeks < 3) throw new Error('Moins de 3 semaines avant le marathon : impossible de construire un programme.');

  const av = profile.availability;
  const longDay = chooseLongDay(av.days, av.longRunDay, av.maxMinutesWeekday, av.maxMinutesWeekend);
  const sessionsWanted = Math.max(2, Math.min(av.sessionsPerWeek, av.days.length));
  const easyMid = (paceSet.zones.endurance.min + paceSet.zones.endurance.max) / 2;
  const longPace = easyMid + 5;
  const longMinutesCap = Math.min(P.longCapMin, maxMinutesFor(profile, longDay));

  // Capacité hebdomadaire selon les disponibilités.
  const baseLayout = layoutWeek(av.days, sessionsWanted, 0, longDay);
  const capacityKm = (baseLayout.runDays.filter((d) => d !== longDay).reduce<number>((s, d) => s + Math.min(maxMinutesFor(profile, d), P.easyCapMin) * 60 / easyMid, 0) + (longMinutesCap * 60) / longPace) * 0.95;

  const recentKm = input.recent?.weeklyKm ?? profile.current.weeklyKm;
  const recentLong = input.recent?.longestKm ?? profile.current.longestRecentKm;
  let peakKm = Math.max(P.peakKm, Math.min(recentKm * 1.1, 100));
  if (capacityKm < peakKm) {
    warnings.push(`Vos disponibilités limitent le volume hebdomadaire à environ ${Math.round(capacityKm)} km.`);
    peakKm = Math.max(Math.min(capacityKm, peakKm), Math.min(recentKm, capacityKm));
  }
  peakKm = Math.round(peakKm);
  let longPeak = Math.min(P.longPeakKm, (longMinutesCap * 60) / longPace, peakKm * P.longShare);
  longPeak = Math.max(Math.min(longPeak, 16), round1(longPeak));

  const phases = allocatePhases(totalWeeks, level, profile.current.canRun30min);
  const taperLen = phases.filter((p) => p === 'affutage').length;

  // ---------------------------------------------------------------------
  // Squelette : volume, sortie longue et semaines allégées.
  // ---------------------------------------------------------------------
  const skeleton: WeekSkeleton[] = [];
  let V = Math.max(recentKm, 8);
  let L = Math.max(5, Math.min(recentLong || V * P.longShare, Math.max(V * P.longShare, 6)));
  let buildCount = 0;
  let lastBuildV = V;
  let lastBuildL = L;
  let longAlt = 0;
  let maxL = L;
  let mpStep = 0;
  let specWeek = 0;
  if (!profile.current.canRun30min) {
    // Après la reprise : environ 3 × 30 min.
    V = Math.max(recentKm, (3 * 30 * 60) / easyMid);
    L = Math.max(5, (40 * 60) / longPace);
  }
  for (let w = 0; w < totalWeeks; w++) {
    const phase = phases[w];
    if (phase === 'reprise') {
      skeleton.push({ phase, recovery: false, km: 0, longKm: 0, longMpKm: 0, taperIndex: 0 });
      continue;
    }
    if (phase === 'affutage') {
      const ti = w - (totalWeeks - taperLen) + 1;
      const factors = taperLen === 3 ? [0.75, 0.6, 0.35] : [0.65, 0.35];
      const longF = taperLen === 3 ? [0.7, 0.5, 0] : [0.6, 0];
      skeleton.push({ phase, recovery: false, km: round1(lastBuildV * factors[ti - 1]), longKm: round1(Math.max(8, maxL * longF[ti - 1])), longMpKm: 0, taperIndex: ti });
      continue;
    }
    const isLastBeforeTaper = phases[w + 1] === 'affutage';
    const recovery = buildCount > 0 && (buildCount + 1) % P.cycle === 0 && !isLastBeforeTaper;
    if (recovery) {
      skeleton.push({ phase, recovery: true, km: round1(lastBuildV * 0.72), longKm: round1(Math.max(5, lastBuildL * 0.7)), longMpKm: 0, taperIndex: 0 });
      buildCount++;
      continue;
    }
    if (buildCount > 0) {
      const inc = Math.min(Math.max(lastBuildV * P.rate, P.minInc), lastBuildV * 0.15);
      V = Math.min(peakKm, Math.max(lastBuildV, lastBuildV + inc));
      const lInc = Math.min(P.longInc, Math.max(1, lastBuildL * 0.15));
      L = Math.min(longPeak, lastBuildL + lInc, V * P.longShare);
      L = Math.max(L, Math.min(lastBuildL, longPeak));
    } else {
      L = Math.min(L, longPeak, Math.max(V * P.longShare, 5));
    }
    lastBuildV = V;
    lastBuildL = L;
    maxL = Math.max(maxL, L);
    let longKm = L;
    let mpKm = 0;
    if (phase === 'specifique') {
      specWeek++;
      // Une fois le pic atteint, on alterne sortie longue maximale et sortie plus courte avec allure marathon.
      const atPeak = L >= longPeak - 0.01;
      if (atPeak) longAlt++;
      if (specWeek >= 2 && specWeek % 2 === 0) {
        mpKm = Math.min(P.mpSteps[Math.min(mpStep, P.mpSteps.length - 1)], (atPeak ? L * 0.85 : L) * 0.45);
        mpStep++;
        if (atPeak) longKm = L * 0.85;
      } else if (atPeak && longAlt % 2 === 0) {
        longKm = L * 0.85;
      }
    }
    skeleton.push({ phase, recovery: false, km: round1(V), longKm: round1(longKm), longMpKm: round1(mpKm), taperIndex: 0 });
    buildCount++;
  }

  // ---------------------------------------------------------------------
  // Séances détaillées semaine par semaine.
  // ---------------------------------------------------------------------
  const sessions: Session[] = [];
  const weeks: PlanWeek[] = [];
  const counters: Record<string, number> = {};
  const nextStep = (key: string, recovery: boolean) => {
    const c = counters[key] ?? 0;
    if (recovery) return 0; // semaine allégée : version la plus simple de la famille
    counters[key] = c + 1;
    return c;
  };
  const needsInitialTest = paceSet.vdot === null;
  let initialTestPlaced = false;
  let repriseStep = 0;
  const firstNonReprise = phases.findIndex((p) => p !== 'reprise');
  const lastAeroWeek = phases.lastIndexOf('aerobie');
  const layoutWarnings = new Set<string>();
  let phaseWeek = 0;
  let realPeakKm = 0;
  let realPeakLong = 0;

  for (let w = 0; w < totalWeeks; w++) {
    const sk = skeleton[w];
    const weekStart = addDays(startDate, w * 7);
    phaseWeek = w > 0 && phases[w - 1] === sk.phase ? phaseWeek + 1 : 0;
    const drafts: { day: Weekday; draft: SessionDraft }[] = [];
    const ctxFor = (d: Weekday, km: number): BuildCtx => ({ paces: paceSet, level, phase: sk.phase, recovery: sk.recovery, maxMinutes: maxMinutesFor(profile, d), weekKm: km });

    if (sk.phase === 'reprise') {
      const layout = layoutWeek(av.days, Math.min(sessionsWanted, 3), 0, longDay);
      for (const d of layout.runDays) drafts.push({ day: d, draft: courseMarche(ctxFor(d, 0), repriseStep) });
      repriseStep++;
    } else if (sk.taperIndex > 0 && sk.taperIndex === taperLen) {
      // Semaine de course.
      const raceDay = weekdayOf(raceDate);
      const pre = av.days.filter((d) => d < raceDay - 1 && d >= 1).sort((a, b) => a - b);
      const chosen = pre.slice(0, Math.min(3, Math.max(1, sessionsWanted - 1)));
      chosen.forEach((d, i) => {
        const ctx = ctxFor(d, sk.km);
        if (i === 0) {
          const q = quality({ ...ctx, phase: 'affutage' }, 'allure_marathon', 0);
          // 3 × 1 km : simple rappel de l'allure.
          q.blocks[1] = { ...q.blocks[1], reps: 3, distanceM: 1000, label: '3 × 1 km à allure marathon (rappel des sensations)' };
          drafts.push({ day: d, draft: { ...q, title: 'Rappel allure marathon', why: 'Semaine du marathon : quelques minutes à allure cible entretiennent les sensations sans fatigue. Le volume est très réduit pour arriver reposé.', ...metrics(q, paceSet) } });
        } else drafts.push({ day: d, draft: endurance(ctx, round1(Math.min(7, (30 * 60) / easyMid))) });
      });
      if (av.days.includes((raceDay - 1) as Weekday) && sessionsWanted >= 4) {
        const sh = endurance(ctxFor((raceDay - 1) as Weekday, sk.km), round1((15 * 60) / easyMid), { shakeout: true, strides: true });
        drafts.push({ day: (raceDay - 1) as Weekday, draft: { ...sh, optional: true } });
      }
      drafts.push({ day: raceDay, draft: race(ctxFor(raceDay, sk.km)) });
    } else {
      // Nombre de séances de qualité.
      const qCap = sessionsWanted <= 2 ? (level === 'debutant' ? 0 : 1) : sessionsWanted === 3 ? 1 : 2;
      const base: Record<Level, Record<Phase, number>> = {
        debutant: { reprise: 0, fondamental: phaseWeek >= 1 ? 1 : 0, aerobie: 1, specifique: 1, affutage: 1 },
        intermediaire: { reprise: 0, fondamental: 1, aerobie: 2, specifique: 2, affutage: 1 },
        confirme: { reprise: 0, fondamental: 2, aerobie: 2, specifique: 2, affutage: 1 },
      };
      let q = Math.min(base[level][sk.phase], qCap, P.maxQuality);
      if (sk.recovery) q = Math.min(q, 1);
      if (sk.longMpKm > 0 && level !== 'confirme') q = Math.min(q, 1);
      const layout = layoutWeek(av.days, sessionsWanted, q, longDay);
      layout.warnings.forEach((x) => layoutWarnings.add(x));

      // Sortie longue.
      const lr = longRun(ctxFor(longDay, sk.km), sk.longKm, sk.longMpKm);
      drafts.push({ day: longDay, draft: lr });

      // Séances de qualité.
      let qualityKm = 0;
      const qTypes = pickQualityTypes(level, sk.phase, layout.qualityDays.length, w, phaseWeek);
      layout.qualityDays.forEach((d, i) => {
        const ctx = ctxFor(d, sk.km);
        let draft: SessionDraft;
        if (needsInitialTest && !initialTestPlaced && profile.current.canRun30min && w >= firstNonReprise + 1 && i === 0) {
          draft = fieldTest(ctx, level === 'debutant' ? '30min' : '5k');
          initialTestPlaced = true;
        } else if (w === lastAeroWeek && i === 0 && !sk.recovery) {
          const kind: TestKind = level === 'debutant' ? '5k' : '10k';
          draft = fieldTest(ctx, kind);
          if (draft.durationMin > ctx.maxMinutes) draft = fieldTest(ctx, '5k');
        } else {
          const t = qTypes[i];
          const step = sk.taperIndex === 1 ? Math.max(0, (counters[t] ?? 0) - 3) : sk.taperIndex > 1 ? 0 : nextStep(`${t}`, sk.recovery);
          draft = quality(ctx, t, step);
        }
        qualityKm += draft.distanceKm;
        drafts.push({ day: d, draft });
      });
      // Débutant sans séance de qualité : le test initial remplace un footing.
      const easyDays = layout.runDays.filter((d) => d !== longDay && !layout.qualityDays.includes(d));
      if (needsInitialTest && !initialTestPlaced && profile.current.canRun30min && w >= firstNonReprise + 1 && easyDays.length > 0) {
        const d = easyDays.reduce((best, x) => (dayGap(x, longDay) > dayGap(best, longDay) ? x : best), easyDays[0]);
        const draft = fieldTest(ctxFor(d, sk.km), level === 'debutant' ? '30min' : '5k');
        initialTestPlaced = true;
        qualityKm += draft.distanceKm;
        drafts.push({ day: d, draft });
        easyDays.splice(easyDays.indexOf(d), 1);
      }

      // Footings : répartition du volume restant, plafonnée par le temps disponible.
      const remaining = Math.max(0, sk.km - lr.distanceKm - qualityKm);
      const dayAfterLong = ((longDay + 1) % 7) as Weekday;
      const weights = easyDays.map((d) => (d === dayAfterLong ? 0.7 : 1));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      let stridesGiven = false;
      easyDays.forEach((d, i) => {
        const capKm = (Math.min(maxMinutesFor(profile, d), P.easyCapMin) * 60) / easyMid;
        const minKm = (20 * 60) / easyMid;
        // Un footing ne doit jamais rivaliser avec la sortie longue (≤ 60 % de sa distance).
        const relCap = Math.max(minKm, sk.longKm * 0.6, (35 * 60) / easyMid);
        const km = round1(Math.max(minKm, Math.min(capKm, relCap, (remaining * weights[i]) / wSum)));
        const ctx = ctxFor(d, sk.km);
        if (d === dayAfterLong && sk.longKm >= 12) drafts.push({ day: d, draft: recuperation(ctx, Math.min(km, round1((40 * 60) / easyMid))) });
        else {
          const strides = !stridesGiven && level !== 'debutant' && (sk.phase === 'fondamental' || sk.phase === 'aerobie' || sk.phase === 'specifique') && !sk.recovery;
          stridesGiven ||= strides;
          // Les lignes droites ajoutent environ 7 min et 1,2 km : on raccourcit le footing d'autant.
          drafts.push({ day: d, draft: endurance(ctx, strides ? Math.max(minKm, round1(km - 1.2)) : km, { strides }) });
        }
      });
    }

    // Garde-fou de volume : la semaine ne doit pas dépasser nettement le volume prévu (ex. semaine de test).
    if (sk.phase !== 'reprise' && sk.taperIndex !== taperLen) {
      const total = () => drafts.filter((x) => x.draft.type !== 'renforcement').reduce((s, x) => s + x.draft.distanceKm, 0);
      const limit = sk.km * 1.1 + 1;
      const easyIdx = () => drafts.map((x, i) => ({ x, i })).filter(({ x }) => x.draft.type === 'endurance' || x.draft.type === 'recuperation');
      if (total() > limit) {
        for (const { x, i } of easyIdx().sort((a, b) => b.x.draft.distanceKm - a.x.draft.distanceKm)) {
          const excess = total() - limit;
          if (excess <= 0) break;
          const minKm = (20 * 60) / easyMid;
          const target = Math.max(minKm, x.draft.distanceKm - excess);
          if (target < x.draft.distanceKm - 0.4) drafts[i] = { day: x.day, draft: endurance(ctxFor(x.day, sk.km), round1(target)) };
        }
        const remainingEasy = easyIdx();
        if (total() > limit && remainingEasy.length && drafts.some((x) => x.draft.type === 'test')) drafts.splice(remainingEasy[0].i, 1);
      }
    }

    // Renforcement musculaire.
    if (av.strength && sk.phase !== 'reprise' && !(sk.taperIndex > 0 && sk.taperIndex >= taperLen - 1)) {
      const count = sk.phase === 'specifique' || sk.taperIndex > 0 || level === 'debutant' || sk.recovery ? 1 : 2;
      const hardDays = drafts.filter((x) => x.draft.hard).map((x) => x.day);
      const candidates = ([0, 1, 2, 3, 4, 5, 6] as Weekday[])
        .filter((d) => !hardDays.includes(d) && !hardDays.some((h) => h === (d + 1) % 7))
        .sort((a, b) => {
          const ra = drafts.some((x) => x.day === a) ? 0 : 1;
          const rb = drafts.some((x) => x.day === b) ? 0 : 1;
          return ra - rb || a - b;
        });
      const chosen: Weekday[] = [];
      for (const c of candidates) if (chosen.length < count && chosen.every((x) => dayGap(x, c) >= 2)) chosen.push(c);
      for (const d of chosen) drafts.push({ day: d, draft: strength(ctxFor(d, sk.km)) });
    }

    // Matérialisation.
    drafts.sort((a, b) => a.day - b.day || (a.draft.type === 'renforcement' ? 1 : -1));
    const perDay: Record<number, number> = {};
    for (const { day, draft } of drafts) {
      const date = addDays(weekStart, day);
      const n = (perDay[day] = (perDay[day] ?? 0) + 1);
      sessions.push({ ...draft, id: `w${w}-${date}-${n}`, date, weekIndex: w, status: 'prevue' });
    }
    const weekRun = drafts.filter((x) => x.draft.type !== 'renforcement' && x.draft.type !== 'course').reduce((s, x) => s + x.draft.distanceKm, 0);
    const longKm = drafts.find((x) => x.draft.type === 'sortie_longue' || x.draft.type === 'sortie_longue_am')?.draft.distanceKm ?? 0;
    if (sk.taperIndex === 0) { realPeakKm = Math.max(realPeakKm, weekRun); realPeakLong = Math.max(realPeakLong, longKm); }
    weeks.push({
      index: w,
      startDate: weekStart,
      phase: sk.phase,
      recovery: sk.recovery,
      targetKm: Math.round(weekRun * 10) / 10,
      longRunKm: longKm,
      focus: weekFocus(sk, taperLen),
      explanation: weekExplanation(sk, skeleton[w - 1], taperLen, level),
    });
  }

  layoutWarnings.forEach((x) => warnings.push(x));
  if (realPeakLong < 24) warnings.push(`Sortie longue maximale de ${Math.round(realPeakLong)} km : c’est la limite prudente compte tenu de votre point de départ, du temps disponible et du délai. Un marathon reste possible mais la fin de course sera exigeante ; prévoyez de partir prudemment${level === 'debutant' ? ' et acceptez des passages en marche si nécessaire' : ''}.`);
  warnings.push(...paceNotes);

  const phaseInfos: PhaseInfo[] = [];
  phases.forEach((p, i) => {
    const last = phaseInfos[phaseInfos.length - 1];
    if (last && last.phase === p) last.endWeek = i;
    else phaseInfos.push({ phase: p, startWeek: i, endWeek: i });
  });

  const finalLayout = layoutWeek(av.days, sessionsWanted, Math.min(2, P.maxQuality), longDay);
  return {
    id: `plan-${startDate}-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    generatorVersion: GENERATOR_VERSION,
    raceDate,
    startDate,
    level,
    levelReasons: assessment.reasons,
    peakKm: Math.round(realPeakKm),
    peakLongRunKm: Math.round(realPeakLong * 10) / 10,
    phases: phaseInfos,
    weeks,
    sessions,
    paces: paceSet,
    warnings: [...new Set(warnings)],
    layout: { runDays: finalLayout.runDays, longDay, qualityDays: finalLayout.qualityDays },
  };
}

function metrics(d: SessionDraft, p: PaceSet): Pick<SessionDraft, 'distanceKm' | 'durationMin'> {
  let km = 0;
  let min = 0;
  for (const b of d.blocks) {
    const r = blockMetrics(b, p);
    km += r.km;
    min += r.min;
  }
  return { distanceKm: Math.round(km * 10) / 10, durationMin: Math.round(min) };
}

type QType = 'seuil' | 'fractionne_long' | 'fractionne_court' | 'cotes' | 'fartlek' | 'allure_marathon';

/** Choix déterministe des séances de qualité selon le niveau, la phase et la semaine. */
export function pickQualityTypes(level: Level, phase: Phase, count: number, weekIndex: number, phaseWeek: number): QType[] {
  const alt = <T,>(a: T, b: T) => (phaseWeek % 2 === 0 ? a : b);
  const tri = <T,>(a: T, b: T, c: T) => [a, b, c][phaseWeek % 3];
  void weekIndex;
  if (count <= 0) return [];
  let primary: QType;
  let secondary: QType;
  switch (phase) {
    case 'fondamental':
      primary = level === 'debutant' ? 'fartlek' : level === 'intermediaire' ? alt<QType>('cotes', 'fartlek') : 'cotes';
      secondary = 'seuil';
      break;
    case 'aerobie':
      if (level === 'debutant') { primary = alt<QType>('fartlek', 'seuil'); secondary = 'seuil'; }
      else if (count === 1) { primary = tri<QType>('fractionne_long', 'seuil', 'fractionne_court'); secondary = 'seuil'; }
      else { primary = alt<QType>('fractionne_long', 'fractionne_court'); secondary = 'seuil'; }
      break;
    case 'specifique':
      if (count === 1) primary = level === 'debutant' ? tri<QType>('allure_marathon', 'allure_marathon', 'seuil') : tri<QType>('allure_marathon', 'seuil', 'allure_marathon');
      else primary = 'allure_marathon';
      secondary = alt<QType>('seuil', 'fractionne_long');
      break;
    default:
      primary = 'allure_marathon';
      secondary = 'seuil';
  }
  return count === 1 ? [primary] : [primary, secondary];
}

const PHASE_LABEL: Record<Phase, string> = {
  reprise: 'Reprise progressive',
  fondamental: 'Endurance fondamentale',
  aerobie: 'Développement aérobie',
  specifique: 'Spécifique marathon',
  affutage: 'Affûtage',
};
export { PHASE_LABEL };

function weekFocus(sk: WeekSkeleton, taperLen: number): string {
  if (sk.taperIndex === taperLen && sk.taperIndex > 0) return 'Semaine du marathon';
  if (sk.taperIndex > 0) return 'Affûtage : moins de volume, un peu d’allure marathon';
  if (sk.recovery) return 'Semaine allégée : assimilation';
  switch (sk.phase) {
    case 'reprise': return 'Course-marche : construire la continuité';
    case 'fondamental': return 'Volume facile et sortie longue progressive';
    case 'aerobie': return 'Seuil et VMA, volume en hausse';
    case 'specifique': return sk.longMpKm > 0 ? 'Allure marathon, y compris en sortie longue' : 'Endurance spécifique et sortie longue';
    default: return '';
  }
}

function weekExplanation(sk: WeekSkeleton, prev: WeekSkeleton | undefined, taperLen: number, level: Level): string {
  const parts: string[] = [];
  if (sk.taperIndex === taperLen && sk.taperIndex > 0) {
    parts.push('Semaine du marathon. Le volume est très réduit : la forme ne se gagne plus, elle se préserve. Dormez bien, mangez normalement avec un peu plus de glucides les deux derniers jours, et ne testez rien de nouveau.');
    return parts.join(' ');
  }
  if (sk.taperIndex > 0) {
    parts.push(`Affûtage (semaine ${sk.taperIndex}/${taperLen}) : le volume baisse nettement pour éliminer la fatigue accumulée tout en conservant les adaptations. Quelques passages à allure marathon entretiennent les sensations. Il est normal de se sentir « lourd » ou impatient pendant cette période.`);
    return parts.join(' ');
  }
  if (sk.phase === 'reprise') return 'Reprise en course-marche : l’objectif est de courir 30 minutes sans s’arrêter avant de commencer la préparation proprement dite. Les tendons et les os s’adaptent plus lentement que le cœur et le souffle : la patience évite les blessures.';
  if (sk.recovery) {
    parts.push('Semaine allégée : le volume baisse d’environ 25-30 % pour permettre à l’organisme d’assimiler les semaines de charge (c’est pendant la récupération que l’on progresse).');
    parts.push(level === 'debutant' ? 'Une semaine allégée toutes les 3 semaines, adaptée à un premier marathon.' : 'Une semaine allégée revient régulièrement dans le cycle.');
    return parts.join(' ');
  }
  if (prev && prev.km > 0) {
    const diff = sk.km - (prev.recovery ? sk.km : prev.km);
    if (prev.recovery) parts.push('Reprise de la progression après la semaine allégée.');
    else if (diff > 0.4) parts.push(`Le volume augmente de ${diff.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km : une progression modérée et individualisée, jamais brutale.`);
    else parts.push('Le volume est stabilisé à son niveau cible : on consolide plutôt que d’augmenter.');
  }
  switch (sk.phase) {
    case 'fondamental': parts.push('L’essentiel du travail se fait à allure facile pour construire la base aérobie.'); break;
    case 'aerobie': parts.push('Les séances de seuil et de fractionné élèvent votre niveau aérobie ; le reste de la semaine reste facile.'); break;
    case 'specifique': parts.push(sk.longMpKm > 0 ? `La sortie longue intègre ${sk.longMpKm} km à allure marathon pour apprendre à la tenir en fatigue.` : 'La sortie longue s’allonge pour préparer la durée de l’effort.'); break;
  }
  return parts.join(' ');
}

export { LEVEL_PARAMS };
