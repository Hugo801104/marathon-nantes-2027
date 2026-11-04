// Modèle de données de l'application. Tout est stocké localement (IndexedDB) et exporté en JSON.
// Toute évolution incompatible doit incrémenter BACKUP_SCHEMA_VERSION (src/storage/backup.ts) et prévoir une migration.

/** Date locale au format AAAA-MM-JJ. */
export type ISODate = string;
/** Jour de la semaine : 0 = lundi … 6 = dimanche. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const RACE = {
  name: 'Abalone Marathon de Nantes 2027',
  date: '2027-04-25' as ISODate,
  startTime: '09:15',
  distanceM: 42195,
} as const;

// ---------------------------------------------------------------------------
// Profil
// ---------------------------------------------------------------------------

export type Experience = 'moins6mois' | '6a12mois' | '1a3ans' | 'plus3ans';
export type GoalType = 'finir' | 'sans_chrono' | 'temps' | 'optimiser';
export type Level = 'debutant' | 'intermediaire' | 'confirme';

export interface Performance {
  id: string;
  date: ISODate;
  distanceM: number;
  timeSec: number;
  /** course officielle, test de terrain chronométré, ou effort issu d'une activité marquée « course » sur Strava. */
  kind: 'course' | 'test';
  source: 'manuel' | 'strava' | 'import' | 'seance';
  label?: string;
}

export interface Profile {
  firstName?: string;
  age: number;
  heightCm?: number;
  weightKg?: number;
  experience: Experience;
  /** Distances déjà courues en compétition. */
  racesDone: { d5k: boolean; d10k: boolean; half: boolean; marathon: boolean };
  injuries: {
    /** Blessure liée à la course dans les 6 derniers mois. */
    recent: boolean;
    /** Blessures qui reviennent (tendinite, périostite…). */
    recurring: boolean;
    notes: string;
  };
  /** Contre-indication médicale connue à la pratique intensive. */
  medicalContraindication: boolean;
  /** L'utilisateur confirme avoir un avis médical favorable (obligatoire si contre-indication). */
  medicalClearance: boolean;

  current: {
    runsPerWeek: number;
    weeklyKm: number;
    longestRecentKm: number;
    /** Capable de courir 30 min sans s'arrêter. */
    canRun30min: boolean;
    /** Allure habituelle en endurance facile (s/km). */
    easyPaceSecPerKm: number;
    restingHr?: number;
    maxHr?: number;
    lastRaceDate?: ISODate;
  };
  performances: Performance[];

  availability: {
    sessionsPerWeek: number;
    days: Weekday[];
    maxMinutesWeekday: number;
    maxMinutesWeekend: number;
    longRunDay: Weekday | null;
    strength: boolean;
    otherSports: string;
  };

  goal: { type: GoalType; targetTimeSec?: number };
  validatedAt?: string;
}

// ---------------------------------------------------------------------------
// Allures
// ---------------------------------------------------------------------------

export type PaceZoneKey = 'recuperation' | 'endurance' | 'marathon' | 'seuil' | 'fractionne' | 'vitesse';

export interface PaceRange {
  /** s/km, borne rapide. */
  min: number;
  /** s/km, borne lente. */
  max: number;
}

export interface HrRange {
  min: number;
  max: number;
}

export type PaceConfidence = 'bonne' | 'moyenne' | 'faible' | 'provisoire';

export interface PaceSet {
  vdot: number | null;
  /** VDOT utilisé pour estimer les durées quand aucune performance n'est disponible (jamais affiché comme une mesure). */
  workingVdot: number;
  source: string;
  confidence: PaceConfidence;
  zones: Record<PaceZoneKey, PaceRange>;
  hr?: Partial<Record<PaceZoneKey, HrRange>>;
  /** Allure marathon ciblée pour les séances spécifiques (s/km). */
  marathonPace: number;
  computedAt: string;
}

// ---------------------------------------------------------------------------
// Programme
// ---------------------------------------------------------------------------

export type Phase = 'reprise' | 'fondamental' | 'aerobie' | 'specifique' | 'affutage';

export type SessionType =
  | 'endurance'
  | 'sortie_longue'
  | 'sortie_longue_am'
  | 'fractionne_court'
  | 'fractionne_long'
  | 'seuil'
  | 'allure_marathon'
  | 'recuperation'
  | 'cotes'
  | 'fartlek'
  | 'course_marche'
  | 'test'
  | 'renforcement'
  | 'repos'
  | 'course';

export type Intensity = 'repos' | 'facile' | 'modere' | 'difficile';

export interface Block {
  kind: 'echauffement' | 'corps' | 'retour' | 'exercice';
  label: string;
  /** Répétitions du corps de séance. */
  reps?: number;
  /** Durée d'une répétition (ou du bloc), en secondes. */
  durationSec?: number;
  /** Distance d'une répétition (ou du bloc), en mètres. */
  distanceM?: number;
  zone?: PaceZoneKey;
  /** Récupération entre répétitions (texte + durée en secondes trottinées). */
  recovery?: { label: string; durationSec: number };
  /** Effort perçu visé (0-10) quand l'allure n'est pas pertinente (côtes, sensations). */
  rpe?: number;
}

export interface Session {
  id: string;
  date: ISODate;
  weekIndex: number;
  type: SessionType;
  title: string;
  intensity: Intensity;
  /** Compte comme séance exigeante pour la règle de récupération (qualité, sortie longue). */
  hard: boolean;
  blocks: Block[];
  distanceKm: number;
  durationMin: number;
  objective: string;
  instructions: string[];
  why: string;
  expectedRpe: [number, number];
  /** Niveau de progression de la séance dans sa famille (utilisé pour reculer d'un cran). */
  step?: number;
  /** 'prevue' ou 'adaptee' ; réalisée/manquée sont déduits des activités (voir engine/matching). */
  status: 'prevue' | 'adaptee';
  /** L'utilisateur a indiqué ne pas avoir fait la séance. */
  skipped?: boolean;
  /** Liaison manuelle à une activité. */
  linkedActivityId?: string;
  /** Version d'origine quand la séance a été adaptée par le coach. */
  original?: Omit<Session, 'original'>;
  adaptationIds?: string[];
  movedFrom?: ISODate;
  optional?: boolean;
}

export interface PlanWeek {
  index: number;
  startDate: ISODate;
  phase: Phase;
  recovery: boolean;
  targetKm: number;
  longRunKm: number;
  focus: string;
  explanation: string;
}

export interface PhaseInfo {
  phase: Phase;
  startWeek: number;
  endWeek: number;
}

export interface Plan {
  id: string;
  createdAt: string;
  generatorVersion: number;
  raceDate: ISODate;
  startDate: ISODate;
  level: Level;
  levelReasons: string[];
  peakKm: number;
  peakLongRunKm: number;
  phases: PhaseInfo[];
  weeks: PlanWeek[];
  sessions: Session[];
  paces: PaceSet;
  warnings: string[];
  /** Jours de course retenus et rôles (pour l'explication). */
  layout: { runDays: Weekday[]; longDay: Weekday; qualityDays: Weekday[] };
  /** Recalcul : index de semaine à partir duquel le programme a été régénéré. */
  regeneratedFromWeek?: number;
}

// ---------------------------------------------------------------------------
// Activités, ressentis, adaptations
// ---------------------------------------------------------------------------

export type ActivitySource = 'strava_api' | 'strava_export' | 'gpx' | 'tcx' | 'fit' | 'csv' | 'json' | 'manuel';

export interface Lap {
  distanceM: number;
  timeSec: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
}

export interface Split {
  index: number;
  distanceM: number;
  timeSec: number;
  avgHr?: number;
  elevDiffM?: number;
}

/** Séries simplifiées (échantillonnées) : temps (s), distance (m), FC, altitude. */
export interface Streams {
  t: number[];
  d: number[];
  hr?: number[];
  alt?: number[];
}

export interface Activity {
  id: string;
  stravaId?: number;
  source: ActivitySource;
  sport: 'run' | 'trail' | 'virtual_run';
  /** Type déduit de la vitesse quand le fichier ne précise rien. */
  sportInferred?: boolean;
  name: string;
  /** Date-heure ISO (UTC). */
  startDate: string;
  /** Date locale de l'activité. */
  localDate: ISODate;
  distanceM: number;
  movingTimeSec: number;
  elapsedTimeSec: number;
  avgHr?: number;
  maxHr?: number;
  elevationGainM?: number;
  /** Pas par minute (deux pieds). */
  avgCadenceSpm?: number;
  isRace?: boolean;
  laps?: Lap[];
  splitsKm?: Split[];
  streams?: Streams;
  /** Les données détaillées Strava (tours, séries) ont été récupérées. */
  detailed?: boolean;
  importedAt: string;
  updatedAt: string;
}

export interface Feedback {
  id: string;
  createdAt: string;
  date: ISODate;
  sessionId?: string;
  activityId?: string;
  /** Difficulté ressentie 1-10 (échelle CR-10). */
  rpe: number;
  /** Fatigue générale 1 (très frais) à 5 (épuisé). */
  fatigue: number;
  /** Douleur 0 (aucune) à 10. */
  pain: number;
  painLocation?: string;
  /** Douleur déjà présente lors des séances précédentes. */
  painPersistent: boolean;
  /** Qualité de récupération depuis la séance précédente : 1 (mauvaise) à 5 (excellente). */
  recovery: number;
  compliance: 'oui' | 'partiel' | 'non';
  comment: string;
  /** Durée retenue pour la charge (min). */
  durationMin: number;
}

export interface CheckIn {
  date: ISODate;
  fatigue: number; // 1-5
  sleep: number; // 1-5 (5 = excellent)
  soreness: number; // 1-5
  stress: number; // 1-5
  note?: string;
}

export interface SessionChange {
  sessionId: string;
  before: Session | null;
  after: Session | null;
}

export interface Adaptation {
  id: string;
  createdAt: string;
  /** Identifiant unique du déclencheur : empêche de produire deux fois la même adaptation. */
  triggerKey: string;
  rule: 'douleur' | 'fatigue' | 'charge' | 'seances_manquees' | 'interruption' | 'allures' | 'seance_difficile' | 'recalcul' | 'deplacement' | 'manuel';
  severity: 'info' | 'attention' | 'alerte';
  title: string;
  reason: string;
  advice?: string;
  changes: SessionChange[];
  status: 'appliquee' | 'proposee' | 'annulee' | 'refusee';
  /** Pour une mise à jour des allures. */
  paces?: PaceSet;
  /** Allures en vigueur avant application (pour pouvoir annuler). */
  previousPaces?: PaceSet;
}

export interface StravaConnection {
  athleteId: number;
  athleteName: string;
  accessToken: string;
  refreshToken: string;
  /** Epoch (s). */
  expiresAt: number;
  scope: string;
  connectedAt: string;
  lastSyncAt?: string;
}

export interface Settings {
  autoAdapt: boolean;
  stravaAuthUrl: string;
  lastExportAt?: string;
  theme: 'auto' | 'clair' | 'sombre';
}

export const DEFAULT_SETTINGS: Settings = {
  autoAdapt: true,
  stravaAuthUrl: '',
  theme: 'auto',
};
