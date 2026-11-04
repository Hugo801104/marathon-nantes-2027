import { Card, Disclaimer, PageHeader } from '../components';

const QA: [string, string][] = [
  ['Pourquoi la plupart des séances sont-elles lentes ?', 'Environ 80 % du temps d’entraînement des coureurs d’endurance se fait à faible intensité. C’est à cette allure que se développent le réseau de capillaires, les mitochondries et la capacité à utiliser les graisses, avec peu de fatigue. Courir ses footings trop vite empêche de récupérer pour les séances clés et augmente le risque de blessure sans bénéfice supplémentaire.'],
  ['Pourquoi une sortie longue chaque semaine ?', 'Le marathon dure plusieurs heures : la sortie longue habitue progressivement les muscles, les tendons et le métabolisme à cette durée. Elle augmente par petites étapes (1,5 à 2 km), recule lors des semaines allégées, et plafonne autour de 3 heures, car au-delà la fatigue et le risque de blessure augmentent plus vite que le bénéfice.'],
  ['Quel est l’intérêt du travail au seuil ?', 'Le seuil est l’intensité au-delà de laquelle le lactate s’accumule rapidement (effort « confortablement difficile », tenable environ une heure en compétition). L’entraîner permet de courir plus vite sans s’essouffler. L’allure marathon se situe juste en dessous : un seuil plus élevé rend directement l’allure marathon plus facile.'],
  ['À quoi sert le fractionné pour un marathon ?', 'Les répétitions proches de la VMA améliorent la consommation maximale d’oxygène, le « plafond » de toutes les allures. Elles restent limitées (environ 8 % du volume hebdomadaire) et sont surtout placées avant la phase spécifique.'],
  ['Pourquoi des semaines allégées ?', 'L’organisme progresse pendant la récupération, pas pendant l’effort. Toutes les 3 à 4 semaines (tous les 3 pour un premier marathon, après 50 ans ou en cas d’antécédents de blessure), le volume baisse d’environ 25 à 30 % pour assimiler le travail et prévenir l’accumulation de fatigue.'],
  ['Pourquoi réduire le volume avant le marathon (affûtage) ?', 'Pendant les 2 à 3 dernières semaines, le volume diminue fortement tandis qu’un peu d’allure marathon est conservé. La fatigue accumulée disparaît plus vite que les adaptations : vous arrivez frais, avec la même forme. Se sentir lourd ou impatient pendant l’affûtage est normal.'],
  ['Comment sont calculées mes allures ?', 'À partir de votre meilleure performance récente (course ou test), avec le modèle VDOT de Jack Daniels, qui relie une performance à un niveau d’aptitude aérobie et en déduit des allures d’entraînement. Une performance de plus de 4 mois est légèrement dévaluée. Sans performance, les allures sont provisoires (déduites de votre allure de footing) et un test de terrain est programmé.'],
  ['Comment est estimé mon temps au marathon ?', 'L’équivalence de Daniels suppose une préparation marathon complète. Les coureurs amateurs ralentissant davantage en fin de marathon, le coach ajoute une marge selon votre volume hebdomadaire réel (de +1 % au-delà de 70 km/semaine à +11 % en dessous de 20 km), +2 % pour un premier marathon et +2 % si votre plus longue sortie est inférieure à 25 km. Le résultat est une fourchette, avec un niveau de confiance.'],
  ['Que fait le coach quand je signale de la fatigue ou une douleur ?', 'Douleur ≥ 4/10 ou persistante : les séances des jours suivants sont remplacées par du repos et un avis médical est conseillé si la douleur dure. Fatigue élevée : la prochaine séance exigeante est reportée ou transformée en footing. Hausse brutale de la charge : les 7 jours suivants sont allégés. Le coach n’augmente jamais la charge parce qu’une séance a été réussie.'],
  ['J’ai manqué des séances : dois-je les rattraper ?', 'Non. Empiler les séances manquées crée un pic de charge, première cause de blessure. Le coach poursuit le programme et, si la semaine précédente est très incomplète, réduit la suivante pour éviter une reprise trop brutale. Après plus de 10 jours d’arrêt, une semaine de reprise en endurance est prévue ; après 3 semaines, un recalcul est proposé.'],
  ['Qu’est-ce que la charge d’entraînement ?', 'Une estimation du stress de chaque séance : durée (minutes) × difficulté ressentie (1 à 10). La somme sur 7 jours est comparée à la moyenne des 4 semaines précédentes (ratio aigu/chronique). Ce ratio est un indicateur d’alerte utilisé en préparation physique, pas une mesure médicale.'],
  ['Comment marquer une séance comme réalisée ?', 'Importez ou synchronisez l’activité : elle est associée automatiquement à la séance du même jour. Sinon, ouvrez la séance et choisissez « J’ai fait cette séance » pour saisir distance et durée. Dans les deux cas, renseignez votre ressenti : c’est lui qui permet l’adaptation du programme.'],
  ['Mes données sont-elles envoyées quelque part ?', 'Non. Tout est stocké dans ce navigateur (IndexedDB). Les seules communications externes sont celles avec Strava, quand vous le décidez, via un service d’authentification qui ne stocke rien. Aucune donnée n’est envoyée à un service d’intelligence artificielle. Exportez régulièrement une sauvegarde JSON.'],
];

export function Guide() {
  return (
    <div className="space-y-4">
      <PageHeader title="Comprendre son entraînement" subtitle="Les principes utilisés par le coach, expliqués simplement." />
      <div className="space-y-2">
        {QA.map(([q, a]) => (
          <Card key={q}>
            <details>
              <summary className="cursor-pointer font-medium">{q}</summary>
              <p className="mt-2 text-sm text-muted">{a}</p>
            </details>
          </Card>
        ))}
      </div>
      <Card title="Limites">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Le programme repose sur des règles reconnues de préparation marathon, mais aucun modèle ne remplace l’écoute de vos sensations.</li>
          <li>Les estimations (temps marathon, charge, fatigue, efficacité) sont des modèles statistiques, présentés avec leur incertitude.</li>
          <li>Le coach ne connaît que ce que vous lui indiquez : plus vos ressentis sont renseignés, plus les adaptations sont pertinentes.</li>
        </ul>
      </Card>
      <Disclaimer />
    </div>
  );
}
