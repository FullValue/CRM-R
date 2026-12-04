/**
 * Décantes prélevées sur un testeur — fonctions pures, centimes entiers.
 *
 * Le testeur sert aussi aux essais des clients, qu'on ne trace pas : seules
 * les décantes vendues sont décomptées de son volume. Quand il est vide, on le
 * déclare fini et on en met un neuf.
 */

/** Volume du flacon testeur en ml : contenance du format, sinon lue dans son libellé (« 100 ml »). */
export function volumeTesteurMl(format: { contenanceMl: number | null; libelle: string }): number | null {
  if (format.contenanceMl && format.contenanceMl > 0) return format.contenanceMl;
  const m = /(\d+(?:[.,]\d+)?)\s*ml\b/i.exec(format.libelle);
  const v = m ? Math.round(Number(m[1].replace(",", "."))) : 0;
  return v > 0 ? v : null;
}

/**
 * Coût d'une décante : la part du coût du testeur correspondant aux ml
 * prélevés. Null si le volume du testeur est inconnu.
 */
export function coutDecanteCents(coutTesteurCents: number, decanteMl: number, volumeMl: number | null): number | null {
  if (!volumeMl || volumeMl <= 0) return null;
  return Math.round((coutTesteurCents * decanteMl) / volumeMl);
}

/** Millilitres encore disponibles pour des décantes (jamais négatif). */
export function resteDecantableMl(volumeMl: number | null, dejaPreleveMl: number): number | null {
  return volumeMl === null ? null : Math.max(volumeMl - dejaPreleveMl, 0);
}
