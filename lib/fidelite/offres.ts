import { DECLENCHEURS, estDeclencheur } from "./domaine";

/** Une offre reste mise en avant 30 jours sur la carte et sur le site. */
export const DUREE_OFFRE_JOURS = 30;

type Envoi = { id: string; campagneId: string | null; declencheur: string | null; titre: string; message: string; envoyeLe: Date | null };

/** Notification écrite à la main (campagne ou message direct) ou relance : pas les messages de suivi (achat, cadeau remis…). */
export function estOffre(e: Pick<Envoi, "campagneId" | "declencheur">): boolean {
  if (e.campagneId || !e.declencheur) return true;
  return estDeclencheur(e.declencheur) && DECLENCHEURS[e.declencheur].marketing;
}

/** Dernière offre reçue, encore récente. `envois` : du plus récent au plus ancien. */
export function derniereOffre<T extends Envoi>(envois: T[], maintenant = new Date()): T | null {
  const limite = maintenant.getTime() - DUREE_OFFRE_JOURS * 86_400_000;
  return envois.find((e) => estOffre(e) && !!e.envoyeLe && e.envoyeLe.getTime() > limite) ?? null;
}
