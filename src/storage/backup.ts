// Sauvegarde complète au format JSON versionné, validation et restauration.
//
// Format :
//   { app: 'marathon-nantes-2027', format: 'sauvegarde', schemaVersion: 1, exportedAt, appVersion, data: {...} }
// Les jetons Strava NE SONT PAS exportés (sécurité) : après restauration, il suffit de reconnecter Strava.
// Toute évolution incompatible du modèle doit incrémenter BACKUP_SCHEMA_VERSION et ajouter une migration dans MIGRATIONS.

import type { Activity, Adaptation, CheckIn, Feedback, Plan, Profile, Settings } from '../domain/types';
import { DEFAULT_SETTINGS } from '../domain/types';

export const BACKUP_APP_ID = 'marathon-nantes-2027';
export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupData {
  profile: Profile | null;
  settings: Settings;
  plan: Plan | null;
  planArchive: Plan[];
  activities: Activity[];
  feedback: Feedback[];
  checkins: CheckIn[];
  adaptations: Adaptation[];
  /** Informations non sensibles sur la connexion Strava (aucun jeton). */
  strava: { athleteId: number; athleteName: string; lastSyncAt?: string } | null;
}

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  format: 'sauvegarde';
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  data: BackupData;
}

export function buildBackup(data: BackupData, appVersion: string): BackupFile {
  return { app: BACKUP_APP_ID, format: 'sauvegarde', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(), appVersion, data };
}

export function backupFileName(d = new Date()): string {
  return `marathon-sauvegarde-${d.toISOString().slice(0, 10)}.json`;
}

/** Migrations successives : MIGRATIONS[n] transforme une sauvegarde de version n en version n+1. */
const MIGRATIONS: Record<number, (b: any) => any> = {};

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  backup?: BackupFile;
  summary?: { activities: number; feedback: number; weeks: number; exportedAt: string; hasProfile: boolean; hasPlan: boolean };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isStr = (x: unknown) => typeof x === 'string';
const isNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const isDate = (x: unknown) => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x as string);

/** Validation stricte de la structure : un fichier invalide n'est jamais restauré, même partiellement. */
export function validateBackup(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['Le fichier ne contient pas un objet JSON.'], warnings };
  if (raw.app !== BACKUP_APP_ID) return { ok: false, errors: ['Ce fichier n’est pas une sauvegarde de cette application.'], warnings };
  if (!isNum(raw.schemaVersion)) return { ok: false, errors: ['Version du format absente.'], warnings };
  let b: any = raw;
  if ((b.schemaVersion as number) > BACKUP_SCHEMA_VERSION) return { ok: false, errors: [`Sauvegarde créée par une version plus récente de l’application (format ${b.schemaVersion}). Mettez l’application à jour.`], warnings };
  while (b.schemaVersion < BACKUP_SCHEMA_VERSION) {
    const m = MIGRATIONS[b.schemaVersion];
    if (!m) return { ok: false, errors: [`Aucune migration depuis le format ${b.schemaVersion}.`], warnings };
    b = m(b);
    warnings.push(`Sauvegarde convertie depuis le format ${b.schemaVersion - 1}.`);
  }
  const d = b.data;
  if (!isObj(d)) return { ok: false, errors: ['Section « data » manquante.'], warnings };
  for (const k of ['activities', 'feedback', 'checkins', 'adaptations', 'planArchive'] as const) if (!Array.isArray(d[k])) errors.push(`« ${k} » doit être une liste.`);
  if (d.profile !== null && !isObj(d.profile)) errors.push('Profil invalide.');
  if (isObj(d.profile)) {
    const p = d.profile as any;
    if (!isNum(p.age) || !isObj(p.current) || !isObj(p.availability) || !isObj(p.goal) || !Array.isArray(p.performances)) errors.push('Profil incomplet (âge, niveau, disponibilités ou objectif manquant).');
  }
  if (d.plan !== null && d.plan !== undefined) {
    const p = d.plan as any;
    if (!isObj(p) || !Array.isArray(p.sessions) || !Array.isArray(p.weeks) || !isObj(p.paces)) errors.push('Programme invalide.');
    else {
      const bad = p.sessions.filter((s: any) => !isStr(s.id) || !isDate(s.date) || !isStr(s.type) || !Array.isArray(s.blocks));
      if (bad.length) errors.push(`${bad.length} séance(s) du programme sont invalides.`);
    }
  }
  if (Array.isArray(d.activities)) {
    const bad = (d.activities as any[]).filter((a) => !isStr(a.id) || !isDate(a.localDate) || !isNum(a.distanceM) || !isNum(a.movingTimeSec));
    if (bad.length) errors.push(`${bad.length} activité(s) invalide(s).`);
    const ids = new Set((d.activities as any[]).map((a) => a.id));
    if (ids.size !== (d.activities as any[]).length) errors.push('Identifiants d’activité en double.');
  }
  if (Array.isArray(d.feedback)) {
    const bad = (d.feedback as any[]).filter((f) => !isStr(f.id) || !isDate(f.date) || !isNum(f.rpe));
    if (bad.length) errors.push(`${bad.length} ressenti(s) invalide(s).`);
  }
  if (Array.isArray(d.checkins) && (d.checkins as any[]).some((c) => !isDate(c.date))) errors.push('Bilans quotidiens invalides.');
  if (!isObj(d.settings)) warnings.push('Paramètres absents : valeurs par défaut utilisées.');
  if (errors.length) return { ok: false, errors, warnings };
  const backup: BackupFile = { ...b, data: { ...d, settings: { ...DEFAULT_SETTINGS, ...(isObj(d.settings) ? d.settings : {}) }, plan: d.plan ?? null, profile: d.profile ?? null, strava: d.strava ?? null } };
  return {
    ok: true,
    errors,
    warnings,
    backup,
    summary: { activities: backup.data.activities.length, feedback: backup.data.feedback.length, weeks: backup.data.plan?.weeks.length ?? 0, exportedAt: String(b.exportedAt ?? ''), hasProfile: !!backup.data.profile, hasPlan: !!backup.data.plan },
  };
}

export function parseBackupText(text: string): ValidationResult {
  try {
    return validateBackup(JSON.parse(text));
  } catch {
    return { ok: false, errors: ['Fichier JSON illisible.'], warnings: [] };
  }
}
