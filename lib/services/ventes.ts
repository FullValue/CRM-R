import { erreurReglements, lireReglements } from "@/lib/paiement";
import { prisma, estDoublon, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { lireReglages } from "@/lib/reglages";
import { rentabiliteVente } from "@/lib/calcul/vente";
import { valeurAuJour } from "@/lib/calcul/valeurAuJour";
import { coutDecanteCents, resteDecantableMl, volumeTesteurMl } from "@/lib/calcul/decantes";
import { aujourdhui, estDateIso } from "@/lib/dates";
import { CANAUX, ESPACES_VENDUS_PM, MARQUES_MAISON, emplacementParDefaut, estEmplacement, estMarqueMaison, estMoyenPaiementPropose, type Emplacement, type EspaceId } from "@/lib/domaine";
import { coutsTesteurs } from "@/lib/requetes/couts-testeurs";
import type { UtilisateurCourant } from "@/lib/auth/acces";
import { appliquerMouvement, planifierAjustementShopify } from "./stock";
import { consommerFifo, coutImpute, libererConsommations } from "./lots";
import { ErreurMetier } from "./resultat";
import { ficheDeVente } from "./clients";
import { alignerPointsVente } from "@/lib/fidelite/cartes";
import { auProrata, clesPanier, cleVente, repartirReglements, vientDuMobile } from "@/lib/ventes-mobile";

export const ESPACE_VENTES = "pm";

export const TYPES_VENTE = { COMPLET: "Parfum testeur", BLISTER: "Parfum blister", DECANTE: "Décante" } as const;
export type TypeVente = keyof typeof TYPES_VENTE;

/**
 * Ligne saisie. Pour une décante (`type: "DECANTE"`), `testeurId` désigne le
 * testeur prélevé, `decanteMl` la quantité en millilitres et `prixUnitaireCents`
 * le prix de la décante ; `formatId` est ignoré (repris du testeur).
 */
export type LigneSaisie = { formatId: string; quantite: number; prixUnitaireCents: number | null; type?: TypeVente; testeurId?: string | null; decanteMl?: number | null };

export type SaisieVente = {
  cleIdempotence: string;
  client: string;
  /** Fiche client choisie dans la liste (sinon retrouvée ou créée d'après le nom). */
  clientId?: string | null;
  commentaire?: string;
  dateVente: string;
  canal: string;
  vendeurId?: string;
  zoneId: string | null;
  zoneProvenance: "PROPOSEE" | "SAISIE" | "NON_RENSEIGNEE";
  lignes: LigneSaisie[];
  coutCommandeCents?: number | null;
  regleeLe?: string | null;
  moyenPaiement?: string | null;
  /** Paiement en plusieurs moyens : moyenPaiement vaut alors MIXTE. */
  reglements?: { moyen: string; montantCents: number }[] | null;
  /** Ville de la vente, retrouvée d'après la position du vendeur. */
  ville?: string | null;
  lieuDepart?: string | null;
  lieuArrivee?: string | null;
  /** Parfumerie Mobile : stock puisé au dépôt ou dans le camion (défaut selon le canal). */
  sourceStock?: Emplacement | null;
  livraison?: { etat: string; date?: string | null; creneau?: string | null; ville?: string | null } | null;
};

/** Coût unitaire applicable maintenant : prix de touche du format, sinon de la référence (FIN-01). */
export async function coutApplicable(tx: Tx, referenceId: string, formatId: string, instant = new Date()) {
  const lignes = await tx.prixTouche.findMany({ where: { referenceId } });
  const duFormat = valeurAuJour(lignes.filter((l) => l.formatId === formatId), instant);
  if (duFormat) return { coutUnitaireCents: duFormat.coutCents, coutSource: "FORMAT" as const };
  const deRef = valeurAuJour(lignes.filter((l) => l.formatId === null), instant);
  if (deRef) return { coutUnitaireCents: deRef.coutCents, coutSource: "REFERENCE" as const };
  return { coutUnitaireCents: null, coutSource: "ABSENT" as const };
}

/**
 * Où revient un article corrigé, annulé ou supprimé : le camion n'existe que
 * pour les articles de la Parfumerie Mobile ; un parfum d'une marque maison
 * retourne au stock de sa marque.
 */
function lieuArticle(activiteFormat: string, sourceStock: string): Emplacement {
  return !estMarqueMaison(activiteFormat) && estEmplacement(sourceStock) ? sourceStock : "DEPOT";
}

/** Coût des articles de marques maison, où qu'ils soient vendus : lot, sinon coût de revient ou de production de la marque. */
async function coutsMarquesMaison(formatIds: string[]) {
  const formats = await prisma.format.findMany({ where: { id: { in: formatIds }, activiteId: { in: [...MARQUES_MAISON] } }, select: { id: true, activiteId: true } });
  const parMarque = await Promise.all(MARQUES_MAISON.map((m) => coutsTesteurs(m, formats.filter((f) => f.activiteId === m).map((f) => f.id))));
  return new Map(parMarque.flatMap((c) => [...c]));
}

const PREFIXES: Record<EspaceId, string> = { pm: "V", maya: "M", amari: "A", sansmarque: "S" };

async function prochainNumero(tx: Tx, dateVente: string, espace: EspaceId) {
  const annee = dateVente.slice(0, 4);
  const cle = `vente-${espace}-${annee}`;
  const c = await tx.compteur.upsert({ where: { cle }, create: { cle, valeur: 1 }, update: { valeur: { increment: 1 } } });
  return `${PREFIXES[espace]}${annee.slice(2)}-${String(c.valeur).padStart(5, "0")}`;
}

/**
 * Impute chaque ligne de la vente à ses lots (FIFO) et fige le coût issu des
 * lots ; la part hors lot garde le prix de touche. Recalcule ensuite la
 * rentabilité de la vente.
 */
async function imputerLots(tx: Tx, venteId: string, coutCommandeCents: number | null) {
  const lignes = await tx.ligneVente.findMany({ where: { venteId } });
  for (const l of lignes) {
    // Une décante ne sort aucune unité du stock : rien à imputer aux lots.
    if (l.typeVente === "DECANTE") continue;
    const r = await consommerFifo(tx, l.formatId, l.quantite, { ligneVenteId: l.id }, l.coutUnitaireCents);
    if (r.lots) await tx.ligneVente.update({ where: { id: l.id }, data: { coutUnitaireCents: r.coutUnitaireCents, coutSource: r.coutUnitaireCents === null ? "ABSENT" : "LOT" } });
  }
  const r = rentabiliteVente(await tx.ligneVente.findMany({ where: { venteId } }), coutCommandeCents);
  await tx.vente.update({ where: { id: venteId }, data: { montantCents: r.montantCents, coutCents: r.coutCents, coutSource: r.coutSource } });
  return r;
}

function valider(s: SaisieVente, reglages: Awaited<ReturnType<typeof lireReglages>>, zoneExigible: boolean) {
  const champs: Record<string, string> = {};
  if (!s.cleIdempotence || s.cleIdempotence.length < 8) champs.cle = "Identifiant de tentative manquant.";
  if (!s.client || s.client.length < 2) champs.client = "Indiquez le nom ou le libellé du client.";
  if (s.client.length > 120) champs.client = "120 caractères au maximum.";
  if ((s.commentaire ?? "").length > 500) champs.commentaire = "500 caractères au maximum.";
  if (!estDateIso(s.dateVente)) champs.dateVente = "Date de vente invalide.";
  else if (s.dateVente > aujourdhui()) champs.dateVente = "La date de vente ne peut pas être dans le futur.";
  if (s.lignes.length === 0) champs.lignes = "Ajoutez au moins un article.";
  s.lignes.forEach((l, i) => {
    if (l.type === "DECANTE") {
      if (!l.testeurId) champs[`ligne-${i}-format`] = "Choisissez le testeur prélevé.";
      if (!Number.isInteger(l.decanteMl) || (l.decanteMl ?? 0) < 1 || (l.decanteMl ?? 0) > 500) champs[`ligne-${i}-quantite`] = "Quantité en ml, entière et positive.";
      if (l.prixUnitaireCents === null || !Number.isInteger(l.prixUnitaireCents) || l.prixUnitaireCents < 0) champs[`ligne-${i}-prix`] = "Indiquez le prix de la décante.";
      return;
    }
    if (!l.formatId) champs[`ligne-${i}-format`] = "Choisissez une référence et un format.";
    if (!Number.isInteger(l.quantite) || l.quantite < 1 || l.quantite > 999) champs[`ligne-${i}-quantite`] = "Quantité entière positive.";
    if (l.prixUnitaireCents !== null && (!Number.isInteger(l.prixUnitaireCents) || l.prixUnitaireCents < 0))
      champs[`ligne-${i}-prix`] = "Prix invalide.";
  });
  const flacons = s.lignes.filter((l) => l.type !== "DECANTE").map((l) => `${l.formatId}:${l.type ?? "COMPLET"}`);
  if (new Set(flacons).size !== flacons.length) champs.lignes = "Un même article figure deux fois : regroupez les quantités.";
  if (s.zoneProvenance === "NON_RENSEIGNEE" && s.zoneId) champs.zone = "Zone incohérente.";
  if (s.zoneProvenance !== "NON_RENSEIGNEE" && !s.zoneId) champs.zone = "Choisissez une zone.";
  // Les zones n'existent que pour la Parfumerie Mobile ; une commande du site n'en a pas.
  if (!s.zoneId && zoneExigible && reglages["vente.zone_obligatoire"] === "OUI") champs.zone = "La zone de vente est obligatoire.";
  if (s.coutCommandeCents !== undefined && s.coutCommandeCents !== null && (s.coutCommandeCents < 0 || !Number.isInteger(s.coutCommandeCents)))
    champs.coutCommande = "Prix de touche de commande invalide.";
  if (s.regleeLe && !estDateIso(s.regleeLe)) champs.regleeLe = "Date de règlement invalide.";
  if (s.moyenPaiement === "MIXTE") {
    if (!s.regleeLe) champs.moyenPaiement = "Un paiement en plusieurs moyens suppose une vente réglée.";
    else if (!s.reglements || s.reglements.length < 2) champs.moyenPaiement = "Indiquez au moins deux moyens de paiement.";
  } else if (s.moyenPaiement && !estMoyenPaiementPropose(s.moyenPaiement)) champs.moyenPaiement = "Moyen de paiement non accepté : espèces, carte ou virement.";
  if ((s.ville ?? "").length > 120) champs.ville = "120 caractères au maximum.";
  if ((s.lieuDepart ?? "").length > 160) champs.lieuDepart = "160 caractères au maximum.";
  if ((s.lieuArrivee ?? "").length > 160) champs.lieuArrivee = "160 caractères au maximum.";
  if (s.livraison?.date && !estDateIso(s.livraison.date)) champs.livraisonDate = "Date de livraison invalide.";
  if (Object.keys(champs).length > 0) throw new ErreurMetier("Certains champs sont à corriger.", champs);
}

export type IssueVente = {
  statut: "creee" | "deja"; venteId: string;
  /** Numéro de la vente, ou des ventes d'un panier de plusieurs marques. */
  numero: string;
  /** Total du panier. */
  montantCents: number;
  /** Une vente par espace : le chiffre d'affaires d'un parfum revient à sa marque. */
  ventes: { venteId: string; numero: string; espace: EspaceId; montantCents: number }[];
  /** Points de fidélité gagnés par le client, s'il a une carte. */
  fidelite?: { gagnes: number; points: number } | null;
};

function resumePanier(ventes: IssueVente["ventes"]) {
  return { venteId: ventes[0].venteId, numero: ventes.map((v) => v.numero).join(" + "), montantCents: ventes.reduce((a, v) => a + v.montantCents, 0), ventes };
}

/** Panier déjà enregistré sous cette clé (relance après une coupure), ou null. */
async function panierExistant(cle: string): Promise<IssueVente | null> {
  const ventes = await prisma.vente.findMany({ where: { cleIdempotence: { in: clesPanier(cle) } }, select: { id: true, numero: true, activiteId: true, montantCents: true }, orderBy: { cleIdempotence: "asc" } });
  return ventes.length ? { statut: "deja", ...resumePanier(ventes.map((v) => ({ venteId: v.id, numero: v.numero, espace: v.activiteId as EspaceId, montantCents: v.montantCents }))) } : null;
}

/**
 * Enregistre une vente (PM-02, VEN-01). Depuis la Parfumerie Mobile, un panier
 * de plusieurs marques donne une vente par marque (lib/ventes-mobile.ts). Idempotente : une relance avec la même
 * clé renvoie la vente déjà enregistrée, sans second mouvement (VEN-02, R12).
 */
export async function enregistrerVente(
  s: SaisieVente,
  auteur: UtilisateurCourant,
  options: { espace?: EspaceId; depuisShopify?: boolean } = {},
): Promise<IssueVente> {
  const espace = options.espace ?? ESPACE_VENTES;
  const existante = await panierExistant(s.cleIdempotence);
  if (existante) return existante;

  const reglages = await lireReglages();
  valider(s, reglages, espace === "pm" && !options.depuisShopify);
  // Une commande Shopify est déjà conclue : elle ne peut pas être refusée faute de stock.
  const politique = options.depuisShopify || reglages["stock.politique"] === "AUTORISER" ? "AUTORISER" : "BLOQUER";
  const vendeurId = auteur.role === "ADMIN" && s.vendeurId ? s.vendeurId : auteur.id;
  // La Parfumerie Mobile vend aussi les parfums des marques maison, pris dans leur stock.
  const toutesMarques = espace === "pm" && !options.depuisShopify;
  const coutsMarques = toutesMarques || estMarqueMaison(espace) ? await coutsMarquesMaison(s.lignes.filter((l) => l.type !== "DECANTE").map((l) => l.formatId)) : null;

  try {
    return await prisma.$transaction(async (tx) => {
      const testeurIds = s.lignes.filter((l) => l.type === "DECANTE" && l.testeurId).map((l) => l.testeurId!);
      const testeurs = new Map(
        (testeurIds.length ? await tx.testeur.findMany({ where: { id: { in: testeurIds }, activiteId: espace }, include: { reference: true, format: true } }) : []).map((t) => [t.id, t]),
      );
      const formats = await tx.format.findMany({
        where: { id: { in: s.lignes.filter((l) => l.type !== "DECANTE").map((l) => l.formatId) }, activiteId: toutesMarques ? { in: [...ESPACES_VENDUS_PM] } : espace },
        include: { reference: true },
      });
      const parId = new Map(formats.map((f) => [f.id, f]));
      // Millilitres déjà prélevés sur chaque testeur par des décantes vendues
      // (ventes annulées exclues), complétés au fil des lignes de cette vente.
      const preleve = new Map<string, number>(
        testeurIds.length
          ? (await tx.ligneVente.groupBy({ by: ["testeurId"], where: { testeurId: { in: testeurIds }, typeVente: "DECANTE", vente: { statut: "CONFIRMEE" } }, _sum: { decanteMl: true } }))
              .map((g) => [g.testeurId!, g._sum.decanteMl ?? 0])
          : [],
      );
      const lignes: {
        espace: EspaceId;
        article: {
          formatId: string; referenceId: string; referenceCode: string; referenceLibelle: string; formatLibelle: string;
          quantite: number; prixUnitaireCents: number; coutUnitaireCents: number | null; coutSource: string; typeVente: string; decanteMl: number | null; testeurId: string | null;
        };
      }[] = [];
      for (const [i, l] of s.lignes.entries()) {
        if (l.type === "DECANTE") {
          const t = testeurs.get(l.testeurId ?? "");
          if (!t) throw new ErreurMetier("Testeur introuvable dans cette activité.", { [`ligne-${i}-format`]: "Testeur introuvable." });
          if (t.statut !== "ACTIF") throw new ErreurMetier(`Le testeur ${t.reference.libelle} est fini : on ne peut plus y prélever de décante.`, { [`ligne-${i}-format`]: "Testeur fini." });
          if (s.dateVente < t.dateMiseEnPlace)
            throw new ErreurMetier(`Le testeur ${t.reference.libelle} a été mis en place le ${t.dateMiseEnPlace.split("-").reverse().join("/")} : une décante ne peut pas être datée avant.`, { dateVente: "Date antérieure à la mise en place du testeur." });
          const ml = l.decanteMl ?? 0;
          const volume = volumeTesteurMl(t.format);
          const deja = preleve.get(t.id) ?? 0;
          const reste = resteDecantableMl(volume, deja);
          if (reste !== null && ml > reste)
            throw new ErreurMetier(
              reste === 0
                ? `Le testeur ${t.reference.libelle} ${t.format.libelle} est vide (${deja} ml déjà vendus en décantes) : déclarez-le fini et mettez-en un neuf.`
                : `Il ne reste que ${reste} ml dans le testeur ${t.reference.libelle} ${t.format.libelle} : impossible d'en prélever ${ml} ml.`,
              { [`ligne-${i}-quantite`]: reste === 0 ? "Testeur vide." : `${reste} ml au plus.` },
            );
          preleve.set(t.id, deja + ml);
          lignes.push({ espace, article: {
            formatId: t.formatId,
            referenceId: t.referenceId,
            referenceCode: t.reference.code,
            referenceLibelle: t.reference.libelle,
            formatLibelle: `Décante ${l.decanteMl} ml`,
            quantite: 1,
            prixUnitaireCents: l.prixUnitaireCents ?? 0,
            // Coût de la décante : sa part du coût du testeur, au prorata des ml
            // (null, « à compléter », si le volume du testeur est inconnu).
            coutUnitaireCents: coutDecanteCents(t.coutCents, ml, volume),
            coutSource: volume ? "TESTEUR" : "ABSENT",
            typeVente: "DECANTE",
            decanteMl: l.decanteMl ?? null,
            testeurId: t.id,
          } });
          continue;
        }
        const f = parId.get(l.formatId);
        if (!f) throw new ErreurMetier("Article introuvable dans le catalogue de cette activité.", { [`ligne-${i}-format`]: "Article introuvable." });
        if (f.etat !== "ACTIF" || f.reference.etat !== "ACTIF")
          throw new ErreurMetier(`${f.reference.libelle} ${f.libelle} est archivé : il ne peut plus être vendu.`, { [`ligne-${i}-format`]: "Article archivé." });
        const prix = options.depuisShopify || auteur.role === "ADMIN" || auteur.prixModifiable ? (l.prixUnitaireCents ?? f.prixVenteCents) : f.prixVenteCents;
        const revient = coutsMarques?.get(f.id);
        const cout = revient
          ? { coutUnitaireCents: revient.cents, coutSource: revient.cents === null ? "ABSENT" : "REVIENT" }
          : await coutApplicable(tx, f.referenceId, f.id);
        lignes.push({ espace: f.activiteId as EspaceId, article: {
          formatId: f.id,
          referenceId: f.referenceId,
          referenceCode: f.reference.code,
          referenceLibelle: f.reference.libelle,
          formatLibelle: l.type === "BLISTER" ? `${f.libelle} · blister` : f.libelle,
          quantite: l.quantite,
          prixUnitaireCents: prix,
          coutUnitaireCents: cout.coutUnitaireCents,
          coutSource: cout.coutSource as string,
          typeVente: l.type === "BLISTER" ? "BLISTER" : "COMPLET",
          decanteMl: null,
          testeurId: null,
        } });
      }
      // Une vente par espace : le chiffre d'affaires d'un parfum revient à sa marque.
      const espaces = ESPACES_VENDUS_PM.filter((e) => lignes.some((l) => l.espace === e));
      const paniers = espaces.map((e) => {
        const articles = lignes.filter((l) => l.espace === e).map((l) => l.article);
        return { espace: e, articles, montantCents: rentabiliteVente(articles, null).montantCents };
      });
      const montants = paniers.map((p) => p.montantCents);
      const totalCents = montants.reduce((a, m) => a + m, 0);
      // Paiement en plusieurs moyens : la somme des parts doit faire le total du panier.
      let mixte: { moyen: string; montantCents: number }[][] | null = null;
      if (s.moyenPaiement === "MIXTE" && s.reglements) {
        const erreur = erreurReglements(s.reglements, totalCents);
        if (erreur) throw new ErreurMetier(erreur, { moyenPaiement: erreur });
        mixte = repartirReglements(s.reglements, montants);
      }
      const coutsCommande = s.coutCommandeCents === null || s.coutCommandeCents === undefined ? null : auProrata(s.coutCommandeCents, montants);
      const zone = s.zoneId ? await tx.zone.findFirst({ where: { id: s.zoneId, activiteId: espace, active: true } }) : null;
      if (s.zoneId && !zone) throw new ErreurMetier("Zone inconnue ou désactivée.", { zone: "Zone inconnue." });

      const canal = options.depuisShopify ? "SHOPIFY" : Object.hasOwn(CANAUX, s.canal) && s.canal !== "SHOPIFY" ? s.canal : "TERRAIN";
      // Fiche client : historique d'achat et recherche à la vente suivante.
      const fiche = await ficheDeVente(tx, espace, s.client, s.clientId);

      const ventes: { venteId: string; numero: string; espace: EspaceId; montantCents: number }[] = [];
      for (const [i, panier] of paniers.entries()) {
        const coutCommandeCents = coutsCommande?.[i] ?? null;
        const r = rentabiliteVente(panier.articles, coutCommandeCents);
        // Une part réglée par un seul moyen n'est plus un paiement mixte.
        const parts = mixte?.[i] ?? null;
        const moyenPaiement = parts && parts.length < 2 ? (parts[0]?.moyen ?? s.reglements![0].moyen) : s.moyenPaiement || null;
        // Seule la Parfumerie Mobile a un camion ; une commande du site sort du dépôt.
        const sourceStock: Emplacement =
          panier.espace !== "pm" || options.depuisShopify ? "DEPOT" : estEmplacement(s.sourceStock) ? s.sourceStock : emplacementParDefaut(canal);
        const numero = await prochainNumero(tx, s.dateVente, panier.espace);
        const vente = await tx.vente.create({
          data: {
            activiteId: panier.espace,
            numero,
            cleIdempotence: toutesMarques ? cleVente(s.cleIdempotence, panier.espace) : s.cleIdempotence,
            client: fiche?.nom ?? s.client.trim(),
            clientId: fiche?.id ?? null,
            commentaire: s.commentaire || null,
            dateVente: s.dateVente,
            vendeurId,
            auteurId: auteur.id,
            canal,
            sourceStock,
            zoneId: zone?.id ?? null,
            zoneLibelle: zone?.libelle ?? null,
            zoneProvenance: zone ? s.zoneProvenance : "NON_RENSEIGNEE",
            coutCommandeCents,
            montantCents: r.montantCents,
            coutCents: r.coutCents,
            coutSource: r.coutSource,
            regleeLe: s.regleeLe ?? null,
            moyenPaiement,
            reglements: parts && parts.length > 1 ? JSON.stringify(parts) : null,
            ville: s.ville?.trim() || null,
            lieuDepart: s.lieuDepart?.trim() || null,
            lieuArrivee: s.lieuArrivee?.trim() || null,
            livraisonEtat: s.livraison?.etat ?? "AUCUNE",
            livraisonDate: s.livraison?.date ?? null,
            livraisonCreneau: s.livraison?.creneau ?? null,
            livraisonVille: s.livraison?.ville ?? null,
            lignes: { create: panier.articles },
          },
          include: { lignes: true },
        });

        let aSynchroniser = false;
        for (const l of vente.lignes) {
          if (l.typeVente === "DECANTE") continue;
          // Commande Shopify sur un article lié : le stock local suit déjà
          // l'inventaire Shopify (notification inventory_levels), pas de second débit.
          if (options.depuisShopify && parId.get(l.formatId)?.lienStatut === "LIE") continue;
          await appliquerMouvement(tx, {
            formatId: l.formatId,
            quantite: -l.quantite,
            type: "SORTIE_VENTE",
            origine: options.depuisShopify ? "SHOPIFY" : auteur.role === "VENDEUR" ? "VENDEUR" : "CRM",
            auteur,
            venteId: vente.id,
            motif: `Vente ${numero}`,
            cleUnique: `vente:${l.id}:sortie`,
            politique,
            emplacement: sourceStock,
          });
          // Shopify a déjà décompté sa propre commande : aucun ajustement à lui
          // renvoyer. Shopify suit le dépôt : une vente du camion ne le touche pas.
          if (!options.depuisShopify && sourceStock === "DEPOT" && (await planifierAjustementShopify(tx, { formatId: l.formatId, delta: -l.quantite, cle: `vente:${l.id}`, venteId: vente.id })))
            aSynchroniser = true;
        }
        if (aSynchroniser) await tx.vente.update({ where: { id: vente.id }, data: { stockSync: "A_SYNCHRONISER" } });
        const rLots = await imputerLots(tx, vente.id, coutCommandeCents);

        if (s.regleeLe) {
          await tx.mouvementTresorerie.create({
            data: {
              activiteId: panier.espace,
              dateReglement: s.regleeLe,
              type: "ENCAISSEMENT",
              montantCents: rLots.montantCents,
              libelle: `Vente ${numero}`,
              origine: "VENTE",
              venteId: vente.id,
              auteurNom: auteur.nom,
            },
          });
        }
        await journaliser(
          {
            activiteId: panier.espace,
            auteur,
            action: "vente.creation",
            entite: "Vente",
            entiteId: vente.id,
            resume: `Vente ${numero} enregistrée (${panier.articles.length} ligne(s))${toutesMarques && panier.espace !== "pm" ? " depuis la Parfumerie Mobile" : ""}`,
            details: { montantCents: r.montantCents, canal: vente.canal, sourceStock, zone: vente.zoneLibelle, provenance: vente.zoneProvenance },
          },
          tx,
        );
        ventes.push({ venteId: vente.id, numero, espace: panier.espace, montantCents: r.montantCents });
      }

      // Points de tout le panier ; un seul message au client, avec la plus grosse vente.
      let fidelite = null as { gagnes: number; points: number } | null;
      const ordre = [...ventes].sort((a, b) => a.montantCents - b.montantCents);
      for (const [i, v] of ordre.entries()) {
        const pts = await alignerPointsVente(tx, v.venteId, auteur, { silencieux: i < ordre.length - 1, dejaGagnes: fidelite?.gagnes ?? 0 });
        if (pts) fidelite = { gagnes: (fidelite?.gagnes ?? 0) + pts.gagnes, points: pts.points };
      }
      return { statut: "creee" as const, ...resumePanier(ventes), fidelite };
    });
  } catch (e) {
    if (estDoublon(e)) {
      const deja = await panierExistant(s.cleIdempotence);
      if (deja) return deja;
    }
    throw e;
  }
}

function photo(v: { client: string; dateVente: string; zoneLibelle: string | null; coutCommandeCents: number | null; montantCents: number; coutCents: number | null; commentaire: string | null }, lignes: { id: string; quantite: number; prixUnitaireCents: number; coutUnitaireCents: number | null }[]) {
  return {
    client: v.client,
    dateVente: v.dateVente,
    zone: v.zoneLibelle,
    commentaire: v.commentaire,
    coutCommandeCents: v.coutCommandeCents,
    montantCents: v.montantCents,
    coutCents: v.coutCents,
    lignes: lignes.map((l) => ({ id: l.id, quantite: l.quantite, prixUnitaireCents: l.prixUnitaireCents, coutUnitaireCents: l.coutUnitaireCents })),
  };
}

export type SaisieCorrection = {
  motif: string;
  client: string;
  commentaire: string | null;
  dateVente: string;
  zoneId: string | null;
  coutCommandeCents: number | null;
  repercuterStock: boolean;
  /** Canal corrigé (inchangé si absent). */
  canal?: string | null;
  /** Une quantité à 0 retire la ligne de la vente. */
  lignes: { id: string; quantite: number; prixUnitaireCents: number; coutUnitaireCents: number | null }[];
};

/** Correction administrateur avec motif (PM-03, R09). */
export async function corrigerVente(venteId: string, c: SaisieCorrection, auteur: UtilisateurCourant, espace: EspaceId = ESPACE_VENTES) {
  if (c.motif.length < 3) throw new ErreurMetier("Le motif de correction est obligatoire.", { motif: "Motif obligatoire." });
  if (!c.client) throw new ErreurMetier("Le client est obligatoire.", { client: "Obligatoire." });
  if (!estDateIso(c.dateVente) || c.dateVente > aujourdhui()) throw new ErreurMetier("Date de vente invalide.", { dateVente: "Date invalide." });
  for (const l of c.lignes) {
    if (!Number.isInteger(l.quantite) || l.quantite < 0) throw new ErreurMetier("Chaque quantité doit être un entier positif (0 pour retirer l'article).", { [`quantite-${l.id}`]: "Entier attendu." });
    if (l.prixUnitaireCents < 0 || (l.coutUnitaireCents !== null && l.coutUnitaireCents < 0)) throw new ErreurMetier("Montants négatifs refusés.");
  }
  if (c.canal && (!Object.hasOwn(CANAUX, c.canal))) throw new ErreurMetier("Canal inconnu.", { canal: "Canal inconnu." });
  const { politique } = { politique: (await lireReglages())["stock.politique"] === "AUTORISER" ? ("AUTORISER" as const) : ("BLOQUER" as const) };

  await prisma.$transaction(async (tx) => {
    const v = await tx.vente.findFirst({ where: { id: venteId, activiteId: espace }, include: { lignes: { include: { format: { select: { activiteId: true } } } } } });
    if (!v) throw new ErreurMetier("Vente introuvable.");
    if (v.statut === "ANNULEE") throw new ErreurMetier("Une vente annulée ne peut plus être corrigée.");
    const avant = photo(v, v.lignes);
    if (v.lignes.every((l) => c.lignes.find((x) => x.id === l.id)?.quantite === 0)) throw new ErreurMetier("Une vente garde au moins un article : pour tout retirer, annulez la vente.");
    // Le canal d'une commande du site ne se change pas : son stock et ses points en dépendent.
    const canal = c.canal && v.canal !== "SHOPIFY" && c.canal !== "SHOPIFY" ? c.canal : v.canal;
    // Vente d'une marque saisie dans la Parfumerie Mobile : sa zone (non modifiable
    // ici) et sa fiche client, donc sa carte de fidélité, restent celles du mobile.
    const mobile = vientDuMobile(v);
    const zoneId = mobile ? v.zoneId : c.zoneId;
    const zone = zoneId ? await tx.zone.findFirst({ where: { id: zoneId, activiteId: mobile ? ESPACE_VENTES : espace } }) : null;
    // Un client renommé à la correction rejoint la fiche correspondant au nouveau nom.
    const fiche = c.client.trim() === v.client ? (v.clientId ? { id: v.clientId } : null) : await ficheDeVente(tx, mobile ? ESPACE_VENTES : espace, c.client);

    const correction = await tx.correctionVente.create({
      data: { venteId, type: "CORRECTION", motif: c.motif, avant: "{}", apres: "{}", effetStock: c.repercuterStock, auteurNom: auteur.nom },
    });
    let stockModifie = false;
    for (const l of v.lignes) {
      const n = c.lignes.find((x) => x.id === l.id);
      if (!n) continue;
      // Une décante est une prestation unique : son prix se corrige, ou elle se retire.
      if (l.typeVente === "DECANTE" && n.quantite !== l.quantite && n.quantite !== 0)
        throw new ErreurMetier(`${l.formatLibelle} : la quantité d'une décante ne se corrige pas, corrigez son prix.`);
      const lieu = lieuArticle(l.format.activiteId, v.sourceStock);
      const ecart = l.quantite - n.quantite; // > 0 : moins vendu → retour en stock
      if (ecart !== 0 && c.repercuterStock && l.typeVente !== "DECANTE") {
        await appliquerMouvement(tx, {
          formatId: l.formatId,
          quantite: ecart,
          type: "CORRECTION",
          origine: "CRM",
          auteur,
          venteId,
          motif: `Correction ${v.numero} : ${c.motif}`,
          cleUnique: `correction:${correction.id}:${l.id}`,
          politique,
          emplacement: lieu,
        });
        if (lieu !== "CAMION" && await planifierAjustementShopify(tx, { formatId: l.formatId, delta: ecart, cle: `correction:${correction.id}:${l.id}`, venteId }))
          stockModifie = true;
        // Les unités rendues retournent aux lots ; les unités en plus y sont puisées.
        if (ecart > 0) await libererConsommations(tx, { ligneVenteId: l.id }, ecart);
        else await consommerFifo(tx, l.formatId, -ecart, { ligneVenteId: l.id }, l.coutUnitaireCents);
      }
      if (n.quantite === 0) {
        await tx.ligneVente.delete({ where: { id: l.id } });
        continue;
      }
      let coutUnitaire = n.coutUnitaireCents;
      const coutSource = n.coutUnitaireCents === l.coutUnitaireCents ? l.coutSource : n.coutUnitaireCents === null ? "ABSENT" : "MANUEL";
      if (coutSource === "LOT" && ecart !== 0 && c.repercuterStock) {
        const impute = await coutImpute(tx, { ligneVenteId: l.id });
        if (impute && impute.quantite === n.quantite) coutUnitaire = impute.coutUnitaireCents;
      }
      await tx.ligneVente.update({
        where: { id: l.id },
        data: { quantite: n.quantite, prixUnitaireCents: n.prixUnitaireCents, coutUnitaireCents: coutUnitaire, coutSource },
      });
    }
    const lignes = await tx.ligneVente.findMany({ where: { venteId } });
    const r = rentabiliteVente(lignes, c.coutCommandeCents);
    const maj = await tx.vente.update({
      where: { id: venteId },
      data: {
        client: c.client.trim(),
        clientId: fiche?.id ?? null,
        commentaire: c.commentaire,
        canal,
        dateVente: c.dateVente,
        zoneId: zone?.id ?? null,
        zoneLibelle: zone?.libelle ?? null,
        zoneProvenance: zone ? (zone.id === v.zoneId ? v.zoneProvenance : "SAISIE") : "NON_RENSEIGNEE",
        coutCommandeCents: c.coutCommandeCents,
        montantCents: r.montantCents,
        coutCents: r.coutCents,
        coutSource: r.coutSource,
        corrigee: true,
        ...(stockModifie ? { stockSync: "A_SYNCHRONISER" } : {}),
      },
    });
    // Paiement en plusieurs moyens : l'écart de montant d'une correction est
    // reporté sur la dernière part ; s'il la rendrait nulle, le détail est retiré.
    const parts = lireReglements(v.reglements);
    if (parts.length && r.montantCents !== v.montantCents) {
      const ecart = r.montantCents - v.montantCents;
      const derniere = parts[parts.length - 1];
      const ajuste = derniere.montantCents + ecart > 0 ? [...parts.slice(0, -1), { ...derniere, montantCents: derniere.montantCents + ecart }] : null;
      await tx.vente.update({ where: { id: venteId }, data: { reglements: ajuste ? JSON.stringify(ajuste) : null } });
    }
    // Le flux d'encaissement suit le montant corrigé : un flux n'est compté qu'une fois.
    await tx.mouvementTresorerie.updateMany({ where: { venteId, annule: false }, data: { montantCents: r.montantCents } });
    await alignerPointsVente(tx, venteId, auteur);
    const apres = photo(maj, lignes);
    await tx.correctionVente.update({ where: { id: correction.id }, data: { avant: JSON.stringify(avant), apres: JSON.stringify(apres) } });
    await journaliser(
      { activiteId: espace, auteur, action: "vente.correction", entite: "Vente", entiteId: venteId, resume: `Vente ${v.numero} corrigée`, details: { avant, apres }, motif: c.motif },
      tx,
    );
  });
}

/**
 * Annulation (PM-03) : la remise en stock n'a lieu que si l'article a été
 * restitué ou n'est jamais sorti. Une vente annulée équivaut à une vente
 * remboursée : un encaissement déjà réglé donne toujours lieu à un
 * décaissement de remboursement, daté du jour de l'annulation.
 */
export async function annulerVente(
  venteId: string,
  p: { motif: string; retourStock: boolean },
  auteur: UtilisateurCourant,
  espace: EspaceId = ESPACE_VENTES,
) {
  if (p.motif.length < 3) throw new ErreurMetier("Le motif d'annulation est obligatoire.", { motif: "Motif obligatoire." });
  await prisma.$transaction(async (tx) => {
    const v = await tx.vente.findFirst({ where: { id: venteId, activiteId: espace }, include: { lignes: { include: { format: { select: { activiteId: true } } } } } });
    if (!v) throw new ErreurMetier("Vente introuvable.");
    if (v.statut === "ANNULEE") throw new ErreurMetier("Cette vente est déjà annulée.");
    let sync = false;
    if (p.retourStock) {
      for (const l of v.lignes) {
        if (l.typeVente === "DECANTE") continue;
        const lieu = lieuArticle(l.format.activiteId, v.sourceStock);
        await appliquerMouvement(tx, {
          formatId: l.formatId,
          quantite: l.quantite,
          type: "RETOUR",
          origine: "CRM",
          auteur,
          venteId,
          motif: `Annulation ${v.numero} : ${p.motif}`,
          cleUnique: `annulation:${l.id}`,
          // L'article revient là d'où il est sorti.
          emplacement: lieu,
        });
        if (lieu !== "CAMION" && await planifierAjustementShopify(tx, { formatId: l.formatId, delta: l.quantite, cle: `annulation:${l.id}`, venteId })) sync = true;
        await libererConsommations(tx, { ligneVenteId: l.id });
      }
    }
    const encaissement = await tx.mouvementTresorerie.findUnique({ where: { venteId } });
    if (encaissement && !encaissement.annule) {
      await tx.mouvementTresorerie.create({
        data: {
          activiteId: espace,
          dateReglement: aujourdhui(),
          type: "DECAISSEMENT",
          montantCents: encaissement.montantCents,
          libelle: `Remboursement ${v.numero}`,
          origine: "REMBOURSEMENT",
          motif: p.motif,
          auteurNom: auteur.nom,
        },
      });
    }
    await tx.vente.update({
      where: { id: venteId },
      data: { statut: "ANNULEE", annuleeLe: new Date(), motifAnnulation: p.motif, ...(sync ? { stockSync: "A_SYNCHRONISER" } : {}) },
    });
    await alignerPointsVente(tx, venteId, auteur);
    await tx.correctionVente.create({
      data: {
        venteId,
        type: "ANNULATION",
        motif: p.motif,
        avant: JSON.stringify({ statut: v.statut }),
        apres: JSON.stringify({ statut: "ANNULEE", retourStock: p.retourStock, rembourse: !!encaissement && !encaissement.annule }),
        effetStock: p.retourStock,
        auteurNom: auteur.nom,
      },
    });
    await journaliser(
      { activiteId: espace, auteur, action: "vente.annulation", entite: "Vente", entiteId: venteId, resume: `Vente ${v.numero} annulée${p.retourStock ? " avec remise en stock" : " sans remise en stock"}`, motif: p.motif },
      tx,
    );
  });
}

/** Trace d'une vente supprimée au journal d'audit : son `entiteId` est la clé d'idempotence de la vente. */
export const ENTITE_VENTE_SUPPRIMEE = "VenteSupprimee";

/**
 * Suppression définitive d'une vente saisie par erreur : elle sort du journal,
 * des totaux et du fonds de roulement (encaissement et éventuel remboursement),
 * et ses points de fidélité sont repris. Le stock n'est rendu que pour une vente
 * confirmée ; celui d'une vente annulée a été réglé à l'annulation. Le journal
 * d'audit garde la photo de la vente. Renvoie les cartes de fidélité touchées.
 */
export async function supprimerVente(venteId: string, p: { retourStock: boolean }, auteur: UtilisateurCourant, espace: EspaceId = ESPACE_VENTES) {
  return prisma.$transaction(async (tx) => {
    const v = await tx.vente.findFirst({ where: { id: venteId, activiteId: espace }, include: { lignes: { include: { format: { select: { activiteId: true } } } }, points: { select: { carteId: true } } } });
    if (!v) throw new ErreurMetier("Vente introuvable : elle a peut-être déjà été supprimée.");
    const rendre = p.retourStock && v.statut === "CONFIRMEE";
    if (rendre) {
      for (const l of v.lignes) {
        if (l.typeVente === "DECANTE") continue;
        const lieu = lieuArticle(l.format.activiteId, v.sourceStock);
        await appliquerMouvement(tx, {
          formatId: l.formatId,
          quantite: l.quantite,
          type: "RETOUR",
          origine: "CRM",
          auteur,
          motif: `Vente ${v.numero} supprimée`,
          cleUnique: `suppression:${l.id}`,
          emplacement: lieu,
        });
        if (lieu !== "CAMION") await planifierAjustementShopify(tx, { formatId: l.formatId, delta: l.quantite, cle: `suppression:${l.id}` });
        await libererConsommations(tx, { ligneVenteId: l.id });
      }
    }
    if (v.statut === "CONFIRMEE") {
      // Une vente annulée ne donne plus de points : ils repartent avant la suppression.
      await tx.vente.update({ where: { id: venteId }, data: { statut: "ANNULEE" } });
      await alignerPointsVente(tx, venteId, auteur);
    }
    await tx.mouvementTresorerie.deleteMany({ where: { OR: [{ venteId }, { activiteId: espace, origine: "REMBOURSEMENT", libelle: `Remboursement ${v.numero}` }] } });
    // L'historique du stock reste, sans lien vers une vente qui n'existe plus.
    await tx.mouvementStock.updateMany({ where: { venteId }, data: { venteId: null } });
    await tx.operationSync.updateMany({ where: { venteId }, data: { venteId: null } });
    await tx.vente.delete({ where: { id: venteId } });
    await journaliser(
      {
        activiteId: espace,
        auteur,
        action: "vente.suppression",
        entite: ENTITE_VENTE_SUPPRIMEE,
        entiteId: v.cleIdempotence,
        resume: `Vente ${v.numero} supprimée${rendre ? " avec remise en stock" : ""}`,
        details: {
          numero: v.numero, statut: v.statut, canal: v.canal, regleeLe: v.regleeLe, moyenPaiement: v.moyenPaiement, ...photo(v, v.lignes),
          articles: v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle} ${l.formatLibelle}`),
        },
      },
      tx,
    );
    return { numero: v.numero, cartes: [...new Set(v.points.map((x) => x.carteId))] };
  });
}

/** Enregistre le règlement d'une vente : crée l'encaissement à sa date (FIN-03). */
export async function reglerVente(venteId: string, date: string, auteur: UtilisateurCourant, espace: EspaceId = ESPACE_VENTES, moyen: string | null = null) {
  if (!estDateIso(date)) throw new ErreurMetier("Date de règlement invalide.");
  if (date > aujourdhui()) throw new ErreurMetier("La date de règlement ne peut pas être dans le futur.");
  if (moyen && !estMoyenPaiementPropose(moyen)) throw new ErreurMetier("Moyen de paiement non accepté : espèces, carte ou virement.", { moyen: "Non accepté." });
  await prisma.$transaction(async (tx) => {
    const v = await tx.vente.findFirst({ where: { id: venteId, activiteId: espace } });
    if (!v) throw new ErreurMetier("Vente introuvable.");
    if (date < v.dateVente) throw new ErreurMetier("La date de règlement ne peut pas précéder la vente.");
    if (v.statut === "ANNULEE") throw new ErreurMetier("Vente annulée.");
    if (v.regleeLe) throw new ErreurMetier("Cette vente est déjà réglée.");
    await tx.vente.update({ where: { id: venteId }, data: { regleeLe: date, ...(moyen ? { moyenPaiement: moyen, reglements: null } : {}) } });
    await tx.mouvementTresorerie.upsert({
      where: { venteId },
      create: { activiteId: espace, dateReglement: date, type: "ENCAISSEMENT", montantCents: v.montantCents, libelle: `Vente ${v.numero}`, origine: "VENTE", venteId, auteurNom: auteur.nom },
      update: { dateReglement: date, montantCents: v.montantCents, annule: false },
    });
    await journaliser({ activiteId: espace, auteur, action: "vente.reglement", entite: "Vente", entiteId: venteId, resume: `Règlement de ${v.numero} au ${date}` }, tx);
  });
}

/**
 * Corrige un règlement déjà enregistré : date, moyen de paiement, ou retour à
 * « non réglée » (`date` null). L'encaissement suit la vente.
 */
export async function modifierReglement(venteId: string, r: { date: string | null; moyen: string | null }, auteur: UtilisateurCourant, espace: EspaceId = ESPACE_VENTES) {
  if (r.date !== null && !estDateIso(r.date)) throw new ErreurMetier("Date de règlement invalide.", { date: "Date invalide." });
  if (r.date !== null && r.date > aujourdhui()) throw new ErreurMetier("La date de règlement ne peut pas être dans le futur.", { date: "Date future." });
  await prisma.$transaction(async (tx) => {
    const v = await tx.vente.findFirst({ where: { id: venteId, activiteId: espace } });
    if (!v) throw new ErreurMetier("Vente introuvable.");
    if (v.statut === "ANNULEE") throw new ErreurMetier("Vente annulée.");
    if (!v.regleeLe) throw new ErreurMetier("Cette vente n'est pas encore réglée.");
    if (r.date !== null && r.date < v.dateVente) throw new ErreurMetier("La date de règlement ne peut pas précéder la vente.", { date: "Antérieure à la vente." });
    // Un ancien moyen (Lydia, chèque, plusieurs moyens) reste valable tant qu'on n'y touche pas.
    if (r.moyen && r.moyen !== v.moyenPaiement && !estMoyenPaiementPropose(r.moyen)) throw new ErreurMetier("Moyen de paiement non accepté : espèces, carte ou virement.", { moyen: "Non accepté." });
    const apres = r.date === null
      ? { regleeLe: null, moyenPaiement: null, reglements: null }
      : { regleeLe: r.date, moyenPaiement: r.moyen, reglements: r.moyen === "MIXTE" ? v.reglements : null };
    await tx.vente.update({ where: { id: venteId }, data: apres });
    if (r.date === null) await tx.mouvementTresorerie.updateMany({ where: { venteId }, data: { annule: true } });
    else
      await tx.mouvementTresorerie.upsert({
        where: { venteId },
        create: { activiteId: espace, dateReglement: r.date, type: "ENCAISSEMENT", montantCents: v.montantCents, libelle: `Vente ${v.numero}`, origine: "VENTE", venteId, auteurNom: auteur.nom },
        update: { dateReglement: r.date, montantCents: v.montantCents, annule: false },
      });
    const motif = r.date === null ? "Règlement retiré" : "Règlement corrigé";
    await tx.correctionVente.create({ data: { venteId, type: "REGLEMENT", motif, avant: JSON.stringify({ regleeLe: v.regleeLe, moyenPaiement: v.moyenPaiement, reglements: v.reglements }), apres: JSON.stringify(apres), auteurNom: auteur.nom } });
    await journaliser({ activiteId: espace, auteur, action: "vente.reglement", entite: "Vente", entiteId: venteId, resume: `${motif} sur ${v.numero}`, details: { avant: { regleeLe: v.regleeLe, moyenPaiement: v.moyenPaiement }, apres } }, tx);
  });
}

/** Rattache une livraison (LIV-03) : préférence, confirmée ou livrée, distincte de la date de vente. */
export async function majLivraison(
  venteId: string,
  l: { etat: string; date: string | null; creneau: string | null; ville: string | null; effective: string | null },
  auteur: UtilisateurCourant,
) {
  if (!["AUCUNE", "PREFERENCE", "CONFIRMEE", "LIVREE"].includes(l.etat)) throw new ErreurMetier("État de livraison inconnu.");
  if (l.etat !== "AUCUNE" && !estDateIso(l.date)) throw new ErreurMetier("Indiquez la date de livraison.", { livraisonDate: "Date requise." });
  if (l.effective && !estDateIso(l.effective)) throw new ErreurMetier("Date effective invalide.");
  const v = await prisma.vente.findFirst({ where: { id: venteId, activiteId: ESPACE_VENTES } });
  if (!v) throw new ErreurMetier("Vente introuvable.");
  const data =
    l.etat === "AUCUNE"
      ? { livraisonEtat: "AUCUNE", livraisonDate: null, livraisonCreneau: null, livraisonVille: null, livraisonEffective: null }
      : { livraisonEtat: l.etat, livraisonDate: l.date, livraisonCreneau: l.creneau, livraisonVille: l.ville, livraisonEffective: l.etat === "LIVREE" ? l.effective ?? l.date : null };
  await prisma.$transaction(async (tx) => {
    await tx.vente.update({ where: { id: venteId }, data });
    await tx.correctionVente.create({
      data: {
        venteId,
        type: "LIVRAISON",
        motif: "Mise à jour de la livraison",
        avant: JSON.stringify({ etat: v.livraisonEtat, date: v.livraisonDate, creneau: v.livraisonCreneau, ville: v.livraisonVille }),
        apres: JSON.stringify(data),
        auteurNom: auteur.nom,
      },
    });
    await journaliser({ activiteId: ESPACE_VENTES, auteur, action: "vente.livraison", entite: "Vente", entiteId: venteId, resume: `Livraison de ${v.numero} : ${l.etat}` }, tx);
  });
}
