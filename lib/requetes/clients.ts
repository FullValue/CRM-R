import { prisma } from "@/lib/db";
import { normaliserNomClient } from "@/lib/calcul/clients";
import type { EspaceId } from "@/lib/domaine";

export type ClientTrouve = { id: string; nom: string; telephone: string | null; achats: number; dernierAchat: string | null; totalCents: number };

/** Statistiques d'achat (ventes confirmées) des fiches données. */
async function statistiques(ids: string[]) {
  if (ids.length === 0) return new Map<string, { achats: number; totalCents: number; dernierAchat: string | null }>();
  const g = await prisma.vente.groupBy({
    by: ["clientId"],
    where: { clientId: { in: ids }, statut: "CONFIRMEE" },
    _count: { _all: true },
    _sum: { montantCents: true },
    _max: { dateVente: true },
  });
  return new Map(g.map((x) => [x.clientId!, { achats: x._count._all, totalCents: x._sum.montantCents ?? 0, dernierAchat: x._max.dateVente ?? null }]));
}

/** Recherche d'un client à la saisie d'une vente : par nom (casse et accents ignorés) ou téléphone. */
export async function rechercherClients(espace: EspaceId, q: string, limite = 8): Promise<ClientTrouve[]> {
  const n = normaliserNomClient(q);
  const chiffres = q.replace(/[^\d]/g, "");
  if (n.length < 1) return [];
  const clients = await prisma.client.findMany({
    where: { activiteId: espace, OR: [{ nomNormalise: { contains: n } }, ...(chiffres.length >= 3 ? [{ telephone: { contains: chiffres } }] : [])] },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });
  const stats = await statistiques(clients.map((c) => c.id));
  return clients
    .map((c) => ({ id: c.id, nom: c.nom, telephone: c.telephone, ...(stats.get(c.id) ?? { achats: 0, totalCents: 0, dernierAchat: null }) }))
    // Les noms qui commencent par la saisie d'abord, puis les clients les plus récents.
    .sort((a, b) => Number(normaliserNomClient(b.nom).startsWith(n)) - Number(normaliserNomClient(a.nom).startsWith(n)) || (b.dernierAchat ?? "").localeCompare(a.dernierAchat ?? ""))
    .slice(0, limite);
}

/** Liste des fiches d'un espace, avec leurs achats, du plus récent au plus ancien. */
export async function listeClients(espace: EspaceId, q?: string) {
  const n = q ? normaliserNomClient(q) : "";
  const chiffres = (q ?? "").replace(/[^\d]/g, "");
  const clients = await prisma.client.findMany({
    where: { activiteId: espace, ...(n ? { OR: [{ nomNormalise: { contains: n } }, { email: { contains: n } }, ...(chiffres.length >= 3 ? [{ telephone: { contains: chiffres } }] : [])] } : {}) },
  });
  const stats = await statistiques(clients.map((c) => c.id));
  return clients
    .map((c) => ({ ...c, ...(stats.get(c.id) ?? { achats: 0, totalCents: 0, dernierAchat: null }) }))
    .sort((a, b) => (b.dernierAchat ?? "").localeCompare(a.dernierAchat ?? "") || a.nom.localeCompare(b.nom));
}

/** Fiche détaillée : coordonnées, totaux et historique d'achat (ventes annulées comprises, signalées). */
export async function ficheClient(espace: EspaceId, id: string) {
  const c = await prisma.client.findFirst({
    where: { id, activiteId: espace },
    include: { ventes: { include: { lignes: true, vendeur: { select: { nom: true } } }, orderBy: [{ dateVente: "desc" }, { saisieLe: "desc" }] } },
  });
  if (!c) return null;
  const confirmees = c.ventes.filter((v) => v.statut === "CONFIRMEE");
  const totalCents = confirmees.reduce((a, v) => a + v.montantCents, 0);
  // Parfums achetés, du plus fréquent au moins fréquent (décantes comprises).
  const parfums = new Map<string, { libelle: string; fois: number }>();
  for (const v of confirmees) for (const l of v.lignes) {
    const e = parfums.get(l.referenceId) ?? { libelle: l.referenceLibelle, fois: 0 };
    e.fois += 1;
    parfums.set(l.referenceId, e);
  }
  return {
    ...c,
    achats: confirmees.length,
    totalCents,
    panierMoyenCents: confirmees.length ? Math.round(totalCents / confirmees.length) : 0,
    premierAchat: confirmees.at(-1)?.dateVente ?? null,
    dernierAchat: confirmees[0]?.dateVente ?? null,
    parfums: [...parfums.values()].sort((a, b) => b.fois - a.fois || a.libelle.localeCompare(b.libelle)).slice(0, 8),
  };
}
