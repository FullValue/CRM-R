import { prisma } from "@/lib/db";
import { normaliserNomClient } from "@/lib/calcul/clients";
import { programmeFidelite } from "@/lib/fidelite/cartes";
import { etatRaccordements } from "@/lib/fidelite/config";
import { ESPACE_FIDELITE } from "@/lib/fidelite/domaine";
import { pointsEnCours, prochainPalier, trier } from "@/lib/fidelite/parcours";
import { ajouterJours, aujourdhui, dateParis } from "@/lib/dates";

const activiteId = ESPACE_FIDELITE;

/** Accueil de l'espace : chiffres clés et cartes, les plus récentes d'abord. */
export async function tableauFidelite(q?: string, filtre?: string) {
  const programme = await programmeFidelite();
  const paliers = trier(programme.paliers.filter((p) => p.actif));
  const il30 = new Date(Date.now() - 30 * 86_400_000);
  const [cartes, pointsDistribues, cadeauxRemis] = await Promise.all([
    prisma.carteFidelite.findMany({
      where: { activiteId },
      include: { recompenses: { where: { statut: "DISPONIBLE" }, select: { libelle: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.mouvementPoints.aggregate({ where: { carte: { activiteId }, createdAt: { gte: il30 } }, _sum: { points: true } }),
    prisma.recompenseFidelite.count({ where: { carte: { activiteId }, statut: "REMISE" } }),
  ]);
  const n = q ? normaliserNomClient(q) : "";
  const chiffres = (q ?? "").replace(/\D/g, "").replace(/^0/, "");
  const lignes = cartes
    .filter((c) => !n || normaliserNomClient(`${c.prenom} ${c.nom} ${c.email} ${c.numero}`).includes(n) || (chiffres.length >= 3 && c.telephoneNormalise.includes(chiffres)))
    .map((c) => {
      const points = pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour });
      const p = prochainPalier(points, paliers);
      return {
        id: c.id, numero: c.numero, nom: `${c.prenom} ${c.nom}`, telephone: c.telephoneNormalise, email: c.email, statut: c.statut, points, tour: c.tour,
        prochain: p && { libelle: p.palier.libelle, manquants: p.manquants }, cadeaux: c.recompenses.map((r) => r.libelle),
        wallet: c.appleAjouteeLe ? "Apple" : c.googleAjouteeLe ? "Google" : null, whatsapp: !!c.whatsappLe, accord: c.accordMessages, creeeLe: c.createdAt, source: c.source,
      };
    })
    .filter((c) => (filtre === "cadeau" ? c.cadeaux.length > 0 : filtre === "wallet" ? c.wallet : filtre === "sans" ? c.points === 0 : true));
  // Inscriptions par jour, sur 30 jours.
  const parJour = new Map<string, number>();
  for (const c of cartes) if (c.createdAt >= il30) parJour.set(dateParis(c.createdAt), (parJour.get(dateParis(c.createdAt)) ?? 0) + 1);
  const auj = aujourdhui();
  const inscriptions = Array.from({ length: 30 }, (_, i) => ajouterJours(auj, i - 29)).map((jour) => ({ jour, n: parJour.get(jour) ?? 0 }));
  return {
    programme, lignes, inscriptions, raccordements: etatRaccordements(),
    total: cartes.length, nouvelles: inscriptions.reduce((a, j) => a + j.n, 0), points30: pointsDistribues._sum.points ?? 0,
    aRemettre: cartes.reduce((a, c) => a + c.recompenses.length, 0), cadeauxRemis,
  };
}

export async function detailCarte(id: string) {
  const c = await prisma.carteFidelite.findFirst({
    where: { id, activiteId },
    include: {
      client: { select: { id: true, nom: true } }, recompenses: { orderBy: { debloqueeLe: "desc" } }, _count: { select: { appareils: true } },
      mouvements: { orderBy: { createdAt: "desc" }, take: 50, include: { vente: { select: { activiteId: true } } } }, envois: { orderBy: { prevuLe: "desc" }, take: 30 },
    },
  });
  if (!c) return null;
  const programme = await programmeFidelite();
  const paliers = trier(programme.paliers.filter((p) => p.actif));
  const points = pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour });
  return { ...c, points, paliers, prochain: prochainPalier(points, paliers) };
}

/** Notifications : scénarios, campagnes passées, file des messages. */
export async function tableauNotifications() {
  await programmeFidelite();
  const [scenarios, campagnes, prevus, passes, joignables, parScenario] = await Promise.all([
    prisma.scenarioFidelite.findMany({ where: { activiteId }, include: { etapes: { orderBy: { ordre: "asc" } } }, orderBy: { createdAt: "asc" } }),
    prisma.campagneFidelite.findMany({ where: { activiteId }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.envoiFidelite.findMany({ where: { carte: { activiteId }, statut: "PREVU" }, include: { carte: { select: { id: true, prenom: true, nom: true } } }, orderBy: { prevuLe: "asc" }, take: 50 }),
    prisma.envoiFidelite.findMany({ where: { carte: { activiteId }, statut: { not: "PREVU" } }, include: { carte: { select: { id: true, prenom: true, nom: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.carteFidelite.count({ where: { activiteId, statut: "ACTIVE", accordMessages: true } }),
    prisma.envoiFidelite.groupBy({ by: ["scenarioId"], where: { carte: { activiteId }, statut: "ENVOYE" }, _count: { _all: true } }),
  ]);
  const envoyes = new Map(parScenario.map((x) => [x.scenarioId, x._count._all]));
  return { scenarios: scenarios.map((s) => ({ ...s, envoyes: envoyes.get(s.id) ?? 0 })), campagnes, prevus, passes, joignables, raccordements: etatRaccordements() };
}

/** Carte liée à une fiche client (bloc de la fiche). */
export async function carteDuClient(clientId: string) {
  const c = await prisma.carteFidelite.findUnique({ where: { clientId }, select: { id: true } });
  return c && detailCarte(c.id);
}
