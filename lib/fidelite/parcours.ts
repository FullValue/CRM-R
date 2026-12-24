/**
 * Parcours de fidélité — fonctions pures. Les points ne se dépensent pas : ils
 * font avancer le client vers les paliers, et chaque palier atteint débloque un
 * cadeau. Au dernier palier, un nouveau tour repart avec les points en surplus.
 */

export type Palier = { id: string; points: number; libelle: string; icone: string };
export type Position = { total: number; base: number; tour: number };
export type Acquis = { palier: Palier; tour: number };

export function trier<T extends { points: number }>(paliers: T[]): T[] {
  return [...paliers].sort((a, b) => a.points - b.points);
}

/** Nom d'un cadeau dans une phrase : seule l'initiale change, « Maison Maya » reste tel quel. */
export const dansPhrase = (libelle: string) => libelle.charAt(0).toLowerCase() + libelle.slice(1);

/** Points affichés sur la carte : ceux du tour en cours. */
export function pointsEnCours(p: Position): number {
  return Math.max(0, p.total - p.base);
}

/** Points gagnés pour un montant : euros entiers entamés non comptés. */
export function pointsPourMontant(montantCents: number, pointsParEuro: number): number {
  if (!Number.isFinite(montantCents) || montantCents <= 0) return 0;
  return Math.floor((montantCents * pointsParEuro) / 100);
}

/**
 * Applique un gain ou un retrait. `acquis` : tous les paliers franchis entre la
 * position de départ et l'arrivée (déjà débloqués compris, l'appelant ne crée
 * que ceux qui manquent).
 */
export function avancer(depart: Position, delta: number, paliers: Palier[]): Position & { acquis: Acquis[] } {
  const tries = trier(paliers.filter((p) => p.points > 0));
  const total = Math.max(0, depart.total + delta);
  let { base, tour } = depart;
  const acquis: Acquis[] = [];
  const max = tries.at(-1)?.points ?? 0;
  if (max > 0) {
    // Retrait qui repasse sous le début du tour : retour au tour précédent.
    while (total < base && tour > 1) {
      base = Math.max(0, base - max);
      tour -= 1;
    }
    while (total - base >= max) {
      for (const p of tries) acquis.push({ palier: p, tour });
      base += max;
      tour += 1;
    }
    for (const p of tries) if (p.points <= total - base) acquis.push({ palier: p, tour });
  }
  return { total, base: Math.min(base, total), tour, acquis };
}

/** Prochain cadeau à atteindre et points qui manquent. */
export function prochainPalier<T extends { points: number }>(points: number, paliers: T[]): { palier: T; manquants: number } | null {
  const p = trier(paliers).find((x) => x.points > points);
  return p ? { palier: p, manquants: p.points - points } : null;
}

/** Téléphone au format international (« 06 12… » → « +33612… »), ou null. */
export function normaliserTelephone(brut: string | null | undefined): string | null {
  let s = (brut ?? "").replace(/\(0\)/g, "").replace(/[\s.\-()/]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (/^0[1-9]\d{8}$/.test(s)) return `+33${s.slice(1)}`;
  if (/^33[1-9]\d{8}$/.test(s)) return `+${s}`;
  if (/^\+33/.test(s)) return /^\+33[1-9]\d{8}$/.test(s) ? s : null;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

/** « +33612345678 » → « 06 12 34 56 78 ». Les autres pays restent tels quels. */
export function afficherTelephone(t: string): string {
  return /^\+33\d{9}$/.test(t) ? `0${t.slice(3)}`.replace(/(\d{2})(?=\d)/g, "$1 ") : t;
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Numéro de carte « RDM-XXXX-XXXX » à partir d'octets aléatoires (sans I, L, O, U). */
export function numeroDepuisOctets(octets: Uint8Array): string {
  const s = [...octets.slice(0, 8)].map((o) => ALPHABET[o % 32]).join("");
  return `RDM-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Retrouve un numéro de carte dans une saisie ou un QR code. */
export function lireNumero(brut: string): string | null {
  const s = brut.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^RDM/, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? `RDM-${s.slice(0, 4)}-${s.slice(4)}` : null;
}

export type Valeurs = { prenom: string; points: number; gagnes?: number; cadeau?: string; prochain?: string; manquants?: number };

/** Remplace les variables. Une phrase dont la valeur n'existe pas est retirée. */
export function composer(modele: string, v: Valeurs): string {
  const table: Record<string, string | undefined> = {
    prenom: v.prenom, points: String(v.points), gagnes: v.gagnes === undefined ? undefined : String(v.gagnes),
    cadeau: v.cadeau, prochain: v.prochain, manquants: v.manquants === undefined ? undefined : String(v.manquants),
  };
  const absent = (phrase: string) => [...phrase.matchAll(/\{(\w+)\}/g)].some((m) => m[1] in table && table[m[1]] === undefined);
  const phrases = modele.match(/[^.!?]+[.!?]*\s*/g) ?? [modele];
  const gardees = phrases.filter((p) => !absent(p));
  return (gardees.length ? gardees : phrases).join("").replace(/\{(\w+)\}/g, (m, k: string) => (k in table ? (table[k] ?? "") : m)).trim();
}

/** Message de relance : envoyé seulement entre 9 h et 20 h, heure de Paris. */
export function heureConvenable(instant: Date): boolean {
  const h = Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(instant).replace(/\D/g, ""));
  return h >= 9 && h < 20;
}
