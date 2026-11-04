import { useMemo, useState } from 'react';
import { addDays, formatDateShort, mondayOf } from '../../engine/calendar';
import { PHASE_LABEL } from '../../engine/planner';
import { weekReview } from '../../engine/review';
import { useDerived } from '../../state/derived';
import { revertAdaptation, useStore } from '../../state/store';
import { Badge, Button, Card, cx, Empty, PageHeader } from '../components';
import { km, pace } from '../format';
import { AdaptationList } from './Dashboard';

export function Reviews() {
  const plan = useStore((s) => s.plan)!;
  const activities = useStore((s) => s.activities);
  const feedback = useStore((s) => s.feedback);
  const checkins = useStore((s) => s.checkins);
  const adaptations = useStore((s) => s.adaptations);
  const today = useStore((s) => s.today);
  const { matches } = useDerived();
  const [tab, setTab] = useState<'bilans' | 'adaptations'>('bilans');
  const weeks = plan.weeks.filter((w) => w.startDate <= mondayOf(today)).reverse();
  const [sel, setSel] = useState(weeks.find((w) => addDays(w.startDate, 6) < today)?.index ?? weeks[0]?.index ?? 0);
  const review = useMemo(() => weekReview(plan, sel, activities, matches, feedback, checkins, today), [plan, sel, activities, matches, feedback, checkins, today]);
  const proposals = adaptations.filter((a) => a.status === 'proposee');

  return (
    <div className="space-y-4">
      <PageHeader title="Bilans et recommandations" subtitle="Bilan objectif de chaque semaine et journal de toutes les adaptations du programme." />
      <div className="flex gap-2">
        {(['bilans', 'adaptations'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cx('rounded-xl px-4 py-2 text-sm font-medium', tab === t ? 'bg-accent text-white dark:text-slate-950' : 'bg-surface-2')}>
            {t === 'bilans' ? 'Bilans hebdomadaires' : `Adaptations (${adaptations.length})`}
          </button>
        ))}
      </div>
      {proposals.length > 0 && <AdaptationList items={proposals} />}

      {tab === 'bilans' &&
        (weeks.length === 0 || !review ? (
          <Empty title="Aucun bilan pour l’instant">Le premier bilan sera disponible à la fin de la première semaine du programme.</Empty>
        ) : (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {weeks.map((w) => (
                <button key={w.index} type="button" onClick={() => setSel(w.index)} className={cx('shrink-0 rounded-xl border px-3 py-2 text-sm', sel === w.index ? 'border-accent bg-accent-soft' : 'border-line bg-surface')}>
                  S{w.index + 1} · {formatDateShort(w.startDate)}
                </button>
              ))}
            </div>
            <Card title={`Semaine ${review.week.index + 1} — ${PHASE_LABEL[review.week.phase]}${review.week.recovery ? ' (allégée)' : ''}`} action={!review.complete && <Badge tone="warn">En cours</Badge>}>
              <div className="tabular grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-muted">Volume</p>
                  <p className="text-lg font-semibold">
                    {km(review.doneKm)} <span className="text-sm font-normal text-muted">/ {km(review.plannedKm)}</span>
                  </p>
                </div>
                <div>
                  <p className="text-muted">Séances</p>
                  <p className="text-lg font-semibold">
                    {review.doneSessions} / {review.plannedSessions}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Fatigue moyenne</p>
                  <p className="text-lg font-semibold">{review.avgFatigue !== null ? `${review.avgFatigue.toFixed(1)}/5` : '—'}</p>
                </div>
                <div>
                  <p className="text-muted">Allure des footings</p>
                  <p className="text-lg font-semibold">{pace(review.easyPaceSec)}</p>
                </div>
              </div>
              {review.missed.length > 0 && <p className="mt-3 text-sm text-muted">Séances manquées : {review.missed.join(', ')}.</p>}
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <ReviewList title="Points positifs" tone="text-ok" items={review.positives} />
                <ReviewList title="Points de vigilance" tone="text-warn" items={review.vigilance.length ? review.vigilance : ['Rien de particulier à signaler.']} />
                <ReviewList title="Pour la semaine suivante" tone="text-accent" items={review.recommendations} />
              </div>
            </Card>
          </>
        ))}

      {tab === 'adaptations' &&
        (adaptations.length === 0 ? (
          <Empty title="Aucune adaptation">Le coach n’a encore rien modifié : tout se déroule comme prévu, ou les données manquent.</Empty>
        ) : (
          <div className="space-y-2">
            {adaptations.map((a) => (
              <Card key={a.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{a.title}</p>
                    <p className="text-xs text-muted">{new Date(a.createdAt).toLocaleString('fr-FR')}</p>
                  </div>
                  <Badge tone={a.status === 'appliquee' ? 'accent' : a.status === 'proposee' ? 'warn' : 'neutral'}>{{ appliquee: 'Appliquée', proposee: 'Proposée', annulee: 'Annulée', refusee: 'Ignorée' }[a.status]}</Badge>
                </div>
                <p className="mt-2 text-sm">{a.reason}</p>
                {a.advice && <p className="mt-1 text-sm font-medium">{a.advice}</p>}
                {a.changes.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-muted">
                    {a.changes.slice(0, 8).map((c) => (
                      <li key={c.sessionId}>
                        {c.before?.date} : {c.before?.title} ({c.before?.distanceKm} km) → {c.after?.date !== c.before?.date ? `${c.after?.date} : ` : ''}
                        {c.after?.title} ({c.after?.distanceKm} km)
                      </li>
                    ))}
                  </ul>
                )}
                {a.status === 'appliquee' && a.changes.length > 0 && a.rule !== 'deplacement' && (
                  <div className="mt-2">
                    <Button small onClick={() => revertAdaptation(a.id)}>
                      Annuler
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        ))}
    </div>
  );
}

function ReviewList({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  return (
    <div>
      <p className={cx('mb-1 text-sm font-semibold', tone)}>{title}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
