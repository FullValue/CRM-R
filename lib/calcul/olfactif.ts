/** Pyramide olfactive : découpage des notes et famille dominante. */

export type Pyramide = { tete?: string | null; coeur?: string | null; fond?: string | null; accords?: string | null };

/** « Rose, Oud , Ambre » → ["Rose", "Oud", "Ambre"] (sans doublon ni vide). */
export function notes(texte: string | null | undefined): string[] {
  const vues = new Set<string>();
  return (texte ?? "")
    .split(/[,;·]/)
    .map((n) => n.replace(/\s+/g, " ").trim())
    .filter((n) => {
      const cle = n.toLowerCase();
      if (!n || vues.has(cle)) return false;
      vues.add(cle);
      return true;
    });
}

const FAMILLES: [famille: string, motsCles: string[]][] = [
  ["Oriental", ["oud", "encens", "safran", "myrrhe", "benjoin", "labdanum", "ciste", "styrax", "elemi", "opoponax"]],
  ["Ambré", ["ambre", "ambré", "ambroxan", "ambrette"]],
  ["Gourmand", ["vanille", "caramel", "praline", "praliné", "chocolat", "cacao", "miel", "tonka", "café", "amande", "rhum", "cognac", "noix", "biscuit", "sucre", "marron"]],
  ["Boisé", ["santal", "cèdre", "cedre", "vétiver", "vetiver", "patchouli", "bois", "gaïac", "gaiac", "cyprès", "pin", "bouleau", "mousse de chêne"]],
  ["Cuiré", ["cuir", "daim", "tabac", "bouleau fumé"]],
  // Avant le floral : « poivre rose » ou « baies roses » sont des épices.
  ["Épicé", ["poivre", "cannelle", "cardamome", "clou de girofle", "gingembre", "muscade", "piment", "cumin", "baies roses"]],
  ["Floral", ["rose", "jasmin", "tubéreuse", "tubereuse", "iris", "fleur d'oranger", "néroli", "neroli", "ylang", "pivoine", "violette", "magnolia", "lys", "osmanthus", "gardénia", "gardenia", "muguet", "orchidée", "freesia", "géranium", "geranium", "mimosa", "narcisse", "héliotrope", "fleur"]],
  ["Hespéridé", ["bergamote", "citron", "mandarine", "orange", "pamplemousse", "lime", "yuzu", "clémentine", "clementine", "cédrat", "petitgrain", "agrume", "agrumes"]],
  ["Aromatique", ["lavande", "menthe", "romarin", "sauge", "basilic", "thym", "armoise", "absinthe", "estragon"]],
  ["Fruité", ["pomme", "poire", "pêche", "peche", "abricot", "framboise", "fraise", "cassis", "figue", "prune", "cerise", "ananas", "mangue", "litchi", "fruits", "fruit", "coco", "papaye", "rhubarbe", "melon"]],
  ["Musqué", ["musc", "musqué", "aldéhyde", "aldehyde", "poudré", "cachemire"]],
];

/**
 * Famille olfactive dominante : chaque note rapporte des points à sa famille
 * (2 en tête et en cœur, 3 en fond et pour les accords, qui forment le
 * sillage). À égalité, la famille la plus représentée l'emporte. Null si rien
 * n'est reconnu.
 */
export function familleOlfactive(p: Pyramide): string | null {
  const scores = new Map<string, { points: number; nb: number }>();
  const compter = (texte: string | null | undefined, poids: number) => {
    for (const n of notes(texte)) {
      const bas = n.toLowerCase();
      for (const [famille, mots] of FAMILLES) {
        if (mots.some((m) => bas.includes(m))) {
          const s = scores.get(famille) ?? { points: 0, nb: 0 };
          scores.set(famille, { points: s.points + poids, nb: s.nb + 1 });
          break;
        }
      }
    }
  };
  compter(p.tete, 2);
  compter(p.coeur, 2);
  compter(p.fond, 3);
  compter(p.accords, 3);
  let meilleure: string | null = null;
  let max = { points: 0, nb: 0 };
  // Égalité parfaite : l'ordre de FAMILLES départage (familles de fond d'abord).
  for (const [famille] of FAMILLES) {
    const s = scores.get(famille);
    if (s && (s.points > max.points || (s.points === max.points && s.nb > max.nb))) {
      max = s;
      meilleure = famille;
    }
  }
  return meilleure;
}
