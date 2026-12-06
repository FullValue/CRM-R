import { cn } from "@/lib/utils";

/** Marques qui ont un logo en toutes lettres (fichiers dans public/marques). */
const MOTS = { maya: "Maison Maya", amari: "Atelier Amari", pm: "RDM Parfumerie" } as const;
export type MarqueAvecMot = keyof typeof MOTS;

/** Reconnaît une marque maison à partir d'un nom saisi (« Maison Maya », « Amari », « Atelier Amari »). */
export function marqueAvecMot(nom: string | null | undefined): MarqueAvecMot | null {
  const n = (nom ?? "").trim().toLowerCase();
  if (n === "maison maya" || n === "maya") return "maya";
  if (n === "amari" || n === "atelier amari") return "amari";
  if (n === "parfumerie mobile" || n === "rdm" || n === "rdm parfumerie") return "pm";
  return null;
}

/**
 * Logo en toutes lettres d'une marque maison. L'image sert de masque : le mot
 * prend la couleur du texte courant, donc il suit le thème sombre.
 */
export function MotMarque({ marque, className }: { marque: MarqueAvecMot; className?: string }) {
  return <span role="img" aria-label={MOTS[marque]} data-marque={marque} className={cn("crm-mot", className)} />;
}

/** Nom de marque : le logo si la marque en a un, sinon le texte tel quel. */
export function NomMarque({ nom, className }: { nom: string; className?: string }) {
  const marque = marqueAvecMot(nom);
  return marque ? <MotMarque marque={marque} className={className} /> : <>{nom}</>;
}

/** Emblème carré d'Atelier Amari (le « A » encadré), utilisé comme pictogramme. */
export function EmblemeAmari({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("crm-embleme", className)} />;
}

/** Sigle « RDM » de la Parfumerie Mobile, utilisé comme pictogramme. */
export function SigleRdm({ className }: { className?: string }) {
  return <span aria-hidden="true" data-marque="pm" className={cn("crm-mot crm-sigle", className)} />;
}
