import { prisma } from "@/lib/db";

/** Millilitres vendus en décantes sur chaque testeur (ventes annulées exclues). */
export async function mlPreleves(testeurIds: string[]): Promise<Map<string, number>> {
  if (testeurIds.length === 0) return new Map();
  const groupes = await prisma.ligneVente.groupBy({
    by: ["testeurId"],
    where: { testeurId: { in: testeurIds }, typeVente: "DECANTE", vente: { statut: "CONFIRMEE" } },
    _sum: { decanteMl: true },
  });
  return new Map(groupes.map((g) => [g.testeurId!, g._sum.decanteMl ?? 0]));
}
