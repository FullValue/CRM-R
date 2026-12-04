import { prisma } from "@/lib/db";
import { couvrir, type Couverture } from "@/lib/calcul/amortissements";
import type { EspaceId } from "@/lib/domaine";

/**
 * Couverture des testeurs et des amortissements d'une activité par la marge
 * de ses ventes confirmées (voir lib/calcul/amortissements.ts). Calculée à la
 * lecture : une correction ou une annulation de vente se répercute aussitôt.
 */
export async function couvertureEspace(espace: EspaceId) {
  const [lignes, testeurs, amortissements] = await Promise.all([
    prisma.ligneVente.findMany({
      where: { vente: { activiteId: espace, statut: "CONFIRMEE" } },
      select: { referenceId: true, testeurId: true, typeVente: true, quantite: true, prixUnitaireCents: true, coutUnitaireCents: true, vente: { select: { dateVente: true } } },
    }),
    prisma.testeur.findMany({ where: { activiteId: espace }, include: { reference: true, format: true }, orderBy: { dateMiseEnPlace: "asc" } }),
    prisma.amortissement.findMany({ where: { activiteId: espace, statut: "ACTIF" }, include: { poste: true }, orderBy: [{ dateDebut: "asc" }, { createdAt: "asc" }] }),
  ]);
  const r = couvrir(
    lignes.map((l) => ({
      date: l.vente.dateVente,
      referenceId: l.referenceId,
      testeurId: l.testeurId,
      // Une décante rembourse son testeur de tout son prix : sa part de coût
      // est précisément le liquide du testeur qu'elle récupère.
      margeCents: l.typeVente === "DECANTE" ? l.prixUnitaireCents * l.quantite : l.coutUnitaireCents === null ? null : (l.prixUnitaireCents - l.coutUnitaireCents) * l.quantite,
    })),
    testeurs.map((t) => ({ id: t.id, referenceId: t.referenceId, date: t.dateMiseEnPlace, coutCents: t.coutCents })),
    amortissements.map((a, i) => ({ id: a.id, date: a.dateDebut, montantCents: a.montantCents, ordre: i })),
  );
  const vide: Couverture = { couvertCents: 0, totalCents: 0, taux: 0, amortiLe: null };
  const amorts = amortissements.map((a) => ({ ...a, couverture: r.amortissements.get(a.id) ?? vide }));
  const tests = testeurs.map((t) => ({ ...t, couverture: r.testeurs.get(t.id) ?? vide }));
  const total = amorts.reduce((s, a) => s + a.montantCents, 0);
  const couvert = amorts.reduce((s, a) => s + a.couverture.couvertCents, 0);
  return {
    amortissements: amorts,
    enCours: amorts.filter((a) => a.couverture.amortiLe === null),
    amortis: amorts.filter((a) => a.couverture.amortiLe !== null),
    testeurs: tests,
    totalCents: total,
    couvertCents: couvert,
    margeLibreCents: r.margeLibreCents,
    lignesSansCout: r.margeIgnoreeLignes,
  };
}

export type CouvertureEspace = Awaited<ReturnType<typeof couvertureEspace>>;
