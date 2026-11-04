// Données dérivées (calculées, jamais stockées) utilisées par plusieurs pages.
import { useMemo } from 'react';
import type { Activity, PlanWeek } from '../domain/types';
import { daysBetween, mondayOf } from '../engine/calendar';
import type { FatigueIndicator, LoadEntry, LoadState } from '../engine/load';
import { buildLoadEntries, fatigueIndicator, loadState } from '../engine/load';
import { matchActivities } from '../engine/matching';
import type { MarathonEstimate, Readiness } from '../engine/prediction';
import { estimateMarathon, performancesFromActivities, readiness } from '../engine/prediction';
import { useStore } from './store';

export interface Derived {
  matches: Map<string, Activity>;
  entries: LoadEntry[];
  load: LoadState;
  fatigue: FatigueIndicator;
  estimate: MarathonEstimate | null;
  readiness: Readiness;
  currentWeek: PlanWeek | null;
  daysToRace: number;
}

export function useDerived(): Derived {
  const plan = useStore((s) => s.plan);
  const activities = useStore((s) => s.activities);
  const feedback = useStore((s) => s.feedback);
  const checkins = useStore((s) => s.checkins);
  const profile = useStore((s) => s.profile);
  const today = useStore((s) => s.today);
  return useMemo(() => {
    const matches = matchActivities(plan, activities);
    const entries = buildLoadEntries(activities, feedback, plan, matches, profile?.current.maxHr);
    const load = loadState(entries, today);
    const monday = mondayOf(today);
    const currentWeek = plan?.weeks.find((w) => w.startDate === monday) ?? null;
    return {
      matches,
      entries,
      load,
      fatigue: fatigueIndicator(load, feedback, checkins, today),
      estimate: profile ? estimateMarathon(profile, activities, performancesFromActivities(activities), today) : null,
      readiness: readiness(plan, activities, matches, feedback, today),
      currentWeek,
      daysToRace: daysBetween(today, plan?.raceDate ?? '2027-04-25'),
    };
  }, [plan, activities, feedback, checkins, profile, today]);
}
