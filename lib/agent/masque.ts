/**
 * Coordonnées des clients : ce que lit un assistant part chez son éditeur. Les
 * téléphones et e-mails sont masqués partout, même au milieu d'un texte libre.
 */
const TELEPHONE = /(?<![\w])(?:(?:\+|00)33[\s.-]?|0)[1-9](?:[\s.-]?\d{2}){4}(?!\w)/g;
const EMAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[a-z]{2,}/gi;

export function masquerTelephone(t: string): string {
  const chiffres = t.replace(/\D/g, "").replace(/^(?:00)?33/, "0");
  return `${chiffres.slice(0, 2)} •• •• •• ${chiffres.slice(-2)}`;
}

export function masquerEmail(e: string): string {
  const [avant, domaine] = e.split("@");
  return `${avant.slice(0, 1)}•••@${domaine}`;
}

export function masquerTexte(t: string): string {
  return t.replace(EMAIL, masquerEmail).replace(TELEPHONE, masquerTelephone);
}

/** Masque toutes les coordonnées d'une réponse, à n'importe quelle profondeur. */
export function masquer<T>(valeur: T): T {
  if (typeof valeur === "string") return masquerTexte(valeur) as T;
  if (Array.isArray(valeur)) return valeur.map(masquer) as T;
  if (valeur && typeof valeur === "object") return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, masquer(v)])) as T;
  return valeur;
}
