// Bibliothèque de séances. Chaque constructeur produit une séance complète et précise
// (échauffement, corps, récupérations, retour au calme, allures, durée, distance, objectif, consignes, raison).
// Les volumes d'intensité respectent les bornes usuelles (Daniels) :
//   seuil ≤ 10 % du kilométrage hebdomadaire, fractionné type VMA ≤ 8 %, allure marathon ≤ 25 %.

import type { Block, Level, PaceSet, PaceZoneKey, Phase, Session, SessionType } from '../domain/types';

export interface BuildCtx {
  paces: PaceSet;
  level: Level;
  phase: Phase;
  recovery: boolean;
  /** Temps maximal disponible ce jour-là (min). */
  maxMinutes: number;
  weekKm: number;
}

export type SessionDraft = Omit<Session, 'id' | 'date' | 'weekIndex' | 'status'>;

const mid = (p: PaceSet, z: PaceZoneKey) => (p.zones[z].min + p.zones[z].max) / 2;
/** Allure estimée en côte (effort soutenu, vitesse réduite par la pente). */
const hillPace = (p: PaceSet) => mid(p, 'fractionne') * 1.18;

export function blockMetrics(b: Block, p: PaceSet): { km: number; min: number } {
  if (b.kind === 'exercice') return { km: 0, min: (b.durationSec ?? 0) / 60 };
  const reps = b.reps ?? 1;
  const pace = b.zone ? mid(p, b.zone) : hillPace(p);
  let sec = 0;
  let m = 0;
  if (b.distanceM) {
    m = b.distanceM * reps;
    sec = (b.distanceM / 1000) * pace * reps;
  } else if (b.durationSec) {
    sec = b.durationSec * reps;
    m = (b.durationSec / pace) * 1000 * reps;
  }
  if (b.recovery && reps > 1) {
    const rs = b.recovery.durationSec * (reps - 1);
    sec += rs;
    // Récupération trottinée (ou marchée en course-marche : ~ 2,5 fois plus lente que la récupération).
    const recPace = b.recovery.label.includes('marche') ? mid(p, 'recuperation') * 2.2 : mid(p, 'recuperation');
    m += (rs / recPace) * 1000;
  }
  return { km: m / 1000, min: sec / 60 };
}

function finalize(d: Omit<SessionDraft, 'distanceKm' | 'durationMin'>, p: PaceSet): SessionDraft {
  let km = 0;
  let min = 0;
  for (const b of d.blocks) {
    const r = blockMetrics(b, p);
    km += r.km;
    min += r.min;
  }
  return { ...d, distanceKm: Math.round(km * 10) / 10, durationMin: Math.round(min) };
}

const ef = (min: number, label = 'Footing en endurance fondamentale'): Block => ({ kind: 'echauffement', label, durationSec: Math.round(min * 60), zone: 'endurance' });
const cool = (min: number): Block => ({ kind: 'retour', label: 'Retour au calme en footing très lent', durationSec: Math.round(min * 60), zone: 'recuperation' });

function fmtRep(sec: number): string {
  if (sec % 60 === 0) return `${sec / 60} min`;
  if (sec < 60) return `${sec} s`;
  return `${Math.floor(sec / 60)} min ${sec % 60}`;
}
function fmtDist(m: number): string {
  return m >= 1000 ? `${(m / 1000).toLocaleString('fr-FR')} km` : `${m} m`;
}

const PHASE_CONTEXT: Record<Phase, string> = {
  reprise: 'Phase de reprise : on habitue progressivement les muscles, tendons et articulations aux chocs de la course.',
  fondamental: 'Phase d’endurance fondamentale : on construit la base aérobie et la résistance des tissus avant d’ajouter de l’intensité.',
  aerobie: 'Phase de développement aérobie : on améliore la capacité à courir vite longtemps (seuil, VMA) tout en poursuivant la progression du volume.',
  specifique: 'Phase spécifique marathon : on habitue l’organisme à l’allure et à la durée de la course.',
  affutage: 'Phase d’affûtage : le volume baisse pour arriver frais le 25 avril, l’intensité est maintenue en petites doses pour garder les sensations.',
};

// ---------------------------------------------------------------------------
// Séances faciles
// ---------------------------------------------------------------------------

export function endurance(ctx: BuildCtx, km: number, opts: { strides?: boolean; shakeout?: boolean } = {}): SessionDraft {
  const p = ctx.paces;
  const minutes = (km * mid(p, 'endurance')) / 60;
  const blocks: Block[] = [{ kind: 'corps', label: 'Footing en endurance fondamentale', durationSec: Math.round(minutes * 60), zone: 'endurance' }];
  if (opts.strides) blocks.push({ kind: 'corps', label: 'Lignes droites : accélérations progressives jusqu’à une allure rapide mais relâchée, récupération en marchant/trottinant', reps: 6, durationSec: 20, zone: 'vitesse', recovery: { label: '1 min trot léger', durationSec: 60 }, rpe: 6 });
  return finalize({
    type: 'endurance',
    title: opts.shakeout ? 'Décrassage' : opts.strides ? 'Endurance + lignes droites' : 'Endurance fondamentale',
    intensity: 'facile',
    hard: false,
    blocks,
    objective: opts.shakeout ? 'Activer la circulation et garder les sensations sans fatigue.' : 'Développer l’endurance de base (capillarisation, mitochondries, économie de course) sans fatigue excessive.',
    instructions: [
      'Allure réellement facile : vous devez pouvoir tenir une conversation en phrases complètes.',
      'Si la fréquence cardiaque ou l’essoufflement montent (chaleur, dénivelé, fatigue), ralentissez : c’est l’effort qui compte, pas l’allure.',
      ...(opts.strides ? ['Lignes droites sur terrain plat, en restant relâché : ce n’est pas un sprint.'] : []),
    ],
    why: opts.shakeout
      ? 'La veille ou l’avant-veille d’une échéance, un court footing entretient les sensations sans entamer les réserves.'
      : `${PHASE_CONTEXT[ctx.phase]} L’endurance fondamentale représente l’essentiel du volume d’un marathonien (environ 80 % du temps de course) : c’est elle qui construit le « moteur » aérobie en permettant de récupérer entre les séances exigeantes.`,
    expectedRpe: [2, 4],
  }, p);
}

export function recuperation(ctx: BuildCtx, km: number): SessionDraft {
  const p = ctx.paces;
  const minutes = Math.max(20, (km * mid(p, 'recuperation')) / 60);
  return finalize({
    type: 'recuperation',
    title: 'Footing de récupération',
    intensity: 'facile',
    hard: false,
    blocks: [{ kind: 'corps', label: 'Footing très lent, terrain souple si possible', durationSec: Math.round(minutes * 60), zone: 'recuperation' }],
    objective: 'Favoriser la récupération après une séance exigeante tout en entretenant la régularité.',
    instructions: ['Encore plus lent qu’un footing d’endurance : vous devez finir avec l’impression d’avoir pu en faire beaucoup plus.', 'En cas de jambes très lourdes ou de douleur, remplacez par du repos.'],
    why: 'Placé après la sortie longue ou une séance difficile, ce footing court et très lent active la circulation sans ajouter de stress. Il peut être remplacé par du repos sans conséquence si la fatigue est importante.',
    expectedRpe: [1, 3],
  }, p);
}

export function longRun(ctx: BuildCtx, km: number, mpKm = 0): SessionDraft {
  const p = ctx.paces;
  const longPace = mid(p, 'endurance') + 5;
  const blocks: Block[] = [];
  if (mpKm > 0) {
    const coolKm = 1.5;
    const efKm = Math.max(3, km - mpKm - coolKm);
    blocks.push({ kind: 'echauffement', label: 'Endurance fondamentale', durationSec: Math.round(efKm * longPace), zone: 'endurance' });
    blocks.push({ kind: 'corps', label: `${fmtDist(mpKm * 1000)} à allure marathon, de façon continue`, distanceM: Math.round(mpKm * 1000), zone: 'marathon' });
    blocks.push({ kind: 'retour', label: 'Retour au calme très lent', durationSec: Math.round(coolKm * mid(p, 'recuperation')), zone: 'recuperation' });
  } else {
    blocks.push({ kind: 'corps', label: 'Sortie longue en endurance fondamentale, allure régulière', durationSec: Math.round(km * longPace), zone: 'endurance' });
  }
  const d = finalize({
    type: mpKm > 0 ? 'sortie_longue_am' : 'sortie_longue',
    title: mpKm > 0 ? 'Sortie longue avec allure marathon' : 'Sortie longue',
    intensity: mpKm > 0 ? 'modere' : 'facile',
    hard: true,
    blocks,
    objective: mpKm > 0
      ? 'Apprendre à tenir l’allure marathon en état de fatigue et répéter la stratégie de ravitaillement.'
      : 'Augmenter progressivement la durée d’effort : endurance musculaire, utilisation des graisses, résistance des tendons.',
    instructions: [
      'Partez plus lentement que l’allure cible pendant les 2-3 premiers kilomètres.',
      'Au-delà de 1 h 15, buvez régulièrement et testez ce que vous prendrez le jour J (gels, boisson) : rien de nouveau le 25 avril.',
      ...(mpKm > 0 ? ['Si l’allure marathon devient impossible à tenir sans forcer, terminez en endurance : c’est un signal utile, pas un échec.'] : ['Ne cherchez pas à accélérer en fin de sortie : la durée suffit à créer le stimulus.']),
    ],
    why: `${PHASE_CONTEXT[ctx.phase]} La sortie longue est la séance clé de la préparation marathon : elle augmente progressivement le temps passé à courir pour préparer le corps à plus de ${km >= 25 ? 'trois' : 'deux'} heures d’effort.${mpKm > 0 ? ' Les kilomètres à allure marathon en fin de sortie simulent la seconde moitié de course.' : ''}${ctx.recovery ? ' Cette semaine allégée, elle est raccourcie pour laisser l’organisme assimiler le travail.' : ''}`,
    expectedRpe: mpKm > 0 ? [5, 7] : [4, 5],
  }, p);
  return d;
}

// ---------------------------------------------------------------------------
// Séances de qualité
// ---------------------------------------------------------------------------

interface RepStep {
  reps: number;
  sec?: number;
  m?: number;
  rec: number;
}

const STEPS: Record<'seuil' | 'fractionne_long' | 'fractionne_court' | 'cotes' | 'fartlek' | 'allure_marathon', Record<Level, RepStep[]>> = {
  seuil: {
    debutant: [{ reps: 3, sec: 300, rec: 90 }, { reps: 4, sec: 300, rec: 90 }, { reps: 3, sec: 420, rec: 90 }, { reps: 3, sec: 480, rec: 120 }, { reps: 2, sec: 720, rec: 120 }],
    intermediaire: [{ reps: 3, sec: 360, rec: 90 }, { reps: 3, sec: 480, rec: 90 }, { reps: 2, sec: 720, rec: 120 }, { reps: 3, sec: 600, rec: 120 }, { reps: 2, sec: 900, rec: 120 }, { reps: 1, sec: 1500, rec: 0 }],
    confirme: [{ reps: 3, sec: 600, rec: 90 }, { reps: 2, sec: 900, rec: 120 }, { reps: 3, sec: 720, rec: 120 }, { reps: 1, sec: 1800, rec: 0 }, { reps: 3, sec: 900, rec: 120 }, { reps: 2, sec: 1200, rec: 150 }],
  },
  fractionne_long: {
    debutant: [{ reps: 4, m: 800, rec: 150 }, { reps: 5, m: 800, rec: 150 }, { reps: 4, m: 1000, rec: 150 }],
    intermediaire: [{ reps: 5, m: 800, rec: 120 }, { reps: 5, m: 1000, rec: 150 }, { reps: 6, m: 1000, rec: 150 }, { reps: 4, m: 1200, rec: 180 }, { reps: 5, m: 1200, rec: 180 }],
    confirme: [{ reps: 6, m: 1000, rec: 150 }, { reps: 5, m: 1200, rec: 180 }, { reps: 4, m: 1600, rec: 210 }, { reps: 6, m: 1200, rec: 180 }, { reps: 5, m: 1600, rec: 210 }],
  },
  fractionne_court: {
    debutant: [{ reps: 8, sec: 30, rec: 30 }, { reps: 10, sec: 30, rec: 30 }],
    intermediaire: [{ reps: 10, sec: 30, rec: 30 }, { reps: 12, sec: 30, rec: 30 }, { reps: 8, m: 400, rec: 90 }, { reps: 15, sec: 30, rec: 30 }, { reps: 10, m: 400, rec: 90 }],
    confirme: [{ reps: 12, sec: 30, rec: 30 }, { reps: 10, m: 400, rec: 75 }, { reps: 16, sec: 30, rec: 30 }, { reps: 12, m: 400, rec: 75 }, { reps: 8, m: 600, rec: 120 }],
  },
  cotes: {
    debutant: [{ reps: 5, sec: 30, rec: 90 }, { reps: 6, sec: 30, rec: 90 }, { reps: 6, sec: 45, rec: 90 }, { reps: 8, sec: 45, rec: 90 }],
    intermediaire: [{ reps: 6, sec: 45, rec: 90 }, { reps: 8, sec: 45, rec: 90 }, { reps: 8, sec: 60, rec: 120 }, { reps: 10, sec: 60, rec: 120 }],
    confirme: [{ reps: 8, sec: 45, rec: 90 }, { reps: 10, sec: 60, rec: 120 }, { reps: 10, sec: 75, rec: 120 }, { reps: 12, sec: 60, rec: 120 }],
  },
  fartlek: {
    debutant: [{ reps: 6, sec: 60, rec: 120 }, { reps: 8, sec: 60, rec: 90 }, { reps: 6, sec: 120, rec: 120 }, { reps: 5, sec: 180, rec: 120 }, { reps: 4, sec: 240, rec: 120 }],
    intermediaire: [{ reps: 8, sec: 60, rec: 60 }, { reps: 6, sec: 120, rec: 90 }, { reps: 5, sec: 180, rec: 90 }, { reps: 4, sec: 300, rec: 120 }],
    confirme: [{ reps: 10, sec: 60, rec: 60 }, { reps: 6, sec: 180, rec: 90 }, { reps: 5, sec: 300, rec: 90 }],
  },
  allure_marathon: {
    debutant: [{ reps: 3, m: 2000, rec: 120 }, { reps: 2, m: 3000, rec: 150 }, { reps: 3, m: 3000, rec: 150 }, { reps: 2, m: 4000, rec: 150 }, { reps: 1, m: 6000, rec: 0 }, { reps: 1, m: 8000, rec: 0 }],
    intermediaire: [{ reps: 3, m: 3000, rec: 120 }, { reps: 2, m: 5000, rec: 150 }, { reps: 3, m: 4000, rec: 120 }, { reps: 1, m: 8000, rec: 0 }, { reps: 2, m: 6000, rec: 150 }, { reps: 1, m: 10000, rec: 0 }, { reps: 1, m: 12000, rec: 0 }],
    confirme: [{ reps: 3, m: 4000, rec: 120 }, { reps: 2, m: 6000, rec: 150 }, { reps: 1, m: 10000, rec: 0 }, { reps: 3, m: 5000, rec: 120 }, { reps: 1, m: 12000, rec: 0 }, { reps: 2, m: 8000, rec: 150 }, { reps: 1, m: 14000, rec: 0 }],
  },
};

export function stepCount(type: keyof typeof STEPS, level: Level): number {
  return STEPS[type][level].length;
}

/** Plafond de volume (m) à l'intensité principale pour respecter les bornes de Daniels. */
function intensityCapM(type: SessionType, weekKm: number): number {
  switch (type) {
    case 'seuil':
      return Math.max(3500, weekKm * 1000 * 0.1);
    case 'fractionne_long':
    case 'fractionne_court':
      return Math.max(2500, Math.min(10_000, weekKm * 1000 * 0.08));
    case 'allure_marathon':
      return Math.max(4000, weekKm * 1000 * 0.25);
    default:
      return Infinity;
  }
}

interface QualitySpec {
  type: 'seuil' | 'fractionne_long' | 'fractionne_court' | 'cotes' | 'fartlek' | 'allure_marathon';
  zone?: PaceZoneKey;
  title: string;
  repLabel: (s: RepStep) => string;
  recLabel: (s: RepStep) => string;
  objective: string;
  instructions: string[];
  why: string;
  rpe: [number, number];
  warmupMin: number;
  intensity: 'modere' | 'difficile';
}

const SPECS: Record<QualitySpec['type'], QualitySpec> = {
  seuil: {
    type: 'seuil',
    zone: 'seuil',
    title: 'Travail au seuil',
    repLabel: (s) => (s.reps === 1 ? `${fmtRep(s.sec!)} continues à allure seuil` : `${s.reps} × ${fmtRep(s.sec!)} à allure seuil`),
    recLabel: (s) => `${fmtRep(s.rec)} de footing lent`,
    objective: 'Repousser le seuil lactique : pouvoir tenir plus longtemps une allure soutenue sans accumulation de fatigue.',
    instructions: ['Allure « confortablement difficile » : vous pouvez prononcer quelques mots, pas tenir une conversation.', 'Restez régulier : la dernière répétition doit être aussi rapide que la première, sans finir à bout de souffle.'],
    why: 'Le seuil correspond à l’intensité au-delà de laquelle le lactate s’accumule rapidement. Le travailler améliore directement la vitesse que vous pouvez maintenir sur marathon, qui se court légèrement en dessous de ce seuil.',
    rpe: [7, 8],
    warmupMin: 18,
    intensity: 'difficile',
  },
  fractionne_long: {
    type: 'fractionne_long',
    zone: 'fractionne',
    title: 'Fractionné long',
    repLabel: (s) => `${s.reps} × ${fmtDist(s.m!)} à allure fractionné`,
    recLabel: (s) => `${fmtRep(s.rec)} de footing lent entre les répétitions`,
    objective: 'Développer la consommation maximale d’oxygène (VO2max), qui élève le plafond de toutes les autres allures.',
    instructions: ['Effort soutenu et contrôlé (8/10), sans sprinter : vous devez pouvoir faire une répétition de plus à la fin.', 'Si l’allure chute de plus de 5 s/km, arrêtez les répétitions et terminez en footing.'],
    why: 'Les répétitions de 3 à 5 minutes proches de la VMA sollicitent fortement le système cardio-respiratoire. Même pour un marathon, une VO2max plus élevée rend l’allure marathon relativement plus facile.',
    rpe: [8, 9],
    warmupMin: 20,
    intensity: 'difficile',
  },
  fractionne_court: {
    type: 'fractionne_court',
    zone: 'fractionne',
    title: 'Fractionné court',
    repLabel: (s) => (s.sec ? `${s.reps} × ${fmtRep(s.sec)} rapide / ${fmtRep(s.rec)} trot (« ${s.sec}-${s.rec} »)` : `${s.reps} × ${fmtDist(s.m!)} à allure fractionné`),
    recLabel: (s) => `${fmtRep(s.rec)} de trot`,
    objective: 'Améliorer la VMA, la foulée et l’économie de course avec des efforts courts.',
    instructions: ['Les phases rapides doivent rester relâchées : posture haute, pas de crispation.', 'Les récupérations se font en trottinant, sans s’arrêter.'],
    why: 'Les efforts courts permettent d’accumuler du temps à haute intensité avec une fatigue limitée. Ils améliorent la puissance aérobie et l’efficacité de la foulée.',
    rpe: [8, 9],
    warmupMin: 20,
    intensity: 'difficile',
  },
  cotes: {
    type: 'cotes',
    title: 'Séance de côtes',
    repLabel: (s) => `${s.reps} × ${fmtRep(s.sec!)} en montée (pente 4 à 8 %), effort 8/10`,
    recLabel: () => 'redescente en trottinant',
    objective: 'Renforcer les muscles de la course (mollets, quadriceps, fessiers) et la puissance de foulée avec un faible impact.',
    instructions: ['Choisissez une côte régulière de 4 à 8 %.', 'Montez en poussant bien sur l’avant du pied, buste légèrement penché, bras actifs.', 'Ne vous fiez pas à l’allure : seul l’effort compte.'],
    why: 'Les côtes sont une forme de renforcement spécifique : elles développent la force et la puissance avec moins de chocs qu’une séance rapide sur le plat. Idéal en début de préparation avant le travail de vitesse.',
    rpe: [7, 8],
    warmupMin: 18,
    intensity: 'difficile',
  },
  fartlek: {
    type: 'fartlek',
    zone: 'seuil',
    title: 'Fartlek',
    repLabel: (s) => `${s.reps} × ${fmtRep(s.sec!)} à allure soutenue`,
    recLabel: (s) => `${fmtRep(s.rec)} de footing facile`,
    objective: 'Introduire en douceur des changements de rythme et habituer l’organisme à l’effort soutenu.',
    instructions: ['« Allure soutenue » : vous respirez fort mais restez en contrôle (6-7/10).', 'Le fartlek se court aux sensations : en cas de vent ou de relief, adaptez l’allure.'],
    why: 'Le fartlek (« jeu de vitesse ») est la façon la plus progressive d’introduire de l’intensité. Il prépare les tendons et le système cardio-vasculaire aux séances plus structurées.',
    rpe: [6, 7],
    warmupMin: 15,
    intensity: 'modere',
  },
  allure_marathon: {
    type: 'allure_marathon',
    zone: 'marathon',
    title: 'Allure spécifique marathon',
    repLabel: (s) => (s.reps === 1 ? `${fmtDist(s.m!)} continus à allure marathon` : `${s.reps} × ${fmtDist(s.m!)} à allure marathon`),
    recLabel: (s) => `${fmtRep(s.rec)} de footing lent`,
    objective: 'Mémoriser l’allure du jour J et améliorer l’économie de course à cette vitesse.',
    instructions: ['L’allure marathon doit sembler « facile mais engagée » sur ces distances : si elle paraît dure, c’est qu’elle est trop ambitieuse.', 'Profitez-en pour tester la prise de boisson en courant.'],
    why: 'Courir régulièrement à l’allure cible apprend au corps à l’économiser (coût énergétique, coordination) et vous donne des repères fiables pour ne pas partir trop vite le 25 avril.',
    rpe: [6, 7],
    warmupMin: 15,
    intensity: 'modere',
  },
};

export function quality(ctx: BuildCtx, type: QualitySpec['type'], step: number): SessionDraft {
  const p = ctx.paces;
  const spec = SPECS[type];
  const steps = STEPS[type][ctx.level];
  const idx = Math.max(0, Math.min(steps.length - 1, step));
  const s: RepStep = { ...steps[idx] };

  // Plafond d'intensité (Daniels) : on retire des répétitions si nécessaire.
  const unitM = s.m ?? (s.sec && spec.zone ? (s.sec / mid(p, spec.zone)) * 1000 : 0);
  const cap = intensityCapM(type, ctx.weekKm);
  while (s.reps > 2 && unitM * s.reps > cap) s.reps--;
  if (s.reps === 1 && s.m && s.m > cap) s.m = Math.max(4000, Math.round(cap / 1000) * 1000);
  // Semaine allégée : environ un tiers de volume d'intensité en moins.
  if (ctx.recovery) {
    if (s.reps > 2) s.reps = Math.max(2, Math.round(s.reps * 0.67));
    else if (s.m) s.m = Math.max(2000, Math.round((s.m * 0.67) / 1000) * 1000);
    else if (s.sec) s.sec = Math.max(240, Math.round((s.sec * 0.67) / 60) * 60);
  }

  let warm = spec.warmupMin;
  const build = (): SessionDraft => {
    const main: Block = {
      kind: 'corps',
      label: spec.repLabel(s),
      reps: s.reps,
      durationSec: s.sec,
      distanceM: s.m,
      zone: spec.zone,
      rpe: type === 'cotes' ? 8 : undefined,
      recovery: s.reps > 1 ? { label: spec.recLabel(s), durationSec: type === 'cotes' ? Math.round((s.sec ?? 45) * 1.6) : s.rec } : undefined,
    };
    const blocks: Block[] = [ef(warm, `Échauffement : ${Math.round(warm)} min en endurance fondamentale${type === 'fartlek' ? '' : ', puis 3 accélérations progressives'}`), main, cool(10)];
    return finalize({
      type,
      title: spec.title,
      intensity: spec.intensity,
      hard: true,
      blocks,
      objective: spec.objective,
      instructions: [...spec.instructions, 'En cas de douleur inhabituelle, arrêtez la séance et rentrez en marchant ou en trottinant très lentement.'],
      why: `${PHASE_CONTEXT[ctx.phase]} ${spec.why}${ctx.recovery ? ' Semaine allégée : version raccourcie.' : ''}`,
      expectedRpe: spec.rpe,
      step: idx,
    }, p);
  };
  let d = build();
  // Respect du temps disponible : échauffement raccourci (12 min mini), puis moins de répétitions.
  while (d.durationMin > ctx.maxMinutes && warm > 12) {
    warm -= 2;
    d = build();
  }
  while (d.durationMin > ctx.maxMinutes && s.reps > 2) {
    s.reps--;
    d = build();
  }
  // Blocs continus ou peu de répétitions : on raccourcit la répétition elle-même.
  while (d.durationMin > ctx.maxMinutes && ((s.m ?? 0) > 2000 || (s.sec ?? 0) > 300)) {
    if (s.m) s.m = Math.round((s.m * 0.9) / 500) * 500;
    else if (s.sec) s.sec = Math.round((s.sec * 0.9) / 60) * 60;
    d = build();
  }
  return d;
}

// ---------------------------------------------------------------------------
// Course-marche, tests, renforcement, course
// ---------------------------------------------------------------------------

const RUN_WALK: RepStep[] = [
  { reps: 8, sec: 120, rec: 60 },
  { reps: 6, sec: 180, rec: 60 },
  { reps: 5, sec: 240, rec: 60 },
  { reps: 4, sec: 360, rec: 60 },
  { reps: 3, sec: 480, rec: 60 },
  { reps: 2, sec: 720, rec: 60 },
  { reps: 1, sec: 1800, rec: 0 },
];

export function courseMarche(ctx: BuildCtx, step: number): SessionDraft {
  const s = RUN_WALK[Math.max(0, Math.min(RUN_WALK.length - 1, step))];
  return finalize({
    type: 'course_marche',
    title: s.reps === 1 ? '30 minutes de course continue' : 'Course-marche',
    intensity: 'facile',
    hard: false,
    blocks: [
      { kind: 'echauffement', label: '5 min de marche active', durationSec: 300, zone: 'recuperation' },
      { kind: 'corps', label: s.reps === 1 ? '30 min de course continue très facile' : `${s.reps} × (${fmtRep(s.sec!)} de course très facile + 1 min de marche)`, reps: s.reps, durationSec: s.sec, zone: 'endurance', recovery: s.reps > 1 ? { label: '1 min de marche', durationSec: 60 } : undefined },
      { kind: 'retour', label: '5 min de marche', durationSec: 300, zone: 'recuperation' },
    ],
    objective: 'Habituer progressivement l’organisme à courir de façon continue, sans blessure.',
    instructions: ['Courez assez lentement pour pouvoir parler.', 'Si une étape semble difficile, répétez la même séance la fois suivante plutôt que de passer à la suivante.'],
    why: `${PHASE_CONTEXT.reprise} Alterner course et marche permet d’accumuler du temps de course tout en laissant aux tendons et aux os le temps de s’adapter, ce qui est plus lent que l’adaptation cardio-respiratoire.`,
    expectedRpe: [3, 5],
    step,
  }, ctx.paces);
}

export type TestKind = '30min' | '5k' | '10k';

export function fieldTest(ctx: BuildCtx, kind: TestKind): SessionDraft {
  let warm = kind === '30min' ? 10 : 20;
  let d = buildTest(ctx, kind, warm, kind === '30min' ? 5 : 10);
  while (d.durationMin > ctx.maxMinutes && warm > 12) d = buildTest(ctx, kind, (warm -= 2), 8);
  return d;
}

function buildTest(ctx: BuildCtx, kind: TestKind, warmMin: number, coolMin: number): SessionDraft {
  const p = ctx.paces;
  const main: Block =
    kind === '30min'
      ? { kind: 'corps', label: 'Test : courir la plus grande distance possible en 30 min, à effort régulier', durationSec: 1800, zone: 'seuil', rpe: 9 }
      : { kind: 'corps', label: `Test chronométré sur ${kind === '5k' ? '5 km' : '10 km'} (ou course officielle sur cette distance)`, distanceM: kind === '5k' ? 5000 : 10000, zone: kind === '5k' ? 'fractionne' : 'seuil', rpe: 9 };
  return finalize({
    type: 'test',
    title: kind === '30min' ? 'Test de terrain 30 minutes' : kind === '5k' ? 'Test 5 km' : 'Test 10 km',
    intensity: 'difficile',
    hard: true,
    blocks: [ef(warmMin, `Échauffement : ${warmMin} min en endurance fondamentale, puis 3 accélérations progressives`), main, cool(coolMin)],
    objective: 'Mesurer votre niveau actuel pour calculer des allures d’entraînement fiables.',
    instructions: [
      'Sur terrain plat (piste ou boucle mesurée), sans vent fort, reposé (pas de séance difficile dans les 48 h précédentes).',
      'Partez prudemment et accélérez légèrement si vous le pouvez : un départ trop rapide fausse le test.',
      'Après la séance, saisissez la distance et le temps exacts : l’application recalculera vos allures (vous validerez le changement).',
      'Si vous êtes malade, fatigué ou ressentez une douleur, reportez le test.',
    ],
    why: 'Sans performance récente, les allures sont des estimations provisoires. Un test chronométré donne une référence objective (modèle VDOT de Daniels) et évite de s’entraîner trop vite ou trop lentement.',
    expectedRpe: [8, 9],
  }, p);
}

const STRENGTH = [
  ['Gainage ventral (planche)', '3 × 30 s', '3 × 45 s', '2 × 45 s'],
  ['Gainage latéral', '2 × 20 s par côté', '3 × 30 s par côté', '2 × 30 s par côté'],
  ['Squats au poids du corps', '3 × 12', '3 × 15 (descente lente sur 3 s)', '2 × 12'],
  ['Fentes avant alternées', '2 × 8 par jambe', '3 × 10 par jambe', '2 × 8 par jambe'],
  ['Pont fessier', '3 × 12', '3 × 10 sur une jambe', '2 × 10 sur une jambe'],
  ['Mollets : montées sur pointes (jambe tendue puis genou fléchi)', '2 × 15', '3 × 15 sur une jambe, descente lente', '2 × 12 sur une jambe'],
  ['Équilibre sur une jambe (yeux ouverts puis fermés)', '2 × 30 s par jambe', '3 × 30 s par jambe', '2 × 30 s par jambe'],
] as const;

export function strength(ctx: BuildCtx): SessionDraft {
  const col = ctx.phase === 'reprise' || ctx.phase === 'fondamental' ? 1 : ctx.phase === 'aerobie' ? 2 : 3;
  const minutes = col === 3 ? 20 : col === 1 ? 25 : 30;
  return finalize({
    type: 'renforcement',
    title: 'Renforcement musculaire',
    intensity: 'modere',
    hard: false,
    blocks: [
      { kind: 'exercice', label: 'Échauffement : 5 min de mobilité articulaire (chevilles, hanches) et de montées de genoux', durationSec: 300 },
      ...STRENGTH.map(([name, ...cols]): Block => ({ kind: 'exercice', label: `${name} : ${cols[col - 1]}`, durationSec: Math.round(((minutes - 5) * 60) / STRENGTH.length) })),
    ],
    objective: 'Renforcer les muscles et tendons sollicités par la course pour mieux encaisser le volume et limiter le risque de blessure.',
    instructions: ['Qualité d’exécution avant tout : dos neutre, genoux dans l’axe des pieds.', '1 min de récupération entre les séries.', 'À placer de préférence après un footing facile ou un jour sans course, jamais la veille d’une séance difficile ou de la sortie longue.'],
    why: 'Le renforcement musculaire améliore l’économie de course et la tolérance des tissus aux charges répétées. Deux séances courtes par semaine suffisent ; elles sont allégées pendant l’affûtage.',
    expectedRpe: [4, 6],
  }, ctx.paces);
}

export function race(ctx: BuildCtx): SessionDraft {
  const p = ctx.paces;
  return finalize({
    type: 'course',
    title: 'Marathon de Nantes',
    intensity: 'difficile',
    hard: true,
    blocks: [
      { kind: 'echauffement', label: 'Avant le départ (9 h 15) : 5 à 10 min de marche et quelques montées de genoux, sans fatigue', durationSec: 0, zone: 'recuperation' },
      { kind: 'corps', label: '42,195 km : départ prudent puis allure marathon régulière', distanceM: 42195, zone: 'marathon' },
    ],
    objective: 'Terminer le marathon dans les meilleures conditions, en courant à une allure que vous pouvez maintenir jusqu’au bout.',
    instructions: [
      'Petit-déjeuner testé à l’entraînement, 3 h avant le départ (vers 6 h 15).',
      'Les 5 premiers km 5 à 10 s/km plus lents que l’allure cible : l’excitation du départ fait toujours partir trop vite.',
      'Buvez un peu à chaque ravitaillement et prenez vos glucides comme à l’entraînement (souvent toutes les 30 à 40 min).',
      'Jusqu’au 30e km, l’effort doit rester contrôlé. La course commence vraiment ensuite.',
      'En cas de malaise, de douleur thoracique ou de douleur qui modifie votre foulée : arrêtez-vous et prévenez les secours.',
    ],
    why: 'L’aboutissement de la préparation : l’entraînement a construit l’endurance, l’allure et la stratégie. Le jour J, la clé est la régularité.',
    expectedRpe: [8, 10],
  }, p);
}

export function rest(reason: string): SessionDraft {
  return {
    type: 'repos',
    title: 'Repos',
    intensity: 'repos',
    hard: false,
    blocks: [],
    distanceKm: 0,
    durationMin: 0,
    objective: 'Récupérer.',
    instructions: ['Pas de course. Marche, mobilité douce ou étirements légers possibles.'],
    why: reason,
    expectedRpe: [0, 1],
  };
}

export const SESSION_TYPE_LABEL: Record<SessionType, string> = {
  endurance: 'Endurance fondamentale',
  sortie_longue: 'Sortie longue',
  sortie_longue_am: 'Sortie longue + allure marathon',
  fractionne_court: 'Fractionné court',
  fractionne_long: 'Fractionné long',
  seuil: 'Seuil',
  allure_marathon: 'Allure marathon',
  recuperation: 'Récupération',
  cotes: 'Côtes',
  fartlek: 'Fartlek',
  course_marche: 'Course-marche',
  test: 'Test de terrain',
  renforcement: 'Renforcement',
  repos: 'Repos',
  course: 'Marathon',
};

export const ZONE_LABEL: Record<PaceZoneKey, string> = {
  recuperation: 'Récupération',
  endurance: 'Endurance fondamentale',
  marathon: 'Allure marathon',
  seuil: 'Seuil',
  fractionne: 'Fractionné (≈ VMA)',
  vitesse: 'Vitesse',
};

/** Recalcule distance et durée d'une séance (après adaptation ou mise à jour des allures). */
export function recomputeMetrics(s: Session, p: PaceSet): Session {
  if (s.type === 'repos') return { ...s, distanceKm: 0, durationMin: 0 };
  let km = 0;
  let min = 0;
  for (const b of s.blocks) {
    const r = blockMetrics(b, p);
    km += r.km;
    min += r.min;
  }
  return { ...s, distanceKm: Math.round(km * 10) / 10, durationMin: Math.round(min) };
}
