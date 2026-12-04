/**
 * Couverture des testeurs et des amortissements par la marge des ventes.
 *
 * Les lignes de vente sont parcourues dans l'ordre chronologique. La marge
 * brute de chaque ligne (prix − coût, coût connu uniquement) :
 *  0. s'il s'agit d'une décante, rembourse d'abord le testeur prélevé (une
 *     décante y contribue de tout son prix : sa part de coût dans la marge
 *     est le liquide du testeur qu'elle récupère) ;
 *  1. rembourse d'abord les testeurs de la même référence mis en place à cette
 *     date ou avant, du plus ancien au plus récent ;
 *  2. le reste rembourse les amortissements commencés à cette date ou avant,
 *     dans l'ordre de leur date de début ;
 *  3. ce qui reste est de la marge libre.
 * Une ligne à marge nulle, négative ou inconnue ne rembourse rien.
 */

export type LigneMarge = { date: string; referenceId: string; margeCents: number | null; testeurId?: string | null };
export type ElementTesteur = { id: string; referenceId: string; date: string; coutCents: number };
export type ElementAmortissement = { id: string; date: string; montantCents: number; ordre?: number };

export type Couverture = { couvertCents: number; totalCents: number; taux: number; amortiLe: string | null };

export type ResultatCouverture = {
  testeurs: Map<string, Couverture>;
  amortissements: Map<string, Couverture>;
  margeLibreCents: number;
  margeIgnoreeLignes: number;
};

function initial(totalCents: number): Couverture {
  return { couvertCents: 0, totalCents, taux: totalCents <= 0 ? 1 : 0, amortiLe: totalCents <= 0 ? "" : null };
}

function verser(c: Couverture, disponible: number, date: string): number {
  const besoin = c.totalCents - c.couvertCents;
  if (besoin <= 0 || disponible <= 0) return 0;
  const verse = Math.min(besoin, disponible);
  c.couvertCents += verse;
  c.taux = c.totalCents > 0 ? c.couvertCents / c.totalCents : 1;
  if (c.couvertCents >= c.totalCents) c.amortiLe = date;
  return verse;
}

export function couvrir(lignes: LigneMarge[], testeurs: ElementTesteur[], amortissements: ElementAmortissement[]): ResultatCouverture {
  const t = new Map(testeurs.map((x) => [x.id, initial(x.coutCents)]));
  const a = new Map(amortissements.map((x) => [x.id, initial(x.montantCents)]));
  const testeursTries = [...testeurs].sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
  const parReference = new Map<string, ElementTesteur[]>();
  for (const x of testeursTries) parReference.set(x.referenceId, [...(parReference.get(x.referenceId) ?? []), x]);
  const amortTries = [...amortissements].sort((x, y) => x.date.localeCompare(y.date) || (x.ordre ?? 0) - (y.ordre ?? 0) || x.id.localeCompare(y.id));

  let libre = 0;
  let ignorees = 0;
  const lignesTriees = [...lignes].sort((x, y) => x.date.localeCompare(y.date));
  for (const l of lignesTriees) {
    if (l.margeCents === null) { ignorees++; continue; }
    let reste = l.margeCents;
    if (reste <= 0) continue;
    const preleve = l.testeurId ? t.get(l.testeurId) : undefined;
    if (preleve) reste -= verser(preleve, reste, l.date);
    for (const x of parReference.get(l.referenceId) ?? []) {
      if (x.date > l.date) break;
      reste -= verser(t.get(x.id)!, reste, l.date);
      if (reste <= 0) break;
    }
    for (const x of amortTries) {
      if (reste <= 0 || x.date > l.date) break;
      reste -= verser(a.get(x.id)!, reste, l.date);
    }
    libre += reste;
  }
  return { testeurs: t, amortissements: a, margeLibreCents: libre, margeIgnoreeLignes: ignorees };
}
