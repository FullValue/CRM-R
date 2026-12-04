/** Calculs purs des lots : coût unitaire tout compris et affectation FIFO. */

export type LigneLotSaisie = {
  quantite: number;
  /** Produit fini acheté (Parfumerie Mobile). */
  coutAchatCents?: number | null;
  /** Série de production (Maison Maya, Amari), coûts unitaires. */
  coutJusCents?: number | null;
  coutFlaconnageCents?: number | null;
  coutAutresCents?: number | null;
  /** Frais annexes facultatifs de chaque poste, en total pour la ligne. */
  fraisAchatCents?: number | null;
  fraisJusCents?: number | null;
  fraisFlaconnageCents?: number | null;
  fraisAutresCents?: number | null;
};

/** Coût unitaire de base d'une ligne, hors frais annexes et frais communs. */
export function coutBase(l: LigneLotSaisie): number {
  if (l.coutAchatCents !== undefined && l.coutAchatCents !== null) return l.coutAchatCents;
  return (l.coutJusCents ?? 0) + (l.coutFlaconnageCents ?? 0) + (l.coutAutresCents ?? 0);
}

/** Total des frais annexes des postes d'une ligne (pour toute la ligne). */
export function fraisAnnexes(l: LigneLotSaisie): number {
  return (l.fraisAchatCents ?? 0) + (l.fraisJusCents ?? 0) + (l.fraisFlaconnageCents ?? 0) + (l.fraisAutresCents ?? 0);
}

/**
 * Coût unitaire tout compris : coût de base, plus les frais annexes des
 * postes divisés par la quantité, plus la part des frais communs du lot,
 * répartis au prorata de la valeur de chaque ligne (quantité × coût de base),
 * ou des quantités si toutes les valeurs sont nulles. Arrondi au centime.
 */
export function coutsUnitaires(lignes: LigneLotSaisie[], fraisCents: number): number[] {
  const bases = lignes.map(coutBase);
  const valeurs = lignes.map((l, i) => l.quantite * bases[i]);
  const total = valeurs.reduce((a, v) => a + v, 0);
  const poids = total > 0 ? valeurs : lignes.map((l) => l.quantite);
  const totalPoids = poids.reduce((a, v) => a + v, 0);
  return lignes.map((l, i) => {
    if (l.quantite <= 0) return bases[i];
    const part = totalPoids > 0 ? (fraisCents * poids[i]) / totalPoids : 0;
    return Math.round(bases[i] + (fraisAnnexes(l) + part) / l.quantite);
  });
}

export type DisponibiliteLot = { ligneLotId: string; restant: number; coutUnitaireCents: number };
export type Affectation = { ligneLotId: string; quantite: number; coutUnitaireCents: number };

/**
 * Puise `quantite` unités dans les lignes de lot déjà triées du plus ancien au
 * plus récent. `manque` est la part non couverte par un lot (stock antérieur
 * aux lots, ou politique de stock autorisant le négatif).
 */
export function affecterFifo(disponibles: DisponibiliteLot[], quantite: number): { affectations: Affectation[]; manque: number } {
  const affectations: Affectation[] = [];
  let reste = quantite;
  for (const d of disponibles) {
    if (reste <= 0) break;
    if (d.restant <= 0) continue;
    const q = Math.min(d.restant, reste);
    affectations.push({ ligneLotId: d.ligneLotId, quantite: q, coutUnitaireCents: d.coutUnitaireCents });
    reste -= q;
  }
  return { affectations, manque: reste };
}

/**
 * Coût unitaire moyen d'une sortie : unités issues des lots à leur coût, part
 * non couverte au coût de repli (prix de touche). Null si une part reste sans
 * coût connu.
 */
export function coutMoyen(affectations: Affectation[], manque: number, coutRepliCents: number | null): number | null {
  const q = affectations.reduce((a, x) => a + x.quantite, 0) + manque;
  if (q === 0) return coutRepliCents;
  if (manque > 0 && coutRepliCents === null) return null;
  const total = affectations.reduce((a, x) => a + x.quantite * x.coutUnitaireCents, 0) + manque * (coutRepliCents ?? 0);
  return Math.round(total / q);
}
