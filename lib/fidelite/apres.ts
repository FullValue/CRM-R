import { after } from "next/server";
import { prisma } from "@/lib/db";
import { rafraichirToutesLesCartes, rafraichirWallets } from "./canaux";
import { traiterFile } from "./messages";

/** Envoie les messages dus d'une carte, ou met au moins à jour ses points dans le Wallet. */
export async function informerCarte(carteId: string) {
  const { envoyes } = await traiterFile({ carteId });
  if (envoyes === 0) await rafraichirWallets(carteId);
}

/**
 * Après la réponse au vendeur ou au client : envoie les messages dus et met à
 * jour les cartes Wallet. Une panne d'envoi ne touche jamais la vente.
 */
export function envoyerEnsuite(ou: { venteId?: string; carteId?: string } = {}) {
  after(async () => {
    try {
      const mouvements = ou.venteId ? await prisma.mouvementPoints.findMany({ where: { venteId: ou.venteId }, select: { carteId: true }, distinct: ["carteId"] }) : [];
      const cartes = [...new Set([...mouvements.map((m) => m.carteId), ...(ou.carteId ? [ou.carteId] : [])])];
      for (const carteId of cartes) await informerCarte(carteId);
    } catch (e) {
      console.error("[fidelite] envoi différé", e instanceof Error ? e.message : e);
    }
  });
}

/** Après un changement de cadeau : toutes les cartes Wallet reprennent la nouvelle route. */
export function redessinerEnsuite(activiteId: string) {
  after(() => rafraichirToutesLesCartes(activiteId).catch((e) => console.error("[fidelite] mise à jour des cartes", e instanceof Error ? e.message : e)));
}
