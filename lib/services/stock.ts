import { prisma, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import type { Emplacement, EspaceId } from "@/lib/domaine";
import { ErreurMetier } from "./resultat";

export type Mouvement = {
  formatId: string;
  quantite: number; // signée
  type: "ENTREE" | "SORTIE_VENTE" | "AJUSTEMENT" | "RETOUR" | "CORRECTION" | "IMPORT" | "SHOPIFY" | "TESTEUR" | "TRANSFERT";
  origine: "CRM" | "VENDEUR" | "IMPORT" | "SHOPIFY";
  auteur?: { id: string; nom: string } | null;
  motif?: string | null;
  venteId?: string | null;
  cleUnique?: string | null;
  /** D03 : BLOQUER refuse une sortie au-delà du stock disponible. */
  politique?: "BLOQUER" | "AUTORISER";
  /** Emplacement touché : le dépôt par défaut, ou le camion. */
  emplacement?: Emplacement;
};

const ESSAIS = 4;

function nomArticle(f: { libelle: string; reference: { libelle: string } }) {
  return `${f.reference.libelle} ${f.libelle}`;
}

/**
 * Applique un mouvement de stock tracé (STK-02) sur le dépôt ou le camion.
 * Le stock total est `quantite`, dont `quantiteCamion` chargé dans le camion ;
 * le dépôt est la différence. La mise à jour est conditionnelle (verrou
 * optimiste) : deux ventes concurrentes sur le dernier article ne peuvent pas
 * toutes deux passer (STK-03, R05). `cleUnique` évite tout double débit.
 */
export async function appliquerMouvement(tx: Tx, m: Mouvement) {
  if (!Number.isInteger(m.quantite) || m.quantite === 0) throw new ErreurMetier("La quantité du mouvement doit être un entier non nul.");
  if (m.cleUnique) {
    const deja = await tx.mouvementStock.findUnique({ where: { cleUnique: m.cleUnique } });
    if (deja) return deja;
  }
  const emplacement = m.emplacement ?? "DEPOT";
  const bloquer = m.quantite < 0 && (m.politique ?? "BLOQUER") === "BLOQUER";
  for (let essai = 0; essai < ESSAIS; essai++) {
    const f = await tx.format.findUnique({ where: { id: m.formatId }, include: { reference: true } });
    if (!f) throw new ErreurMetier("Format introuvable.");
    const camion = f.quantiteCamion;
    const depot = f.quantite - camion;
    let dCamion = 0;
    if (emplacement === "CAMION") {
      if (bloquer && camion < -m.quantite)
        throw new ErreurMetier(`Stock insuffisant dans le camion pour ${nomArticle(f)} : ${camion} à bord, ${-m.quantite} demandé(s)${depot > 0 ? ` (${depot} au dépôt)` : ""}.`);
      dCamion = m.quantite < 0 ? -Math.min(Math.max(camion, 0), -m.quantite) : m.quantite;
    } else {
      if (bloquer && depot < -m.quantite)
        throw new ErreurMetier(`Stock insuffisant ${camion > 0 ? "au dépôt " : ""}pour ${nomArticle(f)} : ${depot} disponible(s), ${-m.quantite} demandé(s)${camion > 0 ? ` (${camion} dans le camion)` : ""}.`);
      // Le camion ne peut pas contenir plus que le stock total.
      const total = f.quantite + m.quantite;
      if (total < camion) dCamion = Math.max(total, 0) - camion;
    }
    const maj = await tx.format.updateMany({
      where: { id: f.id, quantite: f.quantite, quantiteCamion: camion },
      data: { quantite: { increment: m.quantite }, quantiteCamion: { increment: dCamion }, stockMajLe: new Date() },
    });
    if (maj.count === 0) continue; // modifié entre-temps : on relit et on recommence
    return tx.mouvementStock.create({
      data: {
        formatId: m.formatId,
        type: m.type,
        quantite: m.quantite,
        stockApres: f.quantite + m.quantite,
        emplacement,
        origine: m.origine,
        auteurId: m.auteur?.id ?? null,
        auteurNom: m.auteur?.nom ?? (m.origine === "SHOPIFY" ? "Shopify" : "Système"),
        motif: m.motif ?? null,
        venteId: m.venteId ?? null,
        cleUnique: m.cleUnique ?? null,
      },
    });
  }
  throw new ErreurMetier("Le stock de cet article vient d'être modifié par une autre opération : réessayez.");
}

/**
 * Déplace du stock entre le dépôt et le camion, sans changer le stock total.
 * `quantite` > 0 : chargement du camion depuis le dépôt ; < 0 : retour au dépôt.
 */
export async function deplacerVersCamion(
  tx: Tx,
  p: { formatId: string; quantite: number; auteur: { id: string; nom: string }; motif?: string | null },
) {
  if (!Number.isInteger(p.quantite) || p.quantite === 0) throw new ErreurMetier("Quantité entière non nulle attendue.");
  for (let essai = 0; essai < ESSAIS; essai++) {
    const f = await tx.format.findUnique({ where: { id: p.formatId }, include: { reference: true } });
    if (!f) throw new ErreurMetier("Format introuvable.");
    const depot = f.quantite - f.quantiteCamion;
    if (p.quantite > 0 && depot < p.quantite)
      throw new ErreurMetier(`Seulement ${Math.max(depot, 0)} ${nomArticle(f)} au dépôt : impossible d'en charger ${p.quantite}.`);
    if (p.quantite < 0 && f.quantiteCamion < -p.quantite)
      throw new ErreurMetier(`Seulement ${f.quantiteCamion} ${nomArticle(f)} dans le camion : impossible d'en rendre ${-p.quantite}.`);
    const maj = await tx.format.updateMany({
      where: { id: f.id, quantite: f.quantite, quantiteCamion: f.quantiteCamion },
      data: { quantiteCamion: { increment: p.quantite }, stockMajLe: new Date() },
    });
    if (maj.count === 0) continue;
    return tx.mouvementStock.create({
      data: {
        formatId: f.id,
        type: "CHARGEMENT",
        quantite: p.quantite,
        stockApres: f.quantite,
        emplacement: "CAMION",
        origine: "CRM",
        auteurId: p.auteur.id,
        auteurNom: p.auteur.nom,
        motif: p.motif || (p.quantite > 0 ? "Chargement du camion" : "Retour au dépôt"),
      },
    });
  }
  throw new ErreurMetier("Le stock de cet article vient d'être modifié par une autre opération : réessayez.");
}

/** Met en file un ajustement Shopify pour un format lié (SHP-03). */
export async function planifierAjustementShopify(
  tx: Tx,
  p: { formatId: string; delta: number; cle: string; venteId?: string | null },
): Promise<boolean> {
  const f = await tx.format.findUnique({ where: { id: p.formatId } });
  if (!f || f.lienStatut !== "LIE" || !f.shopifyInventoryItemId) return false;
  const boutique = await tx.boutique.findFirst({ where: { activiteId: f.activiteId } });
  const existe = await tx.operationSync.findUnique({ where: { cle: p.cle } });
  if (existe) return true;
  await tx.operationSync.create({
    data: { formatId: p.formatId, delta: p.delta, cle: p.cle, venteId: p.venteId ?? null, boutiqueId: boutique?.id ?? null },
  });
  return true;
}

/**
 * Saisie directe du stock d'un emplacement : on indique le nombre d'unités
 * réellement présentes au camion ou au dépôt (seul emplacement des marques
 * maison), l'écart devient
 * un mouvement tracé (ajout ou retrait). Le stock total change ; un transfert
 * dépôt ↔ camion passe par deplacerVersCamion. L'écart est calculé dans la
 * transaction, sur le stock à cet instant. Renvoie l'écart appliqué.
 */
export async function saisirStockLieu(p: { espace?: EspaceId; formatId: string; emplacement: Emplacement; valeur: number; auteur: { id: string; nom: string } }): Promise<number> {
  const espace = p.espace ?? "pm";
  if (!Number.isInteger(p.valeur) || p.valeur < 0 || p.valeur > 100000) throw new ErreurMetier("Nombre d'unités entier, positif ou nul.");
  if (p.emplacement !== "CAMION" && p.emplacement !== "DEPOT") throw new ErreurMetier("Emplacement inconnu.");
  if (p.emplacement === "CAMION" && espace !== "pm") throw new ErreurMetier("Seule la Parfumerie Mobile a un camion.");
  const lieu = espace !== "pm" ? "stock" : p.emplacement === "CAMION" ? "camion" : "dépôt";
  return prisma.$transaction(async (tx) => {
    const f = await tx.format.findFirst({ where: { id: p.formatId, activiteId: espace }, include: { reference: true } });
    if (!f) throw new ErreurMetier("Article introuvable.");
    const actuel = p.emplacement === "CAMION" ? f.quantiteCamion : f.quantite - f.quantiteCamion;
    const ecart = p.valeur - actuel;
    if (ecart === 0) return 0;
    const motif = `${espace === "pm" ? `Stock ${lieu}` : "Stock"} saisi : ${actuel} → ${p.valeur}`;
    const m = await appliquerMouvement(tx, { formatId: f.id, quantite: ecart, type: ecart > 0 ? "ENTREE" : "AJUSTEMENT", origine: "CRM", auteur: p.auteur, motif, politique: "AUTORISER", emplacement: p.emplacement });
    // Shopify suit le dépôt.
    if (p.emplacement === "DEPOT") await planifierAjustementShopify(tx, { formatId: f.id, delta: ecart, cle: `mouvement:${m.id}` });
    await journaliser({ activiteId: espace, auteur: p.auteur, action: "stock.mouvement", entite: "Format", entiteId: f.id, resume: `${f.reference.libelle} ${f.libelle} : ${lieu} ${actuel} → ${p.valeur} (${ecart > 0 ? "+" : ""}${ecart})`, motif }, tx);
    return ecart;
  });
}
