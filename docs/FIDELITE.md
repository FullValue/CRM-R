# Carte de fidélité

Espace « Carte de fidélité » du CRM, fenêtre d'inscription du site RDM (thème Shopify) et cartes Wallet.

## Règles

- 1 € dépensé = 1 point (réglable). Les points ne se dépensent pas : ils font avancer vers les cadeaux.
- Cadeaux par défaut : 100 huile, 250 cire, 500 10 ml Maison Maya, 1 000 parfum mystère 50 ml. Modifiables dans « Points et cadeaux » ; le site, la carte en ligne et les cartes déjà installées suivent.
- Après le dernier cadeau, un nouveau tour repart avec les points en surplus.
- Une vente annulée retire ses points et les cadeaux non remis qu'elle avait débloqués.
- Messages commerciaux : seulement aux clients qui ont accepté, entre 9 h et 20 h.

## Où ça se passe

| Besoin | Écran |
| --- | --- |
| Clients inscrits | `/fidelite` |
| Scanner, ajouter un achat, remettre un cadeau | `/fidelite/scan`, `/pm/carte`, `/vendeur/carte` |
| Scanner pendant une vente | `/pm/ventes/nouvelle`, `/pm/livraisons`, `/vendeur/ventes` |
| Notifications et scénarios | `/fidelite/notifications` |
| Points, cadeaux, textes du site | `/fidelite/reglages` |
| Carte du client | `/carte/<lien secret>` |

## Mise en service

1. **Connexion du CRM.** Avec `CRM_SANS_CONNEXION=1`, les inscriptions sont refusées en production : les fiches contiennent des noms, téléphones et e-mails. Il faut retirer cette variable.
2. **Variables** (Vercel, environnement Production) : `CRM_URL_PUBLIQUE` et les `APPLE_WALLET_*`. Ne jamais changer `CHIFFREMENT_CLE`.
3. **Déploiement** : fusion dans `main`. La migration `20261224100000_carte_fidelite` ne fait qu'ajouter des tables.
4. **Site** : publier le thème, puis Personnaliser > Réglages du thème > Carte de fidélité : adresse du CRM, puis activer.

### Apple Wallet

- Identifiant : `pass.com.rdmparfumerie.fidelite`, équipe `4692QV62N6`.
- Certificat « RDM Fidelite », **expire le 23 janvier 2028**. À renouveler avant : sans lui, plus de nouvelles cartes ni de mises à jour.
- `APPLE_WALLET_CERTIFICAT`, `APPLE_WALLET_CLE`, `APPLE_WALLET_WWDR` (autorité G4) : fichiers PEM encodés en base64. La clé privée ne va jamais dans le dépôt.

### Google Wallet

Créer un compte émetteur (pay.google.com/business/console), activer l'API Google Wallet, créer un compte de service et l'inviter comme utilisateur. Remplir `GOOGLE_WALLET_EMETTEUR_ID` et `GOOGLE_WALLET_COMPTE_SERVICE` (JSON en base64).

### E-mails

`RESEND_API_KEY` et `FIDELITE_EMAIL_EXPEDITEUR`, avec un domaine d'envoi vérifié chez Resend.

### Commandes du site

Tous les quarts d'heure, la tâche planifiée relit les commandes modifiées (`lib/fidelite/commandes-site.ts`) et met les points en accord avec le montant payé : articles seulement, remises déduites, sans la livraison. Une commande remboursée ou annulée rend ses points. Rejouer une commande ne crédite jamais deux fois.

- **À faire une fois** : ajouter `read_orders` à l'app Shopify « CRM RDM » (Dev Dashboard, nouvelle version, puis accord sur la boutique) et déclarer l'accès aux données client protégées. Les commandes passées depuis la première carte, dans la limite de 60 jours, sont alors rattrapées, et le panier du site affiche la carte et la jauge.
- **Un seul champ dans le panier** (tiroir et page) : « Code promo ou carte de fidélité ». Il reconnaît un numéro de carte, sinon il l'essaie comme code promo Shopify. Toujours visible ; la jauge et les points annoncés, eux, attendent que le relevé des commandes marche. Le champ de code promo de la page de paiement Shopify n'accepte pas le numéro de carte.
- **Carte noire dans le panier** : la même route animée que la carte, dessinée par `/api/public/fidelite/route-cadeaux?points=N` avec les points d'après la commande.
- **Client reconnu** : sur téléphone, la barre l'accueille dès l'arrivée avec ses points. Le site le reconnaît par la carte créée sur cet appareil, par « Mes points sur le site RDM » au dos de la carte Wallet (`#carte=<jeton>`, adresse du site : `SITE_URL_PUBLIQUE`), ou par « J'ai déjà une carte » et son numéro. Un site ne peut pas lire le Wallet lui-même.
- **Deux cartes dans le même iPhone** : repérées par l'identifiant que l'iPhone donne au service Wallet (`lib/fidelite/doublons.ts`). Le client peut n'en garder qu'une : les points passent sur la plus ancienne, l'autre est bloquée. Une carte qui a déjà eu un cadeau est toujours gardée ; si les deux en ont eu, rien n'est proposé.
- **Carte reconnue** par le numéro joint au panier (attribut `Carte RDM`), sinon par l'e-mail ou le téléphone si la formule Shopify les donne. Un achat direct par Apple Pay depuis la fiche produit ne passe pas par le panier : sans e-mail lisible, ses points s'ajoutent à la main.
- **État** : Points et cadeaux > Raccordements > « Commandes du site ».

### Ajout à Apple Wallet

Safari ne dit pas à la page que la carte est ajoutée. L'iPhone, lui, s'inscrit auprès du CRM : le site interroge `/api/public/fidelite/carte/<jeton>/wallet` après l'appui, puis affiche le remerciement.

## Dessins

`lib/fidelite/bande.ts` (route et paquets mystère) et `lib/fidelite/objets.ts` (huile, cire, flacons) servent à la carte Wallet, à la carte en ligne et au site. Wallet n'accepte que des images fixes : la version animée vit sur le site et la carte en ligne.

## Vérifier

```bash
npm test && npm run test:integration && npm run typecheck && npm run lint && npm run build
```

Aperçu du site avec le vrai thème : `node outils/apercu-site/serveur.mjs` (port 3200), CRM sur le port 3100.

## Au clic sur une notification

Apple et Google ouvrent toujours la carte, jamais un site : on ne peut pas changer ça. La dernière offre (campagne, message direct ou relance, 30 jours au plus) est donc écrite devant la carte, et au dos avec un lien `…/#offre=<jeton>`. Ce lien ouvre le site sur la fenêtre de l'offre, avec un message WhatsApp déjà écrit. Sur le site, la barre d'un client reconnu annonce aussi l'offre tant qu'il ne l'a pas ouverte. Règle : `lib/fidelite/offres.ts`.
