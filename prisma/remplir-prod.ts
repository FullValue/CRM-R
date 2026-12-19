/**
 * Remplit UNE fois la base de production avec le jeu de démonstration :
 * catalogue Parfumerie Mobile du fichier fournisseur Vanora, et données
 * fictives (stocks, ventes, tournée, zones, trésorerie, Maya, Amari).
 *
 * Appelé par le build de production (prisma/generer-client.mjs) quand
 * CRM_DEMO_PROD n'est pas « 0 ». Ne fait rien si le repère « demo.prod » est
 * présent (seuls les compléments, chacun sous son propre repère, sont alors
 * installés) ou si le catalogue Parfumerie Mobile contient déjà des références
 * (données réelles saisies). Aucun compte administrateur de démonstration :
 * voir le mode production de prisma/seed.ts.
 */
import { prisma } from "../lib/db";
import { remplirDemo } from "./seed";
import { enrichirLots } from "./demo-lots";
import { completerFiches } from "./fiches-produits";
import { synchroniserCatalogueMaya } from "./catalogue-maya";
import { convertirCatalogueAmari } from "./catalogue-amari";
import { creerComptesEquipe } from "./comptes-equipe";
import { poserCoutsMayaRdm } from "./couts-maya-rdm";
import { passerEnIdfOise } from "./zones-idf-oise";
import { corrigerAmortissementCrm } from "./amortissement-crm";
import { fusionnerByron, importerCommandePm, rattacherByron, reprendreStockPm, ajouterArticlesSite, corrigerMarquesPm } from "./commande-pm";
import { rangerCatalogueSansMarque } from "./catalogue-sans-marque";
import { creerSansMarque, effacerVentesClientsMaya, remettreAZero, retirerJasminDeMinuit, retirerZonesLyon } from "./remise-a-zero";

const REPERE = "demo.prod";

async function principal() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) {
    // Démonstration de base déjà là : seuls les compléments ajoutés depuis
    // (lots, testeurs, amortissements) s'installent, une seule fois chacun.
    await enrichirLots();
    await completerFiches();
    return;
  }
  const references = await prisma.reference.count({ where: { activiteId: "pm" } });
  if (references > 0) {
    console.log(`Catalogue Parfumerie Mobile non vide (${references} références) : démonstration non installée.`);
    return;
  }
  console.log("Installation de la démonstration en production…");
  await remplirDemo({ production: true });
  await prisma.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
  console.log("Démonstration installée.");
}

principal()
  // Catalogue Maison Maya du site : appliqué une fois, quelle que soit la branche.
  .then(() => synchroniserCatalogueMaya())
  // Démonstration Amari : bougies et savons convertis en parfums, une fois.
  .then(() => convertirCatalogueAmari())
  // Commande Parfumerie Mobile du 02/12/2026 : appliquée une fois.
  .then(() => importerCommandePm())
  .then(() => fusionnerByron())
  .then(() => rattacherByron())
  // Comptes de l'équipe (Admin, Raphaël, Samuel) : créés une fois.
  .then(() => creerComptesEquipe())
  // Coûts de production réels de Maison Maya (RDM Fragrances) : posés une fois.
  .then(() => poserCoutsMayaRdm())
  // Zone de chalandise Île-de-France et Oise : ventes de démonstration déplacées une fois.
  .then(() => passerEnIdfOise())
  // Investissement CRM et site : 2 400 € (une fois).
  .then(() => corrigerAmortissementCrm())
  // Remise à zéro du 19/12/2026 (Amari, Parfumerie Mobile, stock Maya) : une fois.
  .then(() => remettreAZero())
  // Espace « Sans marque », sur le modèle d'Amari : créé une fois.
  .then(() => creerSansMarque())
  // Anciennes zones lyonnaises (inactives) : retirées une fois.
  .then(() => retirerZonesLyon())
  // Référence Maison Maya « Jasmin de Minuit » : retirée une fois.
  .then(() => retirerJasminDeMinuit())
  // Maison Maya : commandes et clients effacés, une fois.
  .then(() => effacerVentesClientsMaya())
  // Catalogue Sans marque : une fiche par parfum, formats 50 ml et 10 ml (une fois).
  .then(() => rangerCatalogueSansMarque())
  // Stock réel Parfumerie Mobile (liste du 02/12, réenregistrée après la remise à zéro) : une fois.
  .then(() => reprendreStockPm())
  // Autres articles du site RDM, une pièce par format, sans prix d'achat : une fois.
  .then(() => ajouterArticlesSite())
  // Nota Sugar et Daiquiri : marques remises après un appariement Vanora erroné (une fois).
  .then(() => corrigerMarquesPm())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
