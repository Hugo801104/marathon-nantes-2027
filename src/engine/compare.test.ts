import { describe, expect, it } from 'vitest';
import type { Activity } from '../domain/types';
import * as F from '../test-fixtures/profiles';
import { compareSession } from './compare';
import { buildLoadEntries } from './load';
import { matchActivities } from './matching';
import { generatePlan } from './planner';
import { weeklyStats } from './stats';

const plan = generatePlan({ profile: F.intermediate(), today: '2026-11-04' });
const act = (date: string, km: number, sec: number, extra: Partial<Activity> = {}): Activity => ({ id: `a-${date}`, source: 'manuel', sport: 'run', name: 't', startDate: `${date}T07:00:00Z`, localDate: date, distanceM: km * 1000, movingTimeSec: sec, elapsedTimeSec: sec, importedAt: '', updatedAt: '', ...extra });
const easy = plan.sessions.find((s) => s.type === 'endurance')!;
const quality = plan.sessions.find((s) => s.type === 'fractionne_long')!;

describe('comparaison prévu / réalisé', () => {
  it('signale un footing trop rapide et trop long', () => {
    const c = compareSession(easy, act(easy.date, easy.distanceKm * 1.4, easy.distanceKm * 1.4 * (plan.paces.zones.endurance.min - 40)), undefined, plan.paces);
    expect(c.rows.find((r) => r.label === 'Allure moyenne')!.verdict).toBe('attention');
    expect(c.notes.join(' ')).toMatch(/trop rapide/);
    expect(c.notes.join(' ')).toMatch(/plus longue/);
  });
  it('valide un footing conforme', () => {
    const p = (plan.paces.zones.endurance.min + plan.paces.zones.endurance.max) / 2;
    const c = compareSession(easy, act(easy.date, easy.distanceKm, easy.distanceKm * p), undefined, plan.paces);
    expect(c.rows.every((r) => r.verdict !== 'attention')).toBe(true);
  });
  it('analyse les répétitions grâce aux tours', () => {
    const main = quality.blocks.find((b) => b.kind === 'corps')!;
    const z = plan.paces.zones.fractionne;
    const laps = Array.from({ length: main.reps! }, () => ({ distanceM: main.distanceM!, timeSec: Math.round((main.distanceM! / 1000) * (z.min - 20)) }));
    const c = compareSession(quality, act(quality.date, quality.distanceKm, quality.durationMin * 60, { laps }), undefined, plan.paces);
    expect(c.rows.some((r) => r.label.startsWith('Allure des répétitions') && r.verdict === 'attention')).toBe(true);
    const noLaps = compareSession(quality, act(quality.date, quality.distanceKm, quality.durationMin * 60), undefined, plan.paces);
    expect(noLaps.notes.join(' ')).toMatch(/tours/);
  });
});

describe('statistiques hebdomadaires', () => {
  it('agrège prévu, réalisé et répartition des intensités', () => {
    const w0 = plan.sessions.filter((s) => s.weekIndex === 0 && s.type !== 'renforcement');
    const acts = w0.map((s) => act(s.date, s.distanceKm, s.durationMin * 60));
    const m = matchActivities(plan, acts);
    const stats = weeklyStats(plan, acts, buildLoadEntries(acts, [], plan, m), m, null, plan.startDate, plan.startDate);
    expect(stats[0].sessions).toBe(acts.length);
    expect(stats[0].plannedKm).toBeCloseTo(plan.weeks[0].targetKm, 0);
    expect(stats[0].easyMin + stats[0].moderateMin + stats[0].hardMin).toBeGreaterThan(0);
    expect(stats[0].hardMin).toBeGreaterThan(0);
  });
});
