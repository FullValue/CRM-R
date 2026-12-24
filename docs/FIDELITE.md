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

Les achats du site donnent des points par les notifications Shopify `orders/paid` et `orders/cancelled` (droit `read_orders`). La carte est reconnue par l'attribut de panier `Carte RDM`, sinon par l'e-mail ou le téléphone.

## Dessins

`lib/fidelite/bande.ts` (route et paquets mystère) et `lib/fidelite/objets.ts` (huile, cire, flacons) servent à la carte Wallet, à la carte en ligne et au site. Wallet n'accepte que des images fixes : la version animée vit sur le site et la carte en ligne.

## Vérifier

```bash
npm test && npm run test:integration && npm run typecheck && npm run lint && npm run build
```

Aperçu du site avec le vrai thème : `node outils/apercu-site/serveur.mjs` (port 3200), CRM sur le port 3100.
