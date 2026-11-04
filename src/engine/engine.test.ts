import { describe, expect, it } from 'vitest';
import type { Activity, Feedback, Plan, Profile } from '../domain/types';
import * as F from '../test-fixtures/profiles';
import { applyChanges, evaluateAdaptations, revertChanges } from './adaptation';
import { addDays, daysBetween, weekdayOf } from './calendar';
import { assessLevel } from './level';
import { buildLoadEntries, loadState } from './load';
import { isRunSession, matchActivities, sessionStatus } from './matching';
import { checkMove, moveSession, regeneratePlan } from './moves';
import { computePaces } from './paces';
import { generatePlan } from './planner';
import { assessGoal, estimateMarathon } from './prediction';
import { weekReview } from './review';
import { layoutWeek } from './scheduler';
import { paceAtFraction, predictTimeSec, vdotFromPerformance } from './vdot';

const TODAY = '2026-11-04';
const profiles: Record<string, () => Profile> = {
  debutant: F.beginner,
  reprise: F.couchToMarathon,
  intermediaire: F.intermediate,
  confirme: F.advanced,
};
const plans = Object.fromEntries(Object.entries(profiles).map(([k, f]) => [k, generatePlan({ profile: f(), today: TODAY })])) as Record<string, Plan>;

function act(date: string, km: number, min: number, extra: Partial<Activity> = {}): Activity {
  return { id: `t-${date}-${km}`, source: 'manuel', sport: 'run', name: 'Test', startDate: `${date}T07:00:00Z`, localDate: date, distanceM: km * 1000, movingTimeSec: min * 60, elapsedTimeSec: min * 60, importedAt: '', updatedAt: '', ...extra };
}
function fb(date: string, extra: Partial<Feedback>): Feedback {
  return { id: `f-${date}-${Math.random()}`, createdAt: `${date}T10:00:00Z`, date, rpe: 4, fatigue: 2, pain: 0, painPersistent: false, recovery: 4, compliance: 'oui', comment: '', durationMin: 45, ...extra };
}

describe('modèle VDOT (Daniels)', () => {
  it('retrouve les valeurs des tables de Daniels', () => {
    expect(vdotFromPerformance(5000, 20 * 60)).toBeCloseTo(49.8, 0);
    expect(Math.abs(predictTimeSec(50, 42195) - (3 * 3600 + 10 * 60 + 49))).toBeLessThan(90);
    expect(Math.abs(predictTimeSec(50, 21097.5) - (3600 + 31 * 60 + 35))).toBeLessThan(60);
    expect(Math.abs(paceAtFraction(50, 0.88) - 255)).toBeLessThan(6); // seuil ≈ 4'15"/km
  });
  it('est cohérent : prédire puis recalculer redonne le même VDOT', () => {
    for (const v of [30, 42, 55]) expect(vdotFromPerformance(10000, predictTimeSec(v, 10000))).toBeCloseTo(v, 1);
  });
});

describe('allures', () => {
  it('ordonne les zones de la plus rapide à la plus lente', () => {
    const p = computePaces({ profile: F.intermediate(), today: TODAY });
    const z = p.zones;
    expect(z.vitesse.min).toBeLessThan(z.fractionne.min);
    expect(z.fractionne.min).toBeLessThan(z.seuil.min);
    expect(z.seuil.min).toBeLessThan(z.marathon.min);
    expect(z.marathon.max).toBeLessThan(z.endurance.max);
    expect(z.endurance.max).toBeLessThan(z.recuperation.max);
  });
  it('signale des allures provisoires sans performance et ne fabrique pas de VDOT', () => {
    const p = computePaces({ profile: F.beginner(), today: TODAY });
    expect(p.vdot).toBeNull();
    expect(p.confidence).toBe('provisoire');
    expect(p.estimateSec).toBeNull();
  });
  it('n’utilise pas un objectif irréaliste comme allure marathon', () => {
    const prof = F.intermediate();
    prof.goal = { type: 'temps', targetTimeSec: 3 * 3600 };
    const p = computePaces({ profile: prof, today: TODAY });
    expect(p.marathonPace).toBeGreaterThan(3 * 3600 / 42.195 + 30);
  });
  it('ne calcule des zones cardiaques que si la FC max est connue', () => {
    expect(computePaces({ profile: F.intermediate(), today: TODAY }).hr).toBeUndefined();
    expect(computePaces({ profile: F.advanced(), today: TODAY }).hr?.endurance).toBeDefined();
  });
});

describe('objectif', () => {
  it('alerte sur un objectif irréaliste', () => {
    expect(assessGoal(3 * 3600, 4 * 3600).status).toBe('irrealiste');
    expect(assessGoal(4 * 3600, 4 * 3600).status).toBe('realiste');
    expect(assessGoal(3.9 * 3600, 4 * 3600).status).toBe('ambitieux');
    expect(assessGoal(4 * 3600, null).status).toBe('non_evaluable');
  });
  it('estime le marathon avec une correction prudente pour un premier marathon', () => {
    const e = estimateMarathon(F.intermediate(), [], [], TODAY);
    expect(e.available).toBe(true);
    expect(e.timeSec!).toBeGreaterThan(predictTimeSec(40, 42195)); // plus lent que la table brute
    expect(e.rangeSec![0]).toBeLessThan(e.timeSec!);
    const none = estimateMarathon(F.beginner(), [], [], TODAY);
    expect(none.available).toBe(false);
    expect(none.confidence).toBe('insuffisante');
  });
});

describe('niveau', () => {
  it('classe correctement les profils fictifs', () => {
    expect(assessLevel(F.beginner(), TODAY, '2027-04-25').level).toBe('debutant');
    expect(assessLevel(F.intermediate(), TODAY, '2027-04-25').level).toBe('intermediaire');
    expect(assessLevel(F.advanced(), TODAY, '2027-04-25').level).toBe('confirme');
  });
  it('bloque la génération en cas de contre-indication sans avis médical', () => {
    const p = F.intermediate();
    p.medicalContraindication = true;
    expect(() => generatePlan({ profile: p, today: TODAY })).toThrow(/avis médical/);
    p.medicalClearance = true;
    expect(() => generatePlan({ profile: p, today: TODAY })).not.toThrow();
  });
});

describe('répartition hebdomadaire', () => {
  it('n’enchaîne jamais deux jours exigeants', () => {
    const l = layoutWeek([0, 1, 2, 3, 4, 5, 6], 5, 2, 6);
    const hard = [...l.qualityDays, l.longDay];
    for (const a of hard) for (const b of hard) if (a !== b) expect(Math.min(Math.abs(a - b), 7 - Math.abs(a - b))).toBeGreaterThanOrEqual(2);
  });
  it('réduit le nombre de séances de qualité si les jours ne le permettent pas', () => {
    const l = layoutWeek([4, 5, 6], 3, 2, 6);
    expect(l.qualityDays.length).toBeLessThanOrEqual(1);
    expect(l.warnings.length).toBeGreaterThan(0);
  });
});

describe.each(Object.keys(profiles))('programme %s', (key) => {
  const plan = plans[key];
  const profile = profiles[key]();
  const runs = plan.sessions.filter(isRunSession);

  it('commence un lundi et se termine par le marathon du 25 avril 2027', () => {
    expect(weekdayOf(plan.startDate)).toBe(0);
    expect(plan.startDate).toBe('2026-11-09');
    const race = plan.sessions.find((s) => s.type === 'course');
    expect(race?.date).toBe('2027-04-25');
    expect(plan.sessions.every((s) => s.date <= '2027-04-25')).toBe(true);
  });

  it('respecte les jours disponibles (hors renforcement)', () => {
    for (const s of runs) expect(profile.availability.days).toContain(weekdayOf(s.date));
  });

  it('ne place jamais deux séances exigeantes à moins de 48 h', () => {
    const hard = runs.filter((s) => s.hard).map((s) => s.date).sort();
    for (let i = 1; i < hard.length; i++) expect(daysBetween(hard[i - 1], hard[i])).toBeGreaterThanOrEqual(2);
  });

  it('tient dans le temps disponible de chaque jour', () => {
    for (const s of runs) {
      if (s.type === 'course') continue;
      const wd = weekdayOf(s.date);
      const cap = wd >= 5 ? profile.availability.maxMinutesWeekend : profile.availability.maxMinutesWeekday;
      expect(s.durationMin, `${s.title} le ${s.date}`).toBeLessThanOrEqual(cap + 2);
    }
  });

  it('augmente le volume progressivement, sans hausse brutale', () => {
    const w = plan.weeks.filter((x) => x.phase !== 'reprise');
    for (let i = 1; i < w.length; i++) {
      const prev = w[i - 1].recovery ? w[i - 2] ?? w[i - 1] : w[i - 1];
      if (w[i].recovery || w[i].phase === 'affutage') continue;
      const inc = w[i].targetKm - prev.targetKm;
      expect(inc, `semaine ${w[i].index}`).toBeLessThanOrEqual(Math.max(prev.targetKm * 0.18, 3.5));
    }
  });

  it('prévoit des semaines allégées et un affûtage décroissant', () => {
    expect(plan.weeks.some((w) => w.recovery)).toBe(true);
    const taper = plan.weeks.filter((w) => w.phase === 'affutage');
    expect(taper.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < taper.length; i++) expect(taper[i].targetKm).toBeLessThan(taper[i - 1].targetKm);
    const peak = Math.max(...plan.weeks.map((w) => w.targetKm));
    expect(taper[taper.length - 1].targetKm).toBeLessThan(peak * 0.5);
  });

  it('garde des sorties longues proportionnées', () => {
    for (const s of runs.filter((x) => x.type.startsWith('sortie_longue'))) {
      expect(s.distanceKm).toBeLessThanOrEqual(32.5);
      expect(s.durationMin).toBeLessThanOrEqual(200);
      const week = plan.weeks.find((w) => w.index === s.weekIndex)!;
      expect(s.distanceKm / week.targetKm).toBeLessThanOrEqual(0.66);
    }
    // Progression : jamais plus de ~2 km au-dessus de la plus longue des 3 semaines précédentes.
    const longs = runs.filter((x) => x.type.startsWith('sortie_longue'));
    for (let i = 1; i < longs.length; i++) {
      const prevMax = Math.max(...longs.slice(Math.max(0, i - 3), i).map((x) => x.distanceKm));
      expect(longs[i].distanceKm - prevMax, longs[i].date).toBeLessThanOrEqual(2.6);
    }
  });

  it('respecte une répartition des intensités dominée par l’endurance', () => {
    let easy = 0;
    let intense = 0;
    for (const s of runs) {
      if (s.type === 'course') continue;
      for (const b of s.blocks) {
        const minutes = ((b.durationSec ?? 0) * (b.reps ?? 1) + (b.distanceM ? ((b.distanceM / 1000) * (b.reps ?? 1) * 300) : 0)) / 60;
        if (b.zone === 'seuil' || b.zone === 'fractionne' || b.zone === 'vitesse' || b.zone === 'marathon' || (!b.zone && b.kind === 'corps')) intense += minutes;
        else easy += minutes;
      }
    }
    expect(intense / (easy + intense)).toBeLessThan(0.25);
  });

  it('chaque séance est précise et expliquée', () => {
    for (const s of plan.sessions) {
      expect(s.objective.length).toBeGreaterThan(10);
      expect(s.why.length).toBeGreaterThan(20);
      expect(s.instructions.length).toBeGreaterThan(0);
      if (isRunSession(s) && s.type !== 'course') {
        expect(s.distanceKm).toBeGreaterThan(0);
        expect(s.durationMin).toBeGreaterThan(0);
      }
    }
    for (const w of plan.weeks) expect(w.explanation.length).toBeGreaterThan(20);
  });

  it('est déterministe', () => {
    const again = generatePlan({ profile: profiles[key](), today: TODAY });
    const strip = (p: Plan) => p.sessions.map(({ id, ...s }) => ({ ...s, id: id.split('-').slice(0, 4).join('-') }));
    expect(strip(again)).toEqual(strip(plan));
  });
});

describe('individualisation', () => {
  it('produit des programmes différents pour un débutant et un confirmé', () => {
    const b = plans.debutant;
    const a = plans.confirme;
    expect(b.level).not.toBe(a.level);
    expect(a.peakKm).toBeGreaterThan(b.peakKm + 15);
    expect(a.peakLongRunKm).toBeGreaterThan(b.peakLongRunKm);
    const types = (p: Plan) => new Set(p.sessions.map((s) => s.type));
    expect(types(b).has('fractionne_long')).toBe(false);
    expect(types(a).has('fractionne_long')).toBe(true);
    expect(b.sessions.filter(isRunSession).length).toBeLessThan(a.sessions.filter(isRunSession).length);
  });
  it('commence par de la course-marche si le coureur ne tient pas 30 min', () => {
    const p = plans.reprise;
    expect(p.weeks[0].phase).toBe('reprise');
    expect(p.sessions.filter((s) => s.weekIndex === 0).every((s) => s.type === 'course_marche')).toBe(true);
  });
  it('programme un test de terrain quand aucune performance n’est connue', () => {
    expect(plans.debutant.sessions.some((s) => s.type === 'test' && s.weekIndex <= 2)).toBe(true);
    expect(plans.intermediaire.sessions.filter((s) => s.type === 'test').every((s) => s.weekIndex > 5)).toBe(true);
  });
  it('ralentit la progression en cas d’antécédents de blessure', () => {
    const p = F.intermediate();
    p.injuries.recurring = true;
    const injured = generatePlan({ profile: p, today: TODAY });
    expect(injured.peakKm).toBeLessThanOrEqual(plans.intermediaire.peakKm);
    expect(injured.weeks.filter((w) => w.recovery).length).toBeGreaterThan(plans.intermediaire.weeks.filter((w) => w.recovery).length);
  });
  it('tient compte du nombre de séances disponibles', () => {
    const p = F.intermediate();
    p.availability.sessionsPerWeek = 3;
    const three = generatePlan({ profile: p, today: TODAY });
    const perWeek = (pl: Plan) => Math.max(...pl.weeks.map((w) => pl.sessions.filter((s) => s.weekIndex === w.index && isRunSession(s)).length));
    expect(perWeek(three)).toBeLessThanOrEqual(3);
  });
});

describe('association et statut des séances', () => {
  const plan = plans.intermediaire;
  const s = plan.sessions.find((x) => isRunSession(x) && x.weekIndex === 0)!;
  it('associe une activité du même jour et déduit le statut', () => {
    const m = matchActivities(plan, [act(s.date, s.distanceKm, s.durationMin)]);
    expect(m.get(s.id)).toBeDefined();
    expect(sessionStatus(s, m.get(s.id), addDays(s.date, 1))).toBe('realisee');
    expect(sessionStatus(s, undefined, addDays(s.date, 1))).toBe('manquee');
    expect(sessionStatus(s, undefined, s.date)).toBe('prevue');
  });
});

describe('charge et fatigue', () => {
  it('calcule un ratio aigu/chronique uniquement avec assez d’historique', () => {
    const acts: Activity[] = [];
    for (let i = 27; i >= 0; i--) if (i % 2 === 0) acts.push(act(addDays(TODAY, -i), 8, 48));
    const entries = buildLoadEntries(acts, [], null, new Map());
    const st = loadState(entries, TODAY);
    expect(st.acwr).not.toBeNull();
    expect(st.acwr!).toBeGreaterThan(0.8);
    expect(st.acwr!).toBeLessThan(1.3);
    expect(loadState(buildLoadEntries(acts.slice(-3), [], null, new Map()), TODAY).acwr).toBeNull();
  });
});

describe('adaptations', () => {
  const base = plans.intermediaire;
  const today = '2026-11-18'; // mercredi de la semaine 2
  const run = (over: Partial<Parameters<typeof evaluateAdaptations>[0]>) =>
    evaluateAdaptations({ plan: base, activities: [act('2026-11-17', 8, 50)], feedback: [], checkins: [], existing: [], matches: new Map(), load: { acute: 0, chronicWeekly: 0, acwr: null, monotony: null, historyDays: 0 }, today, autoApply: true, ...over });

  const neverIncrease = (out: ReturnType<typeof evaluateAdaptations>) => {
    for (const a of out.created) for (const c of a.changes) if (c.before && c.after && a.rule !== 'allures') expect(c.after.distanceKm).toBeLessThanOrEqual(c.before.distanceKm + 0.05);
  };

  it('supprime les séances et conseille un avis médical en cas de douleur', () => {
    const out = run({ feedback: [fb('2026-11-17', { pain: 6, painLocation: 'genou droit' })] });
    const a = out.created.find((x) => x.rule === 'douleur')!;
    expect(a).toBeDefined();
    expect(a.advice).toMatch(/médecin|kiné/);
    expect(a.changes.length).toBeGreaterThan(0);
    expect(a.changes.every((c) => c.after?.type === 'repos' || c.after?.type === 'recuperation')).toBe(true);
    neverIncrease(out);
  });

  it('allège ou reporte la prochaine séance exigeante en cas de fatigue', () => {
    const out = run({ feedback: [fb('2026-11-17', { fatigue: 5 })] });
    const a = out.created.find((x) => x.rule === 'fatigue')!;
    expect(a).toBeDefined();
    const hardBefore = a.changes.find((c) => c.before?.hard)!;
    expect(hardBefore.after!.type === 'endurance' || hardBefore.after!.date !== hardBefore.before!.date).toBe(true);
    neverIncrease(out);
  });

  it('réduit la charge après un pic du ratio aigu/chronique', () => {
    const out = run({ load: { acute: 1600, chronicWeekly: 900, acwr: 1.78, monotony: 1, historyDays: 40 } });
    expect(out.created.some((x) => x.rule === 'charge')).toBe(true);
    neverIncrease(out);
  });

  it('ne rattrape pas une semaine manquée et réduit la suivante', () => {
    const out = evaluateAdaptations({ plan: base, activities: [], feedback: [], checkins: [], existing: [], matches: new Map(), load: { acute: 0, chronicWeekly: 0, acwr: null, monotony: null, historyDays: 0 }, today: '2026-11-16', autoApply: true });
    const a = out.created.find((x) => x.rule === 'seances_manquees');
    expect(a).toBeDefined();
    const thisWeek = (p: Plan) => p.sessions.filter((s) => s.weekIndex === 1 && isRunSession(s)).reduce((x, s) => x + s.distanceKm, 0);
    expect(thisWeek(out.plan)).toBeLessThan(thisWeek(base));
    expect(out.plan.sessions.length).toBe(base.sessions.length); // aucune séance ajoutée
    neverIncrease(out);
  });

  it('propose (sans appliquer) une révision des allures après une progression', () => {
    const prof = F.intermediate();
    prof.performances.push({ id: 'x', date: '2026-11-15', distanceM: 10000, timeSec: 46 * 60, kind: 'course', source: 'manuel' });
    const latest = computePaces({ profile: prof, today });
    const { notes: _n, estimateSec: _e, ...np } = latest;
    const out = run({ latestPaces: np });
    const a = out.created.find((x) => x.rule === 'allures')!;
    expect(a.status).toBe('proposee');
    expect(out.plan.paces).toBe(base.paces);
  });

  it('est idempotente et réversible', () => {
    const first = run({ feedback: [fb('2026-11-17', { pain: 5 })] });
    const again = run({ feedback: [fb('2026-11-17', { pain: 5 })].map((f) => ({ ...f, id: first.created[0].triggerKey.split(':')[1] })), existing: first.created });
    expect(again.created.filter((a) => a.rule === 'douleur')).toHaveLength(0);
    const reverted = revertChanges(first.plan, first.created[0]);
    for (const c of first.created[0].changes) expect(reverted.sessions.find((s) => s.id === c.sessionId)).toEqual(c.before);
    expect(applyChanges(reverted, first.created[0]).sessions.length).toBe(first.plan.sessions.length);
  });

  it('allège la prochaine séance du même type après une séance trop dure', () => {
    const q = base.sessions.find((s) => s.hard && !s.type.startsWith('sortie_longue') && s.weekIndex === 2 && s.type !== 'test')!;
    const out = run({ today: q.date, feedback: [fb(q.date, { sessionId: q.id, rpe: 10, compliance: 'non' })] });
    expect(out.created.some((x) => x.rule === 'seance_difficile')).toBe(true);
    neverIncrease(out);
  });
});

describe('déplacements et recalcul', () => {
  const plan = plans.intermediaire;
  const today = '2026-11-09';
  const week0 = plan.sessions.filter((s) => s.weekIndex === 0 && isRunSession(s));
  it('refuse de coller une séance exigeante à la sortie longue', () => {
    const q = week0.find((s) => s.hard && !s.type.startsWith('sortie'))!;
    const long = week0.find((s) => s.type.startsWith('sortie'))!;
    expect(checkMove(plan, q.id, addDays(long.date, -1), today).ok).toBe(false);
  });
  it('refuse un déplacement hors de la semaine', () => {
    expect(checkMove(plan, week0[0].id, addDays(week0[0].date, 7), today).ok).toBe(false);
  });
  it('autorise le déplacement d’un footing vers un jour libre', () => {
    const easy = week0.find((s) => !s.hard)!;
    const free = [0, 1, 2, 3, 4, 5, 6].map((d) => addDays('2026-11-09', d)).find((d) => checkMove(plan, easy.id, d, today).ok)!;
    expect(free).toBeDefined();
    const moved = moveSession(plan, easy.id, free, today).plan;
    expect(moved.sessions.find((s) => s.id === easy.id)!.date).toBe(free);
  });
  it('recalcule le futur en conservant l’historique', () => {
    const regen = regeneratePlan(plan, { profile: F.intermediate(), today: '2026-12-02' });
    const kept = plan.sessions.filter((s) => s.date < '2026-12-07');
    for (const s of kept) expect(regen.sessions.find((x) => x.id === s.id)).toEqual(s);
    expect(regen.sessions.find((s) => s.type === 'course')?.date).toBe('2027-04-25');
    expect(new Set(regen.sessions.map((s) => s.id)).size).toBe(regen.sessions.length);
  });
});

describe('bilan hebdomadaire', () => {
  it('compare prévu et réalisé et formule des recommandations', () => {
    const plan = plans.intermediaire;
    const sessions = plan.sessions.filter((s) => s.weekIndex === 0 && isRunSession(s));
    const acts = sessions.slice(0, 2).map((s) => act(s.date, s.distanceKm, s.durationMin));
    const m = matchActivities(plan, acts);
    const r = weekReview(plan, 0, acts, m, [fb(sessions[0].date, { sessionId: sessions[0].id, fatigue: 4 })], [], '2026-11-20')!;
    expect(r.doneSessions).toBe(2);
    expect(r.missed.length).toBe(sessions.length - 2);
    expect(r.recommendations.some((x) => x.includes('rattraper'))).toBe(true);
    expect(r.vigilance.some((x) => x.includes('Sortie longue'))).toBe(true);
  });
});
