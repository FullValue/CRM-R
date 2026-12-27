import { cache } from "react";
import { prisma } from "@/lib/db";
import type { MarqueId } from "@/lib/domaine";
import { decompositionMaya, margeMaya, versCents, type ContexteMaya } from "@/lib/calcul/coutMaya";
import { d, type Decimal } from "@/lib/calcul/decimal";
import { valeurAuJour } from "@/lib/calcul/valeurAuJour";

/**
 * Registre des coûts d'une marque maison (taux de perte, composants,
 * façonnage), lu une seule fois par rendu.
 */
export const registreMaya = cache(async (marque: MarqueId) => {
  const [parametres, composants, faconnages] = await Promise.all([
    prisma.parametreMaya.findMany({ where: { activiteId: marque }, orderBy: { dateEffet: "desc" } }),
    prisma.composantMaya.findMany({ where: { activiteId: marque }, orderBy: [{ contenanceMl: "desc" }, { libelle: "asc" }, { dateEffet: "desc" }] }),
    prisma.faconnageMaya.findMany({ where: { activiteId: marque }, orderBy: [{ contenanceMl: "desc" }, { dateEffet: "desc" }] }),
  ]);
  return { parametres, composants, faconnages };
});

export type LigneCoutMaya = {
  formatId: string;
  sku: string;
  libelle: string;
  contenanceMl: number | null;
  prixVenteCents: number;
  liquideCents: number;
  conditionnementCents: number;
  faconnageCents: number;
  completCents: number;
  /** Les prix publics des marques sont TTC : la marge se calcule sur le prix HT (TVA 20 %). */
  prixHTCents: number;
  margeCents: number;
  tauxMarque: number | null;
  coefficient: number | null;
  manquants: string[];
  /** Coût de production saisi directement (format, sinon parfum), utilisé tant que le détail est incomplet. */
  coutSaisiCents: number | null;
  /** Vrai si `completCents` vient de cette saisie et non du calcul détaillé. */
  saisi: boolean;
};

/** Coûts de revient des formats d'une marque maison à une date, avec marge sur prix de vente HT. */
export async function coutsFormatsMaya(marque: MarqueId, referenceIds: string[] | null, date = new Date()): Promise<LigneCoutMaya[]> {
  const [reg, refs] = await Promise.all([registreMaya(marque), prisma.reference.findMany({
    // Liste complète : références et formats archivés écartés. Une référence
    // demandée nommément (fiche, testeurs) garde tous ses formats.
    where: { activiteId: marque, ...(referenceIds ? { id: { in: referenceIds } } : { etat: "ACTIF" }) },
    include: { formats: { where: referenceIds ? {} : { etat: "ACTIF" }, orderBy: { contenanceMl: "desc" } }, prixLiquides: true, prixTouche: true },
    orderBy: { code: "asc" },
  })]);
  const res: LigneCoutMaya[] = [];
  for (const r of refs) {
    for (const f of r.formats) {
      const coutSaisiCents = (valeurAuJour(r.prixTouche.filter((p) => p.formatId === f.id), date) ?? valeurAuJour(r.prixTouche.filter((p) => p.formatId === null), date))?.coutCents ?? null;
      const prixHT = d(f.prixVenteCents).div(100).div(1.2);
      const marges = (complet: Decimal) => {
        const m = margeMaya(prixHT, complet);
        return { completCents: versCents(complet), prixHTCents: versCents(prixHT), margeCents: versCents(m.marge), tauxMarque: m.tauxMarque?.toNumber() ?? null, coefficient: m.coefficient?.toNumber() ?? null };
      };
      const commun = { formatId: f.id, sku: f.sku, libelle: `${r.libelle} ${f.libelle}`, contenanceMl: f.contenanceMl, prixVenteCents: f.prixVenteCents, coutSaisiCents };
      const direct = () => ({ ...commun, liquideCents: 0, conditionnementCents: 0, faconnageCents: 0, ...marges(d(coutSaisiCents!).div(100)), manquants: [], saisi: true });
      if (!f.contenanceMl) {
        if (coutSaisiCents !== null) res.push(direct());
        else res.push({ formatId: f.id, sku: f.sku, libelle: `${r.libelle} ${f.libelle}`, contenanceMl: null, prixVenteCents: f.prixVenteCents, liquideCents: 0, conditionnementCents: 0, faconnageCents: 0, completCents: 0, prixHTCents: 0, margeCents: 0, tauxMarque: null, coefficient: null, manquants: ["contenance du format"], coutSaisiCents, saisi: false });
        continue;
      }
      const ctx: ContexteMaya = {
        contenanceMl: f.contenanceMl,
        prixLiquides: r.prixLiquides,
        parametres: reg.parametres,
        composants: reg.composants.filter((c) => c.contenanceMl === f.contenanceMl),
        faconnages: reg.faconnages.filter((c) => c.contenanceMl === f.contenanceMl),
      };
      const dec = decompositionMaya(ctx, date);
      if (dec.manquants.length > 0 && coutSaisiCents !== null) {
        res.push(direct());
        continue;
      }
      res.push({
        ...commun,
        liquideCents: versCents(dec.liquide),
        conditionnementCents: versCents(dec.conditionnement),
        faconnageCents: versCents(dec.faconnage),
        ...marges(dec.complet),
        manquants: dec.manquants,
        saisi: false,
      });
    }
  }
  return res;
}
