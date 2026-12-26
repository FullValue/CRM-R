"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { verifierEspaceAdmin } from "@/lib/auth/acces";
import { journaliser } from "@/lib/audit";
import { saisieVersCents } from "@/lib/argent";
import { estDateIso } from "@/lib/dates";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";

function lireMouvement(fd: FormData) {
  const type = champ(fd, "type");
  const date = champ(fd, "date");
  const montant = saisieVersCents(champ(fd, "montant"));
  const libelle = champ(fd, "libelle");
  const motif = champ(fd, "motif") || null;
  const champs: Record<string, string> = {};
  if (!["OUVERTURE", "ENCAISSEMENT", "DECAISSEMENT", "AJUSTEMENT"].includes(type)) champs.type = "Type inconnu.";
  if (!estDateIso(date)) champs.date = "Date de règlement invalide.";
  if (montant === null || montant === 0) champs.montant = "Montant invalide.";
  else if (type !== "AJUSTEMENT" && montant < 0) champs.montant = "Montant positif attendu (le sens dépend du type).";
  if (libelle.length < 2) champs.libelle = "Libellé obligatoire.";
  if (type === "AJUSTEMENT" && (!motif || motif.length < 3)) champs.motif = "Un ajustement doit être justifié.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  return { dateReglement: date, type, montantCents: montant!, libelle, motif };
}

/** Mouvement manuel du fonds de roulement (FIN-03). */
export async function ajouterMouvementTresorerie(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const s = lireMouvement(fd);
    const m = await prisma.mouvementTresorerie.create({ data: { ...s, activiteId: "pm", origine: "MANUEL", auteurNom: u.nom } });
    await journaliser({ activiteId: "pm", auteur: u, action: "tresorerie.ajout", entite: "MouvementTresorerie", entiteId: m.id, resume: `${s.type} ${s.libelle} : ${(s.montantCents / 100).toFixed(2)} €`, motif: s.motif });
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement enregistré." };
  });
}

/** Corrige un mouvement saisi à la main. Les flux de vente et de remboursement suivent leur vente. */
export async function modifierMouvementTresorerie(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const m = await prisma.mouvementTresorerie.findFirst({ where: { id, activiteId: "pm" } });
    if (!m) throw new ErreurMetier("Mouvement introuvable.");
    if (m.origine !== "MANUEL") throw new ErreurMetier("Ce mouvement vient d'une vente : corrigez-le depuis la vente.");
    if (m.annule) throw new ErreurMetier("Un mouvement annulé ne peut plus être modifié.");
    const s = lireMouvement(fd);
    await prisma.mouvementTresorerie.update({ where: { id }, data: s });
    await journaliser({ activiteId: "pm", auteur: u, action: "tresorerie.modification", entite: "MouvementTresorerie", entiteId: id, resume: `Mouvement « ${s.libelle} » modifié`, details: { avant: { dateReglement: m.dateReglement, type: m.type, montantCents: m.montantCents, libelle: m.libelle }, apres: s } });
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement mis à jour." };
  });
}

export async function annulerMouvementTresorerie(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const motif = champ(fd, "motif");
    if (motif.length < 3) throw new ErreurMetier("Motif obligatoire.", { motif: "Motif obligatoire." });
    const m = await prisma.mouvementTresorerie.findFirst({ where: { id, activiteId: "pm" } });
    if (!m) throw new ErreurMetier("Mouvement introuvable.");
    if (m.annule) throw new ErreurMetier("Mouvement déjà annulé.");
    if (m.origine === "VENTE") throw new ErreurMetier("Un encaissement de vente s'annule depuis la vente (annulation avec remboursement).");
    await prisma.mouvementTresorerie.update({ where: { id }, data: { annule: true, motif: `${m.motif ? `${m.motif} · ` : ""}Annulé : ${motif}` } });
    await journaliser({ activiteId: "pm", auteur: u, action: "tresorerie.annulation", entite: "MouvementTresorerie", entiteId: id, resume: `Mouvement « ${m.libelle} » annulé`, motif });
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement annulé : il reste visible et sort du calcul." };
  });
}
