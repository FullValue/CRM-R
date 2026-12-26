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
