import { useEffect, useState } from 'react';
import type { Activity, Feedback, Session } from '../../domain/types';
import { addDays, daysBetween, formatDateLong, mondayOf, WEEKDAY_LABELS } from '../../engine/calendar';
import { compareSession } from '../../engine/compare';
import { checkMove } from '../../engine/moves';
import { sessionStatus } from '../../engine/matching';
import { PHASE_LABEL } from '../../engine/planner';
import { SESSION_TYPE_LABEL } from '../../engine/workouts';
import { useDerived } from '../../state/derived';
import type { FeedbackInput } from '../../state/store';
import { linkActivity, moveSession, notify, saveFeedback, setSkipped, useStore } from '../../state/store';
import { useRoute } from '../router';
import { Badge, Button, Card, cx, Empty, Field, Modal, Notice, NumberInput, Scale, Select, TextArea, TextInput } from '../components';
import { duration, hms, km, pace, parseTime } from '../format';
import { BlockList, StatusBadge, TYPE_COLOR } from '../session-ui';

export function SessionPage({ id }: { id: string }) {
  const plan = useStore((s) => s.plan)!;
  const today = useStore((s) => s.today);
  const feedback = useStore((s) => s.feedback);
  const activities = useStore((s) => s.activities);
  const adaptations = useStore((s) => s.adaptations);
  const { matches } = useDerived();
  const route = useRoute();
  const s = plan.sessions.find((x) => x.id === id);
  const [fbOpen, setFbOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  useEffect(() => {
    if (route.query.get('ressenti') === '1') setFbOpen(true);
  }, [route.query]);
  if (!s) return <Empty title="Séance introuvable">Elle a peut-être été remplacée lors d’un recalcul du programme.</Empty>;
  const matched = matches.get(s.id);
  const fb = feedback.find((f) => f.sessionId === s.id) ?? (matched ? feedback.find((f) => f.activityId === matched.id) : undefined);
  const status = sessionStatus(s, matched, today, !!fb);
  const week = plan.weeks.find((w) => w.index === s.weekIndex);
  const isRun = s.type !== 'renforcement' && s.type !== 'repos';
  const cmp = matched && isRun ? compareSession(s, matched, fb, plan.paces) : null;
  const ads = adaptations.filter((a) => s.adaptationIds?.includes(a.id) && a.status === 'appliquee');
  const canDo = s.date <= today;

  return (
    <div className="space-y-4">
      <div>
        <a href={`#/planning?s=${s.weekIndex}`} className="text-sm text-accent">
          ← Semaine {s.weekIndex + 1}
        </a>
        <div className="mt-2 flex items-start gap-3">
          <span className={cx('mt-1.5 h-4 w-4 shrink-0 rounded-full', TYPE_COLOR[s.type])} />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{s.title}</h1>
            <p className="text-sm text-muted">
              {formatDateLong(s.date)} · {SESSION_TYPE_LABEL[s.type]}
              {week && ` · phase ${PHASE_LABEL[week.phase].toLowerCase()}`}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              <StatusBadge status={status} />
              {s.optional && <Badge>Facultatif</Badge>}
              {s.movedFrom && <Badge>Déplacée du {s.movedFrom}</Badge>}
            </div>
          </div>
        </div>
      </div>

      {ads.map((a) => (
        <Notice key={a.id} tone={a.severity === 'alerte' ? 'danger' : 'accent'} title={`Séance adaptée — ${a.title}`}>
          <p>{a.reason}</p>
          {a.advice && <p className="font-medium">{a.advice}</p>}
        </Notice>
      ))}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Objectif">
            <p>{s.objective}</p>
            <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div>
                <p className="text-muted">Distance estimée</p>
                <p className="tabular text-lg font-semibold">{isRun ? km(s.distanceKm) : '—'}</p>
              </div>
              <div>
                <p className="text-muted">Durée estimée</p>
                <p className="tabular text-lg font-semibold">{s.durationMin ? duration(s.durationMin) : '—'}</p>
              </div>
              <div>
                <p className="text-muted">Difficulté attendue</p>
                <p className="tabular text-lg font-semibold">
                  {s.expectedRpe[0]}-{s.expectedRpe[1]}/10
                </p>
              </div>
            </div>
          </Card>
          <Card title="Déroulé de la séance">
            <BlockList s={s} paces={plan.paces} />
            {plan.paces.confidence === 'provisoire' && isRun && (
              <p className="mt-3 text-xs text-warn">Allures provisoires (aucune performance chronométrée) : fiez-vous d’abord à l’effort perçu.</p>
            )}
          </Card>
          <Card title="Consignes">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {s.instructions.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </Card>
          <Card title="Pourquoi cette séance ?">
            <p className="text-sm">{s.why}</p>
          </Card>
          {s.original && (
            <Card title="Séance initialement prévue">
              <p className="text-sm text-muted">
                {s.original.title} · {km(s.original.distanceKm)} · {duration(s.original.durationMin)} · le {s.original.date}
              </p>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Réalisation">
            {matched ? (
              <div className="space-y-2 text-sm">
                <p>
                  <a className="font-medium text-accent underline" href={`#/activite/${encodeURIComponent(matched.id)}`}>
                    {matched.name}
                  </a>
                </p>
                <p className="tabular text-muted">
                  {km(matched.distanceM / 1000, 2)} · {hms(matched.movingTimeSec)} · {pace(matched.movingTimeSec / (matched.distanceM / 1000))}/km
                  {matched.avgHr ? ` · FC ${matched.avgHr}` : ''}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted">{canDo ? 'Aucune activité associée pour l’instant.' : 'Séance à venir.'}</p>
            )}
            {fb && (
              <p className="mt-2 text-sm">
                Ressenti : {fb.rpe}/10 · fatigue {fb.fatigue}/5{fb.pain ? ` · douleur ${fb.pain}/10` : ''}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2">
              {canDo && s.type !== 'repos' && (
                <Button variant="primary" onClick={() => setFbOpen(true)}>
                  {fb ? 'Modifier mon ressenti' : matched || s.type === 'renforcement' ? 'Renseigner mon ressenti' : 'J’ai fait cette séance'}
                </Button>
              )}
              {isRun && canDo && (
                <Button onClick={() => setLinkOpen(true)}>{matched ? 'Associer une autre activité' : 'Associer une activité importée'}</Button>
              )}
              {s.date >= today && s.type !== 'course' && <Button onClick={() => setMoveOpen(true)}>Déplacer dans la semaine</Button>}
              {canDo && !matched && s.type !== 'repos' && (
                <Button variant="ghost" onClick={() => setSkipped(s.id, !s.skipped)}>
                  {s.skipped ? 'Annuler « non réalisée »' : 'Je n’ai pas fait cette séance'}
                </Button>
              )}
            </div>
            {s.skipped && <p className="mt-2 text-xs text-muted">Séance marquée non réalisée. Elle ne sera pas rattrapée : c’est voulu.</p>}
          </Card>
          {cmp && (
            <Card title="Prévu / réalisé">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="pb-1 font-medium" />
                    <th className="pb-1 font-medium">Prévu</th>
                    <th className="pb-1 font-medium">Réalisé</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {cmp.rows.map((r) => (
                    <tr key={r.label} className="border-t border-line">
                      <td className="py-1.5 pr-2 text-muted">{r.label}</td>
                      <td className="py-1.5 pr-2">{r.planned}</td>
                      <td className={cx('py-1.5', r.verdict === 'attention' && 'font-semibold text-warn')}>{r.actual}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                {cmp.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <FeedbackModal open={fbOpen} onClose={() => setFbOpen(false)} s={s} matched={matched} existing={fb} />
      <MoveModal open={moveOpen} onClose={() => setMoveOpen(false)} s={s} />
      <LinkModal open={linkOpen} onClose={() => setLinkOpen(false)} s={s} activities={activities} current={matched} />
    </div>
  );
}

const RPE_LABELS: Record<number, string> = {
  1: 'Très, très facile', 2: 'Très facile', 3: 'Facile : conversation aisée', 4: 'Confortable', 5: 'Moyen', 6: 'Un peu difficile', 7: 'Difficile : quelques mots seulement', 8: 'Très difficile', 9: 'Extrêmement difficile', 10: 'Maximal',
};

function FeedbackModal({ open, onClose, s, matched, existing }: { open: boolean; onClose: () => void; s: Session; matched?: Activity; existing?: Feedback }) {
  const isRun = s.type !== 'renforcement';
  const [f, setF] = useState(() => ({
    rpe: existing?.rpe ?? Math.round((s.expectedRpe[0] + s.expectedRpe[1]) / 2),
    fatigue: existing?.fatigue ?? 2,
    pain: existing?.pain ?? 0,
    painLocation: existing?.painLocation ?? '',
    painPersistent: existing?.painPersistent ?? false,
    recovery: existing?.recovery ?? 4,
    compliance: existing?.compliance ?? ('oui' as Feedback['compliance']),
    comment: existing?.comment ?? '',
    durationMin: existing?.durationMin ?? (matched ? Math.round(matched.movingTimeSec / 60) : s.durationMin),
  }));
  const [manualKm, setManualKm] = useState<number | undefined>(s.distanceKm || undefined);
  const [manualHr, setManualHr] = useState<number | undefined>();
  const [testDist, setTestDist] = useState<number | undefined>(s.type === 'test' ? (s.blocks.find((b) => b.kind === 'corps')?.distanceM ?? 0) / 1000 || undefined : undefined);
  const [testTime, setTestTime] = useState('');
  const [busy, setBusy] = useState(false);
  const needManual = isRun && !matched;
  const isTest = s.type === 'test';
  const is30 = isTest && !!s.blocks.find((b) => b.kind === 'corps')?.durationSec;
  const testSec = is30 ? 1800 : parseTime(testTime);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const submit = async () => {
    setBusy(true);
    const input: FeedbackInput = {
      date: s.date,
      sessionId: s.id,
      activityId: matched?.id,
      ...f,
      painLocation: f.pain > 0 ? f.painLocation : undefined,
      manual: needManual && manualKm ? { distanceKm: manualKm, durationMin: f.durationMin, avgHr: manualHr } : undefined,
      testResult: isTest && testDist && testSec ? { distanceM: testDist * 1000, timeSec: testSec } : undefined,
    };
    await saveFeedback(input);
    setBusy(false);
    onClose();
    notify(f.pain >= 4 ? 'erreur' : 'succes', f.pain >= 4 ? 'Douleur enregistrée : les prochaines séances ont été suspendues. Consultez si la douleur persiste.' : 'Ressenti enregistré. Le coach a mis à jour son analyse.');
  };

  return (
    <Modal open={open} onClose={onClose} title={`Après la séance — ${s.title}`}>
      <div className="space-y-4">
        {needManual && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-surface-2 p-3 sm:grid-cols-3">
            <p className="text-sm sm:col-span-3">Aucune activité importée pour ce jour : saisissez vos données (ou importez/synchronisez d’abord votre sortie).</p>
            <Field label="Distance">
              <NumberInput value={manualKm} onChange={setManualKm} step={0.1} suffix="km" />
            </Field>
            <Field label="Durée">
              <NumberInput value={f.durationMin} onChange={(v) => set('durationMin', v ?? 0)} suffix="min" />
            </Field>
            <Field label="FC moyenne">
              <NumberInput value={manualHr} onChange={setManualHr} suffix="bpm" />
            </Field>
          </div>
        )}
        {isTest && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-accent-soft p-3 sm:grid-cols-2">
            <p className="text-sm sm:col-span-2">Résultat du test (effort chronométré uniquement, sans l’échauffement) :</p>
            <Field label={is30 ? 'Distance parcourue en 30 min' : 'Distance du test'}>
              <NumberInput value={testDist} onChange={setTestDist} step={0.01} suffix="km" />
            </Field>
            {!is30 && (
              <Field label="Temps" hint="mm:ss ou h:mm:ss">
                <TextInput value={testTime} onChange={(e) => setTestTime(e.target.value)} placeholder="24:30" />
              </Field>
            )}
          </div>
        )}
        <div>
          <p className="mb-1 text-sm font-medium">Difficulté ressentie (1-10)</p>
          <Scale value={f.rpe} onChange={(v) => set('rpe', v)} labels={RPE_LABELS} />
          <p className="mt-1 text-xs text-muted">Attendu pour cette séance : {s.expectedRpe[0]}-{s.expectedRpe[1]}/10</p>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Fatigue générale</p>
          <Scale value={f.fatigue} onChange={(v) => set('fatigue', v)} min={1} max={5} labels={{ 1: 'Très frais', 2: 'Frais', 3: 'Un peu fatigué', 4: 'Fatigué', 5: 'Épuisé' }} />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Douleur (0 = aucune)</p>
          <Scale value={f.pain} onChange={(v) => set('pain', v)} min={0} max={10} />
          {f.pain > 0 && (
            <div className="mt-2 space-y-2">
              <TextInput value={f.painLocation} onChange={(e) => set('painLocation', e.target.value)} placeholder="Où ? (genou droit, mollet gauche…)" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={f.painPersistent} onChange={(e) => set('painPersistent', e.target.checked)} /> Déjà présente lors des séances précédentes
              </label>
            </div>
          )}
          {f.pain >= 4 && <Notice tone="danger">Une douleur de cette intensité impose d’arrêter la course. Les séances des prochains jours seront remplacées par du repos. Consultez un professionnel de santé si elle persiste plus de 48-72 h, vous fait boiter ou s’accompagne d’un gonflement.</Notice>}
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Récupération depuis la séance précédente</p>
          <Scale value={f.recovery} onChange={(v) => set('recovery', v)} min={1} max={5} labels={{ 1: 'Très mauvaise', 2: 'Mauvaise', 3: 'Moyenne', 4: 'Bonne', 5: 'Excellente' }} />
        </div>
        <Field label="Consignes respectées ?">
          <Select value={f.compliance} onChange={(v) => set('compliance', v as Feedback['compliance'])} options={[{ value: 'oui', label: 'Oui' }, { value: 'partiel', label: 'En partie' }, { value: 'non', label: 'Non (séance non terminée ou très différente)' }]} />
        </Field>
        {!needManual && (
          <Field label="Durée retenue pour la charge" hint="Durée en mouvement, échauffement compris.">
            <NumberInput value={f.durationMin} onChange={(v) => set('durationMin', v ?? 0)} suffix="min" />
          </Field>
        )}
        <Field label="Commentaire (facultatif)">
          <TextArea value={f.comment} onChange={(e) => set('comment', e.target.value)} placeholder="Conditions, sensations, alimentation…" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" onClick={submit} disabled={busy || (needManual && (!manualKm || !f.durationMin)) || f.durationMin <= 0}>
            Enregistrer
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function MoveModal({ open, onClose, s }: { open: boolean; onClose: () => void; s: Session }) {
  const plan = useStore((st) => st.plan)!;
  const today = useStore((st) => st.today);
  const monday = mondayOf(s.date);
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => addDays(monday, d));
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title="Déplacer la séance">
      <p className="mb-3 text-sm text-muted">Seuls les jours de la même semaine sont proposés. Le coach refuse un déplacement qui placerait deux séances exigeantes à moins de 48 h.</p>
      <div className="space-y-2">
        {days.map((d) => {
          const c = d === s.date ? { ok: false, reason: 'Jour actuel' } : checkMove(plan, s.id, d, today);
          return (
            <button
              key={d}
              type="button"
              disabled={!c.ok}
              onClick={async () => {
                try {
                  await moveSession(s.id, d);
                  onClose();
                  notify('succes', 'Séance déplacée.');
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
              className={cx('flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm', c.ok ? 'border-line hover:border-accent' : 'border-line opacity-50')}
            >
              <span className="font-medium">{WEEKDAY_LABELS[daysBetween(monday, d)]} {d.slice(8)}/{d.slice(5, 7)}</span>
              <span className="text-xs text-muted">{c.ok ? (c.swapWith ? `échange avec « ${c.swapWith.title} »` : 'disponible') : c.reason}</span>
            </button>
          );
        })}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </Modal>
  );
}

function LinkModal({ open, onClose, s, activities, current }: { open: boolean; onClose: () => void; s: Session; activities: Activity[]; current?: Activity }) {
  const near = activities.filter((a) => Math.abs(daysBetween(a.localDate, s.date)) <= 3);
  return (
    <Modal open={open} onClose={onClose} title="Associer une activité">
      {near.length === 0 && <p className="text-sm text-muted">Aucune activité importée à moins de 3 jours de cette séance.</p>}
      <div className="space-y-2">
        {near.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={async () => {
              await linkActivity(s.id, a.id);
              onClose();
            }}
            className={cx('w-full rounded-xl border p-3 text-left text-sm hover:border-accent', current?.id === a.id ? 'border-accent bg-accent-soft' : 'border-line')}
          >
            <span className="font-medium">{a.localDate} · {a.name}</span>
            <span className="tabular block text-xs text-muted">
              {km(a.distanceM / 1000)} · {hms(a.movingTimeSec)}
            </span>
          </button>
        ))}
        {current && (
          <Button
            variant="ghost"
            onClick={async () => {
              await linkActivity(s.id, undefined);
              await setSkipped(s.id, true);
              onClose();
            }}
          >
            Dissocier (séance non réalisée)
          </Button>
        )}
      </div>
    </Modal>
  );
}
