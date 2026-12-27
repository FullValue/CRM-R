import type { Prisma } from "@prisma/client";
import { MARQUES_MAISON, estMarqueMaison, type EspaceId } from "@/lib/domaine";

/**
 * Ventes saisies dans la Parfumerie Mobile. Chaque article compte pour son
 * espace : un parfum Maison Maya devient une vente de Maison Maya (chiffre
 * d'affaires, encaissement, marge), même vendu depuis la Parfumerie Mobile. Un
 * panier de plusieurs marques donne donc une vente par marque.
 *
 * La clé d'idempotence de la vente d'une marque porte son nom en suffixe : c'est
 * ce qui la relie au panier et la distingue d'une vente saisie par la marque.
 */
export function cleVente(cle: string, espace: EspaceId): string {
  return estMarqueMaison(espace) ? `${cle}:${espace}` : cle;
}

/** Toutes les clés que peut avoir laissées un même panier. */
export function clesPanier(cle: string): string[] {
  return [cle, ...MARQUES_MAISON.map((m) => cleVente(cle, m))];
}

/** Vente d'une marque saisie dans la Parfumerie Mobile : son client et sa zone sont ceux de la Parfumerie Mobile. */
export function vientDuMobile(v: { activiteId: string; cleIdempotence: string }): boolean {
  return estMarqueMaison(v.activiteId) && v.cleIdempotence.endsWith(`:${v.activiteId}`);
}

/** Filtre : ventes saisies dans la Parfumerie Mobile, quel que soit l'espace qui en porte le chiffre d'affaires. */
export const SAISIES_MOBILE: Prisma.VenteWhereInput = {
  OR: [{ activiteId: "pm" }, ...MARQUES_MAISON.map((m) => ({ activiteId: m, cleIdempotence: { endsWith: `:${m}` } }))],
};

/** Partage un montant au prorata des poids, au centime près (le reste va au dernier poids non nul). */
export function auProrata(montantCents: number, poids: number[]): number[] {
  const total = poids.reduce((a, p) => a + p, 0);
  if (total === 0) return poids.map((_, i) => (i === 0 ? montantCents : 0));
  const parts = poids.map((p) => Math.floor((montantCents * p) / total));
  parts[poids.findLastIndex((p) => p > 0)] += montantCents - parts.reduce((a, p) => a + p, 0);
  return parts;
}

/**
 * Partage un paiement en plusieurs moyens entre les ventes d'un panier : chaque
 * vente est couverte par les moyens dans l'ordre, sans rien perdre ni créer.
 */
export function repartirReglements(reglements: { moyen: string; montantCents: number }[], montants: number[]) {
  const restes = reglements.map((r) => ({ ...r }));
  return montants.map((montant) => {
    const parts: { moyen: string; montantCents: number }[] = [];
    let reste = montant;
    for (const r of restes) {
      const pris = Math.min(r.montantCents, reste);
      if (pris <= 0) continue;
      parts.push({ moyen: r.moyen, montantCents: pris });
      r.montantCents -= pris;
      reste -= pris;
    }
    return parts;
  });
}
