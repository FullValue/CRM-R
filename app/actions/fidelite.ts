"use server";

import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { verifierEspaceAdmin, verifierSaisieVente } from "@/lib/auth/acces";
import { prisma, estDoublon } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { saisieVersCents } from "@/lib/argent";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";
import { envoyerEnsuite, redessinerEnsuite } from "@/lib/fidelite/apres";
import { ajusterPoints, crediterMontant, inscrire, lireCarteScannee, programmeFidelite, rattacherVente, remettreRecompense, type CarteScannee } from "@/lib/fidelite/cartes";
import { DECLENCHEURS, ESPACE_FIDELITE, estDeclencheur, estIconePalier, estSegment } from "@/lib/fidelite/domaine";
import { cartesDuSegment, detecterInactifs, traiterFile } from "@/lib/fidelite/messages";
import { dansPhrase, normaliserTelephone } from "@/lib/fidelite/parcours";

const direction = () => verifierEspaceAdmin(ESPACE_FIDELITE);
const rafraichir = () => {
  revalidatePath("/fidelite", "layout");
  revalidatePath("/pm/clients", "layout");
};

// --- Scan : vendeur ou administrateur de la Parfumerie Mobile ---------------

export async function lireCarteAction(brut: string): Promise<Resultat<CarteScannee>> {
  return executer(async () => {
    await verifierSaisieVente();
    if (typeof brut !== "string" || brut.length > 200) throw new ErreurMetier("Ce QR code n'est pas une carte RDM.");
    return { ok: true, donnees: await lireCarteScannee(brut) };
  });
}

export type GainPoints = { gagnes: number; points: number; nouveaux: string[] };

async function gain(carteId: string, avant: Set<string>, r: { gagnes: number; points: number }): Promise<GainPoints> {
  const dispo = await prisma.recompenseFidelite.findMany({ where: { carteId, statut: "DISPONIBLE" }, orderBy: { points: "asc" } });
  return { gagnes: r.gagnes, points: r.points, nouveaux: dispo.filter((d) => !avant.has(d.id)).map((d) => d.libelle) };
}
const cadeauxActuels = async (carteId: string) => new Set((await prisma.recompenseFidelite.findMany({ where: { carteId, statut: "DISPONIBLE" }, select: { id: true } })).map((r) => r.id));

export async function ajouterPointsVenteAction(carteId: string, venteId: string): Promise<Resultat<GainPoints>> {
  return executer(async () => {
    const u = await verifierSaisieVente();
    const avant = await cadeauxActuels(carteId);
    const r = await rattacherVente(carteId, venteId, u);
    rafraichir();
    revalidatePath("/pm", "layout");
    envoyerEnsuite({ carteId });
    return { ok: true, donnees: await gain(carteId, avant, r) };
  });
}

export async function ajouterPointsMontantAction(carteId: string, montant: string, cle: string): Promise<Resultat<GainPoints>> {
  return executer(async () => {
    const u = await verifierSaisieVente();
    const avant = await cadeauxActuels(carteId);
    const r = await crediterMontant(carteId, saisieVersCents(montant), String(cle).slice(0, 80), u);
    rafraichir();
    envoyerEnsuite({ carteId });
    return { ok: true, donnees: await gain(carteId, avant, r) };
  });
}

export async function remettreCadeauAction(recompenseId: string): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierSaisieVente();
    const r = await remettreRecompense(recompenseId, u);
    rafraichir();
    envoyerEnsuite({ carteId: r.carteId });
    return { ok: true, message: `Cadeau remis : ${r.libelle}.` };
  });
}

// --- Cartes -----------------------------------------------------------------

export async function creerCarteAction(fd: FormData): Promise<Resultat<{ id: string }>> {
  return executer(async () => {
    const u = await direction();
    const r = await inscrire({ prenom: champ(fd, "prenom"), nom: champ(fd, "nom"), telephone: champ(fd, "telephone"), email: champ(fd, "email"), accordMessages: fd.get("accord") === "on" }, { source: "CRM", auteur: u });
    rafraichir();
    if (r.statut === "creee") envoyerEnsuite({ carteId: r.carteId });
    return { ok: true, message: r.statut === "creee" ? "Carte créée." : "Ce client a déjà une carte : la voici.", donnees: { id: r.carteId } };
  });
}

export async function modifierCarteAction(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const prenom = champ(fd, "prenom"), nom = champ(fd, "nom"), telephone = champ(fd, "telephone"), email = champ(fd, "email").toLowerCase();
    const normalise = normaliserTelephone(telephone);
    const champs: Record<string, string> = {};
    if (!prenom || prenom.length > 60) champs.prenom = "Prénom obligatoire.";
    if (!nom || nom.length > 60) champs.nom = "Nom obligatoire.";
    if (!normalise) champs.telephone = "Numéro invalide.";
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) champs.email = "Adresse e-mail invalide.";
    if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
    try {
      await prisma.carteFidelite.update({ where: { id, activiteId: ESPACE_FIDELITE }, data: { prenom, nom, telephone, telephoneNormalise: normalise!, email, majLe: new Date() } });
    } catch (e) {
      if (estDoublon(e)) throw new ErreurMetier("Ce téléphone ou cet e-mail est déjà sur une autre carte.");
      throw e;
    }
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.modification", entite: "CarteFidelite", entiteId: id, resume: "Coordonnées de la carte modifiées" });
    rafraichir();
    envoyerEnsuite({ carteId: id });
    return { ok: true, message: "Carte mise à jour." };
  });
}

export async function ajusterPointsAction(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const retirer = champ(fd, "sens") === "retirer";
    const points = Number(champ(fd, "points").replace(/\s/g, "") || "0") * (retirer ? -1 : 1);
    const avant = await cadeauxActuels(id);
    const r = await ajusterPoints(id, points, champ(fd, "motif") || (retirer ? "Points retirés" : "Points offerts"), u);
    const { gagnes, points: solde, nouveaux } = await gain(id, avant, r);
    rafraichir();
    envoyerEnsuite({ carteId: id });
    const n = Math.abs(gagnes);
    return { ok: true, message: `${n} point${n > 1 ? "s" : ""} ${retirer ? "retiré" : "ajouté"}${n > 1 ? "s" : ""}, solde : ${solde}.${nouveaux.length ? ` Cadeau débloqué : ${nouveaux.map(dansPhrase).join(", ")}.` : ""}` };
  });
}

export async function bloquerCarteAction(id: string, bloquer: boolean): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    await prisma.carteFidelite.update({ where: { id, activiteId: ESPACE_FIDELITE }, data: { statut: bloquer ? "BLOQUEE" : "ACTIVE", majLe: new Date() } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.statut", entite: "CarteFidelite", entiteId: id, resume: bloquer ? "Carte bloquée" : "Carte réactivée" });
    rafraichir();
    envoyerEnsuite({ carteId: id });
    return { ok: true, message: bloquer ? "Carte bloquée." : "Carte réactivée." };
  });
}

/** Droit à l'effacement : la carte et son historique partent, la fiche client et les ventes restent. */
export async function supprimerCarteAction(id: string): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const c = await prisma.carteFidelite.delete({ where: { id, activiteId: ESPACE_FIDELITE } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.suppression", entite: "CarteFidelite", entiteId: id, resume: `Carte ${c.numero} supprimée` });
    rafraichir();
    return { ok: true, message: "Carte supprimée." };
  });
}

// --- Réglages ---------------------------------------------------------------

const lienValide = (v: string, motif: RegExp) => v === "" || motif.test(v);

export async function reglagesProgrammeAction(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const p = await programmeFidelite();
    const pointsParEuro = Number(champ(fd, "pointsParEuro")), bonus = Number(champ(fd, "bonusBienvenue") || "0");
    const whatsapp = champ(fd, "lienWhatsapp"), site = champ(fd, "siteUrl").replace(/\/+$/, "");
    const titre = champ(fd, "banniereTitre"), texte = champ(fd, "banniereTexte"), nom = champ(fd, "nom");
    const champs: Record<string, string> = {};
    if (!nom || nom.length > 40) champs.nom = "De 1 à 40 caractères.";
    if (!Number.isInteger(pointsParEuro) || pointsParEuro < 1 || pointsParEuro > 100) champs.pointsParEuro = "Un nombre entier de 1 à 100.";
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > 1000) champs.bonusBienvenue = "Un nombre entier de 0 à 1 000.";
    if (!titre || titre.length > 40) champs.banniereTitre = "De 1 à 40 caractères.";
    if (!texte || texte.length > 80) champs.banniereTexte = "De 1 à 80 caractères.";
    if (!lienValide(whatsapp, /^https:\/\/(www\.)?(whatsapp\.com\/channel|chat\.whatsapp\.com)\/[\w-]+\/?$/)) champs.lienWhatsapp = "Colle le lien d'une chaîne : https://whatsapp.com/channel/…";
    if (!lienValide(site, /^https:\/\/[^\s"<>]+$/)) champs.siteUrl = "Une adresse qui commence par https://.";
    if (Object.keys(champs).length) throw new ErreurMetier("Certains réglages sont à corriger.", champs);
    const donnees = { nom, pointsParEuro, bonusBienvenue: bonus, lienWhatsapp: whatsapp || null, siteUrl: site || null, banniereTitre: titre, banniereTexte: texte, actif: fd.get("actif") === "on" };
    await prisma.programmeFidelite.update({ where: { id: p.id }, data: donnees });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.reglages", entite: "ProgrammeFidelite", entiteId: p.id, resume: "Réglages de la carte de fidélité modifiés", details: donnees });
    rafraichir();
    return { ok: true, message: "Réglages enregistrés. Le site les reprend aussitôt." };
  });
}

export async function palierAction(id: string | null, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const p = await programmeFidelite();
    const points = Number(champ(fd, "points")), libelle = champ(fd, "libelle"), icone = champ(fd, "icone"), description = champ(fd, "description");
    const champs: Record<string, string> = {};
    if (!Number.isInteger(points) || points < 1 || points > 100_000) champs.points = "Un nombre entier, ex. 250.";
    else if (p.paliers.some((x) => x.points === points && x.id !== id)) champs.points = "Un autre palier a déjà ce nombre de points.";
    if (libelle.length < 2 || libelle.length > 60) champs.libelle = "De 2 à 60 caractères.";
    if (description.length > 140) champs.description = "140 caractères au plus.";
    if (Object.keys(champs).length) throw new ErreurMetier("Ce palier est à corriger.", champs);
    const data = { points, libelle, description: description || null, icone: estIconePalier(icone) ? icone : "CADEAU", actif: true };
    if (id) await prisma.palierFidelite.update({ where: { id, programmeId: p.id }, data });
    else await prisma.palierFidelite.create({ data: { ...data, programmeId: p.id } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.palier", entite: "PalierFidelite", entiteId: id, resume: `Palier ${points} points : ${libelle}` });
    rafraichir();
    redessinerEnsuite(ESPACE_FIDELITE);
    return { ok: true, message: "Palier enregistré. Le site et les cartes déjà installées se mettent à jour." };
  });
}

export async function retirerPalierAction(id: string): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const p = await programmeFidelite();
    if (p.paliers.filter((x) => x.actif).length <= 1) throw new ErreurMetier("Garde au moins un palier.");
    const x = await prisma.palierFidelite.update({ where: { id, programmeId: p.id }, data: { actif: false } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.palier", entite: "PalierFidelite", entiteId: id, resume: `Palier retiré : ${x.libelle}` });
    rafraichir();
    redessinerEnsuite(ESPACE_FIDELITE);
    return { ok: true, message: "Palier retiré. Les cadeaux déjà gagnés restent acquis." };
  });
}

// --- Notifications ----------------------------------------------------------

const texteMessage = { titre: z.string().trim().min(1).max(60), message: z.string().trim().min(1).max(240) };
const schemaScenario = z.object({
  nom: z.string().trim().min(2).max(60),
  declencheur: z.string().refine(estDeclencheur),
  seuil: z.number().int().min(1).max(10_000).nullable(),
  etapes: z.array(z.object({ delaiMinutes: z.number().int().min(0).max(365 * 1440), ...texteMessage })).min(1).max(8),
});

export async function enregistrerScenarioAction(id: string | null, donnees: unknown): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const lu = schemaScenario.safeParse(donnees);
    if (!lu.success) throw new ErreurMetier("Complète le nom, le titre et le texte de chaque message (240 caractères au plus).");
    const { etapes, ...s } = lu.data;
    const declencheur = s.declencheur as keyof typeof DECLENCHEURS;
    const data = { nom: s.nom, declencheur, seuil: DECLENCHEURS[declencheur].seuil ? (s.seuil ?? DECLENCHEURS[declencheur].seuil!.defaut) : null };
    const lignes = [...etapes].sort((a, b) => a.delaiMinutes - b.delaiMinutes).map((e, ordre) => ({ ...e, ordre }));
    await prisma.$transaction(async (tx) => {
      if (id) {
        await tx.scenarioFidelite.update({ where: { id, activiteId: ESPACE_FIDELITE }, data });
        await tx.etapeScenario.deleteMany({ where: { scenarioId: id } });
        await tx.etapeScenario.createMany({ data: lignes.map((e) => ({ ...e, scenarioId: id })) });
      } else await tx.scenarioFidelite.create({ data: { ...data, activiteId: ESPACE_FIDELITE, etapes: { create: lignes } } });
      await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.scenario", entite: "ScenarioFidelite", entiteId: id, resume: `Scénario « ${s.nom} » enregistré` }, tx);
    });
    rafraichir();
    return { ok: true, message: "Scénario enregistré. Il s'applique aux prochains événements." };
  });
}

export async function activerScenarioAction(id: string, actif: boolean): Promise<Resultat> {
  return executer(async () => {
    await direction();
    await prisma.scenarioFidelite.update({ where: { id, activiteId: ESPACE_FIDELITE }, data: { actif } });
    // En pause : ce qui attendait ne part plus.
    if (!actif) await prisma.envoiFidelite.updateMany({ where: { scenarioId: id, statut: "PREVU" }, data: { statut: "ANNULE" } });
    rafraichir();
    return { ok: true, message: actif ? "Scénario activé." : "Scénario en pause : ses messages en attente sont annulés." };
  });
}

export async function supprimerScenarioAction(id: string): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    await prisma.envoiFidelite.updateMany({ where: { scenarioId: id, statut: "PREVU" }, data: { statut: "ANNULE" } });
    const s = await prisma.scenarioFidelite.delete({ where: { id, activiteId: ESPACE_FIDELITE } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.scenario", entite: "ScenarioFidelite", entiteId: id, resume: `Scénario « ${s.nom} » supprimé` });
    rafraichir();
    return { ok: true, message: "Scénario supprimé." };
  });
}

export async function compterSegmentAction(segment: string): Promise<number> {
  await direction();
  return estSegment(segment) ? (await cartesDuSegment(ESPACE_FIDELITE, segment)).length : 0;
}

export async function lancerCampagneAction(donnees: { segment: string; titre: string; message: string }): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const lu = z.object(texteMessage).safeParse(donnees);
    if (!lu.success) throw new ErreurMetier("Écris un titre (60 caractères) et un message (240 caractères).");
    if (!estSegment(donnees.segment)) throw new ErreurMetier("Choisis à qui l'envoyer.");
    const cibles = await cartesDuSegment(ESPACE_FIDELITE, donnees.segment);
    if (!cibles.length) throw new ErreurMetier("Personne à prévenir dans ce groupe pour le moment.");
    await prisma.$transaction(async (tx) => {
      const c = await tx.campagneFidelite.create({ data: { activiteId: ESPACE_FIDELITE, ...lu.data, segment: donnees.segment, total: cibles.length, auteurNom: u.nom } });
      await tx.envoiFidelite.createMany({ data: cibles.map((x) => ({ carteId: x.id, campagneId: c.id, ...lu.data, prevuLe: new Date(), cleUnique: `campagne:${c.id}:${x.id}` })) });
      await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.campagne", entite: "CampagneFidelite", entiteId: c.id, resume: `Notification « ${lu.data.titre} » envoyée à ${cibles.length} client(s)` }, tx);
    });
    after(() => traiterFile().then(() => undefined));
    rafraichir();
    return { ok: true, message: `Notification lancée vers ${cibles.length} client${cibles.length > 1 ? "s" : ""}.` };
  });
}

export async function envoyerMessageAction(carteId: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await direction();
    const lu = z.object(texteMessage).safeParse({ titre: champ(fd, "titre"), message: champ(fd, "message") });
    if (!lu.success) throw new ErreurMetier("Écris un titre (60 caractères) et un message (240 caractères).");
    const c = await prisma.carteFidelite.findFirstOrThrow({ where: { id: carteId, activiteId: ESPACE_FIDELITE } });
    if (!c.accordMessages) throw new ErreurMetier("Ce client n'a pas accepté de recevoir des messages.");
    await prisma.envoiFidelite.create({ data: { carteId, ...lu.data, prevuLe: new Date(), cleUnique: `direct:${randomBytes(12).toString("hex")}` } });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur: u, action: "fidelite.message", entite: "CarteFidelite", entiteId: carteId, resume: `Message envoyé (${c.numero})` });
    await traiterFile({ carteId });
    rafraichir();
    return { ok: true, message: "Message envoyé." };
  });
}

/** Passe la file tout de suite : ce que fait la tâche planifiée en ligne. */
export async function traiterFileAction(): Promise<Resultat> {
  return executer(async () => {
    await direction();
    await detecterInactifs();
    const b = await traiterFile();
    rafraichir();
    return { ok: true, message: b.envoyes ? `${b.envoyes} message${b.envoyes > 1 ? "s" : ""} envoyé${b.envoyes > 1 ? "s" : ""}.` : "Aucun message à envoyer pour le moment." };
  });
}

export async function gererEnvoiAction(id: string, geste: "annuler" | "envoyer"): Promise<Resultat> {
  return executer(async () => {
    await direction();
    if (geste === "annuler") await prisma.envoiFidelite.updateMany({ where: { id, statut: "PREVU" }, data: { statut: "ANNULE" } });
    else {
      const e = await prisma.envoiFidelite.update({ where: { id }, data: { prevuLe: new Date() } });
      await traiterFile({ carteId: e.carteId });
    }
    rafraichir();
    return { ok: true, message: geste === "annuler" ? "Message annulé." : "Message envoyé." };
  });
}
