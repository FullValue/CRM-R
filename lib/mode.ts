/**
 * Mode livraison (téléphone) : l'interface bascule sur la tournée du jour.
 * Mémorisé dans un cookie pour que la bascule survive à un rechargement.
 */
export const COOKIE_MODE = "crm_mode";
/**
 * Planification des livraisons (tournée, créneaux, demandes WhatsApp) : mise de
 * côté pour l'instant. Repasser à true réaffiche tout, sans perte de données.
 */
export const PLANIFICATION_LIVRAISONS = false;
/** Écran d'accueil du mode livraison : le stock du camion de la Parfumerie Mobile. */
export const ROUTE_LIVRAISON = PLANIFICATION_LIVRAISONS ? "/tournee" : "/pm/camion";
export const ROUTE_ACCUEIL = "/tableau-de-bord";
export const ROUTE_ACCUEIL_PM = "/pm/tableau-de-bord";

export type ModeApp = "gestion" | "livraison";

export function estModeLivraison(valeur: string | undefined): boolean {
  return valeur === "livraison";
}
