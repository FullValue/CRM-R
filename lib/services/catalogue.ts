import { prisma, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import type { EspaceId } from "@/lib/domaine";
import { appliquerMouvement } from "./stock";
import { ErreurMetier } from "./resultat";

type Auteur = { id: string; nom: string };

/** Stock de départ d'un format qui vient d'être créé : chaque emplacement donne un mouvement d'entrée tracé. */
export async function entrerStockDepart(tx: Tx, formatId: string, stock: { depot: number; camion: number }, auteur: Auteur) {
  for (const [emplacement, quantite] of [["DEPOT", stock.depot], ["CAMION", stock.camion]] as const)
    if (quantite > 0) await appliquerMouvement(tx, { formatId, quantite, type: "ENTREE", origine: "CRM", auteur, motif: "Stock de départ", emplacement });
}

/** Ce qui empêche d'effacer des formats sans casser l'historique, en clair ; null si rien. */
async function historique(tx: Tx, formatIds: string[]): Promise<string | null> {
  const where = { formatId: { in: formatIds } };
  const [ventes, lots, testeurs] = await Promise.all([tx.ligneVente.count({ where }), tx.ligneLot.count({ where }), tx.testeur.count({ where })]);
  const liens = [ventes && `${ventes} ligne(s) de vente`, lots && `${lots} ligne(s) de commande ou de série`, testeurs && `${testeurs} testeur(s)`].filter(Boolean);
  return liens.length ? liens.join(", ") : null;
}

async function effacerFormats(tx: Tx, formatIds: string[]) {
  const where = { formatId: { in: formatIds } };
  await tx.operationSync.deleteMany({ where });
  await tx.mouvementStock.deleteMany({ where });
  await tx.prixTouche.deleteMany({ where });
  await tx.format.deleteMany({ where: { id: { in: formatIds } } });
}

/**
 * Supprime définitivement un produit créé par erreur. Dès qu'il a servi
 * (vente, commande, testeur), seul l'archivage reste possible.
 */
export async function supprimerReference(espace: EspaceId, id: string, auteur: Auteur) {
  await prisma.$transaction(async (tx) => {
    const ref = await tx.reference.findFirst({ where: { id, activiteId: espace }, include: { formats: true } });
    if (!ref) throw new ErreurMetier("Produit introuvable dans cet espace.");
    const ids = ref.formats.map((f) => f.id);
    const liens = await historique(tx, ids);
    if (liens) throw new ErreurMetier(`Ce produit a un historique (${liens}) : archivez-le plutôt, il disparaîtra de la saisie sans fausser vos chiffres.`);
    await effacerFormats(tx, ids);
    await tx.reference.delete({ where: { id } });
    await journaliser({ activiteId: espace, auteur, action: "reference.suppression", entite: "Reference", entiteId: id, resume: `Produit ${ref.code} · ${ref.libelle} supprimé`, details: { formats: ref.formats.map((f) => ({ sku: f.sku, libelle: f.libelle, quantite: f.quantite })) } }, tx);
  });
}

export async function supprimerFormat(espace: EspaceId, id: string, auteur: Auteur) {
  return prisma.$transaction(async (tx) => {
    const f = await tx.format.findFirst({ where: { id, activiteId: espace }, include: { reference: { include: { _count: { select: { formats: true } } } } } });
    if (!f) throw new ErreurMetier("Format introuvable dans cet espace.");
    if (f.reference._count.formats <= 1) throw new ErreurMetier("C'est le seul format de ce produit : supprimez ou archivez le produit entier.");
    const liens = await historique(tx, [id]);
    if (liens) throw new ErreurMetier(`Ce format a un historique (${liens}) : archivez-le plutôt depuis « Modifier ».`);
    await effacerFormats(tx, [id]);
    await journaliser({ activiteId: espace, auteur, action: "format.suppression", entite: "Format", entiteId: id, resume: `Format ${f.sku} supprimé de ${f.reference.code}`, details: { quantite: f.quantite } }, tx);
    return f.referenceId;
  });
}

export const CODE_REFERENCE = /^[A-Z0-9][A-Z0-9._-]{1,30}$/;
const CODE_FORMAT = /^[A-Z0-9][A-Z0-9._-]{1,40}$/;
const comparable = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

export type SaisieProduit = {
  code: string;
  libelle: string;
  famille: string | null;
  marque: string | null;
  format: { libelle: string; sku: string; prixVenteCents: number; contenanceMl: number | null };
  stock: { depot: number; camion: number };
  /** Coût unitaire de départ (prix d'achat ou coût de production), facultatif. */
  coutCents: number | null;
  /** Un libellé proche existe déjà et ce n'est pas un doublon. */
  accepterSimilaire: boolean;
};

/** Crée un produit avec son premier format et son stock de départ. */
export async function creerProduit(espace: EspaceId, s: SaisieProduit, auteur: Auteur) {
  const champs: Record<string, string> = {};
  if (!CODE_REFERENCE.test(s.code)) champs.code = "Code de référence : lettres, chiffres, tirets (ex. PM-015).";
  if (s.libelle.length < 2) champs.libelle = "Libellé obligatoire.";
  if (!CODE_FORMAT.test(s.format.sku)) champs.sku = "Code de format (SKU) : lettres, chiffres, tirets.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  const existantes = await prisma.reference.findMany({ where: { activiteId: espace }, select: { code: true, libelle: true } });
  if (existantes.some((r) => r.code === s.code)) throw new ErreurMetier(`La référence ${s.code} existe déjà dans cet espace.`, { code: "Code déjà utilisé." });
  const similaire = existantes.find((r) => comparable(r.libelle) === comparable(s.libelle));
  if (similaire && !s.accepterSimilaire)
    throw new ErreurMetier(`Une référence au libellé proche existe déjà (${similaire.code} · ${similaire.libelle}). Cochez « Créer quand même » si ce n'est pas un doublon.`, { confirmerSimilaire: "Doublon possible." });
  if (await prisma.format.findUnique({ where: { activiteId_sku: { activiteId: espace, sku: s.format.sku } } }))
    throw new ErreurMetier(`Le code de format ${s.format.sku} est déjà utilisé.`, { sku: "SKU déjà utilisé." });
  return prisma.$transaction(async (tx) => {
    const r = await tx.reference.create({ data: { activiteId: espace, code: s.code, libelle: s.libelle, famille: s.famille, marque: s.marque } });
    const f = await tx.format.create({ data: { activiteId: espace, referenceId: r.id, sku: s.format.sku, libelle: s.format.libelle, prixVenteCents: s.format.prixVenteCents, contenanceMl: s.format.contenanceMl } });
    await entrerStockDepart(tx, f.id, s.stock, auteur);
    if (s.coutCents !== null) await tx.prixTouche.create({ data: { referenceId: r.id, coutCents: s.coutCents, dateEffet: new Date(), auteurNom: auteur.nom } });
    await journaliser({ activiteId: espace, auteur, action: "reference.creation", entite: "Reference", entiteId: r.id, resume: `Référence ${s.code} · ${s.libelle} créée` }, tx);
    return r;
  });
}

/** Ajoute un format à un produit existant. */
export async function ajouterFormatProduit(espace: EspaceId, referenceId: string, f: SaisieProduit["format"], stock: SaisieProduit["stock"], auteur: Auteur) {
  const ref = await prisma.reference.findFirst({ where: { id: referenceId, activiteId: espace } });
  if (!ref) throw new ErreurMetier("Référence introuvable.");
  if (!CODE_FORMAT.test(f.sku)) throw new ErreurMetier("Code de format (SKU) : lettres, chiffres, tirets.", { sku: "Code invalide." });
  if (await prisma.format.findUnique({ where: { activiteId_sku: { activiteId: espace, sku: f.sku } } })) throw new ErreurMetier(`Le code de format ${f.sku} est déjà utilisé.`, { sku: "SKU déjà utilisé." });
  await prisma.$transaction(async (tx) => {
    const cree = await tx.format.create({ data: { activiteId: espace, referenceId, sku: f.sku, libelle: f.libelle, prixVenteCents: f.prixVenteCents, contenanceMl: f.contenanceMl } });
    await entrerStockDepart(tx, cree.id, stock, auteur);
    await journaliser({ activiteId: espace, auteur, action: "format.creation", entite: "Format", entiteId: cree.id, resume: `Format ${f.sku} ajouté à ${ref.code}` }, tx);
  });
}

/** Change le prix de vente d'un format. Les ventes passées gardent leur prix. */
export async function changerPrixVente(espace: EspaceId, formatId: string, prixVenteCents: number, auteur: Auteur) {
  if (!Number.isInteger(prixVenteCents) || prixVenteCents < 0) throw new ErreurMetier("Prix de vente invalide.", { prix: "Montant invalide." });
  const f = await prisma.format.findFirst({ where: { id: formatId, activiteId: espace }, include: { reference: true } });
  if (!f) throw new ErreurMetier("Format introuvable.");
  await prisma.format.update({ where: { id: formatId }, data: { prixVenteCents } });
  await journaliser({ activiteId: espace, auteur, action: "format.modification", entite: "Format", entiteId: formatId, resume: `Format ${f.sku} modifié (prix)`, details: { avant: { prixVenteCents: f.prixVenteCents }, apres: { prixVenteCents } } });
}

/** Coût unitaire d'un format, à partir de maintenant : prix d'achat à la Parfumerie Mobile, coût de production chez une marque. */
export async function saisirCout(espace: EspaceId, formatId: string, coutCents: number | null, auteur: Auteur) {
  if (coutCents === null || coutCents < 0) throw new ErreurMetier("Coût invalide : un montant en euros, ex. 4,50.", { cout: "Montant invalide." });
  const f = await prisma.format.findFirst({ where: { id: formatId, activiteId: espace }, include: { reference: true } });
  if (!f) throw new ErreurMetier("Format introuvable.");
  await prisma.prixTouche.create({ data: { referenceId: f.referenceId, formatId, coutCents, dateEffet: new Date(), auteurNom: auteur.nom } });
  await journaliser({ activiteId: espace, auteur, action: espace === "pm" ? "prix_touche.ajout" : "cout_production.saisie", entite: "Format", entiteId: formatId, resume: `Coût ${f.reference.libelle} ${f.libelle} : ${(coutCents / 100).toFixed(2)} €` });
}
