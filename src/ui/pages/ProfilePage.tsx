import { useState } from 'react';
import type { Experience, Profile } from '../../domain/types';
import { assessLevel, LEVEL_LABEL } from '../../engine/level';
import { notify, recalculatePlan, saveProfileOnly, updateSettings, useStore } from '../../state/store';
import { Badge, Button, Card, Choice, Field, Notice, NumberInput, PageHeader, Select, TextArea, TextInput, Toggle } from '../components';
import { AvailabilityEditor, GoalEditor, PaceInput, PerformancesEditor } from './Onboarding';
import { performancesFromActivities } from '../../engine/prediction';

/** Champs dont la modification justifie de proposer un recalcul du programme. */
const IMPACT: (keyof Profile)[] = ['age', 'experience', 'racesDone', 'injuries', 'current', 'performances', 'availability', 'goal'];

export function ProfilePage() {
  const saved = useStore((s) => s.profile)!;
  const plan = useStore((s) => s.plan)!;
  const settings = useStore((s) => s.settings);
  const activities = useStore((s) => s.activities);
  const today = useStore((s) => s.today);
  const [p, setP] = useState<Profile>(() => structuredClone(saved));
  const [busy, setBusy] = useState(false);
  const upd = (patch: Partial<Profile>) => setP((x) => ({ ...x, ...patch }));
  const cur = (patch: Partial<Profile['current']>) => setP((x) => ({ ...x, current: { ...x.current, ...patch } }));
  const av = (patch: Partial<Profile['availability']>) => setP((x) => ({ ...x, availability: { ...x.availability, ...patch } }));
  const changed = IMPACT.filter((k) => JSON.stringify(p[k]) !== JSON.stringify(saved[k]));
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  const level = assessLevel(p, today, plan.raceDate);
  const invalid = !(p.age >= 16 && p.age <= 90) || !p.current.easyPaceSecPerKm || p.availability.days.length < p.availability.sessionsPerWeek || (p.medicalContraindication && !p.medicalClearance);

  const save = async (recalc: boolean) => {
    setBusy(true);
    try {
      await saveProfileOnly(p);
      if (recalc) await recalculatePlan('Recalcul après modification du profil');
      notify('succes', recalc ? 'Profil enregistré et programme recalculé (historique conservé).' : 'Profil enregistré.');
    } catch (e) {
      notify('erreur', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Profil et paramètres" subtitle={<>Niveau évalué : <Badge tone="accent">{LEVEL_LABEL[level.level]}</Badge></>} />

      {dirty && (
        <div className="sticky top-2 z-20">
          <Notice tone={changed.length ? 'warn' : 'accent'} title="Modifications non enregistrées">
            {changed.length > 0 ? <p>Ces changements ont un impact sur le programme. Recalculer reconstruit les semaines à venir (à partir du lundi suivant) ; les semaines passées, vos activités et vos ressentis sont conservés.</p> : <p>Enregistrez vos changements.</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              {changed.length > 0 && (
                <Button small variant="primary" disabled={busy || invalid} onClick={() => save(true)}>
                  Enregistrer et recalculer
                </Button>
              )}
              <Button small disabled={busy || invalid} onClick={() => save(false)}>
                Enregistrer {changed.length > 0 ? 'sans recalculer' : ''}
              </Button>
              <Button small variant="ghost" onClick={() => setP(structuredClone(saved))}>
                Annuler
              </Button>
            </div>
            {invalid && <p className="text-danger">Certaines informations sont incomplètes (âge, allure facile, jours disponibles, avis médical).</p>}
          </Notice>
        </div>
      )}

      <Card title="Données personnelles">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Prénom">
            <TextInput value={p.firstName ?? ''} onChange={(e) => upd({ firstName: e.target.value })} />
          </Field>
          <Field label="Âge">
            <NumberInput value={p.age} onChange={(v) => upd({ age: v ?? 0 })} suffix="ans" />
          </Field>
          <Field label="Taille">
            <NumberInput value={p.heightCm} onChange={(v) => upd({ heightCm: v })} suffix="cm" />
          </Field>
          <Field label="Poids">
            <NumberInput value={p.weightKg} onChange={(v) => upd({ weightKg: v })} suffix="kg" />
          </Field>
        </div>
      </Card>

      <Card title="Expérience et santé">
        <div className="space-y-4">
          <Field label="Expérience">
            <Select value={p.experience} onChange={(v) => upd({ experience: v as Experience })} options={[{ value: 'moins6mois', label: 'Moins de 6 mois' }, { value: '6a12mois', label: '6 à 12 mois' }, { value: '1a3ans', label: '1 à 3 ans' }, { value: 'plus3ans', label: 'Plus de 3 ans' }]} />
          </Field>
          <Toggle checked={p.racesDone.half} onChange={(v) => upd({ racesDone: { ...p.racesDone, half: v } })} label="J’ai déjà couru un semi-marathon" />
          <Toggle checked={p.racesDone.marathon} onChange={(v) => upd({ racesDone: { ...p.racesDone, marathon: v } })} label="J’ai déjà couru un marathon" />
          <Toggle checked={p.injuries.recent} onChange={(v) => upd({ injuries: { ...p.injuries, recent: v } })} label="Blessure dans les 6 derniers mois" />
          <Toggle checked={p.injuries.recurring} onChange={(v) => upd({ injuries: { ...p.injuries, recurring: v } })} label="Blessures récurrentes" />
          <Field label="Précisions">
            <TextArea value={p.injuries.notes} onChange={(e) => upd({ injuries: { ...p.injuries, notes: e.target.value } })} />
          </Field>
          <Toggle checked={p.medicalContraindication} onChange={(v) => upd({ medicalContraindication: v })} label="Contre-indication médicale connue" />
          {p.medicalContraindication && <Toggle checked={p.medicalClearance} onChange={(v) => upd({ medicalClearance: v })} label="Avis médical favorable obtenu" />}
        </div>
      </Card>

      <Card title="Niveau actuel">
        <div className="space-y-4">
          <Toggle checked={p.current.canRun30min} onChange={(v) => cur({ canRun30min: v })} label="Je peux courir 30 minutes sans m’arrêter" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Sorties / semaine">
              <NumberInput value={p.current.runsPerWeek} onChange={(v) => cur({ runsPerWeek: v ?? 0 })} />
            </Field>
            <Field label="Km / semaine">
              <NumberInput value={p.current.weeklyKm} onChange={(v) => cur({ weeklyKm: v ?? 0 })} suffix="km" />
            </Field>
            <Field label="Plus longue sortie récente">
              <NumberInput value={p.current.longestRecentKm} onChange={(v) => cur({ longestRecentKm: v ?? 0 })} step={0.5} suffix="km" />
            </Field>
          </div>
          <PaceInput value={p.current.easyPaceSecPerKm} onChange={(v) => cur({ easyPaceSecPerKm: v })} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="FC au repos">
              <NumberInput value={p.current.restingHr} onChange={(v) => cur({ restingHr: v })} suffix="bpm" />
            </Field>
            <Field label="FC maximale mesurée">
              <NumberInput value={p.current.maxHr} onChange={(v) => cur({ maxHr: v })} suffix="bpm" />
            </Field>
          </div>
          <p className="text-xs text-muted">Une fois le programme lancé, le coach utilise surtout vos données réelles (activités importées) plutôt que ces déclarations.</p>
        </div>
      </Card>

      <Card title="Performances">
        <div className="space-y-4">
          <PerformancesEditor p={p} setP={setP} today={today} suggestions={performancesFromActivities(activities)} />
        </div>
      </Card>

      <Card title="Disponibilités">
        <div className="space-y-4">
          <AvailabilityEditor p={p} av={av} />
        </div>
      </Card>

      <Card title="Objectif">
        <div className="space-y-4">
          <GoalEditor p={p} upd={upd} activities={activities} today={today} />
        </div>
      </Card>

      <Card title="Préférences de l’application">
        <div className="space-y-4">
          <Toggle checked={settings.autoAdapt} onChange={(v) => updateSettings({ autoAdapt: v })} label="Adaptations automatiques" hint="Activé : le coach applique lui-même les allègements (douleur, fatigue, charge), annulables. Désactivé : il les propose et vous décidez. Les changements d’allures et les recalculs sont toujours proposés." />
          <Field group label="Thème">
            <Choice value={settings.theme} onChange={(v) => updateSettings({ theme: v })} columns={3} options={[{ value: 'auto', label: 'Automatique' }, { value: 'clair', label: 'Clair' }, { value: 'sombre', label: 'Sombre' }]} />
          </Field>
          <div>
            <Button onClick={() => recalculatePlan('Recalcul demandé')} disabled={busy}>
              Recalculer le programme maintenant
            </Button>
            <p className="mt-1 text-xs text-muted">Utile après une longue interruption ou si votre niveau a nettement changé. L’historique est conservé.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
