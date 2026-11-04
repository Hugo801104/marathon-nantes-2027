import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, mondayOf } from '../../engine/calendar';
import { performanceTimeline, weeklyStats } from '../../engine/stats';
import { useDerived } from '../../state/derived';
import { allPerformances, useStore } from '../../state/store';
import { Card, cx, Empty, LinkButton, PageHeader } from '../components';
import { hms, km, pace } from '../format';
import { TOOLTIP } from './ActivityPage';

const RANGES = [
  { v: 8, l: '8 sem.' },
  { v: 16, l: '16 sem.' },
  { v: 30, l: 'Préparation' },
  { v: 52, l: '1 an' },
];
const AXIS = { fontSize: 11, fill: 'var(--color-muted)' };
const GRID = <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />;

export function Stats() {
  const plan = useStore((s) => s.plan);
  const activities = useStore((s) => s.activities);
  const today = useStore((s) => s.today);
  const profile = useStore((s) => s.profile);
  const state = useStore((s) => s);
  const { entries, matches } = useDerived();
  const [range, setRange] = useState(16);
  const [table, setTable] = useState(false);

  const data = useMemo(() => {
    const to = range === 30 && plan ? (plan.weeks[plan.weeks.length - 1].startDate < mondayOf(today) ? plan.weeks[plan.weeks.length - 1].startDate : mondayOf(today)) : mondayOf(today);
    const from = range === 30 && plan ? addDays(plan.startDate, -28) : addDays(mondayOf(today), -7 * (range - 1));
    return weeklyStats(plan, activities, entries, matches, profile, from, to);
  }, [plan, activities, entries, matches, profile, today, range]);
  const perfs = useMemo(() => performanceTimeline(allPerformances(state)), [state]);

  if (!activities.length)
    return (
      <div className="space-y-4">
        <PageHeader title="Statistiques" />
        <Empty title="Pas encore de données" action={<LinkButton href="#/donnees" variant="primary">Importer mes activités</LinkButton>}>
          Les graphiques apparaîtront dès que des activités seront importées, synchronisées ou saisies.
        </Empty>
      </div>
    );

  const totals = data.reduce((a, w) => ({ km: a.km + w.doneKm, e: a.e + w.easyMin, m: a.m + w.moderateMin, h: a.h + w.hardMin, n: a.n + w.sessions }), { km: 0, e: 0, m: 0, h: 0, n: 0 });
  const allMin = totals.e + totals.m + totals.h || 1;
  const intensity = data.map((w) => {
    const t = w.easyMin + w.moderateMin + w.hardMin || 1;
    return { label: w.label, Facile: Math.round((w.easyMin / t) * 100), Modéré: Math.round((w.moderateMin / t) * 100), Soutenu: Math.round((w.hardMin / t) * 100) };
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Statistiques"
        subtitle="Tendances sur plusieurs semaines. Les indicateurs calculés (charge, efficacité, intensité) sont des estimations, pas des mesures médicales."
        action={
          <div className="flex flex-wrap gap-1">
            {RANGES.map((r) => (
              <button key={r.v} type="button" onClick={() => setRange(r.v)} className={cx('rounded-lg px-3 py-1.5 text-sm font-medium', range === r.v ? 'bg-accent text-white dark:text-slate-950' : 'bg-surface-2')}>
                {r.l}
              </button>
            ))}
            <button type="button" onClick={() => setTable((t) => !t)} className="rounded-lg bg-surface-2 px-3 py-1.5 text-sm font-medium">
              {table ? 'Graphiques' : 'Tableau'}
            </button>
          </div>
        }
      />
      <Card>
        <div className="tabular grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <p className="text-muted">Volume sur la période</p>
            <p className="text-xl font-semibold">{km(totals.km, 0)}</p>
          </div>
          <div>
            <p className="text-muted">Sorties</p>
            <p className="text-xl font-semibold">{totals.n}</p>
          </div>
          <div>
            <p className="text-muted">Temps à intensité facile</p>
            <p className="text-xl font-semibold">{Math.round((totals.e / allMin) * 100)} %</p>
          </div>
          <div>
            <p className="text-muted">Temps modéré / soutenu</p>
            <p className="text-xl font-semibold">
              {Math.round((totals.m / allMin) * 100)} % / {Math.round((totals.h / allMin) * 100)} %
            </p>
          </div>
        </div>
      </Card>

      {table ? (
        <Card title="Données hebdomadaires">
          <div className="overflow-x-auto">
            <table className="tabular w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {['Semaine', 'Prévu', 'Réalisé', 'Sorties', 'Plus longue', 'Allure footings', 'Charge', 'Ratio 7/28 j', 'Facile / modéré / soutenu (min)'].map((h) => (
                    <th key={h} className="pb-1 pr-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((w) => (
                  <tr key={w.weekStart} className="border-t border-line">
                    <td className="py-1 pr-2">{w.label}</td>
                    <td className="py-1 pr-2">{w.plannedKm ?? '—'}</td>
                    <td className="py-1 pr-2">{w.doneKm}</td>
                    <td className="py-1 pr-2">{w.sessions}</td>
                    <td className="py-1 pr-2">{w.longestKm || '—'}</td>
                    <td className="py-1 pr-2">{pace(w.easyPace)}</td>
                    <td className="py-1 pr-2">{w.load}</td>
                    <td className="py-1 pr-2">{w.acwr ?? '—'}</td>
                    <td className="py-1 pr-2">{w.easyMin} / {w.moderateMin} / {w.hardMin}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Kilométrage hebdomadaire (km)" note="Barres pleines : réalisé. Barres claires : prévu au programme.">
            <BarChart data={data} barGap={2} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'var(--color-surface-2)' }} formatter={(v) => `${v} km`} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="plannedKm" name="Prévu" fill="var(--color-planned)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="doneKm" name="Réalisé" fill="var(--color-series-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Nombre de sorties par semaine">
            <BarChart data={data} barGap={2} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis allowDecimals={false} tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'var(--color-surface-2)' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="plannedSessions" name="Prévues" fill="var(--color-planned)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="sessions" name="Réalisées" fill="var(--color-series-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Allure moyenne des footings (min/km)" note="Footings et sorties longues uniquement. Plus bas = plus rapide.">
            <LineChart data={data} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis reversed domain={['dataMin - 10', 'dataMax + 10']} tickFormatter={(v) => pace(v)} tick={AXIS} width={48} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v) => [`${pace(Number(v))}/km`, 'Allure']} />
              <Line dataKey="easyPace" name="Allure" stroke="var(--color-series-1)" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ChartCard>
          <ChartCard title="Fréquence cardiaque à allure comparable" note="Indice d’efficacité estimé : vitesse (m/min) par battement sur les footings. Une hausse à effort égal suggère une meilleure endurance. Nécessite des données de FC.">
            <LineChart data={data} margin={{ top: 5, right: 8, left: -10, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis domain={['auto', 'auto']} tick={AXIS} width={48} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v) => [`${v} m/min/bpm`, 'Efficacité']} />
              <Line dataKey="efficiency" name="Efficacité" stroke="var(--color-series-1)" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ChartCard>
          <ChartCard title="Sortie la plus longue (km)" note="Trait plein : réalisé. Pointillé : sortie longue prévue.">
            <LineChart data={data} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v) => `${v} km`} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line dataKey="plannedLongKm" name="Prévue" stroke="var(--color-muted)" strokeDasharray="5 4" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              <Line dataKey="longestKm" name="Réalisée" stroke="var(--color-series-1)" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ChartCard>
          <ChartCard title="Charge d’entraînement (7 jours)" note="Somme de durée × difficulté ressentie (méthode session-RPE). Sans ressenti saisi, la difficulté est estimée.">
            <BarChart data={data} margin={{ top: 5, right: 5, left: -10, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'var(--color-surface-2)' }} formatter={(v) => [`${v} UA`, 'Charge']} />
              <Bar dataKey="load" name="Charge" fill="var(--color-series-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
          <ChartCard title="Ratio charge aiguë / chronique" note="Charge des 7 derniers jours ÷ moyenne hebdomadaire des 28 jours. Au-delà de 1,5, la hausse est jugée rapide et le coach allège le programme.">
            <LineChart data={data} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis domain={[0, 'auto']} tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} formatter={(v) => [v, 'Ratio']} />
              <Line dataKey="acwr" name="Ratio" stroke="var(--color-series-1)" strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ChartCard>
          <ChartCard title="Répartition des intensités (% du temps)" note={`Estimée à partir ${profile?.current.maxHr ? 'de la fréquence cardiaque' : 'du type de séance et de l’allure'}. Repère courant pour l’endurance : environ 80 % du temps en facile.`}>
            <BarChart data={intensity} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} />
              <YAxis domain={[0, 100]} unit="%" tick={AXIS} />
              <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'var(--color-surface-2)' }} formatter={(v) => `${v} %`} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Facile" stackId="i" fill="var(--color-seq-1)" stroke="var(--color-surface)" strokeWidth={2} />
              <Bar dataKey="Modéré" stackId="i" fill="var(--color-seq-2)" stroke="var(--color-surface)" strokeWidth={2} />
              <Bar dataKey="Soutenu" stackId="i" fill="var(--color-seq-3)" stroke="var(--color-surface)" strokeWidth={2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartCard>
        </div>
      )}

      <Card title="Évolution des performances">
        {perfs.length === 0 ? (
          <p className="text-sm text-muted">Aucune course ni test chronométré. Ajoutez vos courses dans le profil, marquez une activité comme compétition, ou réalisez le test de terrain du programme.</p>
        ) : (
          <>
            {perfs.length > 1 && (
              <div className="mb-3 h-48">
                <ResponsiveContainer>
                  <LineChart data={perfs} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
                    {GRID}
                    <XAxis dataKey="date" tick={AXIS} />
                    <YAxis domain={['dataMin - 2', 'dataMax + 2']} tick={AXIS} />
                    <Tooltip contentStyle={TOOLTIP} formatter={(v) => [v, 'Indice VDOT']} />
                    <Line dataKey="vdot" name="VDOT" stroke="var(--color-series-1)" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            <ul className="tabular divide-y divide-line text-sm">
              {[...perfs].reverse().map((p) => (
                <li key={p.date + p.distanceM} className="flex justify-between gap-3 py-1.5">
                  <span>
                    {p.date} · {km(p.distanceM / 1000, 2)} en {hms(p.timeSec)}
                  </span>
                  <span className="text-muted">VDOT {p.vdot}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Le VDOT (Daniels) traduit une performance en niveau d’aptitude aérobie comparable entre distances. C’est un modèle, pas une mesure de laboratoire.</p>
          </>
        )}
      </Card>
    </div>
  );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card title={title}>
      <div className="h-56">
        <ResponsiveContainer>{children as React.ReactElement}</ResponsiveContainer>
      </div>
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </Card>
  );
}
