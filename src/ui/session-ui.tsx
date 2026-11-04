import type { Activity, Block, PaceSet, Session, SessionType } from '../domain/types';
import { formatDateShort, WEEKDAY_SHORT, weekdayOf } from '../engine/calendar';
import type { SessionStatus } from '../engine/matching';
import { STATUS_LABEL } from '../engine/matching';
import { SESSION_TYPE_LABEL, ZONE_LABEL } from '../engine/workouts';
import type { Tone } from './components';
import { Badge, cx } from './components';
import { duration, km, pace, paceRange } from './format';

export const TYPE_COLOR: Record<SessionType, string> = {
  endurance: 'bg-sky-500',
  recuperation: 'bg-sky-300',
  sortie_longue: 'bg-indigo-500',
  sortie_longue_am: 'bg-violet-500',
  allure_marathon: 'bg-violet-500',
  seuil: 'bg-amber-500',
  fractionne_long: 'bg-rose-500',
  fractionne_court: 'bg-rose-500',
  cotes: 'bg-orange-500',
  fartlek: 'bg-amber-400',
  course_marche: 'bg-teal-400',
  test: 'bg-fuchsia-500',
  renforcement: 'bg-emerald-500',
  repos: 'bg-slate-400',
  course: 'bg-teal-600',
};

export const STATUS_TONE: Record<SessionStatus, Tone> = {
  prevue: 'neutral',
  realisee: 'ok',
  adaptee: 'accent',
  manquee: 'warn',
  annulee: 'neutral',
  repos: 'neutral',
};

export function StatusBadge({ status }: { status: SessionStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

/** Allure principale de la séance (corps de séance), pour les listes. */
export function mainZone(s: Session): Block['zone'] {
  if (s.type === 'endurance' || s.type === 'sortie_longue' || s.type === 'course_marche') return 'endurance';
  if (s.type === 'recuperation') return 'recuperation';
  const main = s.blocks.find((b) => b.kind === 'corps' && b.zone && b.zone !== 'endurance') ?? s.blocks.find((b) => b.kind === 'corps');
  return main?.zone;
}

export function SessionLine({ s, status, paces, matched, compact }: { s: Session; status: SessionStatus; paces: PaceSet; matched?: Activity; compact?: boolean }) {
  const z = mainZone(s);
  return (
    <a href={`#/seance/${encodeURIComponent(s.id)}`} className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-3 transition hover:border-accent">
      <span className={cx('h-10 w-1.5 shrink-0 rounded-full', TYPE_COLOR[s.type])} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate font-medium">{s.title}</p>
          <StatusBadge status={status} />
          {s.optional && <Badge>Facultatif</Badge>}
        </div>
        <p className="tabular text-xs text-muted">
          {!compact && `${WEEKDAY_SHORT[weekdayOf(s.date)]} ${formatDateShort(s.date)} · `}
          {s.type === 'renforcement' ? duration(s.durationMin) : s.type === 'repos' ? 'Repos' : `${km(s.distanceKm)} · ${duration(s.durationMin)}`}
          {z && s.type !== 'renforcement' && ` · ${ZONE_LABEL[z]} ${paceRange(paces.zones[z])}`}
          {matched && ` · fait : ${km(matched.distanceM / 1000)} à ${pace(matched.movingTimeSec / (matched.distanceM / 1000))}/km`}
        </p>
      </div>
    </a>
  );
}

export function blockText(b: Block, p: PaceSet): { title: string; detail: string } {
  const parts: string[] = [];
  if (b.kind !== 'exercice') {
    if (b.reps && b.reps > 1) parts.push(`${b.reps} répétitions`);
    if (b.distanceM && !(b.reps && b.reps > 1)) parts.push(km(b.distanceM / 1000, 2));
    else if (b.durationSec && !(b.reps && b.reps > 1) && b.durationSec > 0) parts.push(duration(b.durationSec / 60));
    if (b.zone) parts.push(`${ZONE_LABEL[b.zone]} : ${paceRange(p.zones[b.zone])}`);
    if (b.zone && p.hr?.[b.zone]) parts.push(`FC ${p.hr[b.zone]!.min}-${p.hr[b.zone]!.max} bpm`);
    if (b.rpe) parts.push(`effort ${b.rpe}/10`);
    if (b.recovery && (b.reps ?? 1) > 1) parts.push(`récupération : ${b.recovery.label}`);
  }
  return { title: b.label, detail: parts.join(' · ') };
}

const KIND_LABEL: Record<Block['kind'], string> = { echauffement: 'Échauffement', corps: 'Corps de séance', retour: 'Retour au calme', exercice: 'Exercice' };

export function BlockList({ s, paces }: { s: Session; paces: PaceSet }) {
  if (!s.blocks.length) return <p className="text-sm text-muted">Aucune séance : journée de repos.</p>;
  return (
    <ol className="space-y-2">
      {s.blocks.map((b, i) => {
        const t = blockText(b, paces);
        return (
          <li key={i} className="flex gap-3 rounded-xl bg-surface-2 p-3">
            <span className={cx('mt-1 h-2.5 w-2.5 shrink-0 rounded-full', b.kind === 'corps' ? 'bg-accent' : 'bg-muted/50')} />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{KIND_LABEL[b.kind]}</p>
              <p className="text-sm font-medium">{t.title}</p>
              {t.detail && <p className="tabular text-xs text-muted">{t.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function typeLabel(t: SessionType) {
  return SESSION_TYPE_LABEL[t];
}
