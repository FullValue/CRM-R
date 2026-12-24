import { prisma } from "@/lib/db";
import { pointsEnCours, prochainPalier, trier } from "./parcours";

/** Tout ce que montre une carte (page web, Apple Wallet, Google Wallet). */
export async function apercuCarte(ou: { id: string } | { jeton: string }) {
  const c = await prisma.carteFidelite.findUnique({
    where: ou,
    include: {
      _count: { select: { appareils: true } },
      recompenses: { where: { statut: { in: ["DISPONIBLE", "REMISE"] } }, orderBy: { debloqueeLe: "desc" } },
      mouvements: { orderBy: { createdAt: "desc" }, take: 8 },
      envois: { where: { statut: "ENVOYE" }, orderBy: { envoyeLe: "desc" }, take: 5 },
    },
  });
  if (!c) return null;
  const programme = await prisma.programmeFidelite.findUnique({ where: { activiteId: c.activiteId }, include: { paliers: { where: { actif: true } } } });
  if (!programme) return null;
  const paliers = trier(programme.paliers);
  const points = pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour });
  return { carte: c, programme, paliers, points, prochain: prochainPalier(points, paliers), disponibles: c.recompenses.filter((r) => r.statut === "DISPONIBLE") };
}
export type ApercuCarte = NonNullable<Awaited<ReturnType<typeof apercuCarte>>>;
