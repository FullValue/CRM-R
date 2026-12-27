import { euros } from "@/lib/argent";
import { ajouterJours, aujourdhui, dateCourte } from "@/lib/dates";

/**
 * Au-delà de ces seuils, une demande est inhabituelle : l'assistant doit la faire
 * corriger ou confirmer clairement avant tout récapitulatif. C'est là que se
 * cachent les erreurs de dictée (« 2 » compris « 12 »).
 */
export const SEUILS = { prixMin: 0.5, prixMax: 2, flacons: 10, joursPasses: 7, montantCents: 50_000, unitesStock: 50 };

export const alertePrix = (article: string, prix: number, reference: number) =>
  reference > 0 && (prix < reference * SEUILS.prixMin || prix > reference * SEUILS.prixMax) ? [`${article} : ${euros(prix)}, alors que le prix habituel est ${euros(reference)}.`] : [];
export const alerteQuantite = (article: string, q: number) => (q > SEUILS.flacons ? [`${article} : ${q} flacons, c'est beaucoup pour une vente.`] : []);
export const alerteDate = (date: string) => (date < ajouterJours(aujourdhui(), -SEUILS.joursPasses) ? [`Date du ${dateCourte(date)}, il y a plus de ${SEUILS.joursPasses} jours.`] : []);
export const alerteMontant = (libelle: string, cents: number) => (Math.abs(cents) > SEUILS.montantCents ? [`${libelle} : ${euros(cents)}, au-dessus de ${euros(SEUILS.montantCents)}.`] : []);
export const alerteStock = (article: string, ecart: number) => (Math.abs(ecart) > SEUILS.unitesStock ? [`${article} : ${ecart > 0 ? "+" : ""}${ecart} unités d'un coup.`] : []);
