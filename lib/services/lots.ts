import { prisma, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { aujourdhui, estDateIso } from "@/lib/dates";
import { affecterFifo, coutMoyen, coutsUnitaires, fraisAnnexes, type LigneLotSaisie } from "@/lib/calcul/lots";
import { ESPACES, estEspace, type EspaceId, type TypeLot } from "@/lib/domaine";
import type { UtilisateurCourant } from "@/lib/auth/acces";
import { coutsTesteurs } from "@/lib/requetes/couts-testeurs";
import { appliquerMouvement, planifierAjustementShopify } from "./stock";
import { ErreurMetier } from "./resultat";

type Auteur = Pick<UtilisateurCourant, "id" | "nom">;

// ---------------------------------------------------------------------------
// Affectation FIFO
// ---------------------------------------------------------------------------

/** Lignes de lot encore disponibles pour un format, de la plus ancienne à la plus récente. */
async function disponibles(tx: Tx, formatId: string) {
  const lignes = await tx.ligneLot.findMany({
    where: { formatId, restant: { gt: 0 }, lot: { statut: "ACTIF" } },
    include: { lot: { select: { dateLot: true, createdAt: true } } },
  });
  return lignes
    .sort((a, b) => a.lot.dateLot.localeCompare(b.lot.dateLot) || a.lot.createdAt.getTime() - b.lot.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((l) => ({ ligneLotId: l.id, restant: l.restant, coutUnitaireCents: l.coutUnitaireCents }));
}

export type Imputation = { ligneVenteId?: string; testeurId?: string; ligneLotCibleId?: string };

/**
 * Puise `quantite` unités du format dans ses lots, du plus ancien au plus
 * récent, et trace chaque prélèvement. Renvoie le coût moyen (part hors lot au
 * coût de repli) et la quantité couverte par des lots.
 */
export async function consommerFifo(tx: Tx, formatId: string, quantite: number, imputation: Imputation, coutRepliCents: number | null) {
  const { affectations, manque } = affecterFifo(await disponibles(tx, formatId), quantite);
  for (const a of affectations) {
    const maj = await tx.ligneLot.updateMany({ where: { id: a.ligneLotId, restant: { gte: a.quantite } }, data: { restant: { decrement: a.quantite } } });
    if (maj.count === 0) throw new ErreurMetier("Un lot vient d'être modifié en parallèle : réessayez.");
    await tx.consommationLot.create({ data: { ligneLotId: a.ligneLotId, quantite: a.quantite, coutUnitaireCents: a.coutUnitaireCents, ...imputation } });
  }
  return { coutUnitaireCents: coutMoyen(affectations, manque, coutRepliCents), couvert: quantite - manque, lots: affectations.length > 0 };
}

/**
 * Rend aux lots tout ou partie des unités prélevées pour une imputation, en
 * commençant par les prélèvements les plus récents (retour, correction).
 */
export async function libererConsommations(tx: Tx, imputation: Imputation, quantite?: number) {
  const where = { ligneVenteId: imputation.ligneVenteId, testeurId: imputation.testeurId, ligneLotCibleId: imputation.ligneLotCibleId };
  const conso = await tx.consommationLot.findMany({ where, orderBy: { createdAt: "desc" } });
  let reste = quantite ?? Infinity;
  for (const c of conso) {
    if (reste <= 0) break;
    const q = Math.min(c.quantite, reste);
    await tx.ligneLot.update({ where: { id: c.ligneLotId }, data: { restant: { increment: q } } });
    if (q === c.quantite) await tx.consommationLot.delete({ where: { id: c.id } });
    else await tx.consommationLot.update({ where: { id: c.id }, data: { quantite: c.quantite - q } });
    reste -= q;
  }
}

/** Coût moyen des unités encore imputées (après une correction). */
export async function coutImpute(tx: Tx, imputation: Imputation) {
  const conso = await tx.consommationLot.findMany({ where: imputation });
  const q = conso.reduce((a, c) => a + c.quantite, 0);
  return q === 0 ? null : { quantite: q, coutUnitaireCents: Math.round(conso.reduce((a, c) => a + c.quantite * c.coutUnitaireCents, 0) / q) };
}

// ---------------------------------------------------------------------------
// Lots
// ---------------------------------------------------------------------------

export type SaisieLot = {
  type: TypeLot;
  dateLot: string;
  fournisseur: string | null;
  fraisCents: number;
  note: string | null;
  lignes: (LigneLotSaisie & { formatId: string })[];
};

async function prochainNumero(tx: Tx, espace: EspaceId, date: string) {
  const annee = date.slice(2, 4);
  const cle = `lot-${espace}-20${annee}`;
  const c = await tx.compteur.upsert({ where: { cle }, create: { cle, valeur: 1 }, update: { valeur: { increment: 1 } } });
  return `L${espace === "pm" ? "P" : espace === "maya" ? "M" : espace === "sansmarque" ? "S" : "A"}${annee}-${String(c.valeur).padStart(3, "0")}`;
}

function validerLot(s: SaisieLot) {
  const champs: Record<string, string> = {};
  if (!estDateIso(s.dateLot)) champs.dateLot = "Date de réception invalide.";
  else if (s.dateLot > aujourdhui()) champs.dateLot = "La date de réception ne peut pas être dans le futur.";
  if (!Number.isInteger(s.fraisCents) || s.fraisCents < 0) champs.frais = "Frais invalides.";
  if ((s.fournisseur ?? "").length > 120) champs.fournisseur = "120 caractères au maximum.";
  if (s.lignes.length === 0) champs.lignes = "Ajoutez au moins une ligne.";
  if (new Set(s.lignes.map((l) => l.formatId)).size !== s.lignes.length) champs.lignes = "Un même format figure deux fois : regroupez les quantités.";
  s.lignes.forEach((l, i) => {
    if (!l.formatId) champs[`ligne-${i}-format`] = "Choisissez un format.";
    if (!Number.isInteger(l.quantite) || l.quantite < 1 || l.quantite > 100000) champs[`ligne-${i}-quantite`] = "Quantité entière positive.";
    const couts = [l.coutAchatCents, l.coutJusCents, l.coutFlaconnageCents, l.coutAutresCents];
    if (couts.some((c) => c !== null && c !== undefined && (!Number.isInteger(c) || c < 0))) champs[`ligne-${i}-cout`] = "Coût invalide.";
    const frais = [l.fraisAchatCents, l.fraisJusCents, l.fraisFlaconnageCents, l.fraisAutresCents];
    if (frais.some((c) => c !== null && c !== undefined && (!Number.isInteger(c) || c < 0))) champs[`ligne-${i}-frais`] = "Frais annexes invalides.";
    if (s.type === "ACHAT" && (l.coutAchatCents === null || l.coutAchatCents === undefined)) champs[`ligne-${i}-cout`] = "Prix d'achat unitaire obligatoire.";
  });
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
}

/** Réceptionne un lot : crée ses lignes et fait entrer les unités en stock. */
export async function creerLot(espace: EspaceId, s: SaisieLot, auteur: Auteur) {
  if (s.type === "TRANSFERT") throw new ErreurMetier("Un transfert se saisit depuis l'écran dédié.");
  validerLot(s);
  return prisma.$transaction(async (tx) => {
    const formats = await tx.format.findMany({ where: { id: { in: s.lignes.map((l) => l.formatId) }, activiteId: espace }, include: { reference: true } });
    if (formats.length !== s.lignes.length) throw new ErreurMetier("Un format est introuvable dans ce catalogue.");
    const couts = coutsUnitaires(s.lignes, s.fraisCents);
    const numero = await prochainNumero(tx, espace, s.dateLot);
    const lot = await tx.lot.create({
      data: {
        activiteId: espace,
        numero,
        type: s.type,
        dateLot: s.dateLot,
        fournisseur: s.fournisseur,
        fraisCents: s.fraisCents,
        note: s.note,
        auteurNom: auteur.nom,
        lignes: {
          create: s.lignes.map((l, i) => ({
            formatId: l.formatId,
            quantite: l.quantite,
            restant: l.quantite,
            coutUnitaireCents: couts[i],
            coutAchatCents: s.type === "ACHAT" ? (l.coutAchatCents ?? null) : null,
            coutJusCents: s.type === "PRODUCTION" ? (l.coutJusCents ?? null) : null,
            coutFlaconnageCents: s.type === "PRODUCTION" ? (l.coutFlaconnageCents ?? null) : null,
            coutAutresCents: s.type === "PRODUCTION" ? (l.coutAutresCents ?? null) : null,
            fraisAchatCents: s.type === "ACHAT" ? l.fraisAchatCents || null : null,
            fraisJusCents: s.type === "PRODUCTION" ? l.fraisJusCents || null : null,
            fraisFlaconnageCents: s.type === "PRODUCTION" ? l.fraisFlaconnageCents || null : null,
            fraisAutresCents: s.type === "PRODUCTION" ? l.fraisAutresCents || null : null,
          })),
        },
      },
      include: { lignes: true },
    });
    for (const l of lot.lignes) {
      await appliquerMouvement(tx, { formatId: l.formatId, quantite: l.quantite, type: "ENTREE", origine: "CRM", auteur, motif: `Lot ${numero}`, cleUnique: `lot:${l.id}:entree` });
      // Shopify suit le dépôt : sans cet ajustement, la prochaine notification
      // d'inventaire effacerait la réception du stock local (formats liés).
      await planifierAjustementShopify(tx, { formatId: l.formatId, delta: l.quantite, cle: `lot:${l.id}:entree` });
    }
    await journaliser({ activiteId: espace, auteur, action: "lot.creation", entite: "Lot", entiteId: lot.id, resume: `Lot ${numero} réceptionné (${lot.lignes.length} ligne(s))`, details: { fraisCents: s.fraisCents, fraisAnnexesCents: s.lignes.reduce((a, l) => a + fraisAnnexes(l), 0) } }, tx);
    return lot;
  });
}

export type LigneLotModifiee = LigneLotSaisie & { id: string | null; formatId: string };

/**
 * Corrige un lot déjà réceptionné : date, fournisseur, note, frais, quantités
 * et coûts ; lignes ajoutées ou retirées. L'écart de quantité est répercuté sur
 * le stock. On ne descend pas sous les unités déjà sorties, et les ventes
 * passées gardent le coût figé à leur validation. D'un transfert, seules la
 * date et la note se corrigent (son coût vient de la série d'origine).
 */
export async function modifierLot(espace: EspaceId, lotId: string, s: Omit<SaisieLot, "type" | "lignes"> & { lignes: LigneLotModifiee[] }, auteur: Auteur) {
  return prisma.$transaction(async (tx) => {
    const lot = await tx.lot.findFirst({ where: { id: lotId, activiteId: espace }, include: { lignes: true } });
    if (!lot) throw new ErreurMetier("Lot introuvable.");
    if (lot.statut === "ANNULE") throw new ErreurMetier("Un lot annulé ne peut plus être modifié.");
    const avant = { dateLot: lot.dateLot, fournisseur: lot.fournisseur, fraisCents: lot.fraisCents, note: lot.note, lignes: lot.lignes.map((l) => ({ formatId: l.formatId, quantite: l.quantite, coutUnitaireCents: l.coutUnitaireCents })) };
    const tracer = (details: unknown) => journaliser({ activiteId: espace, auteur, action: "lot.modification", entite: "Lot", entiteId: lot.id, resume: `Lot ${lot.numero} modifié`, details }, tx);

    if (lot.type === "TRANSFERT") {
      if (!estDateIso(s.dateLot) || s.dateLot > aujourdhui()) throw new ErreurMetier("Date de transfert invalide.", { dateLot: "Date invalide." });
      await tx.lot.update({ where: { id: lot.id }, data: { dateLot: s.dateLot, note: s.note } });
      await tracer({ avant, apres: { dateLot: s.dateLot, note: s.note } });
      return lot.numero;
    }

    validerLot({ ...s, type: lot.type as TypeLot });
    const existantes = new Map(lot.lignes.map((l) => [l.id, l]));
    s.lignes.forEach((n, i) => {
      if (n.id === null) return;
      const l = existantes.get(n.id);
      if (!l || l.formatId !== n.formatId) throw new ErreurMetier("Une ligne de ce lot a changé entre-temps : fermez et rouvrez la fenêtre.");
      const sorties = l.quantite - l.restant;
      if (n.quantite < sorties) throw new ErreurMetier(`${sorties} unité(s) de cette ligne sont déjà sorties du stock : la quantité ne peut pas être inférieure.`, { [`ligne-${i}-quantite`]: `${sorties} au minimum.` });
    });
    const retirees = lot.lignes.filter((l) => !s.lignes.some((n) => n.id === l.id));
    if (retirees.some((l) => l.restant !== l.quantite)) throw new ErreurMetier("Une ligne dont des unités sont déjà sorties ne peut pas être retirée.");
    const nouvelles = s.lignes.filter((n) => n.id === null);
    if ((await tx.format.count({ where: { id: { in: nouvelles.map((n) => n.formatId) }, activiteId: espace } })) !== nouvelles.length) throw new ErreurMetier("Un format est introuvable dans ce catalogue.");

    const bouger = async (formatId: string, delta: number) => {
      if (delta === 0) return;
      const m = await appliquerMouvement(tx, { formatId, quantite: delta, type: "CORRECTION", origine: "CRM", auteur, motif: `Lot ${lot.numero} modifié`, politique: "AUTORISER" });
      await planifierAjustementShopify(tx, { formatId, delta, cle: `mouvement:${m.id}` });
    };
    for (const l of retirees) {
      await bouger(l.formatId, -l.quantite);
      await tx.ligneLot.delete({ where: { id: l.id } });
    }
    const couts = coutsUnitaires(s.lignes, s.fraisCents);
    for (const [i, n] of s.lignes.entries()) {
      const achat = lot.type === "ACHAT";
      const data = {
        quantite: n.quantite,
        coutUnitaireCents: couts[i],
        coutAchatCents: achat ? (n.coutAchatCents ?? null) : null,
        coutJusCents: achat ? null : (n.coutJusCents ?? null),
        coutFlaconnageCents: achat ? null : (n.coutFlaconnageCents ?? null),
        coutAutresCents: achat ? null : (n.coutAutresCents ?? null),
        fraisAchatCents: achat ? n.fraisAchatCents || null : null,
        fraisJusCents: achat ? null : n.fraisJusCents || null,
        fraisFlaconnageCents: achat ? null : n.fraisFlaconnageCents || null,
        fraisAutresCents: achat ? null : n.fraisAutresCents || null,
      };
      if (n.id === null) {
        await tx.ligneLot.create({ data: { ...data, lotId: lot.id, formatId: n.formatId, restant: n.quantite } });
        await bouger(n.formatId, n.quantite);
        continue;
      }
      const delta = n.quantite - existantes.get(n.id)!.quantite;
      const maj = await tx.ligneLot.updateMany({ where: { id: n.id, quantite: n.quantite - delta, restant: { gte: -delta } }, data: { ...data, restant: { increment: delta } } });
      if (maj.count === 0) throw new ErreurMetier("Ce lot vient d'être modifié en parallèle : réessayez.");
      await bouger(n.formatId, delta);
    }
    await tx.lot.update({ where: { id: lot.id }, data: { dateLot: s.dateLot, fournisseur: s.fournisseur, fraisCents: s.fraisCents, note: s.note } });
    await tracer({ avant, apres: { dateLot: s.dateLot, fournisseur: s.fournisseur, fraisCents: s.fraisCents, note: s.note, lignes: s.lignes.map((l, i) => ({ formatId: l.formatId, quantite: l.quantite, coutUnitaireCents: couts[i] })) } });
    return lot.numero;
  });
}

/**
 * Annule un lot dont aucune unité n'a encore été vendue ou utilisée. Un
 * transfert annulé rend ses unités à la marque d'origine et à ses séries :
 * `espacesAutorises` limite les marques sur lesquelles l'auteur peut agir.
 */
export async function annulerLot(espace: EspaceId, lotId: string, motif: string, auteur: Auteur, espacesAutorises?: EspaceId[]) {
  if (motif.trim().length < 3) throw new ErreurMetier("Le motif d'annulation est obligatoire.", { motif: "Motif obligatoire." });
  await prisma.$transaction(async (tx) => {
    const lot = await tx.lot.findFirst({ where: { id: lotId, activiteId: espace }, include: { lignes: true } });
    if (!lot) throw new ErreurMetier("Lot introuvable.");
    if (lot.statut === "ANNULE") throw new ErreurMetier("Ce lot est déjà annulé.");
    if (lot.lignes.some((l) => l.restant !== l.quantite)) throw new ErreurMetier("Des unités de ce lot ont déjà été vendues ou utilisées : il ne peut plus être annulé.");
    for (const l of lot.lignes) {
      await appliquerMouvement(tx, { formatId: l.formatId, quantite: -l.quantite, type: "CORRECTION", origine: "CRM", auteur, motif: `Annulation du lot ${lot.numero} : ${motif}`, cleUnique: `lot:${l.id}:annulation`, politique: "AUTORISER" });
      await planifierAjustementShopify(tx, { formatId: l.formatId, delta: -l.quantite, cle: `lot:${l.id}:annulation` });
      await tx.ligneLot.update({ where: { id: l.id }, data: { restant: 0 } });
      if (lot.type !== "TRANSFERT") continue;
      const sortie = await tx.mouvementStock.findUnique({ where: { cleUnique: `lot:${l.id}:sortie` }, include: { format: true } });
      if (!sortie) throw new ErreurMetier("L'origine de ce transfert est introuvable : corrigez le stock des deux espaces à la main.");
      const source = sortie.format.activiteId as EspaceId;
      if (espacesAutorises && !espacesAutorises.includes(source)) throw new ErreurMetier(`Ce transfert vient de ${ESPACES[source].nom}, un espace qui ne vous est pas attribué.`);
      await appliquerMouvement(tx, { formatId: sortie.formatId, quantite: l.quantite, type: "TRANSFERT", origine: "CRM", auteur, motif: `Annulation du transfert ${lot.numero} : ${motif}`, cleUnique: `lot:${l.id}:retour` });
      await planifierAjustementShopify(tx, { formatId: sortie.formatId, delta: l.quantite, cle: `lot:${l.id}:retour` });
      await libererConsommations(tx, { ligneLotCibleId: l.id });
      await journaliser({ activiteId: source, auteur, action: "lot.transfert_annule", entite: "Lot", entiteId: lot.id, resume: `Transfert ${lot.numero} annulé : ${l.quantite} unité(s) de retour en stock`, motif }, tx);
    }
    await tx.lot.update({ where: { id: lot.id }, data: { statut: "ANNULE" } });
    await journaliser({ activiteId: espace, auteur, action: "lot.annulation", entite: "Lot", entiteId: lot.id, resume: `Lot ${lot.numero} annulé`, motif }, tx);
  });
}

/**
 * Transfère des unités d'une marque maison (Maya, Amari) vers la Parfumerie
 * Mobile, au coût de revient de leurs lots. La référence et le format sont
 * créés dans le catalogue de la Parfumerie Mobile au premier transfert.
 */
export async function transfererVersPm(
  s: { formatSourceId: string; quantite: number; dateLot: string; note: string | null },
  auteur: Auteur,
) {
  if (!Number.isInteger(s.quantite) || s.quantite < 1) throw new ErreurMetier("Quantité entière positive.", { quantite: "Quantité invalide." });
  if (!estDateIso(s.dateLot) || s.dateLot > aujourdhui()) throw new ErreurMetier("Date de transfert invalide.", { dateLot: "Date invalide." });
  return prisma.$transaction(async (tx) => {
    const source = await tx.format.findUnique({ where: { id: s.formatSourceId }, include: { reference: true } });
    if (!source || !estEspace(source.activiteId) || source.activiteId === "pm") throw new ErreurMetier("Choisissez un format de Maison Maya ou d'Amari.");
    const marque = ESPACES[source.activiteId].nom;

    let ref = await tx.reference.findUnique({ where: { activiteId_code: { activiteId: "pm", code: source.reference.code } } });
    const s0 = source.reference;
    ref ??= await tx.reference.create({
      data: { activiteId: "pm", code: s0.code, libelle: s0.libelle, marque, famille: s0.famille, notesTete: s0.notesTete, notesCoeur: s0.notesCoeur, notesFond: s0.notesFond, accords: s0.accords, description: s0.description },
    });
    let cible = await tx.format.findFirst({ where: { activiteId: "pm", referenceId: ref.id, libelle: source.libelle } });
    cible ??= await tx.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: source.sku, libelle: source.libelle, contenanceMl: source.contenanceMl, prixVenteCents: source.prixVenteCents, quantite: 0 } });

    const numero = await prochainNumero(tx, "pm", s.dateLot);
    const lot = await tx.lot.create({
      data: { activiteId: "pm", numero, type: "TRANSFERT", dateLot: s.dateLot, fournisseur: marque, note: s.note, auteurNom: auteur.nom },
    });
    const ligne = await tx.ligneLot.create({ data: { lotId: lot.id, formatId: cible.id, quantite: s.quantite, restant: s.quantite, coutUnitaireCents: 0 } });
    await appliquerMouvement(tx, { formatId: source.id, quantite: -s.quantite, type: "TRANSFERT", origine: "CRM", auteur, motif: `Transfert vers la Parfumerie Mobile (lot ${numero})`, cleUnique: `lot:${ligne.id}:sortie` });
    await planifierAjustementShopify(tx, { formatId: source.id, delta: -s.quantite, cle: `lot:${ligne.id}:sortie` });
    const conso = await consommerFifo(tx, source.id, s.quantite, { ligneLotCibleId: ligne.id }, null);
    await tx.ligneLot.update({ where: { id: ligne.id }, data: { coutUnitaireCents: conso.coutUnitaireCents ?? 0 } });
    await appliquerMouvement(tx, { formatId: cible.id, quantite: s.quantite, type: "TRANSFERT", origine: "CRM", auteur, motif: `Transfert depuis ${marque} (lot ${numero})`, cleUnique: `lot:${ligne.id}:entree` });
    await planifierAjustementShopify(tx, { formatId: cible.id, delta: s.quantite, cle: `lot:${ligne.id}:entree` });
    await journaliser({ activiteId: "pm", auteur, action: "lot.transfert", entite: "Lot", entiteId: lot.id, resume: `Transfert ${numero} : ${s.quantite} × ${source.reference.libelle} ${source.libelle} depuis ${marque}` }, tx);
    await journaliser({ activiteId: source.activiteId, auteur, action: "lot.transfert", entite: "Lot", entiteId: lot.id, resume: `${s.quantite} × ${source.reference.libelle} ${source.libelle} transféré(s) à la Parfumerie Mobile` }, tx);
    return { lot, coutInconnu: conso.coutUnitaireCents === null };
  });
}

// ---------------------------------------------------------------------------
// Testeurs
// ---------------------------------------------------------------------------

/**
 * Met en place un testeur : une unité sort du stock. Son coût à amortir est
 * calculé automatiquement (voir lib/requetes/couts-testeurs.ts) : coût du lot
 * dont elle sort, sinon prix d'achat (prix de touche) ou coût de production.
 */
export async function mettreEnPlaceTesteur(
  espace: EspaceId,
  s: { formatId: string; date: string; emplacement: string | null; note: string | null },
  auteur: Auteur,
  options: { origine?: "CRM" | "VENDEUR" } = {},
) {
  if (!estDateIso(s.date) || s.date > aujourdhui()) throw new ErreurMetier("Date de mise en place invalide.", { date: "Date invalide." });
  const repli = (await coutsTesteurs(espace, [s.formatId])).get(s.formatId);
  return prisma.$transaction(async (tx) => {
    const f = await tx.format.findFirst({ where: { id: s.formatId, activiteId: espace }, include: { reference: true } });
    if (!f) throw new ErreurMetier("Format introuvable.", { formatId: "Format introuvable." });
    const testeur = await tx.testeur.create({
      data: { activiteId: espace, referenceId: f.referenceId, formatId: f.id, coutCents: 0, dateMiseEnPlace: s.date, emplacement: s.emplacement, note: s.note, auteurNom: auteur.nom },
    });
    // Un testeur posé dans le camion sort du stock du camion s'il y en a à
    // bord ; sinon (ou ailleurs) il sort du dépôt.
    const duCamion = espace === "pm" && /camion/i.test(s.emplacement ?? "") && f.quantiteCamion > 0;
    await appliquerMouvement(tx, { formatId: f.id, quantite: -1, type: "TESTEUR", origine: options.origine ?? "CRM", auteur, motif: `Testeur ${f.reference.libelle}${s.emplacement ? ` · ${s.emplacement}` : ""}`, cleUnique: `testeur:${testeur.id}`, emplacement: duCamion ? "CAMION" : "DEPOT" });
    // Shopify suit le dépôt : une unité qui en sort comme testeur y est décomptée.
    if (!duCamion) await planifierAjustementShopify(tx, { formatId: f.id, delta: -1, cle: `testeur:${testeur.id}` });
    const conso = await consommerFifo(tx, f.id, 1, { testeurId: testeur.id }, repli?.cents ?? null);
    const cout = conso.coutUnitaireCents;
    if (cout === null)
      throw new ErreurMetier(
        espace === "pm"
          ? `Coût d'achat inconnu pour ${f.reference.libelle} ${f.libelle} : renseignez son prix de touche ou réceptionnez un lot.`
          : `Coût de production inconnu pour ${f.reference.libelle} ${f.libelle} : saisissez une série de production.`,
        { formatId: "Coût inconnu." },
      );
    await tx.testeur.update({ where: { id: testeur.id }, data: { coutCents: cout } });
    await journaliser({ activiteId: espace, auteur, action: "testeur.creation", entite: "Testeur", entiteId: testeur.id, resume: `Testeur mis en place : ${f.reference.libelle} ${f.libelle}` }, tx);
    return testeur;
  });
}

/**
 * Déclare un testeur fini (vide ou abîmé). Avec `remettre`, un testeur neuf du
 * même format est mis en place dans la foulée, au même emplacement : une unité
 * sort du stock. Le neuf est posé d'abord, si le stock manque rien ne change.
 */
export async function retirerTesteur(espace: EspaceId, id: string, date: string, auteur: Auteur, options: { remettre?: boolean; origine?: "CRM" | "VENDEUR" } = {}) {
  if (!estDateIso(date) || date > aujourdhui()) throw new ErreurMetier("Date invalide.", { date: "Date invalide." });
  const t = await prisma.testeur.findFirst({ where: { id, activiteId: espace }, include: { reference: true } });
  if (!t) throw new ErreurMetier("Testeur introuvable.");
  if (t.statut === "RETIRE") throw new ErreurMetier("Ce testeur est déjà fini.");
  if (date < t.dateMiseEnPlace) throw new ErreurMetier("Un testeur ne peut pas être fini avant sa mise en place.", { date: "Date antérieure à la mise en place." });
  const neuf = options.remettre ? await mettreEnPlaceTesteur(espace, { formatId: t.formatId, date, emplacement: t.emplacement, note: null }, auteur, { origine: options.origine }) : null;
  await prisma.testeur.update({ where: { id }, data: { statut: "RETIRE", dateRetrait: date } });
  await journaliser({ activiteId: espace, auteur, action: "testeur.retrait", entite: "Testeur", entiteId: id, resume: `Testeur ${t.reference.libelle} fini${neuf ? ", remplacé par un neuf" : ""}` });
  return { neuf };
}

/** Corrige la fiche d'un testeur : date de mise en place, emplacement, note et coût à amortir. */
export async function modifierTesteur(espace: EspaceId, id: string, s: { date: string; emplacement: string | null; note: string | null; coutCents: number | null }, auteur: Auteur) {
  const t = await prisma.testeur.findFirst({ where: { id, activiteId: espace }, include: { reference: true } });
  if (!t) throw new ErreurMetier("Testeur introuvable.");
  if (!estDateIso(s.date) || s.date > aujourdhui()) throw new ErreurMetier("Date de mise en place invalide.", { date: "Date invalide." });
  if (t.dateRetrait && s.date > t.dateRetrait) throw new ErreurMetier("La mise en place ne peut pas suivre la fin du testeur.", { date: "Postérieure à la fin du testeur." });
  if (s.coutCents === null || s.coutCents < 0) throw new ErreurMetier("Coût invalide.", { cout: "Montant invalide (ex. 13,00)." });
  const premiere = await prisma.ligneVente.findFirst({ where: { testeurId: id, vente: { statut: "CONFIRMEE" } }, orderBy: { vente: { dateVente: "asc" } }, select: { vente: { select: { dateVente: true } } } });
  if (premiere && s.date > premiere.vente.dateVente) throw new ErreurMetier("Une décante a été vendue sur ce testeur avant cette date.", { date: "Postérieure à une décante vendue." });
  await prisma.testeur.update({ where: { id }, data: { dateMiseEnPlace: s.date, emplacement: s.emplacement, note: s.note, coutCents: s.coutCents } });
  await journaliser({ activiteId: espace, auteur, action: "testeur.modification", entite: "Testeur", entiteId: id, resume: `Testeur ${t.reference.libelle} modifié`, details: { avant: { date: t.dateMiseEnPlace, emplacement: t.emplacement, coutCents: t.coutCents }, apres: { date: s.date, emplacement: s.emplacement, coutCents: s.coutCents } } });
}

/** Un testeur déclaré fini par erreur redevient actif. */
export async function remettreTesteur(espace: EspaceId, id: string, auteur: Auteur) {
  const t = await prisma.testeur.findFirst({ where: { id, activiteId: espace }, include: { reference: true } });
  if (!t) throw new ErreurMetier("Testeur introuvable.");
  if (t.statut !== "RETIRE") throw new ErreurMetier("Ce testeur est déjà en place.");
  await prisma.testeur.update({ where: { id }, data: { statut: "ACTIF", dateRetrait: null } });
  await journaliser({ activiteId: espace, auteur, action: "testeur.remise", entite: "Testeur", entiteId: id, resume: `Testeur ${t.reference.libelle} remis en place` });
}

/**
 * Supprime un testeur mis en place par erreur. Avec `retourStock`, son unité
 * revient là d'où elle était sortie (dépôt ou camion) et dans son lot.
 */
export async function supprimerTesteur(espace: EspaceId, id: string, retourStock: boolean, auteur: Auteur) {
  await prisma.$transaction(async (tx) => {
    const t = await tx.testeur.findFirst({ where: { id, activiteId: espace }, include: { reference: true, format: true, _count: { select: { decantes: true } } } });
    if (!t) throw new ErreurMetier("Testeur introuvable.");
    if (t._count.decantes > 0) throw new ErreurMetier("Des décantes ont été vendues sur ce testeur : déclarez-le fini plutôt que de le supprimer.");
    const sortie = retourStock ? await tx.mouvementStock.findUnique({ where: { cleUnique: `testeur:${id}` } }) : null;
    if (sortie) {
      const emplacement = sortie.emplacement === "CAMION" ? "CAMION" : "DEPOT";
      await appliquerMouvement(tx, { formatId: t.formatId, quantite: 1, type: "TESTEUR", origine: "CRM", auteur, motif: `Testeur ${t.reference.libelle} supprimé`, cleUnique: `testeur:${id}:retour`, emplacement });
      if (emplacement === "DEPOT") await planifierAjustementShopify(tx, { formatId: t.formatId, delta: 1, cle: `testeur:${id}:retour` });
      await libererConsommations(tx, { testeurId: id });
    }
    await tx.testeur.delete({ where: { id } });
    await journaliser({ activiteId: espace, auteur, action: "testeur.suppression", entite: "Testeur", entiteId: id, resume: `Testeur ${t.reference.libelle} ${t.format.libelle} supprimé${sortie ? ", unité remise en stock" : ""}`, details: { coutCents: t.coutCents, dateMiseEnPlace: t.dateMiseEnPlace } }, tx);
  });
}

// ---------------------------------------------------------------------------
// Amortissements
// ---------------------------------------------------------------------------

type SaisieAmortissement = { libelle: string; montantCents: number | null; dateDebut: string; posteId: string | null; note: string | null };

async function validerAmortissement(espace: EspaceId, s: SaisieAmortissement) {
  const champs: Record<string, string> = {};
  if (s.libelle.trim().length < 2) champs.libelle = "Libellé obligatoire.";
  if (s.montantCents === null || s.montantCents <= 0) champs.montant = "Montant positif obligatoire.";
  if (!estDateIso(s.dateDebut)) champs.dateDebut = "Date de début invalide.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  if (s.posteId && !(await prisma.poste.findFirst({ where: { id: s.posteId, activiteId: espace } }))) throw new ErreurMetier("Poste inconnu.");
  return { libelle: s.libelle.trim(), montantCents: s.montantCents!, dateDebut: s.dateDebut, posteId: s.posteId, note: s.note };
}

export async function modifierAmortissement(espace: EspaceId, id: string, s: SaisieAmortissement, auteur: Auteur) {
  const a = await prisma.amortissement.findFirst({ where: { id, activiteId: espace, statut: "ACTIF" } });
  if (!a) throw new ErreurMetier("Amortissement introuvable ou annulé.");
  const data = await validerAmortissement(espace, s);
  await prisma.amortissement.update({ where: { id }, data });
  await journaliser({ activiteId: espace, auteur, action: "amortissement.modification", entite: "Amortissement", entiteId: id, resume: `Amortissement « ${data.libelle} » modifié`, details: { avant: { libelle: a.libelle, montantCents: a.montantCents, dateDebut: a.dateDebut }, apres: data } });
}

export async function creerAmortissement(
  espace: EspaceId,
  s: SaisieAmortissement,
  auteur: Auteur,
) {
  const a = await prisma.amortissement.create({ data: { ...(await validerAmortissement(espace, s)), activiteId: espace, auteurNom: auteur.nom } });
  await journaliser({ activiteId: espace, auteur, action: "amortissement.creation", entite: "Amortissement", entiteId: a.id, resume: `Amortissement « ${a.libelle} » ouvert`, details: { montantCents: a.montantCents } });
  return a;
}

export async function annulerAmortissement(espace: EspaceId, id: string, motif: string, auteur: Auteur) {
  if (motif.trim().length < 3) throw new ErreurMetier("Le motif d'annulation est obligatoire.", { motif: "Motif obligatoire." });
  const a = await prisma.amortissement.findFirst({ where: { id, activiteId: espace } });
  if (!a || a.statut === "ANNULE") throw new ErreurMetier("Amortissement introuvable ou déjà annulé.");
  await prisma.amortissement.update({ where: { id }, data: { statut: "ANNULE" } });
  await journaliser({ activiteId: espace, auteur, action: "amortissement.annulation", entite: "Amortissement", entiteId: id, resume: `Amortissement « ${a.libelle} » annulé`, motif });
}
