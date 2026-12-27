import { prisma } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { estDateIso } from "@/lib/dates";
import { ErreurMetier } from "./resultat";

type Auteur = { id: string; nom: string };
export type SaisieMouvement = { type: string; dateReglement: string; montantCents: number | null; libelle: string; motif: string | null };

function valider(s: SaisieMouvement) {
  const champs: Record<string, string> = {};
  if (!["OUVERTURE", "ENCAISSEMENT", "DECAISSEMENT", "AJUSTEMENT"].includes(s.type)) champs.type = "Type inconnu.";
  if (!estDateIso(s.dateReglement)) champs.date = "Date de règlement invalide.";
  if (s.montantCents === null || s.montantCents === 0) champs.montant = "Montant invalide.";
  else if (s.type !== "AJUSTEMENT" && s.montantCents < 0) champs.montant = "Montant positif attendu (le sens dépend du type).";
  if (s.libelle.length < 2) champs.libelle = "Libellé obligatoire.";
  if (s.type === "AJUSTEMENT" && (!s.motif || s.motif.length < 3)) champs.motif = "Un ajustement doit être justifié.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  return { ...s, montantCents: s.montantCents! };
}

/** Mouvement manuel du fonds de roulement (FIN-03). */
export async function ajouterMouvement(saisie: SaisieMouvement, auteur: Auteur) {
  const s = valider(saisie);
  const m = await prisma.mouvementTresorerie.create({ data: { ...s, activiteId: "pm", origine: "MANUEL", auteurNom: auteur.nom } });
  await journaliser({ activiteId: "pm", auteur, action: "tresorerie.ajout", entite: "MouvementTresorerie", entiteId: m.id, resume: `${s.type} ${s.libelle} : ${(s.montantCents / 100).toFixed(2)} €`, motif: s.motif });
  return m;
}

/** Corrige un mouvement saisi à la main. Les flux de vente et de remboursement suivent leur vente. */
export async function modifierMouvement(id: string, saisie: SaisieMouvement, auteur: Auteur) {
  const m = await prisma.mouvementTresorerie.findFirst({ where: { id, activiteId: "pm" } });
  if (!m) throw new ErreurMetier("Mouvement introuvable.");
  if (m.origine !== "MANUEL") throw new ErreurMetier("Ce mouvement vient d'une vente : corrigez-le depuis la vente.");
  if (m.annule) throw new ErreurMetier("Un mouvement annulé ne peut plus être modifié.");
  const s = valider(saisie);
  await prisma.mouvementTresorerie.update({ where: { id }, data: s });
  await journaliser({ activiteId: "pm", auteur, action: "tresorerie.modification", entite: "MouvementTresorerie", entiteId: id, resume: `Mouvement « ${s.libelle} » modifié`, details: { avant: { dateReglement: m.dateReglement, type: m.type, montantCents: m.montantCents, libelle: m.libelle }, apres: s } });
}

export async function annulerMouvement(id: string, motif: string, auteur: Auteur) {
  if (motif.length < 3) throw new ErreurMetier("Motif obligatoire.", { motif: "Motif obligatoire." });
  const m = await prisma.mouvementTresorerie.findFirst({ where: { id, activiteId: "pm" } });
  if (!m) throw new ErreurMetier("Mouvement introuvable.");
  if (m.annule) throw new ErreurMetier("Mouvement déjà annulé.");
  if (m.origine === "VENTE") throw new ErreurMetier("Un encaissement de vente s'annule depuis la vente (annulation avec remboursement).");
  await prisma.mouvementTresorerie.update({ where: { id }, data: { annule: true, motif: `${m.motif ? `${m.motif} · ` : ""}Annulé : ${motif}` } });
  await journaliser({ activiteId: "pm", auteur, action: "tresorerie.annulation", entite: "MouvementTresorerie", entiteId: id, resume: `Mouvement « ${m.libelle} » annulé`, motif });
}
