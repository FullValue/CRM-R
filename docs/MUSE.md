# Muse, l'assistant branché au CRM

Raphaël et Samuel parlent chacun à leur Muse (assistant de Meta). Un connecteur MCP, `POST /api/mcp`, lui permet de lire tout le CRM et d'y écrire en deux temps.

## Connecter une Muse

1. Se connecter au CRM en direction, avec le mot de passe ou le code provisoire. Une clé continue de marcher après la fin du code : elle se coupe sur la page Muse.
2. **Administration → Muse → Connecter une Muse**, choisir la personne. Cocher « campagnes » pour Raphaël seulement.
3. Copier le message affiché et l'envoyer à cette Muse. La clé n'est montrée qu'une fois.
4. Vérifier : lui demander le tableau de bord, puis une petite vente, et la retrouver dans Administration → Muse.

Clé perdue ou téléphone volé : **Couper**, l'accès s'arrête aussitôt. Désactiver le compte d'une personne coupe aussi sa Muse.

## Règles (décidées le 27/12/2026)

| Sujet | Règle |
|---|---|
| Lecture | Les quatre espaces et la fidélité, coûts, marges et trésorerie compris. Jamais les comptes, mots de passe, codes PIN, clés Shopify |
| Coordonnées des clients | Masquées en partie partout (`lib/agent/masque.ts`). Recherche possible par numéro ou e-mail complet |
| Écriture | Tout le quotidien. Aucune suppression définitive : on annule ou on corrige |
| Validation | Récapitulatif, « oui » de la personne, puis `confirmer`. Le CRM ne voit pas la conversation : c'est Muse qui atteste du « oui » |
| Demande floue | Le CRM refuse et renvoie les choix ; Muse demande |
| Demande inhabituelle | Statut `A_RECTIFIER` : corriger, ou confirmer clairement la valeur. Seuils dans `lib/agent/seuils.ts` |
| Campagnes | Muse de Raphaël seulement, une par 24 h, clients ayant accepté les messages |
| Signature | Saisi par « Muse de Samuel », vendeur Samuel |

## Pourquoi un récapitulatif est fiable

- L'opération est **vraiment exécutée puis annulée** (`enEssai`, `lib/db.ts`) : le récapitulatif montre son effet exact, contrôles du CRM compris.
- À la confirmation, elle est rejouée dans une transaction unique. Si l'effet n'est plus le même (stock, prix, fiche), rien n'est écrit et il faut refaire la demande.
- Un code sert une fois, pendant 10 minutes, pour la Muse qui l'a demandé. Confirmer deux fois ne crée pas de doublon.
- Une demande identique à une autre enregistrée depuis moins de 30 minutes est signalée.

## Ajouter un outil

Une fiche dans `lib/agent/lecture.ts` ou `lib/agent/ecriture.ts`. Une écriture appelle un service de `lib/services/` (jamais la base directement) et n'envoie rien elle-même : les messages passent par `suites`. Tests : `tests/integration/agent.test.ts`.
