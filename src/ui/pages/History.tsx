import { useMemo, useState } from 'react';
import type { SessionType } from '../../domain/types';
import { addDays } from '../../engine/calendar';
import type { SessionStatus } from '../../engine/matching';
import { isRunSession, sessionStatus, STATUS_LABEL } from '../../engine/matching';
import { SESSION_TYPE_LABEL } from '../../engine/workouts';
import { useDerived } from '../../state/derived';
import { useStore } from '../../state/store';
import { Badge, Card, cx, Empty, Field, LinkButton, NumberInput, PageHeader, Select } from '../components';
import { duration, km, pace, parsePace } from '../format';
import { SessionLine, StatusBadge } from '../session-ui';

const PERIODS = [
  { value: '28', label: '4 dernières semaines' },
  { value: '91', label: '3 derniers mois' },
  { value: '182', label: '6 derniers mois' },
  { value: '365', label: '12 derniers mois' },
  { value: 'all', label: 'Tout l’historique' },
];

export function History() {
  const [tab, setTab] = useState<'activites' | 'seances'>('activites');
  return (
    <div className="space-y-4">
      <PageHeader title="Historique" subtitle="Toutes vos activités de course (importées, synchronisées ou saisies) et le suivi des séances du programme." />
      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('activites')} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === 'activites' ? 'bg-accent text-white dark:text-slate-950' : 'bg-surface-2')}>
          Activités
        </button>
        <button type="button" onClick={() => setTab('seances')} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === 'seances' ? 'bg-accent text-white dark:text-slate-950' : 'bg-surface-2')}>
          Séances du programme
        </button>
      </div>
      {tab === 'activites' ? <ActivitiesTab /> : <SessionsTab />}
    </div>
  );
}

function ActivitiesTab() {
  const activities = useStore((s) => s.activities);
  const plan = useStore((s) => s.plan);
  const today = useStore((s) => s.today);
  const { matches } = useDerived();
  const [period, setPeriod] = useState('91');
  const [type, setType] = useState('tous');
  const [minKm, setMinKm] = useState<number | undefined>();
  const [maxKm, setMaxKm] = useState<number | undefined>();
  const [fastest, setFastest] = useState('');
  const [slowest, setSlowest] = useState('');
  const sessionOf = useMemo(() => {
    const m = new Map<string, SessionType>();
    matches.forEach((a, sid) => {
      const s = plan?.sessions.find((x) => x.id === sid);
      if (s) m.set(a.id, s.type);
    });
    return m;
  }, [matches, plan]);
  const from = period === 'all' ? '0000' : addDays(today, -Number(period));
  const fP = parsePace(fastest);
  const sP = parsePace(slowest);
  const list = activities.filter((a) => {
    if (a.localDate < from) return false;
    const t = sessionOf.get(a.id);
    if (type === 'hors' && t) return false;
    if (type === 'competition' && !a.isRace) return false;
    if (type !== 'tous' && type !== 'hors' && type !== 'competition' && t !== type) return false;
    const k = a.distanceM / 1000;
    if (minKm !== undefined && k < minKm) return false;
    if (maxKm !== undefined && k > maxKm) return false;
    const p = a.movingTimeSec / k;
    if (fP && p < fP) return false;
    if (sP && p > sP) return false;
    return true;
  });
  const total = list.reduce((s, a) => s + a.distanceM / 1000, 0);
  const types = [...new Set([...sessionOf.values()])];

  return (
    <>
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Période">
            <Select value={period} onChange={setPeriod} options={PERIODS} />
          </Field>
          <Field label="Type de séance">
            <Select value={type} onChange={setType} options={[{ value: 'tous', label: 'Tous' }, { value: 'hors', label: 'Hors programme' }, { value: 'competition', label: 'Compétitions' }, ...types.map((t) => ({ value: t, label: SESSION_TYPE_LABEL[t] }))]} />
          </Field>
          <Field label="Distance (km)">
            <div className="flex gap-2">
              <NumberInput value={minKm} onChange={setMinKm} placeholder="min" />
              <NumberInput value={maxKm} onChange={setMaxKm} placeholder="max" />
            </div>
          </Field>
          <Field label="Allure (min/km)" hint="ex. 5'00 à 6'30">
            <div className="flex gap-2">
              <input className="w-full rounded-xl border border-line bg-surface px-3 py-2.5" placeholder="rapide" value={fastest} onChange={(e) => setFastest(e.target.value)} />
              <input className="w-full rounded-xl border border-line bg-surface px-3 py-2.5" placeholder="lente" value={slowest} onChange={(e) => setSlowest(e.target.value)} />
            </div>
          </Field>
        </div>
        <p className="tabular mt-3 text-sm text-muted">
          {list.length} activité(s) · {km(total)}
        </p>
      </Card>
      {activities.length === 0 ? (
        <Empty title="Aucune activité" action={<LinkButton href="#/donnees" variant="primary">Importer ou synchroniser</LinkButton>}>
          Synchronisez Strava, importez votre export Strava (ZIP) ou des fichiers GPX/TCX/FIT, ou renseignez vos séances depuis le planning.
        </Empty>
      ) : (
        <div className="space-y-2">
          {list.slice(0, 300).map((a) => (
            <a key={a.id} href={`#/activite/${encodeURIComponent(a.id)}`} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 hover:border-accent">
              <div className="min-w-0">
                <p className="truncate font-medium">{a.name}</p>
                <p className="text-xs text-muted">
                  {a.localDate} · {sessionOf.has(a.id) ? SESSION_TYPE_LABEL[sessionOf.get(a.id)!] : 'Hors programme'}
                  {a.isRace && ' · compétition'}
                  {a.sport === 'trail' && ' · trail'}
                </p>
              </div>
              <div className="tabular shrink-0 text-right text-sm">
                <p className="font-semibold">{km(a.distanceM / 1000)}</p>
                <p className="text-xs text-muted">
                  {duration(a.movingTimeSec / 60)} · {pace(a.movingTimeSec / (a.distanceM / 1000))}
                </p>
              </div>
            </a>
          ))}
          {list.length > 300 && <p className="text-center text-sm text-muted">300 premières activités affichées : affinez les filtres.</p>}
        </div>
      )}
    </>
  );
}

function SessionsTab() {
  const plan = useStore((s) => s.plan)!;
  const today = useStore((s) => s.today);
  const feedback = useStore((s) => s.feedback);
  const { matches } = useDerived();
  const [status, setStatus] = useState<'tous' | SessionStatus>('tous');
  const [type, setType] = useState('tous');
  const past = plan.sessions
    .filter((s) => s.date <= today && s.type !== 'repos')
    .map((s) => ({ s, st: sessionStatus(s, matches.get(s.id), today, feedback.some((f) => f.sessionId === s.id)) }))
    .filter(({ s, st }) => (status === 'tous' || st === status || (status === 'adaptee' && s.status === 'adaptee')) && (type === 'tous' || s.type === type))
    .reverse();
  const counts = plan.sessions.filter((s) => s.date < today && isRunSession(s)).reduce<Record<string, number>>((acc, s) => {
    const st = sessionStatus(s, matches.get(s.id), today);
    acc[st] = (acc[st] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <>
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Statut">
            <Select value={status} onChange={(v) => setStatus(v as typeof status)} options={[{ value: 'tous', label: 'Tous' }, ...(['realisee', 'manquee', 'adaptee', 'annulee', 'prevue'] as SessionStatus[]).map((x) => ({ value: x, label: STATUS_LABEL[x] }))]} />
          </Field>
          <Field label="Type">
            <Select value={type} onChange={setType} options={[{ value: 'tous', label: 'Tous' }, ...[...new Set(plan.sessions.map((s) => s.type))].map((t) => ({ value: t, label: SESSION_TYPE_LABEL[t] }))]} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(counts).map(([k, v]) => (
            <span key={k} className="flex items-center gap-1 text-sm">
              <StatusBadge status={k as SessionStatus} /> {v}
            </span>
          ))}
        </div>
      </Card>
      {past.length === 0 ? (
        <Empty title="Aucune séance passée pour ces filtres" />
      ) : (
        <div className="space-y-2">
          {past.map(({ s, st }) => (
            <div key={s.id} className="relative">
              <SessionLine s={s} status={st} paces={plan.paces} matched={matches.get(s.id)} />
              {s.status === 'adaptee' && st !== 'adaptee' && (
                <span className="absolute right-3 top-3">
                  <Badge tone="accent">Adaptée</Badge>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
