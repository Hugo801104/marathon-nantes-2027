import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as T from '../test-fixtures/files';
import { sameActivity } from './dedup';
import { importFiles, parseSingle } from './importer';
import { parseDuration, parseFlexibleDate } from './parsers';
import { classifySport } from './track';

const one = (name: string, data: Uint8Array) => {
  const r = parseSingle(name, data);
  expect(r).toHaveLength(1);
  return r[0];
};

describe('classification des sports', () => {
  it('ne retient que la course à pied', () => {
    for (const s of ['Run', 'running', 'Trail Run', 'TrailRun', 'VirtualRun', 'Course à pied', '9']) expect(classifySport(s)).not.toBe('autre');
    for (const s of ['Ride', 'Walk', 'Hike', 'Swim', 'Vélo', 'cycling', 'EBikeRide', 'Marche']) expect(classifySport(s)).toBe('autre');
    expect(classifySport('TrailRun')).toBe('trail');
    expect(classifySport('VirtualRun')).toBe('virtual_run');
  });
});

describe('GPX', () => {
  it('calcule distance, durée, FC, cadence, dénivelé et temps au km', () => {
    const o = one('sortie.gpx', strToU8(T.gpx('2026-10-10T08:00:00Z', 10, 3)));
    expect(o.kind).toBe('activity');
    if (o.kind !== 'activity') return;
    const a = o.activity;
    expect(a.distanceM).toBeGreaterThan(9900);
    expect(a.distanceM).toBeLessThan(10100);
    expect(a.movingTimeSec).toBeGreaterThan(3300);
    expect(a.avgHr).toBeGreaterThan(139);
    expect(a.avgCadenceSpm).toBe(170);
    expect(a.splitsKm!.length).toBeGreaterThanOrEqual(9);
    expect(Math.abs(a.splitsKm![0].timeSec - 333)).toBeLessThan(6);
    expect(a.elevationGainM).toBeGreaterThan(0);
    expect(a.streams!.t.length).toBeLessThanOrEqual(601);
  });
  it('ignore un GPX de vélo et déduit le type par la vitesse si absent', () => {
    expect(one('velo.gpx', strToU8(T.gpx('2026-10-10T08:00:00Z', 20, 7, 'cycling'))).kind).toBe('ignored');
    const o = one('notype.gpx', strToU8(T.gpx('2026-10-10T08:00:00Z', 5, 3, '')));
    expect(o.kind === 'activity' && o.activity.sportInferred).toBe(true);
    expect(one('notype-velo.gpx', strToU8(T.gpx('2026-10-10T08:00:00Z', 20, 8, ''))).kind).toBe('ignored');
  });
  it('signale un fichier invalide', () => {
    expect(one('casse.gpx', strToU8('<gpx><trk>')).kind).toBe('error');
  });
});

describe('TCX', () => {
  it('lit tours et trace (avec espaces avant la déclaration XML)', () => {
    const o = one('a.tcx.gz', gzipSync(strToU8(T.tcx('2026-10-11T09:00:00Z', 6, 3))));
    expect(o.kind).toBe('activity');
    if (o.kind !== 'activity') return;
    expect(Math.abs(o.activity.distanceM - 6000)).toBeLessThan(20);
    expect(o.activity.laps).toHaveLength(2);
    expect(o.activity.avgHr).toBeDefined();
  });
  it('ignore une activité TCX de vélo', () => {
    expect(one('b.tcx', strToU8(T.tcx('2026-10-11T09:00:00Z', 20, 7, 'Biking'))).kind).toBe('ignored');
  });
});

describe('FIT', () => {
  it('lit la session, les tours et les enregistrements', () => {
    const o = one('montre.fit', T.fit('2026-10-12T07:00:00Z', 8, 2.8));
    expect(o.kind, JSON.stringify(o).slice(0, 200)).toBe('activity');
    if (o.kind !== 'activity') return;
    expect(o.activity.distanceM).toBe(8000);
    expect(o.activity.avgHr).toBe(145);
    expect(o.activity.avgCadenceSpm).toBe(170);
    expect(o.activity.laps).toHaveLength(2);
    expect(o.activity.splitsKm?.length).toBeGreaterThanOrEqual(7);
  });
  it('ignore une activité FIT de vélo et rejette un fichier corrompu', () => {
    expect(one('velo.fit', T.fit('2026-10-12T07:00:00Z', 30, 8, 'cycling')).kind).toBe('ignored');
    expect(one('casse.fit', new Uint8Array([1, 2, 3, 4])).kind).toBe('error');
  });
});

describe('CSV', () => {
  it('lit l’export Strava en anglais (colonnes en double) et filtre les autres sports', () => {
    const r = parseSingle('activities.csv', strToU8(T.STRAVA_CSV_EN));
    const acts = r.filter((x) => x.kind === 'activity');
    expect(acts).toHaveLength(2);
    expect(r.filter((x) => x.kind === 'ignored')).toHaveLength(2);
    expect(r.filter((x) => x.kind === 'error')).toHaveLength(1);
    const a = acts[0].kind === 'activity' ? acts[0].activity : null;
    expect(a!.stravaId).toBe(1001);
    expect(a!.distanceM).toBe(8520);
    expect(a!.movingTimeSec).toBe(3000);
    expect(a!.avgHr).toBe(148);
    expect(a!.avgCadenceSpm).toBe(168);
    expect(a!.startDate).toBe('2026-10-03T07:12:45.000Z');
  });
  it('lit l’export Strava en français (virgule décimale)', () => {
    const r = parseSingle('activities.csv', strToU8(T.STRAVA_CSV_FR));
    const acts = r.filter((x) => x.kind === 'activity');
    expect(acts).toHaveLength(1);
    expect(acts[0].kind === 'activity' && acts[0].activity.distanceM).toBe(18020);
    expect(r.filter((x) => x.kind === 'ignored')).toHaveLength(1);
  });
  it('lit un CSV simple saisi à la main', () => {
    const r = parseSingle('mes-sorties.csv', strToU8('date;distance;duree;type\n2026-10-01;10,5;55;course\n2026-10-02;30;60;vélo'));
    expect(r[0].kind).toBe('activity');
    expect(r[0].kind === 'activity' && r[0].activity.movingTimeSec).toBe(3300);
    expect(r[1].kind).toBe('ignored');
  });
  it('comprend les formats de date et de durée', () => {
    expect(parseFlexibleDate('Nov 3, 2026, 7:12:45 PM')!.toISOString()).toBe('2026-11-03T19:12:45.000Z');
    expect(parseFlexibleDate('3 nov. 2026, 07:12:45')!.toISOString()).toBe('2026-11-03T07:12:45.000Z');
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseDuration('45:10')).toBe(2710);
  });
});

describe('JSON', () => {
  it('lit des activités au format API Strava et refuse une sauvegarde', () => {
    const json = JSON.stringify([
      { id: 77, name: 'Seuil', sport_type: 'Run', start_date: '2026-10-20T06:00:00Z', start_date_local: '2026-10-20T08:00:00Z', distance: 12000, moving_time: 3400, elapsed_time: 3500, average_heartrate: 155, workout_type: 1 },
      { id: 78, name: 'Vélo', sport_type: 'Ride', start_date: '2026-10-21T06:00:00Z', distance: 40000, moving_time: 5000 },
    ]);
    const r = parseSingle('acts.json', strToU8(json));
    expect(r[0].kind === 'activity' && r[0].activity.isRace).toBe(true);
    expect(r[0].kind === 'activity' && r[0].activity.localDate).toBe('2026-10-20');
    expect(r[1].kind).toBe('ignored');
    expect(parseSingle('s.json', strToU8(JSON.stringify({ app: 'marathon-nantes-2027', data: {} })))[0].kind).toBe('error');
  });
});

describe('export Strava complet (ZIP) et rapport', () => {
  it('importe les courses, ignore le reste et compte les erreurs', () => {
    const rep = importFiles([{ name: 'export_123.zip', data: T.stravaZip() }], []);
    expect(rep.imported).toBe(3); // 1001 (CSV + GPX), 1004 (CSV + FIT), 9999 (TCX isolé)
    expect(rep.ignored).toBe(2); // vélo + marche
    expect(rep.errors).toBe(1); // date illisible
    expect(rep.errorDetails[0].reason).toMatch(/Date/);
    const a1001 = rep.activities.find((a) => a.stravaId === 1001)!;
    expect(a1001.splitsKm?.length).toBeGreaterThan(5); // enrichi par la trace GPX
    const a1004 = rep.activities.find((a) => a.stravaId === 1004)!;
    expect(a1004.sport).toBe('trail');
    expect(a1004.laps).toHaveLength(2);
  });
  it('détecte les doublons lors d’un second import', () => {
    const first = importFiles([{ name: 'export.zip', data: T.stravaZip() }], []);
    const second = importFiles([{ name: 'export.zip', data: T.stravaZip() }], first.activities);
    expect(second.imported).toBe(0);
    expect(second.duplicates).toBe(3);
  });
  it('reconnaît la même sortie importée depuis deux formats différents', () => {
    const g = importFiles([{ name: 'a.gpx', data: strToU8(T.gpx('2026-10-10T08:00:00Z', 10, 3)) }], []);
    const f = importFiles([{ name: 'a.fit', data: T.fit('2026-10-10T08:00:30Z', 10, 3) }], g.activities);
    expect(f.imported).toBe(0);
    expect(f.duplicates).toBe(1);
    expect(sameActivity(g.activities[0], { ...g.activities[0], id: 'x', startDate: '2026-10-11T08:00:00Z' })).toBe(false);
  });
  it('rejette un format inconnu', () => {
    const rep = importFiles([{ name: 'photo.jpg', data: new Uint8Array([1]) }], []);
    expect(rep.errors).toBe(1);
  });
});
