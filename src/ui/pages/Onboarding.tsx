import { useEffect, useMemo, useState } from 'react';
import type { Activity, Experience, GoalType, Performance, Profile, Weekday } from '../../domain/types';
import { RACE } from '../../domain/types';
import { addDays, WEEKDAY_LABELS, WEEKDAY_SHORT } from '../../engine/calendar';
import { LEVEL_LABEL, assessLevel } from '../../engine/level';
import { recentTraining } from '../../engine/load';
import { generatePlan, PHASE_LABEL } from '../../engine/planner';
import { estimateMarathon, performancesFromActivities } from '../../engine/prediction';
import { getKv, setKv } from '../../storage/db';
import { useStore, validateProfileAndGenerate } from '../../state/store';
import { Badge, Button, Card, Choice, cx, Disclaimer, Field, Notice, NumberInput, Select, TextArea, TextInput, Toggle } from '../components';
import { hms, km, marathonTime, pace, parsePace, parseTime } from '../format';

export function emptyProfile(): Profile {
  return {
    age: 0,
    experience: '1a3ans',
    racesDone: { d5k: false, d10k: false, half: false, marathon: false },
    injuries: { recent: false, recurring: false, notes: '' },
    medicalContraindication: false,
    medicalClearance: false,
    current: { runsPerWeek: 0, weeklyKm: 0, longestRecentKm: 0, canRun30min: true, easyPaceSecPerKm: 0 },
    performances: [],
    availability: { sessionsPerWeek: 3, days: [], maxMinutesWeekday: 60, maxMinutesWeekend: 120, longRunDay: 6, strength: true, otherSports: '' },
    goal: { type: 'sans_chrono' },
  };
}

const STEPS = ['Bienvenue', 'Vous', 'Expérience et santé', 'Niveau actuel', 'Performances', 'Disponibilités', 'Objectif', 'Récapitulatif'];

export function Onboarding() {
  const activities = useStore((s) => s.activities);
  const today = useStore((s) => s.today);
  const existing = useStore((s) => s.profile);
  const [step, setStep] = useState(0);
  const [p, setP] = useState<Profile>(() => existing ? structuredClone(existing) : emptyProfile());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (existing) return;
    getKv('onboardingDraft').then((d) => {
      const draft = d as { step: number; p: Profile } | undefined;
      if (draft?.p) {
        setP(draft.p);
        setStep(draft.step ?? 0);
      }
    });
  }, [existing]);
  useEffect(() => {
    void setKv('onboardingDraft', { step, p });
  }, [step, p]);

  const upd = (patch: Partial<Profile>) => setP((x) => ({ ...x, ...patch }));
  const cur = (patch: Partial<Profile['current']>) => setP((x) => ({ ...x, current: { ...x.current, ...patch } }));
  const av = (patch: Partial<Profile['availability']>) => setP((x) => ({ ...x, availability: { ...x.availability, ...patch } }));

  const detected = useMemo(() => {
    const r = recentTraining(activities, today, 4);
    const recent = activities.filter((a) => a.localDate >= addDays(today, -56) && !a.isRace && a.distanceM >= 4000 && a.distanceM <= 16000);
    const paces = recent.map((a) => a.movingTimeSec / (a.distanceM / 1000)).sort((a, b) => a - b);
    const median = paces.length >= 3 ? paces[Math.floor(paces.length / 2)] : null;
    const races = performancesFromActivities(activities);
    return r || median || races.length ? { r, median, races } : null;
  }, [activities, today]);

  const errors = validateStep(step, p);
  const next = () => {
    if (errors.length) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    window.scrollTo({ top: 0 });
  };
  const back = () => setStep((s) => Math.max(0, s - 1));

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await validateProfileAndGenerate(p);
      await setKv('onboardingDraft', null);
      window.location.hash = '#/';
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
      <div className="mb-6">
        <p className="text-sm font-medium text-accent">{existing ? 'Modifier mon profil' : 'Première utilisation'}</p>
        <h1 className="text-2xl font-bold tracking-tight">{STEPS[step]}</h1>
        <div className="mt-3 flex gap-1" aria-label={`Étape ${step + 1} sur ${STEPS.length}`}>
          {STEPS.map((_, i) => (
            <span key={i} className={cx('h-1.5 flex-1 rounded-full', i <= step ? 'bg-accent' : 'bg-line')} />
          ))}
        </div>
      </div>

      <Card>
        <div className="space-y-5">
          {step === 0 && (
            <>
              <p>
                Cette application construit et ajuste votre préparation au <strong>{RACE.name}</strong>, le <strong>dimanche 25 avril 2027 à 9 h 15</strong>.
              </p>
              <p className="text-sm text-muted">
                Avant de proposer le moindre entraînement, le coach a besoin de connaître votre niveau réel, votre santé et vos disponibilités. Comptez 5 minutes. Rien n’est envoyé sur Internet : vos réponses restent sur cet appareil.
              </p>
              <Notice tone="accent" title="Vous avez un compte Strava ou des fichiers de montre ?">
                <p>Importez d’abord vos activités : le questionnaire sera prérempli avec votre volume, votre plus longue sortie et votre allure habituelle.</p>
                <p className="pt-2"><a className="font-medium text-accent underline" href="#/donnees">Importer mes activités</a></p>
              </Notice>
              <Disclaimer />
            </>
          )}

          {step === 1 && (
            <>
              <Field label="Prénom (facultatif)">
                <TextInput value={p.firstName ?? ''} onChange={(e) => upd({ firstName: e.target.value })} autoComplete="given-name" />
              </Field>
              <Field label="Âge" error={p.age && (p.age < 16 || p.age > 90) ? 'Âge entre 16 et 90 ans.' : undefined}>
                <NumberInput value={p.age || undefined} onChange={(v) => upd({ age: v ?? 0 })} min={16} max={90} suffix="ans" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Taille (facultatif)">
                  <NumberInput value={p.heightCm} onChange={(v) => upd({ heightCm: v })} suffix="cm" />
                </Field>
                <Field label="Poids (facultatif)">
                  <NumberInput value={p.weightKg} onChange={(v) => upd({ weightKg: v })} suffix="kg" step={0.5} />
                </Field>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <Field group label="Depuis combien de temps courez-vous régulièrement ?">
                <Choice<Experience>
                  value={p.experience}
                  onChange={(v) => upd({ experience: v })}
                  options={[
                    { value: 'moins6mois', label: 'Moins de 6 mois' },
                    { value: '6a12mois', label: '6 à 12 mois' },
                    { value: '1a3ans', label: '1 à 3 ans' },
                    { value: 'plus3ans', label: 'Plus de 3 ans' },
                  ]}
                />
              </Field>
              <Field group label="Distances déjà courues en compétition">
                <div className="grid grid-cols-2 gap-2">
                  {([['d5k', '5 km'], ['d10k', '10 km'], ['half', 'Semi-marathon'], ['marathon', 'Marathon']] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={p.racesDone[k]} onClick={() => upd({ racesDone: { ...p.racesDone, [k]: !p.racesDone[k] } })} className={cx('rounded-xl border px-3 py-2.5 text-left text-sm font-medium', p.racesDone[k] ? 'border-accent bg-accent-soft' : 'border-line')}>
                      {p.racesDone[k] ? '✓ ' : ''}
                      {l}
                    </button>
                  ))}
                </div>
              </Field>
              <Toggle checked={p.injuries.recent} onChange={(v) => upd({ injuries: { ...p.injuries, recent: v } })} label="Blessure liée à la course dans les 6 derniers mois" />
              <Toggle checked={p.injuries.recurring} onChange={(v) => upd({ injuries: { ...p.injuries, recurring: v } })} label="Blessures ou douleurs qui reviennent régulièrement" hint="Tendinite, périostite, douleur au genou…" />
              <Field label="Précisions utiles (facultatif)">
                <TextArea value={p.injuries.notes} onChange={(e) => upd({ injuries: { ...p.injuries, notes: e.target.value } })} placeholder="Ex. : tendinite d’Achille droite en 2025, guérie" />
              </Field>
              <Toggle checked={p.medicalContraindication} onChange={(v) => upd({ medicalContraindication: v })} label="J’ai une contre-indication médicale connue au sport intensif" hint="Problème cardiaque, respiratoire, traitement particulier…" />
              {p.medicalContraindication && (
                <Notice tone="danger" title="Avis médical indispensable">
                  <p>Une préparation marathon est une charge importante. Le programme ne sera généré qu’après confirmation d’un avis médical favorable.</p>
                  <div className="pt-2">
                    <Toggle checked={p.medicalClearance} onChange={(v) => upd({ medicalClearance: v })} label="Mon médecin m’a autorisé à préparer un marathon" />
                  </div>
                </Notice>
              )}
            </>
          )}

          {step === 3 && (
            <>
              {detected && (
                <Notice tone="accent" title="Données détectées dans vos activités importées">
                  <ul className="list-disc pl-5">
                    {detected.r && <li>{km(detected.r.weeklyKm)} par semaine en moyenne sur 4 semaines, {detected.r.runs.toFixed(1)} sorties par semaine, plus longue sortie {km(detected.r.longestKm)}</li>}
                    {detected.median && <li>Allure médiane de vos footings : {pace(detected.median)}/km</li>}
                  </ul>
                  <div className="pt-2">
                    <Button small variant="primary" onClick={() => cur({ ...(detected.r ? { weeklyKm: Math.round(detected.r.weeklyKm), runsPerWeek: Math.round(detected.r.runs), longestRecentKm: Math.round(detected.r.longestKm * 10) / 10 } : {}), ...(detected.median ? { easyPaceSecPerKm: Math.round(detected.median) } : {}) })}>
                      Utiliser ces valeurs
                    </Button>
                  </div>
                </Notice>
              )}
              <Toggle checked={p.current.canRun30min} onChange={(v) => cur({ canRun30min: v })} label="Je peux courir 30 minutes sans m’arrêter" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Sorties par semaine">
                  <NumberInput value={p.current.runsPerWeek} onChange={(v) => cur({ runsPerWeek: v ?? 0 })} min={0} max={14} />
                </Field>
                <Field label="Kilomètres par semaine" hint="Moyenne des 4 dernières semaines">
                  <NumberInput value={p.current.weeklyKm} onChange={(v) => cur({ weeklyKm: v ?? 0 })} min={0} max={250} suffix="km" />
                </Field>
                <Field label="Plus longue sortie récente" hint="Dans le dernier mois">
                  <NumberInput value={p.current.longestRecentKm} onChange={(v) => cur({ longestRecentKm: v ?? 0 })} min={0} max={60} step={0.5} suffix="km" />
                </Field>
              </div>
              <PaceInput value={p.current.easyPaceSecPerKm} onChange={(v) => cur({ easyPaceSecPerKm: v })} />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="FC au repos (facultatif)" hint="Mesurée le matin au réveil, si vous la connaissez">
                  <NumberInput value={p.current.restingHr} onChange={(v) => cur({ restingHr: v })} min={30} max={110} suffix="bpm" />
                </Field>
                <Field label="FC maximale (facultatif)" hint="Uniquement si elle a été mesurée (test d’effort, effort maximal). Ne l’estimez pas.">
                  <NumberInput value={p.current.maxHr} onChange={(v) => cur({ maxHr: v })} min={120} max={230} suffix="bpm" />
                </Field>
              </div>
              <Field label="Date de votre dernière compétition (facultatif)">
                <TextInput type="date" value={p.current.lastRaceDate ?? ''} max={today} onChange={(e) => cur({ lastRaceDate: e.target.value || undefined })} />
              </Field>
            </>
          )}

          {step === 4 && <PerformancesEditor p={p} setP={setP} today={today} suggestions={detected?.races ?? []} />}

          {step === 5 && <AvailabilityEditor p={p} av={av} />}

          {step === 6 && <GoalEditor p={p} upd={upd} activities={activities} today={today} />}

          {step === 7 && <Summary p={p} today={today} activities={activities} />}

          {errors.length > 0 && step > 0 && (
            <Notice tone="warn">
              {errors.map((e) => (
                <p key={e}>{e}</p>
              ))}
            </Notice>
          )}
          {error && <Notice tone="danger">{error}</Notice>}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          {step > 0 ? (
            <Button variant="ghost" onClick={back}>
              Retour
            </Button>
          ) : (
            <span />
          )}
          {step < STEPS.length - 1 ? (
            <Button variant="primary" onClick={next} disabled={errors.length > 0}>
              {step === 0 ? 'Commencer' : 'Continuer'}
            </Button>
          ) : (
            <Button variant="primary" onClick={finish} disabled={busy || validateAll(p).length > 0}>
              {busy ? 'Génération…' : existing ? 'Valider et recalculer' : 'Valider et générer mon programme'}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

export function PaceInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(value ? pace(value).replace('"', '') : '');
  const parsed = parsePace(text);
  return (
    <Field label="Allure habituelle en footing facile" hint="Format min'sec par km, ex. 6'15. Astuce : durée d’un footing ÷ distance." error={text && !parsed ? 'Allure non reconnue (entre 2\'30 et 15\'00 par km).' : undefined}>
      <div className="flex items-center gap-2">
        <TextInput
          inputMode="numeric"
          placeholder="6'15"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const v = parsePace(e.target.value);
            if (v) onChange(v);
          }}
        />
        <span className="shrink-0 text-sm text-muted">/km</span>
      </div>
    </Field>
  );
}

const DISTANCES = [
  { value: '5000', label: '5 km' },
  { value: '10000', label: '10 km' },
  { value: '21097.5', label: 'Semi-marathon' },
  { value: '42195', label: 'Marathon' },
  { value: 'autre', label: 'Autre distance' },
];

export function PerformancesEditor({ p, setP, today, suggestions }: { p: Profile; setP: (f: (x: Profile) => Profile) => void; today: string; suggestions: Performance[] }) {
  const [dist, setDist] = useState('10000');
  const [other, setOther] = useState<number | undefined>();
  const [time, setTime] = useState('');
  const [date, setDate] = useState('');
  const [kind, setKind] = useState<'course' | 'test'>('course');
  const distanceM = dist === 'autre' ? (other ?? 0) * 1000 : Number(dist);
  const sec = parseTime(time);
  const valid = distanceM >= 1500 && !!sec && sec > 240 && !!date && date <= today;
  const add = () => {
    if (!valid) return;
    setP((x) => ({ ...x, performances: [...x.performances, { id: `perf-${Date.now()}`, date, distanceM, timeSec: sec!, kind, source: 'manuel' }] }));
    setTime('');
    setDate('');
  };
  const notAdded = suggestions.filter((s) => !p.performances.some((x) => x.date === s.date && Math.abs(x.distanceM - s.distanceM) < 200));
  return (
    <>
      <p className="text-sm text-muted">
        Vos meilleures performances <strong>récentes</strong> (moins de 18 mois) servent à calculer vos allures d’entraînement avec le modèle VDOT de Jack Daniels. Sans performance, les allures restent provisoires et un test de terrain sera programmé.
      </p>
      {notAdded.length > 0 && (
        <Notice tone="accent" title="Courses trouvées dans vos activités (marquées « course » sur Strava)">
          {notAdded.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 py-1">
              <span className="text-sm">{s.label} — {km(s.distanceM / 1000, 2)} en {hms(s.timeSec)} ({s.date})</span>
              <Button small onClick={() => setP((x) => ({ ...x, performances: [...x.performances, { ...s, id: `perf-${s.id}` }] }))}>Ajouter</Button>
            </div>
          ))}
        </Notice>
      )}
      {p.performances.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {p.performances.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <span className="tabular">
                {km(x.distanceM / 1000, 2)} en {hms(x.timeSec)} · {x.date} <Badge>{x.kind === 'course' ? 'Course' : 'Test'}</Badge>
              </span>
              <Button small variant="ghost" onClick={() => setP((y) => ({ ...y, performances: y.performances.filter((z) => z.id !== x.id) }))}>
                Retirer
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-3 rounded-xl bg-surface-2 p-3 sm:grid-cols-2">
        <Field label="Distance">
          <Select value={dist} onChange={setDist} options={DISTANCES} />
        </Field>
        {dist === 'autre' && (
          <Field label="Distance (km)">
            <NumberInput value={other} onChange={setOther} step={0.1} suffix="km" />
          </Field>
        )}
        <Field label="Temps" hint="h:mm:ss ou mm:ss" error={time && !sec ? 'Temps non reconnu' : undefined}>
          <TextInput value={time} onChange={(e) => setTime(e.target.value)} placeholder="52:30" inputMode="numeric" />
        </Field>
        <Field label="Date">
          <TextInput type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={(v) => setKind(v as 'course' | 'test')} options={[{ value: 'course', label: 'Compétition' }, { value: 'test', label: 'Test chronométré' }]} />
        </Field>
        <div className="flex items-end">
          <Button onClick={add} disabled={!valid} variant="primary">
            Ajouter la performance
          </Button>
        </div>
      </div>
      {p.performances.length === 0 && <p className="text-sm text-muted">Aucune performance ? Ce n’est pas un problème : continuez.</p>}
    </>
  );
}

export function AvailabilityEditor({ p, av }: { p: Profile; av: (patch: Partial<Profile['availability']>) => void }) {
  const a = p.availability;
  const toggleDay = (d: Weekday) => av({ days: (a.days.includes(d) ? a.days.filter((x) => x !== d) : [...a.days, d]).sort() as Weekday[] });
  return (
    <>
      <Field group label="Nombre de séances de course par semaine" hint="3 est le minimum conseillé pour un marathon, 4 ou 5 sont idéaux.">
        <Choice<number> value={a.sessionsPerWeek} onChange={(v) => av({ sessionsPerWeek: v })} columns={4} options={[2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n} séances` }))} />
      </Field>
      <Field group label="Jours où vous pouvez courir" hint={`Au moins ${a.sessionsPerWeek} jours, idéalement non consécutifs.`}>
        <div className="grid grid-cols-7 gap-1">
          {([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((d) => (
            <button key={d} type="button" aria-pressed={a.days.includes(d)} onClick={() => toggleDay(d)} className={cx('rounded-lg border py-2 text-sm font-medium', a.days.includes(d) ? 'border-accent bg-accent text-white dark:text-slate-950' : 'border-line')}>
              {WEEKDAY_SHORT[d]}
            </button>
          ))}
        </div>
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Temps maximal par séance en semaine">
          <NumberInput value={a.maxMinutesWeekday} onChange={(v) => av({ maxMinutesWeekday: v ?? 0 })} min={20} max={240} step={5} suffix="min" />
        </Field>
        <Field label="Temps maximal le week-end" hint="Détermine la longueur possible de la sortie longue.">
          <NumberInput value={a.maxMinutesWeekend} onChange={(v) => av({ maxMinutesWeekend: v ?? 0 })} min={20} max={300} step={5} suffix="min" />
        </Field>
      </div>
      <Field label="Jour préféré pour la sortie longue">
        <Select value={a.longRunDay === null ? '' : String(a.longRunDay)} onChange={(v) => av({ longRunDay: v === '' ? null : (Number(v) as Weekday) })} options={[{ value: '', label: 'Indifférent' }, ...a.days.map((d) => ({ value: String(d), label: WEEKDAY_LABELS[d] }))]} />
      </Field>
      <Toggle checked={a.strength} onChange={(v) => av({ strength: v })} label="Je peux faire du renforcement musculaire (20-30 min, à la maison)" hint="Fortement conseillé pour limiter le risque de blessure." />
      <Field label="Autres sports pratiqués (facultatif)">
        <TextInput value={a.otherSports} onChange={(e) => av({ otherSports: e.target.value })} placeholder="Vélo le samedi, natation…" />
      </Field>
    </>
  );
}

export function GoalEditor({ p, upd, activities, today }: { p: Profile; upd: (patch: Partial<Profile>) => void; activities: Activity[]; today: string }) {
  const [text, setText] = useState(p.goal.targetTimeSec ? hms(p.goal.targetTimeSec) : '');
  const est = useMemo(() => (p.current.easyPaceSecPerKm ? estimateMarathon(p, activities, performancesFromActivities(activities), today) : null), [p, activities, today]);
  return (
    <>
      <Choice<GoalType>
        value={p.goal.type}
        onChange={(v) => upd({ goal: { type: v, targetTimeSec: v === 'temps' ? p.goal.targetTimeSec : undefined } })}
        columns={1}
        options={[
          { value: 'finir', label: 'Finir le marathon', hint: 'Priorité absolue : arriver au bout, en bonne santé, quitte à marcher un peu.' },
          { value: 'sans_chrono', label: 'Finir en courant, sans objectif chronométrique', hint: 'Une course maîtrisée du début à la fin.' },
          { value: 'temps', label: 'Viser un temps précis', hint: 'Le coach vérifiera que ce temps est réaliste.' },
          { value: 'optimiser', label: 'Optimiser mon temps selon mon niveau', hint: 'L’allure cible suivra votre forme au fil des tests.' },
        ]}
      />
      {p.goal.type === 'temps' && (
        <Field label="Temps visé" hint="Format h:mm (ex. 3:59) ou h:mm:ss">
          <TextInput
            value={text}
            placeholder="4:00"
            onChange={(e) => {
              setText(e.target.value);
              const parts = e.target.value.trim().split(':').map(Number);
              const sec = parts.length === 2 && parts.every(Number.isFinite) ? parts[0] * 3600 + parts[1] * 60 : parseTime(e.target.value);
              upd({ goal: { type: 'temps', targetTimeSec: sec && sec > 2 * 3600 ? sec : undefined } });
            }}
          />
        </Field>
      )}
      {est && (
        <Notice tone={est.goal.status === 'irrealiste' || est.goal.status === 'tres_ambitieux' ? 'danger' : est.goal.status === 'ambitieux' ? 'warn' : 'accent'} title={est.available ? `Estimation actuelle : ${marathonTime(est.timeSec!)} (${marathonTime(est.rangeSec![0])} – ${marathonTime(est.rangeSec![1])})` : 'Pas encore d’estimation fiable'}>
          {est.available ? <p>Allure correspondante : {pace(est.paceSecPerKm)}/km. Confiance : {est.confidence}.</p> : <p>{est.confidenceReasons[0]}</p>}
          {p.goal.type === 'temps' && <p className="font-medium">{est.goal.message}</p>}
        </Notice>
      )}
    </>
  );
}

function Summary({ p, today, activities }: { p: Profile; today: string; activities: Activity[] }) {
  const a = assessLevel(p, today, RACE.date);
  const preview = useMemo(() => {
    try {
      const r = recentTraining(activities, today, 4);
      return { plan: generatePlan({ profile: p, today, recent: r ? { weeklyKm: r.weeklyKm, longestKm: r.longestKm } : undefined, extraPerformances: performancesFromActivities(activities) }), error: null };
    } catch (e) {
      return { plan: null, error: (e as Error).message };
    }
  }, [p, today, activities]);
  const rows: [string, string][] = [
    ['Âge', `${p.age} ans${p.heightCm ? ` · ${p.heightCm} cm` : ''}${p.weightKg ? ` · ${p.weightKg} kg` : ''}`],
    ['Volume actuel', `${p.current.runsPerWeek} sortie(s), ${p.current.weeklyKm} km/semaine, plus longue ${p.current.longestRecentKm} km`],
    ['Allure facile', `${pace(p.current.easyPaceSecPerKm)}/km`],
    ['Performances', p.performances.length ? p.performances.map((x) => `${km(x.distanceM / 1000, 2)} en ${hms(x.timeSec)}`).join(', ') : 'Aucune (test prévu)'],
    ['Disponibilités', `${p.availability.sessionsPerWeek} séances · ${p.availability.days.map((d) => WEEKDAY_SHORT[d]).join(', ')} · ${p.availability.maxMinutesWeekday} min en semaine, ${p.availability.maxMinutesWeekend} min le week-end`],
    ['Objectif', { finir: 'Finir', sans_chrono: 'Finir en courant', temps: `Temps visé : ${p.goal.targetTimeSec ? hms(p.goal.targetTimeSec) : '—'}`, optimiser: 'Optimiser selon le niveau' }[p.goal.type]],
  ];
  return (
    <>
      <dl className="divide-y divide-line rounded-xl border border-line text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-3 gap-2 p-3">
            <dt className="text-muted">{k}</dt>
            <dd className="col-span-2">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-1 text-sm font-medium">
          Niveau retenu : <Badge tone="accent">{LEVEL_LABEL[a.level]}</Badge>
        </p>
        <ul className="list-disc pl-5 text-sm text-muted">
          {a.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
      {preview.plan && (
        <Notice tone="accent" title="Aperçu du programme">
          <p>
            {preview.plan.weeks.length} semaines du {preview.plan.startDate} au 25 avril 2027 : {preview.plan.phases.map((ph) => `${PHASE_LABEL[ph.phase].toLowerCase()} (${ph.endWeek - ph.startWeek + 1} sem.)`).join(', ')}.
          </p>
          <p>
            Volume maximal ≈ {preview.plan.peakKm} km/semaine, sortie longue maximale ≈ {Math.round(preview.plan.peakLongRunKm)} km.
          </p>
        </Notice>
      )}
      {[...a.warnings, ...(preview.plan?.warnings ?? [])].filter((x, i, arr) => arr.indexOf(x) === i).map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}
      {preview.error && <Notice tone="danger">{preview.error}</Notice>}
      <p className="text-sm text-muted">Vérifiez ces informations. Vous pourrez les modifier plus tard dans « Profil » : le programme sera alors recalculé sans perdre votre historique.</p>
    </>
  );
}

function validateStep(step: number, p: Profile): string[] {
  const e: string[] = [];
  if (step === 1 && !(p.age >= 16 && p.age <= 90)) e.push('Indiquez votre âge (16 à 90 ans).');
  if (step === 2 && p.medicalContraindication && !p.medicalClearance) e.push('Un avis médical favorable est nécessaire pour continuer.');
  if (step === 3) {
    if (!p.current.easyPaceSecPerKm) e.push('Indiquez votre allure habituelle en footing facile.');
    if (p.current.weeklyKm > 0 && p.current.runsPerWeek === 0) e.push('Indiquez le nombre de sorties par semaine.');
    if (p.current.restingHr && p.current.maxHr && p.current.restingHr >= p.current.maxHr) e.push('FC de repos supérieure à la FC max : vérifiez.');
  }
  if (step === 5) {
    if (p.availability.days.length < Math.min(p.availability.sessionsPerWeek, 2)) e.push(`Sélectionnez au moins ${Math.min(p.availability.sessionsPerWeek, 2)} jours.`);
    if (p.availability.days.length < p.availability.sessionsPerWeek) e.push(`Vous souhaitez ${p.availability.sessionsPerWeek} séances : sélectionnez au moins autant de jours.`);
  }
  if (step === 6 && p.goal.type === 'temps' && !p.goal.targetTimeSec) e.push('Indiquez le temps visé.');
  return e;
}

function validateAll(p: Profile): string[] {
  return [1, 2, 3, 5, 6].flatMap((s) => validateStep(s, p));
}
