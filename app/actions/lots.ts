"use server";

import { revalidatePath } from "next/cache";
import { AccesRefuse, verifierEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { saisieVersCents } from "@/lib/argent";
import { ESPACE_AMORTISSEMENTS, estMarqueMaison, typeLotParDefaut, type TypeLot } from "@/lib/domaine";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";
import {
  annulerAmortissement,
  annulerLot,
  creerAmortissement,
  creerLot,
  mettreEnPlaceTesteur,
  modifierAmortissement,
  modifierLot,
  modifierTesteur,
  remettreTesteur,
  retirerTesteur,
  supprimerTesteur,
  transfererVersPm,
} from "@/lib/services/lots";

function centsOptionnels(fd: FormData, nom: string, i: number, erreur = "cout"): number | null {
  const v = String(fd.getAll(nom)[i] ?? "").trim();
  if (v === "") return null;
  const c = saisieVersCents(v);
  if (c === null) throw new ErreurMetier("Montant invalide.", { [`ligne-${i}-${erreur}`]: "Montant invalide." });
  return c;
}

/** Frais annexe d'un poste : vide ou zéro signifie « pas de frais ». */
function fraisOptionnels(fd: FormData, nom: string, i: number): number | null {
  return centsOptionnels(fd, nom, i, "frais") || null;
}

function rafraichir(espace: string) {
  revalidatePath(`/${espace}`, "layout");
  revalidatePath("/tableau-de-bord");
}

/** Lignes et frais communs d'un lot, à la réception comme à la correction (`id` : ligne déjà enregistrée). */
function lireLot(fd: FormData, type: TypeLot) {
  const formats = fd.getAll("ligneFormat").map(String);
  const lignes = formats
    .map((formatId, i) => ({
      id: String(fd.getAll("ligneId")[i] ?? "") || null,
      formatId,
      quantite: Number(String(fd.getAll("ligneQuantite")[i] ?? "").trim() || NaN),
      coutAchatCents: type === "ACHAT" ? centsOptionnels(fd, "ligneAchat", i) : null,
      coutJusCents: type === "PRODUCTION" ? centsOptionnels(fd, "ligneJus", i) : null,
      coutFlaconnageCents: type === "PRODUCTION" ? centsOptionnels(fd, "ligneFlaconnage", i) : null,
      coutAutresCents: type === "PRODUCTION" ? centsOptionnels(fd, "ligneAutres", i) : null,
      fraisAchatCents: type === "ACHAT" ? fraisOptionnels(fd, "ligneFraisAchat", i) : null,
      fraisJusCents: type === "PRODUCTION" ? fraisOptionnels(fd, "ligneFraisJus", i) : null,
      fraisFlaconnageCents: type === "PRODUCTION" ? fraisOptionnels(fd, "ligneFraisFlaconnage", i) : null,
      fraisAutresCents: type === "PRODUCTION" ? fraisOptionnels(fd, "ligneFraisAutres", i) : null,
    }))
    // Seule une ligne laissée entièrement vide est ignorée : une ligne remplie sans parfum est signalée.
    .filter((l, i) => l.formatId || String(fd.getAll("ligneQuantite")[i] ?? "").trim() !== "");
  const fraisTxt = champ(fd, "frais");
  const frais = fraisTxt === "" ? 0 : saisieVersCents(fraisTxt);
  if (frais === null) throw new ErreurMetier("Frais invalides.", { frais: "Montant invalide." });
  return { dateLot: champ(fd, "dateLot"), fournisseur: champ(fd, "fournisseur") || null, fraisCents: frais, note: champ(fd, "note") || null, lignes };
}

export async function creerLotAction(espace: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const type = typeLotParDefaut(u.espace);
    const lot = await creerLot(u.espace, { type, ...lireLot(fd, type) }, u);
    rafraichir(u.espace);
    return { ok: true, message: `Lot ${lot.numero} réceptionné : ${lot.lignes.reduce((a, l) => a + l.quantite, 0)} unité(s) entrées en stock.` };
  });
}

export async function modifierLotAction(espace: string, lotId: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const numero = await modifierLot(u.espace, lotId, lireLot(fd, typeLotParDefaut(u.espace)), u);
    rafraichir(u.espace);
    return { ok: true, message: `Lot ${numero} mis à jour. Les ventes déjà faites gardent leur coût.` };
  });
}

export async function annulerLotAction(espace: string, lotId: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await annulerLot(u.espace, lotId, champ(fd, "motif"), u, u.espaces);
    // Un transfert annulé change aussi le stock de la marque d'origine.
    for (const e of u.espaces) rafraichir(e);
    return { ok: true, message: "Lot annulé : ses unités sont sorties du stock." };
  });
}

export async function transfererAction(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const formatSourceId = champ(fd, "formatSourceId");
    const source = formatSourceId.split(":");
    if (source.length !== 2) throw new ErreurMetier("Choisissez le parfum à transférer.", { formatSourceId: "Obligatoire." });
    // L'habilitation se vérifie sur la marque réelle du format, lue en base
    // (pas sur ce que le formulaire annonce). Un seul code PIN est ouvert à la
    // fois, celui de la Parfumerie Mobile : on ne redemande pas celui de la marque.
    const format = await prisma.format.findUnique({ where: { id: source[1] }, select: { activiteId: true } });
    if (!format || !estMarqueMaison(format.activiteId)) throw new ErreurMetier("Choisissez un format de Maison Maya ou d'Amari.", { formatSourceId: "Format inconnu." });
    if (!u.espaces.includes(format.activiteId)) throw new AccesRefuse();
    const r = await transfererVersPm({ formatSourceId: source[1], quantite: Number(champ(fd, "quantite")), dateLot: champ(fd, "dateLot"), note: champ(fd, "note") || null }, u);
    rafraichir("pm");
    rafraichir(format.activiteId);
    return { ok: true, message: `Transfert ${r.lot.numero} enregistré${r.coutInconnu ? " : coût de revient inconnu (aucun lot de production), à compléter" : ""}.` };
  });
}

export async function testeurAction(espace: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await mettreEnPlaceTesteur(u.espace, { formatId: champ(fd, "formatId"), date: champ(fd, "date"), emplacement: champ(fd, "emplacement") || null, note: champ(fd, "note") || null }, u);
    rafraichir(u.espace);
    return { ok: true, message: "Testeur mis en place : une unité est sortie du stock." };
  });
}

export async function retirerTesteurAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const { neuf } = await retirerTesteur(u.espace, id, champ(fd, "date"), u, { remettre: fd.get("remettre") === "on" });
    rafraichir(u.espace);
    return { ok: true, message: neuf ? "Testeur fini et remplacé : une unité neuve est sortie du stock." : "Testeur fini. Son coût reste à couvrir s'il n'est pas encore amorti." };
  });
}

export async function modifierTesteurAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await modifierTesteur(u.espace, id, { date: champ(fd, "date"), emplacement: champ(fd, "emplacement") || null, note: champ(fd, "note") || null, coutCents: saisieVersCents(champ(fd, "cout")) }, u);
    rafraichir(u.espace);
    return { ok: true, message: "Testeur mis à jour." };
  });
}

export async function remettreTesteurAction(espace: string, id: string): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await remettreTesteur(u.espace, id, u);
    rafraichir(u.espace);
    return { ok: true, message: "Testeur remis en place." };
  });
}

export async function supprimerTesteurAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await supprimerTesteur(u.espace, id, fd.get("retourStock") === "on", u);
    rafraichir(u.espace);
    return { ok: true, message: "Testeur supprimé." };
  });
}

function lireAmortissement(fd: FormData) {
  const poste = champ(fd, "posteId");
  return { libelle: champ(fd, "libelle"), montantCents: saisieVersCents(champ(fd, "montant")), dateDebut: champ(fd, "dateDebut"), posteId: poste && poste !== "aucun" ? poste : null, note: champ(fd, "note") || null };
}

export async function modifierAmortissementAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await modifierAmortissement(u.espace, id, lireAmortissement(fd), u);
    rafraichir(u.espace);
    revalidatePath("/pm", "layout");
    return { ok: true, message: "Amortissement mis à jour." };
  });
}

export async function amortissementAction(espace: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    if (u.espace !== ESPACE_AMORTISSEMENTS) throw new ErreurMetier("Les investissements s'amortissent sur Amari : ouvrez-les depuis son espace.");
    await creerAmortissement(u.espace, lireAmortissement(fd), u);
    rafraichir(u.espace);
    revalidatePath("/pm", "layout");
    return { ok: true, message: "Amortissement ouvert : la marge des ventes Amari le remboursera." };
  });
}

export async function annulerAmortissementAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await annulerAmortissement(u.espace, id, champ(fd, "motif"), u);
    rafraichir(u.espace);
    revalidatePath("/pm", "layout");
    return { ok: true, message: "Amortissement annulé." };
  });
}
