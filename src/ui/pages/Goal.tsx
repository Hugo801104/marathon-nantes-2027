import { useDerived } from '../../state/derived';
import { useStore } from '../../state/store';
import { Badge, Card, Notice, PageHeader, ProgressBar, Stat } from '../components';
import { hms, km, marathonTime, pace, paceRange } from '../format';
import { ZONE_LABEL } from '../../engine/workouts';
import type { PaceZoneKey } from '../../domain/types';

const CONF: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  elevee: { label: 'Confiance élevée', tone: 'ok' },
  moyenne: { label: 'Confiance moyenne', tone: 'warn' },
  faible: { label: 'Confiance faible', tone: 'danger' },
  insuffisante: { label: 'Données insuffisantes', tone: 'neutral' },
};

export function Goal() {
  const profile = useStore((s) => s.profile)!;
  const plan = useStore((s) => s.plan)!;
  const { estimate, readiness } = useDerived();
  const e = estimate!;
  const goalLabel = { finir: 'Finir le marathon', sans_chrono: 'Finir en courant, sans objectif chronométrique', temps: `Temps visé : ${profile.goal.targetTimeSec ? marathonTime(profile.goal.targetTimeSec) : '—'}`, optimiser: 'Optimiser mon temps selon mon niveau' }[profile.goal.type];
  const goalTone = e.goal.status === 'irrealiste' || e.goal.status === 'tres_ambitieux' ? 'danger' : e.goal.status === 'ambitieux' ? 'warn' : 'accent';

  return (
    <div className="space-y-4">
      <PageHeader title="Objectif marathon" subtitle="Estimation recalculée à chaque nouvelle donnée. Votre objectif, lui, ne change que si vous le modifiez." />
      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Temps estimé aujourd’hui" value={e.available ? marathonTime(e.timeSec!) : '—'} sub={e.available ? `fourchette ${marathonTime(e.rangeSec![0])} – ${marathonTime(e.rangeSec![1])}` : 'test nécessaire'} tone="accent" />
          <Stat label="Allure correspondante" value={e.available ? `${pace(e.paceSecPerKm)}/km` : '—'} />
          <Stat label="Allure marathon d’entraînement" value={`${pace(plan.paces.marathonPace)}/km`} sub={plan.paces.confidence === 'provisoire' ? 'provisoire' : undefined} />
          <div>
            <p className="text-xs text-muted">Fiabilité</p>
            <Badge tone={CONF[e.confidence].tone}>{CONF[e.confidence].label}</Badge>
          </div>
        </div>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-muted">
          {e.confidenceReasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        {!e.available && e.provisionalSec && (
          <p className="mt-2 text-sm text-muted">Ordre de grandeur très approximatif d’après votre allure d’endurance : {marathonTime(e.provisionalSec)}. Ce n’est pas une prédiction.</p>
        )}
      </Card>

      <Card title="Votre objectif">
        <p className="font-medium">{goalLabel}</p>
        <div className="mt-2">
          <Notice tone={goalTone}>{e.goal.message}</Notice>
        </div>
        <p className="mt-3 text-sm text-muted">
          Pour le modifier : <a className="text-accent underline" href="#/profil">Profil et paramètres</a>.
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="État de préparation">
          <p className="font-medium">{readiness.label}</p>
          {readiness.status !== 'non_commence' && (
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <div className="mb-1 flex justify-between">
                  <span className="text-muted">Volume réalisé / prévu à ce jour</span>
                  <span className="tabular">
                    {km(readiness.doneKmToDate, 0)} / {km(readiness.plannedKmToDate, 0)}
                  </span>
                </div>
                <ProgressBar value={readiness.doneKmToDate} max={readiness.plannedKmToDate} tone={readiness.doneKmToDate > readiness.plannedKmToDate * 1.15 ? 'warn' : 'ok'} />
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Séances réalisées</span>
                <span className="tabular">{readiness.adherencePct !== null ? `${Math.round(readiness.adherencePct)} %` : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Plus longue sortie depuis le début</span>
                <span className="tabular">{km(readiness.longestDoneKm)} (pic prévu {km(plan.peakLongRunKm)})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Séances à allure marathon réalisées</span>
                <span className="tabular">{readiness.mpSessionsDone}</span>
              </div>
            </div>
          )}
        </Card>
        <Card title="Points forts et points à travailler">
          {readiness.strengths.length === 0 && readiness.improvements.length === 0 && <p className="text-sm text-muted">L’analyse apparaîtra après les premières semaines de programme.</p>}
          {readiness.strengths.length > 0 && (
            <>
              <p className="text-sm font-medium text-ok">Points forts</p>
              <ul className="mb-3 list-disc pl-5 text-sm">
                {readiness.strengths.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
          {readiness.improvements.length > 0 && (
            <>
              <p className="text-sm font-medium text-warn">À travailler</p>
              <ul className="list-disc pl-5 text-sm">
                {readiness.improvements.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Card title="Vos allures d’entraînement">
        <p className="mb-3 text-sm text-muted">
          Base de calcul : {plan.paces.source}
          {plan.paces.vdot ? ` (VDOT ${plan.paces.vdot})` : ''}.
        </p>
        <div className="overflow-x-auto">
          <table className="tabular w-full text-sm">
            <tbody>
              {(['recuperation', 'endurance', 'marathon', 'seuil', 'fractionne', 'vitesse'] as PaceZoneKey[]).map((z) => (
                <tr key={z} className="border-t border-line">
                  <td className="py-1.5 pr-3">{ZONE_LABEL[z]}</td>
                  <td className="py-1.5 pr-3">{paceRange(plan.paces.zones[z])}</td>
                  <td className="py-1.5 text-muted">{plan.paces.hr?.[z] ? `${plan.paces.hr[z]!.min}-${plan.paces.hr[z]!.max} bpm` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {e.references.length > 0 && (
        <Card title="Performances de référence">
          <ul className="tabular divide-y divide-line text-sm">
            {e.references.slice(0, 8).map((r) => (
              <li key={r.performance.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {r.performance.date} · {km(r.performance.distanceM / 1000, 2)} en {hms(r.performance.timeSec)}
                </span>
                <span className="text-muted">
                  VDOT {r.vdot.toFixed(1)} · équivalence brute marathon {marathonTime(r.equivalentSec)}
                </span>
              </li>
            ))}
          </ul>
          <ul className="mt-3 list-disc pl-5 text-xs text-muted">
            {e.modelNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
