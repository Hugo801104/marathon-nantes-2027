import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Activity } from '../domain/types';
import { generatePlan } from '../engine/planner';
import * as F from '../test-fixtures/profiles';
import { BACKUP_SCHEMA_VERSION, parseBackupText, validateBackup } from './backup';
import { clearAll, listSnapshots, resetDbConnection } from './db';
import { exportBackup, loadAppData, restoreBackup, saveActivities, savePlan, saveProfile, saveStrava, snapshot } from './repo';

const act = (id: string, date: string): Activity => ({ id, source: 'manuel', sport: 'run', name: id, startDate: `${date}T07:00:00.000Z`, localDate: date, distanceM: 8000, movingTimeSec: 2800, elapsedTimeSec: 2900, importedAt: '', updatedAt: '' });

beforeEach(async () => {
  await resetDbConnection();
  await clearAll();
});

describe('sauvegarde et restauration JSON', () => {
  it('exporte toutes les données, sans aucun jeton Strava', async () => {
    const profile = F.intermediate();
    await saveProfile(profile);
    await savePlan(generatePlan({ profile, today: '2026-11-04' }));
    await saveActivities([act('a1', '2026-11-01'), act('a2', '2026-11-03')]);
    await saveStrava({ athleteId: 42, athleteName: 'Test', accessToken: 'SECRET-ACCESS', refreshToken: 'SECRET-REFRESH', expiresAt: 0, scope: 'read', connectedAt: '' });
    const data = await loadAppData();
    const b = exportBackup(data, '1.0.0');
    const text = JSON.stringify(b);
    expect(b.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(b.data.activities).toHaveLength(2);
    expect(b.data.plan?.sessions.length).toBeGreaterThan(50);
    expect(text).not.toContain('SECRET');
    expect(b.data.strava?.athleteId).toBe(42);
  });

  it('restaure à l’identique après un aller-retour JSON', async () => {
    const profile = F.advanced();
    await saveProfile(profile);
    await savePlan(generatePlan({ profile, today: '2026-11-04' }));
    await saveActivities([act('a1', '2026-11-01')]);
    const before = await loadAppData();
    const text = JSON.stringify(exportBackup(before, '1.0.0'));
    await clearAll();
    await saveActivities([act('autre', '2026-10-01')]);
    const v = parseBackupText(text);
    expect(v.ok).toBe(true);
    const after = await restoreBackup(v.backup!, await loadAppData(), '1.0.0');
    expect(after.profile).toEqual(before.profile);
    expect(after.plan).toEqual(before.plan);
    expect(after.activities.map((a) => a.id)).toEqual(['a1']);
    // Un instantané des données remplacées a été créé.
    const snaps = await listSnapshots();
    expect(snaps.some((s) => s.reason === 'Avant restauration' && s.json.includes('autre'))).toBe(true);
  });

  it('refuse les fichiers invalides sans rien modifier', async () => {
    expect(parseBackupText('pas du json').ok).toBe(false);
    expect(validateBackup({ app: 'autre-app' }).ok).toBe(false);
    expect(validateBackup({ app: 'marathon-nantes-2027', schemaVersion: 99, data: {} }).errors[0]).toMatch(/plus récente/);
    const broken = { app: 'marathon-nantes-2027', schemaVersion: 1, data: { profile: null, plan: null, planArchive: [], activities: [{ id: 1 }], feedback: [], checkins: [], adaptations: [], settings: {} } };
    const r = validateBackup(broken);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/activité/);
  });

  it('conserve au plus 10 instantanés automatiques', async () => {
    const data = await loadAppData();
    for (let i = 0; i < 13; i++) {
      await snapshot(`modif ${i}`, data, '1.0.0');
      await new Promise((r) => setTimeout(r, 2));
    }
    const snaps = await listSnapshots();
    expect(snaps).toHaveLength(10);
    expect(snaps[0].reason).toBe('modif 12');
  });
});
