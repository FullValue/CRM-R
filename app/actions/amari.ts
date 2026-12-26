"use server";

import { revalidatePath } from "next/cache";
import { prisma, estDoublon } from "@/lib/db";
import { verifierEspaceAdmin } from "@/lib/auth/acces";
import { journaliser } from "@/lib/audit";
import { saisieVersBp, saisieVersCents } from "@/lib/argent";
import { annulerDepense, creerDepense, modifierDepense, type SaisieDepense } from "@/lib/services/depenses";
import { estEspaceDepenses, type EspaceDepenses } from "@/lib/domaine";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";

/** Espace visé par une action : Amari ou « Sans marque », jamais un autre. */
function espaceDepenses(espace: string): EspaceDepenses {
  if (!estEspaceDepenses(espace)) throw new ErreurMetier("Espace inconnu.");
  return espace;
}

function lireDepense(fd: FormData): SaisieDepense {
  const mode = champ(fd, "modeRepartition");
  const modeRepartition = mode === "POURCENTAGE" || mode === "MONTANT" ? mode : "AUCUNE";
  const ids = fd.getAll("partParticipant").map(String);
  const valeurs = fd.getAll("partValeur").map(String);
  return {
    date: champ(fd, "date"),
    libelle: champ(fd, "libelle"),
    montantCents: saisieVersCents(champ(fd, "montant")),
    posteId: champ(fd, "posteId"),
    type: champ(fd, "type") === "FIXE" ? "FIXE" : "PONCTUELLE",
    coutFixeId: champ(fd, "coutFixeId") && champ(fd, "coutFixeId") !== "aucun" ? champ(fd, "coutFixeId") : null,
    detailId: champ(fd, "detailId") && champ(fd, "detailId") !== "aucun" ? champ(fd, "detailId") : null,
    tiers: champ(fd, "tiers") || null,
    note: champ(fd, "note") || null,
    dateReglement: champ(fd, "dateReglement") || null,
    modeRepartition,
    parts: ids
      .map((participantId, i) => ({
        participantId,
        valeur: valeurs[i]?.trim() === "" ? null : modeRepartition === "POURCENTAGE" ? saisieVersBp(valeurs[i]) : saisieVersCents(valeurs[i]),
      }))
      .filter((p) => p.participantId),
    motif: champ(fd, "motif") || null,
  };
}

export async function creerDepenseAction(espace: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    await creerDepense(lireDepense(fd), u, E);
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Dépense enregistrée." };
  });
}

export async function modifierDepenseAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    await modifierDepense(id, lireDepense(fd), u, E);
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Dépense modifiée : la modification est tracée." };
  });
}

export async function annulerDepenseAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    await annulerDepense(id, champ(fd, "motif"), u, E);
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Dépense annulée : elle reste identifiable et sort des totaux actifs." };
  });
}

export async function enregistrerPoste(espace: string, id: string | null, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    const libelle = champ(fd, "libelle");
    if (libelle.length < 2) throw new ErreurMetier("Libellé obligatoire.", { libelle: "Obligatoire." });
    const actif = id ? fd.get("actif") === "on" : true;
    try {
      if (id) {
        const p = await prisma.poste.findFirst({ where: { id, activiteId: E } });
        if (!p) throw new ErreurMetier("Poste introuvable.");
        await prisma.poste.update({ where: { id }, data: { libelle, actif } });
      } else await prisma.poste.create({ data: { activiteId: E, libelle } });
    } catch (e) {
      if (estDoublon(e)) throw new ErreurMetier("Ce poste existe déjà.", { libelle: "Déjà utilisé." });
      throw e;
    }
    await journaliser({ activiteId: E, auteur: u, action: id ? "poste.modification" : "poste.creation", entite: "Poste", entiteId: id, resume: `Poste ${libelle}${id && !actif ? " désactivé" : ""}` });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: id ? "Poste mis à jour." : "Poste créé." };
  });
}

export async function enregistrerParticipant(espace: string, id: string | null, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    const nom = champ(fd, "nom");
    const partTxt = champ(fd, "partDefaut");
    const partDefautBp = partTxt ? saisieVersBp(partTxt) : null;
    if (nom.length < 2) throw new ErreurMetier("Nom obligatoire.", { nom: "Obligatoire." });
    if (partTxt && (partDefautBp === null || partDefautBp > 10000)) throw new ErreurMetier("Part par défaut entre 0 et 100 %.", { partDefaut: "Invalide." });
    const actif = id ? fd.get("actif") === "on" : true;
    try {
      if (id) {
        const p = await prisma.participant.findFirst({ where: { id, activiteId: E } });
        if (!p) throw new ErreurMetier("Participant introuvable.");
        await prisma.participant.update({ where: { id }, data: { nom, partDefautBp, actif } });
      } else await prisma.participant.create({ data: { activiteId: E, nom, partDefautBp } });
    } catch (e) {
      if (estDoublon(e)) throw new ErreurMetier("Ce participant existe déjà.", { nom: "Déjà utilisé." });
      throw e;
    }
    await journaliser({ activiteId: E, auteur: u, action: id ? "participant.modification" : "participant.creation", entite: "Participant", entiteId: id, resume: `Participant ${nom}` });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Participant enregistré. Les dépenses existantes gardent la clé appliquée." };
  });
}

export async function enregistrerCoutFixe(espace: string, id: string | null, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    const libelle = champ(fd, "libelle");
    const posteId = champ(fd, "posteId");
    const montantCents = saisieVersCents(champ(fd, "montant"));
    const periodicite = champ(fd, "periodicite");
    const champs: Record<string, string> = {};
    if (libelle.length < 2) champs.libelle = "Libellé obligatoire.";
    if (montantCents === null || montantCents <= 0) champs.montant = "Montant invalide.";
    if (!["MENSUELLE", "TRIMESTRIELLE", "ANNUELLE"].includes(periodicite)) champs.periodicite = "Périodicité invalide.";
    if (!(await prisma.poste.findFirst({ where: { id: posteId, activiteId: E } }))) champs.posteId = "Poste inconnu.";
    if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
    const data = { libelle, posteId, montantCents: montantCents!, periodicite, actif: id ? fd.get("actif") === "on" : true };
    if (id) {
      const c = await prisma.coutFixe.findFirst({ where: { id, activiteId: E } });
      if (!c) throw new ErreurMetier("Coût fixe introuvable.");
      await prisma.coutFixe.update({ where: { id }, data });
    } else await prisma.coutFixe.create({ data: { ...data, activiteId: E } });
    await journaliser({ activiteId: E, auteur: u, action: id ? "cout_fixe.modification" : "cout_fixe.creation", entite: "CoutFixe", entiteId: id, resume: `Coût fixe ${libelle}` });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: "Coût fixe enregistré (modèle de saisie, non compté dans les totaux)." };
  });
}

/**
 * Détail d'un poste (ex. Logiciels → Shopify) et sa clé de répartition par
 * défaut, en pourcentages. Les parts vides sont ignorées ; si des parts sont
 * saisies, elles doivent totaliser 100 %.
 */
export async function enregistrerDetailPoste(espace: string, id: string | null, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    const libelle = champ(fd, "libelle");
    const posteId = champ(fd, "posteId");
    const note = champ(fd, "note") || null;
    const actif = id ? fd.get("actif") === "on" : true;
    const ids = fd.getAll("partParticipant").map(String);
    const valeurs = fd.getAll("partValeur").map(String);
    const champs: Record<string, string> = {};
    if (libelle.length < 2) champs.libelle = "Nom obligatoire (ex. Shopify).";
    if (!(await prisma.poste.findFirst({ where: { id: posteId, activiteId: E } }))) champs.posteId = "Poste inconnu.";
    const parts: { participantId: string; pourcentageBp: number }[] = [];
    ids.forEach((participantId, i) => {
      const brut = (valeurs[i] ?? "").trim();
      if (!participantId || !brut) return;
      const bp = saisieVersBp(brut);
      if (bp === null || bp < 0 || bp > 10000) champs.parts = "Chaque part doit être entre 0 et 100 %.";
      else if (bp > 0) parts.push({ participantId, pourcentageBp: bp });
    });
    const somme = parts.reduce((a, p) => a + p.pourcentageBp, 0);
    if (!champs.parts && parts.length && somme !== 10000) champs.parts = `Les parts totalisent ${String(somme / 100).replace(".", ",")} % au lieu de 100 %.`;
    if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
    const connus = await prisma.participant.count({ where: { id: { in: parts.map((p) => p.participantId) }, activiteId: E } });
    if (connus !== parts.length) throw new ErreurMetier("Participant inconnu.", { parts: "Participant inconnu." });
    try {
      await prisma.$transaction(async (tx) => {
        let detailId = id;
        if (id) {
          const d = await tx.detailPoste.findFirst({ where: { id, activiteId: E } });
          if (!d) throw new ErreurMetier("Détail introuvable.");
          await tx.detailPoste.update({ where: { id }, data: { libelle, posteId, note, actif } });
          await tx.partDetailPoste.deleteMany({ where: { detailId: id } });
        } else {
          detailId = (await tx.detailPoste.create({ data: { activiteId: E, posteId, libelle, note } })).id;
        }
        if (parts.length) await tx.partDetailPoste.createMany({ data: parts.map((p) => ({ ...p, detailId: detailId! })) });
        await journaliser({ activiteId: E, auteur: u, action: id ? "detail_poste.modification" : "detail_poste.creation", entite: "DetailPoste", entiteId: detailId, resume: `Détail de poste ${libelle}${id && !actif ? " désactivé" : ""}` }, tx);
      });
    } catch (e) {
      if (estDoublon(e)) throw new ErreurMetier("Ce détail existe déjà dans ce poste.", { libelle: "Déjà utilisé." });
      throw e;
    }
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: id ? "Détail mis à jour. Les dépenses déjà saisies gardent leur répartition." : "Détail ajouté au poste." };
  });
}

export type GenreParametre = "poste" | "detail" | "participant" | "coutFixe";

/**
 * Supprime un poste, un détail, un participant ou un coût fixe créé par erreur.
 * Dès qu'il sert (dépense, amortissement…), il se désactive : l'historique et
 * les totaux restent justes. Un coût fixe n'est qu'un modèle de saisie : les
 * dépenses qui en viennent restent, sans lui.
 */
export async function supprimerParametre(espace: string, genre: GenreParametre, id: string): Promise<Resultat> {
  return executer(async () => {
    const E = espaceDepenses(espace);
    const u = await verifierEspaceAdmin(E);
    const where = { id, activiteId: E };
    const refuser = (liens: (string | false | 0)[]) => {
      const l = liens.filter(Boolean);
      if (l.length) throw new ErreurMetier(`Déjà utilisé (${l.join(", ")}) : décochez plutôt « Actif » dans « Modifier », il ne sera plus proposé.`);
    };
    let nom: string;
    if (genre === "poste") {
      const p = await prisma.poste.findFirst({ where, include: { _count: true } });
      if (!p) throw new ErreurMetier("Poste introuvable.");
      const c = p._count;
      refuser([c.depenses && `${c.depenses} dépense(s)`, c.coutsFixes && `${c.coutsFixes} coût(s) fixe(s)`, c.amortissements && `${c.amortissements} amortissement(s)`, c.details && `${c.details} détail(s)`]);
      await prisma.poste.delete({ where: { id } });
      nom = `Poste ${p.libelle}`;
    } else if (genre === "detail") {
      const d = await prisma.detailPoste.findFirst({ where, include: { _count: true } });
      if (!d) throw new ErreurMetier("Détail introuvable.");
      refuser([d._count.depenses && `${d._count.depenses} dépense(s)`]);
      await prisma.detailPoste.delete({ where: { id } });
      nom = `Détail ${d.libelle}`;
    } else if (genre === "participant") {
      const p = await prisma.participant.findFirst({ where, include: { _count: true } });
      if (!p) throw new ErreurMetier("Participant introuvable.");
      refuser([p._count.parts && `${p._count.parts} dépense(s)`, p._count.partsDetails && `${p._count.partsDetails} détail(s) de poste`]);
      await prisma.participant.delete({ where: { id } });
      nom = `Participant ${p.nom}`;
    } else if (genre === "coutFixe") {
      const c = await prisma.coutFixe.findFirst({ where });
      if (!c) throw new ErreurMetier("Coût fixe introuvable.");
      await prisma.$transaction([prisma.depense.updateMany({ where: { coutFixeId: id }, data: { coutFixeId: null } }), prisma.coutFixe.delete({ where: { id } })]);
      nom = `Coût fixe ${c.libelle}`;
    } else throw new ErreurMetier("Élément inconnu.");
    await journaliser({ activiteId: E, auteur: u, action: `${genre}.suppression`, entite: genre, entiteId: id, resume: `${nom} supprimé` });
    revalidatePath(`/${E}`, "layout");
    return { ok: true, message: `${nom} supprimé.` };
  });
}
