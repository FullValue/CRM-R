import { euros } from "@/lib/argent";
import { MOYENS_PAIEMENT, estMoyenPaiementPropose, type MoyenPaiement } from "@/lib/domaine";

/** Part d'un paiement en plusieurs moyens (ex. 30 € en carte + 15 € en espèces). */
export type Reglement = { moyen: MoyenPaiement; montantCents: number };

/** Lit le détail enregistré sur la vente (JSON) ; [] s'il est absent ou illisible. */
export function lireReglements(json: string | null | undefined): Reglement[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.filter((r): r is Reglement => !!r && estMoyenPaiementPropose(r.moyen) && Number.isInteger(r.montantCents));
  } catch {
    return [];
  }
}

/**
 * Contrôle un paiement en plusieurs moyens : au moins deux moyens acceptés,
 * chacun une seule fois, montants positifs, somme égale au montant de la vente.
 * Renvoie le message d'erreur, ou null si tout est juste.
 */
export function erreurReglements(reglements: { moyen: string; montantCents: number }[], montantCents: number): string | null {
  if (reglements.length < 2) return "Indiquez au moins deux moyens de paiement.";
  if (reglements.some((r) => !estMoyenPaiementPropose(r.moyen))) return "Moyen de paiement non accepté : espèces, carte ou virement.";
  if (new Set(reglements.map((r) => r.moyen)).size !== reglements.length) return "Un moyen de paiement figure deux fois.";
  if (reglements.some((r) => !Number.isInteger(r.montantCents) || r.montantCents <= 0)) return "Chaque montant doit être positif.";
  const somme = reglements.reduce((a, r) => a + r.montantCents, 0);
  if (somme !== montantCents) return `Les montants font ${euros(somme)} au lieu de ${euros(montantCents)}.`;
  return null;
}

/** Libellé du paiement : « Carte bancaire », ou « Carte 30,00 € + Espèces 15,00 € ». */
export function libellePaiement(moyen: string | null | undefined, json?: string | null): string | null {
  const parts = lireReglements(json);
  if (parts.length) return parts.map((r) => `${MOYENS_PAIEMENT[r.moyen]} ${euros(r.montantCents)}`).join(" + ");
  if (moyen && Object.hasOwn(MOYENS_PAIEMENT, moyen)) return MOYENS_PAIEMENT[moyen as MoyenPaiement];
  return null;
}
