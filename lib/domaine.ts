/** Vocabulaire métier partagé : états, libellés, espaces. */

export const ESPACES = {
  maya: { id: "maya", nom: "Maison Maya", court: "Maya" },
  amari: { id: "amari", nom: "Amari", court: "Amari" },
  sansmarque: { id: "sansmarque", nom: "Sans marque", court: "Sans marque" },
  pm: { id: "pm", nom: "Parfumerie Mobile", court: "Parfumerie" },
} as const;

export type EspaceId = keyof typeof ESPACES;
export const LISTE_ESPACES = Object.keys(ESPACES) as EspaceId[];

export function estEspace(x: string): x is EspaceId {
  return Object.hasOwn(ESPACES, x);
}

/**
 * Marques maison : Maison Maya et Amari fabriquent leurs parfums. Elles ont les
 * mêmes écrans et les mêmes règles (séries de production, coûts de revient,
 * reprise du catalogue) ; la Parfumerie Mobile, elle, revend des produits finis.
 */
export const MARQUES_MAISON = ["maya", "amari", "sansmarque"] as const satisfies readonly EspaceId[];
export type MarqueId = (typeof MARQUES_MAISON)[number];
export function estMarqueMaison(x: string): x is MarqueId {
  return (MARQUES_MAISON as readonly string[]).includes(x);
}
/** Catalogues proposés à la vente dans la Parfumerie Mobile : le sien, puis ceux des marques maison. */
export const ESPACES_VENDUS_PM = ["pm", ...MARQUES_MAISON] as const satisfies readonly EspaceId[];
/**
 * Les investissements de la Parfumerie Mobile (camion, aménagement, CRM…) sont
 * amortis par la marge des ventes de cette marque.
 */
export const ESPACE_AMORTISSEMENTS = "amari" satisfies MarqueId;

/**
 * Espaces qui suivent leurs dépenses (postes, participants et leurs parts,
 * coûts fixes) : Amari, et « Sans marque », un autre projet bâti sur le même
 * modèle qu'Amari.
 */
export const ESPACES_DEPENSES = ["amari", "sansmarque"] as const satisfies readonly MarqueId[];
export type EspaceDepenses = (typeof ESPACES_DEPENSES)[number];
export function estEspaceDepenses(x: string): x is EspaceDepenses {
  return (ESPACES_DEPENSES as readonly string[]).includes(x);
}

export type Role = "ADMIN" | "VENDEUR";

export const CANAUX = {
  TERRAIN: "Terrain",
  WHATSAPP: "WhatsApp",
  BOUTIQUE: "Boutique",
  SHOPIFY: "Shopify",
  SALON: "Salon / marché",
  B2B: "Revendeur (B2B)",
  AUTRE: "Autre",
} as const;
export type Canal = keyof typeof CANAUX;

export const MOYENS_PAIEMENT = {
  ESPECES: "Espèces",
  CARTE: "Carte bancaire",
  VIREMENT: "Virement",
  LYDIA: "Lydia / Wero",
  CHEQUE: "Chèque",
  MIXTE: "Plusieurs moyens",
} as const;
export type MoyenPaiement = keyof typeof MOYENS_PAIEMENT;
/**
 * Moyens proposés à la saisie. Lydia et le chèque ne sont plus acceptés ; ils
 * restent connus pour afficher les ventes passées.
 */
export const MOYENS_PAIEMENT_PROPOSES = ["ESPECES", "CARTE", "VIREMENT"] as const satisfies readonly MoyenPaiement[];
export function estMoyenPaiementPropose(x: string | null | undefined): boolean {
  return !!x && (MOYENS_PAIEMENT_PROPOSES as readonly string[]).includes(x);
}
export function estMoyenPaiement(x: string | null | undefined): x is MoyenPaiement {
  return !!x && Object.hasOwn(MOYENS_PAIEMENT, x);
}

export const PROVENANCES_ZONE = {
  PROPOSEE: "Proposée (localisation)",
  SAISIE: "Choisie dans la liste",
  NON_RENSEIGNEE: "Non renseignée",
} as const;
export type ProvenanceZone = keyof typeof PROVENANCES_ZONE;

export const ETATS_LIVRAISON = {
  AUCUNE: "Aucune",
  PREFERENCE: "Préférence client",
  CONFIRMEE: "Confirmée",
  LIVREE: "Livrée",
} as const;
export type EtatLivraison = keyof typeof ETATS_LIVRAISON;

export const TYPES_MOUVEMENT = {
  ENTREE: "Entrée",
  SORTIE_VENTE: "Sortie (vente)",
  AJUSTEMENT: "Ajustement",
  RETOUR: "Retour",
  CORRECTION: "Correction",
  IMPORT: "Import",
  SHOPIFY: "Shopify",
  TESTEUR: "Testeur",
  TRANSFERT: "Transfert",
  CHARGEMENT: "Dépôt ↔ camion",
} as const;

/** Emplacements de stock de la Parfumerie Mobile. */
export const EMPLACEMENTS = { CAMION: "Camion", DEPOT: "Dépôt" } as const;
export type Emplacement = keyof typeof EMPLACEMENTS;
export function estEmplacement(v: unknown): v is Emplacement {
  return v === "CAMION" || v === "DEPOT";
}
/** Origine du stock par défaut : le site puise au dépôt, la vente en direct au camion. */
export function emplacementParDefaut(canal: string): Emplacement {
  return canal === "BOUTIQUE" || canal === "SHOPIFY" ? "DEPOT" : "CAMION";
}

/** Stock faible : à ce niveau ou en dessous (hors rupture), partout dans le CRM. */
export const SEUIL_STOCK_FAIBLE = 5;

/** Libellés des ajustements de stock envoyés à Shopify. */
export const ETATS_OPERATION_SYNC: Record<string, string> = {
  EN_ATTENTE: "Stock à synchroniser",
  OK: "Synchronisé",
  ERREUR: "Erreur",
  INCERTAIN: "Incertain",
};
/** Libellés des notifications reçues de Shopify. */
export const ETATS_WEBHOOK: Record<string, string> = { EN_COURS: "En cours", TRAITE: "Traitée", IGNORE: "Ignorée", ERREUR: "Erreur" };

export const LIENS_SHOPIFY = {
  NON_LIE: "Non lié",
  LIE: "Lié",
  AMBIGU: "Ambigu",
  ERREUR: "Erreur",
} as const;

export const STOCK_SYNC = {
  NON_LIE: "Stock local",
  A_SYNCHRONISER: "Stock à synchroniser",
  SYNCHRONISE: "Synchronisé",
  ERREUR: "Erreur de synchronisation",
} as const;

export const SOURCES_COUT = {
  COMMANDE: "Prix de touche de commande",
  LIGNES: "Prix de touche par ligne",
  A_COMPLETER: "Coût à compléter",
} as const;

export const PERIODICITES = {
  MENSUELLE: "Mensuelle",
  TRIMESTRIELLE: "Trimestrielle",
  ANNUELLE: "Annuelle",
} as const;

export const TYPES_TRESORERIE = {
  OUVERTURE: "Solde d'ouverture",
  ENCAISSEMENT: "Encaissement",
  DECAISSEMENT: "Décaissement",
  AJUSTEMENT: "Ajustement",
} as const;

export const JOURS_SEMAINE = [
  { v: 1, l: "Lundi" },
  { v: 2, l: "Mardi" },
  { v: 3, l: "Mercredi" },
  { v: 4, l: "Jeudi" },
  { v: 5, l: "Vendredi" },
  { v: 6, l: "Samedi" },
  { v: 7, l: "Dimanche" },
];

export const TYPES_LOT = {
  ACHAT: "Commande de produits finis",
  PRODUCTION: "Série de production",
  TRANSFERT: "Transfert d'une marque maison",
} as const;
export type TypeLot = keyof typeof TYPES_LOT;

/** La Parfumerie Mobile achète des produits finis ; Maya et Amari les fabriquent. */
export function typeLotParDefaut(espace: EspaceId): TypeLot {
  return espace === "pm" ? "ACHAT" : "PRODUCTION";
}
