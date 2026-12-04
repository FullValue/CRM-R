/**
 * Fiches clients — fonctions pures. Le nom normalisé sert à retrouver la fiche
 * d'un client quelle que soit la saisie : casse, accents et espaces ignorés.
 * La même table de correspondance est utilisée par la migration SQL
 * (prisma/postgresql/migrations/…_fiches_clients) : les deux doivent rester
 * identiques.
 */
export const ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ";
export const SANS_ACCENTS = "aaaaaaceeeeiiiinooooouuuuyy";

export function normaliserNomClient(nom: string): string {
  let s = nom.trim().toLowerCase().replace(/\s+/g, " ");
  for (let i = 0; i < ACCENTS.length; i++) s = s.replaceAll(ACCENTS[i], SANS_ACCENTS[i]);
  return s;
}

/** Libellés génériques (« client de passage »…) : pas de fiche client. */
const GENERIQUES = new Set(["client de passage", "client passage", "passage", "de passage", "anonyme", "inconnu", "client", "particulier"]);

export function estClientDePassage(nom: string): boolean {
  return GENERIQUES.has(normaliserNomClient(nom));
}
