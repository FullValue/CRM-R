import { prisma } from "@/lib/db";

export type NiveauCamion = "ok" | "bas" | "vide";

/** Niveau du stock à bord par rapport au seuil d'alerte du format. */
export function niveauCamion(camion: number, seuil: number): NiveauCamion {
  return camion <= 0 ? "vide" : camion <= seuil ? "bas" : "ok";
}

export type ArticleCamion = {
  id: string;
  referenceId: string;
  reference: string;
  code: string;
  format: string;
  sku: string;
  camion: number;
  depot: number;
  seuil: number;
  niveau: NiveauCamion;
  /** L'article est déjà passé par le camion (sinon aucune alerte). */
  suivi: boolean;
  /** Bientôt en rupture dans le camion alors que le dépôt peut le recharger. */
  aRecharger: boolean;
};

/**
 * Stock de la Parfumerie Mobile réparti entre le camion et le dépôt, avec les
 * alertes « bientôt en rupture dans le camion » (articles déjà chargés au
 * moins une fois). Un article absent du dépôt
 * comme du camion n'est pas signalé ici (il est en rupture tout court).
 */
export async function etatCamion(activiteId = "pm") {
  const [formats, passages] = await Promise.all([
    prisma.format.findMany({
      where: { activiteId, etat: "ACTIF", reference: { etat: "ACTIF" } },
      include: { reference: { select: { libelle: true, code: true } } },
      orderBy: [{ reference: { libelle: "asc" } }, { contenanceMl: "asc" }],
    }),
    // Articles déjà passés par le camion : seuls eux peuvent « manquer à bord ».
    prisma.mouvementStock.findMany({ where: { emplacement: "CAMION", format: { activiteId } }, distinct: ["formatId"], select: { formatId: true } }),
  ]);
  const suivis = new Set(passages.map((p) => p.formatId));
  const articles: ArticleCamion[] = formats.map((f) => {
    const camion = Math.max(f.quantiteCamion, 0);
    const depot = Math.max(f.quantite - f.quantiteCamion, 0);
    const niveau = niveauCamion(camion, f.seuilCamion);
    return {
      id: f.id,
      referenceId: f.referenceId,
      reference: f.reference.libelle,
      code: f.reference.code,
      format: f.libelle,
      sku: f.sku,
      camion,
      depot,
      seuil: f.seuilCamion,
      niveau,
      suivi: suivis.has(f.id) || camion > 0,
      aRecharger: (suivis.has(f.id) || camion > 0) && niveau !== "ok" && depot > 0,
    };
  });
  return {
    articles,
    alertes: articles.filter((a) => a.aRecharger),
    unitesCamion: articles.reduce((a, x) => a + x.camion, 0),
    unitesDepot: articles.reduce((a, x) => a + x.depot, 0),
    references: new Set(articles.filter((a) => a.camion > 0).map((a) => a.referenceId)).size,
  };
}
