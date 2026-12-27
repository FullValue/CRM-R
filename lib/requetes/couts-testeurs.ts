import { prisma } from "@/lib/db";
import { valeurAuJour } from "@/lib/calcul/valeurAuJour";
import { coutsFormatsMaya } from "@/lib/requetes/maya";
import { estMarqueMaison, type EspaceId } from "@/lib/domaine";

export type CoutTesteur = { cents: number | null; source: string };

/**
 * Coût à amortir d'un testeur, calculé automatiquement pour chaque format :
 *  1. l'unité qui sortira du stock, au coût de son lot (le plus ancien encore
 *     disponible) : prix d'achat pour la Parfumerie Mobile, coût de série
 *     (jus, flaconnage, façonnage…) pour Maison Maya et Amari ;
 *  2. sinon, Maison Maya et Amari : coût de revient complet de la marque
 *     (liquide, conditionnement, façonnage) quand son registre est renseigné,
 *     sinon coût de production saisi directement ;
 *  3. sinon, prix de touche du format, puis de la référence ;
 *  4. sinon, coût du dernier lot.
 */
export async function coutsTesteurs(espace: EspaceId, formatIds: string[]): Promise<Map<string, CoutTesteur>> {
  const res = new Map<string, CoutTesteur>();
  if (formatIds.length === 0) return res;
  const [formats, lignes] = await Promise.all([
    prisma.format.findMany({ where: { id: { in: formatIds }, activiteId: espace }, include: { reference: { include: { prixTouche: true } } } }),
    prisma.ligneLot.findMany({ where: { formatId: { in: formatIds }, lot: { statut: "ACTIF" } }, include: { lot: true } }),
  ]);
  const revient = estMarqueMaison(espace) ? new Map((await coutsFormatsMaya(espace, [...new Set(formats.map((f) => f.referenceId))])).map((c) => [c.formatId, c])) : null;
  const libelleLot = espace === "pm" ? "prix d'achat" : "coût de série";
  const maintenant = new Date();
  for (const f of formats) {
    const duFormat = lignes.filter((l) => l.formatId === f.id).sort((a, b) => a.lot.dateLot.localeCompare(b.lot.dateLot) || a.lot.createdAt.getTime() - b.lot.createdAt.getTime());
    const prochain = duFormat.find((l) => l.restant > 0);
    if (prochain) {
      res.set(f.id, { cents: prochain.coutUnitaireCents, source: `${libelleLot}, lot ${prochain.lot.numero}` });
      continue;
    }
    const touche = valeurAuJour(f.reference.prixTouche.filter((p) => p.formatId === f.id), maintenant) ?? valeurAuJour(f.reference.prixTouche.filter((p) => p.formatId === null), maintenant);
    if (revient) {
      const c = revient.get(f.id);
      if (c && c.manquants.length === 0) {
        res.set(f.id, { cents: c.completCents, source: c.saisi ? "coût de production saisi" : "coût de revient (liquide, conditionnement, façonnage)" });
        continue;
      }
    }
    if (touche) {
      res.set(f.id, { cents: touche.coutCents, source: espace === "pm" ? "prix de touche" : "coût unitaire saisi" });
      continue;
    }
    const dernier = duFormat.at(-1);
    if (dernier) {
      res.set(f.id, { cents: dernier.coutUnitaireCents, source: `${libelleLot}, dernier lot ${dernier.lot.numero}` });
      continue;
    }
    res.set(f.id, { cents: null, source: espace === "pm" ? "prix de touche à renseigner" : "coût de série à renseigner" });
  }
  return res;
}
