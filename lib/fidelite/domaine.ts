/** Vocabulaire de la carte de fidélité, partagé entre serveur et navigateur. */

/** La carte de fidélité est celle de la Parfumerie Mobile (site RDM). */
export const ESPACE_FIDELITE = "pm" as const;

export const ICONES_PALIER = {
  HUILE: "Huile",
  CIRE: "Cire",
  FLACON: "Flacon",
  MYSTERE: "Mystère",
  CADEAU: "Cadeau",
} as const;
export type IconePalier = keyof typeof ICONES_PALIER;
export function estIconePalier(x: string): x is IconePalier {
  return Object.hasOwn(ICONES_PALIER, x);
}

export const PALIERS_DEFAUT: { points: number; libelle: string; description: string; icone: IconePalier }[] = [
  { points: 100, libelle: "Une huile parfumée offerte", description: "Ton premier cadeau, à récupérer à ton prochain achat.", icone: "HUILE" },
  { points: 250, libelle: "Une cire parfumée offerte", description: "Pour parfumer la maison.", icone: "CIRE" },
  { points: 500, libelle: "Un 10 ml Maison Maya offert", description: "Le parfum Maison Maya de ton choix, en 10 ml.", icone: "FLACON" },
  { points: 1000, libelle: "Un parfum mystère 50 ml offert", description: "Un flacon de 50 ml, choisi par RDM. La surprise est totale.", icone: "MYSTERE" },
];

/**
 * Événements qui lancent une suite de messages. `marketing` : message de
 * relance, envoyé seulement aux clients qui l'ont accepté, entre 9 h et 20 h.
 */
export const DECLENCHEURS = {
  INSCRIPTION: { libelle: "Carte créée", origine: "Site", marketing: false, seuil: null },
  ACHAT: { libelle: "Achat enregistré", origine: "Site et CRM", marketing: false, seuil: null },
  PALIER_ATTEINT: { libelle: "Cadeau débloqué", origine: "CRM", marketing: false, seuil: null },
  RECOMPENSE_REMISE: { libelle: "Cadeau remis", origine: "CRM", marketing: false, seuil: null },
  PROCHE_PALIER: { libelle: "Bientôt un cadeau", origine: "CRM", marketing: true, seuil: { libelle: "Points restants au plus", defaut: 30 } },
  PANIER_SITE: { libelle: "Panier laissé sur le site", origine: "Site", marketing: true, seuil: null },
  INACTIVITE: { libelle: "Client sans achat", origine: "CRM", marketing: true, seuil: { libelle: "Jours sans achat", defaut: 60 } },
} as const;
export type Declencheur = keyof typeof DECLENCHEURS;
export function estDeclencheur(x: string): x is Declencheur {
  return Object.hasOwn(DECLENCHEURS, x);
}

/** Mots remplacés dans les messages. */
export const VARIABLES = [
  { cle: "{prenom}", aide: "Prénom du client" },
  { cle: "{points}", aide: "Ses points en cours" },
  { cle: "{gagnes}", aide: "Points gagnés à cet achat" },
  { cle: "{cadeau}", aide: "Cadeau débloqué ou remis" },
  { cle: "{prochain}", aide: "Prochain cadeau" },
  { cle: "{manquants}", aide: "Points qui manquent" },
] as const;

export const SCENARIOS_DEFAUT: { nom: string; declencheur: Declencheur; seuil?: number; etapes: { delaiMinutes: number; titre: string; message: string }[] }[] = [
  { nom: "Bienvenue", declencheur: "INSCRIPTION", etapes: [{ delaiMinutes: 0, titre: "Bienvenue chez RDM", message: "{prenom}, ta carte est prête. Présente-la à chaque achat : 1 € = 1 point." }] },
  { nom: "Merci pour ton achat", declencheur: "ACHAT", etapes: [{ delaiMinutes: 0, titre: "+{gagnes} points", message: "Merci {prenom} ! Tu as {points} points. Plus que {manquants} avant : {prochain}." }] },
  { nom: "Cadeau débloqué", declencheur: "PALIER_ATTEINT", etapes: [
    { delaiMinutes: 0, titre: "Ton cadeau t'attend", message: "Bravo {prenom} ! Tu as débloqué : {cadeau}. Montre ta carte à ton prochain passage." },
    { delaiMinutes: 14 * 1440, titre: "N'oublie pas ton cadeau", message: "{prenom}, ton cadeau est toujours disponible : {cadeau}." },
  ] },
  { nom: "Bientôt un cadeau", declencheur: "PROCHE_PALIER", seuil: 30, etapes: [{ delaiMinutes: 1440, titre: "Tu y es presque", message: "{prenom}, plus que {manquants} points avant : {prochain}." }] },
  { nom: "Panier laissé de côté", declencheur: "PANIER_SITE", etapes: [{ delaiMinutes: 180, titre: "Ton parfum t'attend", message: "{prenom}, ton panier est toujours là. Ta commande te rapproche de : {prochain}." }] },
  { nom: "On ne t'a pas vu depuis un moment", declencheur: "INACTIVITE", seuil: 60, etapes: [{ delaiMinutes: 0, titre: "Le fourgon pense à toi", message: "{prenom}, tu as {points} points qui t'attendent. De nouveaux parfums sont arrivés chez RDM." }] },
];

export const SEGMENTS = {
  TOUS: "Tous les clients",
  CADEAU_DISPONIBLE: "Ceux qui ont un cadeau à récupérer",
  PROCHES: "Ceux à moins de 50 points d'un cadeau",
  INACTIFS_60: "Ceux sans achat depuis 60 jours",
  SANS_ACHAT: "Ceux qui n'ont encore rien acheté",
} as const;
export type Segment = keyof typeof SEGMENTS;
export function estSegment(x: string): x is Segment {
  return Object.hasOwn(SEGMENTS, x);
}

export const CANAUX_MESSAGE: Record<string, string> = { CARTE: "Page de la carte", APPLE: "Apple Wallet", GOOGLE: "Google Wallet", EMAIL: "E-mail" };
export const STATUTS_ENVOI: Record<string, string> = { PREVU: "Prévu", EN_COURS: "En cours", ENVOYE: "Envoyé", ECHEC: "Échec", ANNULE: "Annulé" };
export const TYPES_POINTS: Record<string, string> = { ACHAT: "Achat", BIENVENUE: "Bienvenue", AJUSTEMENT: "Ajustement", CORRECTION: "Correction de vente", ANNULATION: "Vente annulée" };

/** Délai lisible : 0 → « tout de suite », 180 → « 3 h après », 1440 → « 1 jour après ». */
export function libelleDelai(minutes: number): string {
  if (minutes <= 0) return "Tout de suite";
  if (minutes % 1440 === 0) return `${minutes / 1440} jour${minutes >= 2880 ? "s" : ""} après`;
  if (minutes % 60 === 0) return `${minutes / 60} h après`;
  return `${minutes} min après`;
}
