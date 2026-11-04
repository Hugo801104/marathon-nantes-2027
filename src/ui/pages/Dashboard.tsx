import { useState } from 'react';
import type { Adaptation, CheckIn, Phase, Plan } from '../../domain/types';
import { addDays, daysBetween, formatDateLong } from '../../engine/calendar';
import { isRunSession, sessionStatus } from '../../engine/matching';
import { PHASE_LABEL } from '../../engine/planner';
import { useDerived } from '../../state/derived';
import { acceptAdaptation, rejectAdaptation, revertAdaptation, saveCheckin, useStore } from '../../state/store';
import { Badge, Button, Card, cx, Disclaimer, LinkButton, Notice, ProgressBar, Scale, Stat } from '../components';
import { duration, km, marathonTime, pace } from '../format';
import { SessionLine } from '../session-ui';

const PHASE_COLOR: Record<Phase, string> = { reprise: 'bg-teal-300', fondamental: 'bg-sky-500', aerobie: 'bg-amber-500', specifique: 'bg-violet-500', affutage: 'bg-emerald-500' };

export function Dashboard() {
  const plan = useStore((s) => s.plan)!;
  const profile = useStore((s) => s.profile)!;
  const today = useStore((s) => s.today);
  const activities = useStore((s) => s.activities);
  const feedback = useStore((s) => s.feedback);
  const settings = useStore((s) => s.settings);
  const adaptations = useStore((s) => s.adaptations);
  const d = useDerived();

  const week = d.currentWeek;
  const weekSessions = week ? plan.sessions.filter((s) => s.weekIndex === week.index) : [];
  const weekRuns = weekSessions.filter((s) => isRunSession(s) && s.type !== 'course');
  const weekPlanned = weekRuns.reduce((a, s) => a + s.distanceKm, 0);
  const weekDone = week ? activities.filter((a) => a.localDate >= week.startDate && a.localDate <= addDays(week.startDate, 6)).reduce((a, x) => a + x.distanceM / 1000, 0) : 0;
  const next = plan.sessions.filter((s) => s.date >= today && s.type !== 'repos' && !s.skipped && !d.matches.has(s.id) && s.type !== 'renforcement').sort((a, b) => a.date.localeCompare(b.date))[0];
  const todays = plan.sessions.filter((s) => s.date === today && s.type !== 'repos');
  const last = activities.find((a) => a.localDate <= today);
  const lastSession = last ? plan.sessions.find((s) => d.matches.get(s.id)?.id === last.id) : undefined;
  const lastHasFeedback = last && feedback.some((f) => f.activityId === last.id || (lastSession && f.sessionId === lastSession.id));
  const totalWeeks = plan.weeks.length;
  const weekNo = week ? week.index + 1 : today < plan.startDate ? 0 : totalWeeks;
  const startsIn = daysBetween(today, plan.startDate);
  const recentAds = adaptations.filter((a) => (a.status === 'proposee' || (a.status === 'appliquee' && daysBetween(a.createdAt.slice(0, 10), today) <= 3)) && a.rule !== 'deplacement').slice(0, 4);
  const exportDue = !settings.lastExportAt || daysBetween(settings.lastExportAt.slice(0, 10), today) > 14;
  const race = plan.sessions.find((s) => s.type === 'course');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{formatDateLong(today)}</p>
          <h1 className="text-2xl font-bold tracking-tight">{profile.firstName ? `Bonjour ${profile.firstName}` : 'Tableau de bord'}</h1>
        </div>
        <Badge tone="accent">Marathon de Nantes · dim. 25 avril 2027 · 9 h 15</Badge>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Jours restants" value={d.daysToRace >= 0 ? `J-${d.daysToRace}` : 'Terminé'} sub={`${Math.max(0, Math.ceil(d.daysToRace / 7))} semaines`} tone="accent" />
          <Stat label="Semaine du programme" value={weekNo > 0 ? `${weekNo} / ${totalWeeks}` : 'À venir'} sub={week ? PHASE_LABEL[week.phase] + (week.recovery ? ' · allégée' : '') : startsIn > 0 ? `Début dans ${startsIn} j` : ''} />
          <Stat label="Cette semaine" value={`${km(weekDone)}`} sub={`sur ${km(weekPlanned)} prévus`} />
          <Stat label="Préparation" value={d.readiness.status === 'non_commence' ? '—' : d.readiness.adherencePct !== null ? `${Math.round(d.readiness.adherencePct)} %` : '—'} sub={d.readiness.label} tone={d.readiness.status === 'insuffisant' ? 'warn' : undefined} />
        </div>
        <div className="mt-5">
          <PhaseTimeline plan={plan} today={today} />
        </div>
      </Card>

      {recentAds.length > 0 && <AdaptationList items={recentAds} />}

      {startsIn > 0 && (
        <Notice tone="accent" title={`Le programme commence le ${formatDateLong(plan.startDate)}`}>
          <p>D’ici là, continuez vos sorties habituelles à allure facile. Importez-les ou synchronisez Strava : elles serviront à calibrer la charge de départ.</p>
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={todays.length ? 'Aujourd’hui' : 'Prochaine séance'} action={<LinkButton small variant="ghost" href={`#/planning`}>Planning</LinkButton>}>
          <div className="space-y-2">
            {(todays.length ? todays : next ? [next] : []).map((s) => (
              <SessionLine key={s.id} s={s} status={sessionStatus(s, d.matches.get(s.id), today, feedback.some((f) => f.sessionId === s.id))} paces={plan.paces} matched={d.matches.get(s.id)} />
            ))}
            {!todays.length && !next && <p className="text-sm text-muted">Aucune séance à venir.</p>}
            {todays.length > 0 && next && !todays.includes(next) && (
              <>
                <p className="pt-2 text-xs font-medium uppercase tracking-wide text-muted">Ensuite</p>
                <SessionLine s={next} status={sessionStatus(next, undefined, today)} paces={plan.paces} />
              </>
            )}
          </div>
        </Card>

        <Card title="Dernière sortie" action={last && <LinkButton small variant="ghost" href={`#/activite/${encodeURIComponent(last.id)}`}>Détail</LinkButton>}>
          {last ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <Stat label={formatDateLong(last.localDate)} value={km(last.distanceM / 1000)} />
                <Stat label="Durée" value={duration(last.movingTimeSec / 60)} />
                <Stat label="Allure" value={`${pace(last.movingTimeSec / (last.distanceM / 1000))}`} sub={last.avgHr ? `FC moy. ${last.avgHr}` : undefined} />
              </div>
              {lastSession ? <p className="text-sm text-muted">Associée à : {lastSession.title}</p> : <p className="text-sm text-muted">Sortie hors programme.</p>}
              {!lastHasFeedback && lastSession && (
                <LinkButton small variant="primary" href={`#/seance/${encodeURIComponent(lastSession.id)}?ressenti=1`}>
                  Renseigner mon ressenti
                </LinkButton>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">Aucune activité enregistrée. Synchronisez Strava, importez vos fichiers ou saisissez une séance depuis le planning.</p>
          )}
        </Card>

        <Card title="Fatigue estimée">
          <div className="flex items-center gap-3">
            <Badge tone={d.fatigue.level === 'elevee' ? 'danger' : d.fatigue.level === 'moderee' ? 'warn' : d.fatigue.level === 'basse' ? 'ok' : 'neutral'}>{{ basse: 'Basse', moderee: 'Modérée', elevee: 'Élevée', inconnue: 'Inconnue' }[d.fatigue.level]}</Badge>
            {d.load.acwr !== null && <span className="tabular text-sm text-muted">Ratio charge 7 j / 28 j : {d.load.acwr.toFixed(2)}</span>}
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {d.fatigue.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Estimation à partir de vos ressentis et de la charge (durée × difficulté). Ce n’est pas une mesure physiologique.</p>
        </Card>

        <CheckInCard />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Objectif" action={<LinkButton small variant="ghost" href="#/objectif">Détail</LinkButton>}>
          {d.estimate?.available ? (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Temps estimé aujourd’hui" value={marathonTime(d.estimate.timeSec!)} sub={`${marathonTime(d.estimate.rangeSec![0])} – ${marathonTime(d.estimate.rangeSec![1])}`} />
              <Stat label="Allure marathon d’entraînement" value={`${pace(plan.paces.marathonPace)}/km`} sub={`Confiance : ${d.estimate.confidence}`} />
            </div>
          ) : (
            <p className="text-sm text-muted">Estimation impossible sans course ni test chronométré. Le test de terrain prévu dans le programme permettra de la calculer.</p>
          )}
        </Card>
        <Card title="Bilan et conseils" action={<LinkButton small variant="ghost" href="#/bilans">Bilans</LinkButton>}>
          <p className="text-sm">{week ? week.explanation : 'Le programme démarre bientôt.'}</p>
          {race && <p className="mt-2 text-xs text-muted">Marathon : {formatDateLong(race.date)}.</p>}
        </Card>
      </div>

      {exportDue && (
        <Notice tone="warn" title="Pensez à sauvegarder vos données">
          <p>Vos données ne sont stockées que dans ce navigateur. Exportez régulièrement une sauvegarde JSON (dernier export : {settings.lastExportAt ? settings.lastExportAt.slice(0, 10) : 'jamais'}).</p>
          <p className="pt-2">
            <a className="font-medium text-accent underline" href="#/donnees">Exporter maintenant</a>
          </p>
        </Notice>
      )}
      <Disclaimer />
    </div>
  );
}

export function PhaseTimeline({ plan, today }: { plan: Plan; today: string }) {
  const total = plan.weeks.length;
  const pos = Math.max(0, Math.min(1, daysBetween(plan.startDate, today) / (total * 7)));
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted">
        <span>Début · {plan.startDate.slice(8)}/{plan.startDate.slice(5, 7)}</span>
        <span>Marathon · 25/04</span>
      </div>
      <div className="relative">
        <div className="flex h-3 overflow-hidden rounded-full">
          {plan.phases.map((ph) => (
            <div key={ph.startWeek} title={PHASE_LABEL[ph.phase]} className={cx(PHASE_COLOR[ph.phase], 'opacity-80')} style={{ width: `${((ph.endWeek - ph.startWeek + 1) / total) * 100}%` }} />
          ))}
        </div>
        <div className="absolute -top-1 h-5 w-1 rounded bg-ink" style={{ left: `calc(${pos * 100}% - 2px)` }} aria-label="Aujourd’hui" />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {plan.phases.map((ph) => (
          <span key={ph.startWeek} className="flex items-center gap-1 text-xs text-muted">
            <span className={cx('h-2 w-2 rounded-full', PHASE_COLOR[ph.phase])} />
            {PHASE_LABEL[ph.phase]}
          </span>
        ))}
      </div>
      <div className="mt-3">
        <ProgressBar value={pos * 100} max={100} />
      </div>
    </div>
  );
}

export function AdaptationList({ items }: { items: Adaptation[] }) {
  return (
    <div className="space-y-2">
      {items.map((a) => (
        <Notice key={a.id} tone={a.severity === 'alerte' ? 'danger' : a.severity === 'attention' ? 'warn' : 'accent'} title={`${a.status === 'proposee' ? 'Proposition du coach' : 'Le coach a adapté votre programme'} — ${a.title}`}>
          <p>{a.reason}</p>
          {a.advice && <p className="font-medium">{a.advice}</p>}
          {a.changes.length > 0 && <p className="text-xs text-muted">{a.changes.length} séance(s) concernée(s).</p>}
          <div className="flex flex-wrap gap-2 pt-2">
            {a.status === 'proposee' && (
              <>
                <Button small variant="primary" onClick={() => acceptAdaptation(a.id)}>
                  {a.rule === 'recalcul' ? 'Recalculer le programme' : 'Appliquer'}
                </Button>
                <Button small onClick={() => rejectAdaptation(a.id)}>
                  Ignorer
                </Button>
              </>
            )}
            {a.status === 'appliquee' && a.changes.length > 0 && (
              <Button small onClick={() => revertAdaptation(a.id)}>
                Annuler cette adaptation
              </Button>
            )}
          </div>
        </Notice>
      ))}
    </div>
  );
}

function CheckInCard() {
  const today = useStore((s) => s.today);
  const existing = useStore((s) => s.checkins.find((c) => c.date === today));
  const [c, setC] = useState<CheckIn>(existing ?? { date: today, fatigue: 2, sleep: 4, soreness: 2, stress: 2 });
  const [saved, setSaved] = useState(!!existing);
  const set = (k: keyof CheckIn, v: number) => {
    setC((x) => ({ ...x, [k]: v }));
    setSaved(false);
  };
  return (
    <Card title="Bilan de forme du jour" action={saved && <Badge tone="ok">Enregistré</Badge>}>
      <div className="space-y-3">
        <div>
          <p className="mb-1 text-sm">Fatigue générale</p>
          <Scale value={c.fatigue} onChange={(v) => set('fatigue', v)} min={1} max={5} labels={{ 1: 'Très frais', 2: 'Frais', 3: 'Un peu fatigué', 4: 'Fatigué', 5: 'Épuisé' }} />
        </div>
        <div>
          <p className="mb-1 text-sm">Qualité du sommeil</p>
          <Scale value={c.sleep} onChange={(v) => set('sleep', v)} min={1} max={5} labels={{ 1: 'Très mauvais', 2: 'Mauvais', 3: 'Moyen', 4: 'Bon', 5: 'Excellent' }} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-sm">Courbatures</p>
            <Scale value={c.soreness} onChange={(v) => set('soreness', v)} min={1} max={5} />
          </div>
          <div>
            <p className="mb-1 text-sm">Stress</p>
            <Scale value={c.stress} onChange={(v) => set('stress', v)} min={1} max={5} />
          </div>
        </div>
        <Button
          small
          variant="primary"
          onClick={async () => {
            await saveCheckin({ ...c, date: today });
            setSaved(true);
          }}
        >
          Enregistrer
        </Button>
      </div>
    </Card>
  );
}
