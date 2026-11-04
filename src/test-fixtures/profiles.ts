// Profils FICTIFS utilisés uniquement par les tests automatisés. Jamais chargés par l'application.
import type { Profile } from '../domain/types';

const base: Profile = {
  age: 35,
  experience: '1a3ans',
  racesDone: { d5k: true, d10k: true, half: false, marathon: false },
  injuries: { recent: false, recurring: false, notes: '' },
  medicalContraindication: false,
  medicalClearance: false,
  current: { runsPerWeek: 3, weeklyKm: 25, longestRecentKm: 12, canRun30min: true, easyPaceSecPerKm: 360 },
  performances: [],
  availability: { sessionsPerWeek: 4, days: [1, 3, 5, 6], maxMinutesWeekday: 75, maxMinutesWeekend: 180, longRunDay: 6, strength: true, otherSports: '' },
  goal: { type: 'sans_chrono' },
};

export function beginner(): Profile {
  return {
    ...structuredClone(base),
    age: 29,
    experience: 'moins6mois',
    racesDone: { d5k: false, d10k: false, half: false, marathon: false },
    current: { runsPerWeek: 2, weeklyKm: 10, longestRecentKm: 6, canRun30min: true, easyPaceSecPerKm: 420 },
    availability: { sessionsPerWeek: 3, days: [1, 3, 6], maxMinutesWeekday: 60, maxMinutesWeekend: 180, longRunDay: 6, strength: true, otherSports: '' },
    goal: { type: 'finir' },
  };
}

export function couchToMarathon(): Profile {
  const p = beginner();
  p.current = { runsPerWeek: 1, weeklyKm: 4, longestRecentKm: 3, canRun30min: false, easyPaceSecPerKm: 450 };
  return p;
}

export function intermediate(): Profile {
  return {
    ...structuredClone(base),
    performances: [{ id: 'p1', date: '2026-10-05', distanceM: 10000, timeSec: 50 * 60, kind: 'course', source: 'manuel' }],
    current: { runsPerWeek: 4, weeklyKm: 35, longestRecentKm: 16, canRun30min: true, easyPaceSecPerKm: 345 },
    racesDone: { d5k: true, d10k: true, half: true, marathon: false },
  };
}

export function advanced(): Profile {
  return {
    ...structuredClone(base),
    age: 41,
    experience: 'plus3ans',
    racesDone: { d5k: true, d10k: true, half: true, marathon: true },
    performances: [{ id: 'p2', date: '2026-09-20', distanceM: 21097.5, timeSec: 1 * 3600 + 32 * 60, kind: 'course', source: 'manuel' }],
    current: { runsPerWeek: 5, weeklyKm: 60, longestRecentKm: 24, canRun30min: true, easyPaceSecPerKm: 315, maxHr: 186, restingHr: 50 },
    availability: { sessionsPerWeek: 5, days: [0, 1, 2, 3, 4, 5, 6], maxMinutesWeekday: 90, maxMinutesWeekend: 200, longRunDay: 6, strength: true, otherSports: 'vélo' },
    goal: { type: 'temps', targetTimeSec: 3 * 3600 + 15 * 60 },
  };
}
