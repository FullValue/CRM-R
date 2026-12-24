import { prisma, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { ErreurMetier } from "@/lib/services/resultat";
import { crediter } from "./cartes";
import { pointsEnCours } from "./parcours";

/**
 * Deux cartes dans le même iPhone. Un site ne peut pas lire le Wallet, mais
 * l'iPhone s'inscrit au CRM avec le même identifiant pour chaque carte : c'est
 * la preuve qu'elles sont dans le même téléphone.
 */
async function paire(tx: Tx, carteId: string) {
  const lire = { recompenses: { where: { statut: { in: ["DISPONIBLE", "REMISE"] } }, select: { id: true } } };
  const c = await tx.carteFidelite.findUnique({ where: { id: carteId }, include: { ...lire, appareils: { select: { appareilId: true } } } });
  if (!c || c.statut !== "ACTIVE" || !c.appareils.length) return null;
  const autre = await tx.carteFidelite.findFirst({
    where: { activiteId: c.activiteId, statut: "ACTIVE", id: { not: c.id }, appareils: { some: { appareilId: { in: c.appareils.map((a) => a.appareilId) } } } },
    include: lire,
    orderBy: { createdAt: "asc" },
  });
  if (!autre) return null;
  // Une carte qui a déjà eu un cadeau reste : déplacer ses points le donnerait deux fois.
  const entamee = (x: typeof autre) => x.tour > 1 || x.recompenses.length > 0;
  if (entamee(c) && entamee(autre)) return null;
  const [ancienne, recente] = c.createdAt <= autre.createdAt ? [c, autre] : [autre, c];
  const retiree = entamee(recente) ? ancienne : recente;
  return { courante: c, autre, gardee: retiree === ancienne ? recente : ancienne, retiree };
}
const solde = (c: { pointsTotal: number; pointsBase: number; tour: number }) => pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour });

/** L'autre carte du même téléphone, si on peut n'en garder qu'une. */
export async function autreCarteDuTelephone(carteId: string) {
  const p = await paire(prisma, carteId);
  return p && { numero: p.autre.numero, points: solde(p.autre), gardee: p.gardee.numero };
}

/** Réunit les points sur une seule carte et bloque l'autre, à la demande du client. */
export async function regrouperCartes(jeton: string) {
  return prisma.$transaction(async (tx) => {
    const c = await tx.carteFidelite.findUnique({ where: { jeton }, select: { id: true } });
    const p = c && (await paire(tx, c.id));
    if (!p) throw new ErreurMetier("Rien à réunir : il n'y a qu'une carte dans ce téléphone.");
    const { gardee, retiree } = p;
    const pris = await tx.carteFidelite.updateMany({ where: { id: retiree.id, statut: "ACTIVE" }, data: { statut: "BLOQUEE", majLe: new Date() } });
    if (!pris.count) throw new ErreurMetier("Ces cartes sont déjà réunies.");
    const points = solde(retiree);
    await crediter(tx, retiree.id, -points, { type: "AJUSTEMENT", libelle: `Points passés sur ${gardee.numero}`, cleUnique: `reunion:${retiree.id}:sortie` });
    await crediter(tx, gardee.id, points, { type: "AJUSTEMENT", libelle: `Points de la carte ${retiree.numero}`, cleUnique: `reunion:${retiree.id}:entree` });
    await journaliser({ activiteId: gardee.activiteId, action: "fidelite.reunion", entite: "CarteFidelite", entiteId: gardee.id, resume: `Carte ${retiree.numero} réunie avec ${gardee.numero} (${points} points), même téléphone` }, tx);
    return { gardeeId: gardee.id, retireeId: retiree.id, jeton: gardee.jeton, retiree: retiree.numero };
  });
}
