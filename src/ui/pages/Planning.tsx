import { addDays, formatDateShort, mondayOf, WEEKDAY_LABELS, WEEKDAY_SHORT } from '../../engine/calendar';
import { isRunSession, sessionStatus } from '../../engine/matching';
import { PHASE_LABEL } from '../../engine/planner';
import { useDerived } from '../../state/derived';
import { useStore } from '../../state/store';
import { go, useRoute } from '../router';
import { Badge, Button, Card, cx, Icon, PageHeader, ProgressBar } from '../components';
import { duration, km, paceRange } from '../format';
import { mainZone, StatusBadge, TYPE_COLOR } from '../session-ui';

export function Planning() {
  const plan = useStore((s) => s.plan)!;
  const today = useStore((s) => s.today);
  const activities = useStore((s) => s.activities);
  const feedback = useStore((s) => s.feedback);
  const { matches } = useDerived();
  const route = useRoute();
  const currentIdx = plan.weeks.find((w) => w.startDate === mondayOf(today))?.index ?? (today < plan.startDate ? 0 : plan.weeks.length - 1);
  const idx = Math.max(0, Math.min(plan.weeks.length - 1, Number(route.query.get('s') ?? currentIdx)));
  const week = plan.weeks[idx];
  const sessions = plan.sessions.filter((s) => s.weekIndex === week.index);
  const runs = sessions.filter((s) => isRunSession(s) && s.type !== 'course');
  const planned = runs.reduce((a, s) => a + s.distanceKm, 0);
  const done = activities.filter((a) => a.localDate >= week.startDate && a.localDate <= addDays(week.startDate, 6)).reduce((a, x) => a + x.distanceM / 1000, 0);
  const extra = activities.filter((a) => a.localDate >= week.startDate && a.localDate <= addDays(week.startDate, 6) && ![...matches.values()].some((m) => m.id === a.id));
  const setWeek = (i: number) => go(`/planning?s=${i}`);

  return (
    <div className="space-y-4">
      <PageHeader title="Planning" subtitle="Vos séances semaine par semaine. Touchez une séance pour son détail, la saisie du ressenti ou un déplacement." />
      <Card>
        <div className="flex items-center justify-between gap-2">
          <Button small variant="secondary" onClick={() => setWeek(idx - 1)} disabled={idx === 0}>
            <Icon name="chevronLeft" /> <span className="hidden sm:inline">Précédente</span>
          </Button>
          <div className="text-center">
            <p className="font-semibold">
              Semaine {week.index + 1} / {plan.weeks.length}
            </p>
            <p className="text-xs text-muted">
              du {formatDateShort(week.startDate)} au {formatDateShort(addDays(week.startDate, 6))}
            </p>
          </div>
          <Button small variant="secondary" onClick={() => setWeek(idx + 1)} disabled={idx === plan.weeks.length - 1}>
            <span className="hidden sm:inline">Suivante</span> <Icon name="chevronRight" />
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge tone="accent">{PHASE_LABEL[week.phase]}</Badge>
          {week.recovery && <Badge tone="ok">Semaine allégée</Badge>}
          {idx !== currentIdx && (
            <Button small variant="ghost" onClick={() => setWeek(currentIdx)}>
              Revenir à la semaine en cours
            </Button>
          )}
        </div>
        <p className="mt-2 font-medium">{week.focus}</p>
        <p className="mt-1 text-sm text-muted">{week.explanation}</p>
        <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-muted">Volume prévu</p>
            <p className="tabular text-lg font-semibold">{km(planned)}</p>
          </div>
          <div>
            <p className="text-muted">Réalisé</p>
            <p className="tabular text-lg font-semibold">{km(done)}</p>
          </div>
        </div>
        <div className="mt-2">
          <ProgressBar value={done} max={planned} tone={done > planned * 1.15 ? 'warn' : 'ok'} />
        </div>
      </Card>

      <div className="grid gap-2 lg:grid-cols-7 lg:gap-1.5 xl:gap-2">
        {[0, 1, 2, 3, 4, 5, 6].map((d) => {
          const date = addDays(week.startDate, d);
          const daySessions = sessions.filter((s) => s.date === date);
          const isToday = date === today;
          return (
            <div key={d} className={cx('rounded-2xl border bg-surface p-3 lg:min-h-48', isToday ? 'border-accent ring-2 ring-accent/20' : 'border-line')}>
              <p className={cx('mb-2 text-sm font-semibold', isToday && 'text-accent')}>
                <span className="lg:hidden">{WEEKDAY_LABELS[d]}</span>
                <span className="hidden lg:inline">{WEEKDAY_SHORT[d]}</span> {formatDateShort(date)}
                {isToday && ' · aujourd’hui'}
              </p>
              {daySessions.length === 0 && <p className="text-sm text-muted">Repos</p>}
              <div className="space-y-2">
                {daySessions.map((s) => {
                  const st = sessionStatus(s, matches.get(s.id), today, feedback.some((f) => f.sessionId === s.id));
                  const z = mainZone(s);
                  return (
                    <a key={s.id} href={`#/seance/${encodeURIComponent(s.id)}`} className={cx('block rounded-xl border border-line p-2.5 transition hover:border-accent', st === 'manquee' && 'opacity-70', st === 'annulee' && 'opacity-50')}>
                      <div className="flex items-start gap-2">
                        <span className={cx('mt-1 h-3 w-3 shrink-0 rounded-full', TYPE_COLOR[s.type])} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium leading-snug break-words hyphens-auto" lang="fr">{s.title}</p>
                          <p className="tabular text-xs text-muted">
                            {s.type === 'repos' ? 'Repos' : s.type === 'renforcement' ? duration(s.durationMin) : `${km(s.distanceKm)} · ${duration(s.durationMin)}`}
                          </p>
                          {z && s.type !== 'renforcement' && s.type !== 'repos' && <p className="tabular text-xs text-muted">{paceRange(plan.paces.zones[z])}</p>}
                          <div className="mt-1 flex flex-wrap gap-1">
                            <StatusBadge status={st} />
                            {s.movedFrom && <Badge>Déplacée</Badge>}
                            {s.optional && <Badge>Facultatif</Badge>}
                          </div>
                        </div>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {extra.length > 0 && (
        <Card title="Sorties hors programme cette semaine">
          <ul className="space-y-1 text-sm">
            {extra.map((a) => (
              <li key={a.id}>
                <a className="text-accent underline" href={`#/activite/${encodeURIComponent(a.id)}`}>
                  {a.localDate} · {a.name} · {km(a.distanceM / 1000)}
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
