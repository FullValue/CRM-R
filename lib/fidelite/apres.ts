import { after } from "next/server";
import { prisma } from "@/lib/db";
import { rafraichirWallets } from "./canaux";
import { traiterFile } from "./messages";

/**
 * Après la réponse au vendeur ou au client : envoie les messages dus et met à
 * jour les cartes Wallet. Une panne d'envoi ne touche jamais la vente.
 */
export function envoyerEnsuite(ou: { venteId?: string; carteId?: string } = {}) {
  after(async () => {
    try {
      const mouvements = ou.venteId ? await prisma.mouvementPoints.findMany({ where: { venteId: ou.venteId }, select: { carteId: true }, distinct: ["carteId"] }) : [];
      const cartes = [...new Set([...mouvements.map((m) => m.carteId), ...(ou.carteId ? [ou.carteId] : [])])];
      for (const carteId of cartes) {
        const { envoyes } = await traiterFile({ carteId });
        if (envoyes === 0) await rafraichirWallets(carteId);
      }
    } catch (e) {
      console.error("[fidelite] envoi différé", e instanceof Error ? e.message : e);
    }
  });
}
