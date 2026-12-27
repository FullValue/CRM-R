"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { verifierEspaceAdmin, verifierSaisieVente } from "@/lib/auth/acces";
import { annulerVente, corrigerVente, enregistrerVente, majLivraison, modifierReglement, reglerVente, supprimerVente, type IssueVente } from "@/lib/services/ventes";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";
import { saisieVersCents } from "@/lib/argent";
import { aujourdhui } from "@/lib/dates";
import { retirerTesteur } from "@/lib/services/lots";
import { envoyerEnsuite } from "@/lib/fidelite/apres";
import { MARQUES_MAISON } from "@/lib/domaine";

/** Une saisie dans la Parfumerie Mobile peut créer des ventes chez les marques maison. */
function actualiserMarques() {
  for (const m of MARQUES_MAISON) revalidatePath(`/${m}`, "layout");
}

/** Une vente modifiée peut toucher une carte de fidélité, même celle d'une marque si elle a été saisie dans la Parfumerie Mobile. */
function actualiserFidelite(ou?: { venteId: string }) {
  actualiserMarques();
  revalidatePath("/vendeur", "layout");
  revalidatePath("/fidelite", "layout");
  if (ou) envoyerEnsuite(ou);
}

const schemaVente = z.object({
  cleIdempotence: z.string().min(8).max(80),
  client: z.string().trim().max(120),
  clientId: z.string().max(40).nullable().optional(),
  commentaire: z.string().trim().max(500).optional(),
  dateVente: z.string(),
  canal: z.string().default("TERRAIN"),
  vendeurId: z.string().optional(),
  zoneId: z.string().nullable(),
  zoneProvenance: z.enum(["PROPOSEE", "SAISIE", "NON_RENSEIGNEE"]),
  lignes: z
    .array(
      z.object({
        formatId: z.string(),
        quantite: z.number(),
        prixUnitaireCents: z.number().nullable(),
        type: z.enum(["COMPLET", "BLISTER", "DECANTE"]).optional(),
        testeurId: z.string().nullable().optional(),
        decanteMl: z.number().nullable().optional(),
      }),
    )
    .max(20),
  coutCommandeCents: z.number().nullable().optional(),
  regleeLe: z.string().nullable().optional(),
  moyenPaiement: z.string().nullable().optional(),
  reglements: z.array(z.object({ moyen: z.string(), montantCents: z.number() })).max(5).nullable().optional(),
  ville: z.string().trim().max(120).nullable().optional(),
  lieuDepart: z.string().trim().max(160).nullable().optional(),
  lieuArrivee: z.string().trim().max(160).nullable().optional(),
  sourceStock: z.enum(["CAMION", "DEPOT"]).nullable().optional(),
  livraison: z.object({ etat: z.string(), date: z.string().nullable().optional(), creneau: z.string().nullable().optional(), ville: z.string().nullable().optional() }).nullable().optional(),
});

/**
 * Déclaration d'une vente (VEN-01). Accessible au vendeur et à
 * l'administrateur habilité à la Parfumerie Mobile. Idempotente (VEN-02).
 */
export async function declarerVente(donnees: unknown): Promise<Resultat<IssueVente>> {
  return executer(async () => {
    const u = await verifierSaisieVente();
    const parse = schemaVente.safeParse(donnees);
    if (!parse.success) throw new ErreurMetier("Saisie incomplète ou mal formée. Vérifiez les champs.");
    const s = parse.data;
    // Le vendeur ne choisit ni le vendeur, ni le coût, ni la livraison confirmée.
    const estAdmin = u.role === "ADMIN";
    const issue = await enregistrerVente(
      {
        ...s,
        vendeurId: estAdmin ? s.vendeurId : undefined,
        coutCommandeCents: estAdmin ? (s.coutCommandeCents ?? null) : null,
        canal: estAdmin ? s.canal : s.canal === "WHATSAPP" ? "WHATSAPP" : "TERRAIN",
        livraison: s.livraison ? { ...s.livraison, etat: estAdmin ? s.livraison.etat : "PREFERENCE" } : null,
      },
      u,
    );
    revalidatePath("/pm", "layout");
    revalidatePath("/vendeur", "layout");
    actualiserMarques();
    revalidatePath("/tableau-de-bord");
    if (issue.fidelite) {
      revalidatePath("/fidelite", "layout");
      // La plus grosse vente du panier porte le message au client.
      envoyerEnsuite({ venteId: issue.ventes.reduce((a, v) => (v.montantCents > a.montantCents ? v : a)).venteId });
    }
    return {
      ok: true,
      message: issue.statut === "deja" ? `Vente ${issue.numero} déjà enregistrée : aucun doublon créé.` : `Vente ${issue.numero} enregistrée.`,
      donnees: issue,
    };
  });
}

function lignesCorrection(fd: FormData) {
  const ids = fd.getAll("ligneId").map(String);
  return ids.map((id) => {
    // Case vidée : erreur de saisie, jamais un retrait silencieux de l'article.
    const q = champ(fd, `quantite-${id}`) === "" ? NaN : Number(champ(fd, `quantite-${id}`));
    const pu = saisieVersCents(champ(fd, `prix-${id}`));
    const coutTxt = champ(fd, `cout-${id}`);
    const cout = coutTxt === "" ? null : saisieVersCents(coutTxt);
    if (pu === null) throw new ErreurMetier("Prix unitaire invalide.", { [`prix-${id}`]: "Invalide." });
    if (coutTxt !== "" && cout === null) throw new ErreurMetier("Coût unitaire invalide.", { [`cout-${id}`]: "Invalide." });
    return { id, quantite: q, prixUnitaireCents: pu, coutUnitaireCents: cout };
  });
}

export async function corrigerVenteAction(venteId: string, fd: FormData, espace: string = "pm"): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const coutCmdTxt = champ(fd, "coutCommande");
    const coutCommande = coutCmdTxt === "" ? null : saisieVersCents(coutCmdTxt);
    if (coutCmdTxt !== "" && coutCommande === null) throw new ErreurMetier("Prix de touche de commande invalide.", { coutCommande: "Invalide." });
    const zone = champ(fd, "zoneId");
    await corrigerVente(
      venteId,
      {
        motif: champ(fd, "motif"),
        client: champ(fd, "client"),
        commentaire: champ(fd, "commentaire") || null,
        dateVente: champ(fd, "dateVente"),
        zoneId: zone && zone !== "aucune" ? zone : null,
        coutCommandeCents: coutCommande,
        canal: champ(fd, "canal") || null,
        repercuterStock: fd.get("repercuterStock") === "on",
        lignes: lignesCorrection(fd),
      },
      u,
      u.espace,
    );
    revalidatePath(`/${u.espace}`, "layout");
    revalidatePath("/tableau-de-bord");
    actualiserFidelite({ venteId });
    return { ok: true, message: "Vente corrigée. Journal, indicateurs et stock sont à jour." };
  });
}

export async function annulerVenteAction(venteId: string, fd: FormData, espace: string = "pm"): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    await annulerVente(venteId, { motif: champ(fd, "motif"), retourStock: fd.get("retourStock") === "on" }, u, u.espace);
    revalidatePath(`/${u.espace}`, "layout");
    revalidatePath("/tableau-de-bord");
    actualiserFidelite({ venteId });
    return { ok: true, message: "Vente annulée." };
  });
}

/** Supprime une vente. `depuisFiche` : sa page n'existe plus, on revient au journal. */
export async function supprimerVenteAction(venteId: string, fd: FormData, espace: string = "pm", depuisFiche = false): Promise<Resultat> {
  const r: Resultat = await executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const { numero, cartes } = await supprimerVente(venteId, { retourStock: fd.get("retourStock") === "on" }, u, u.espace);
    revalidatePath(`/${u.espace}`, "layout");
    revalidatePath("/tableau-de-bord");
    actualiserFidelite();
    for (const carteId of cartes) envoyerEnsuite({ carteId });
    return { ok: true, message: `Vente ${numero} supprimée.` };
  });
  if (r.ok && depuisFiche) redirect(`/${espace}/ventes`);
  return r;
}

export async function reglerVenteAction(venteId: string, fd: FormData, espace: string = "pm"): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const moyen = champ(fd, "moyen");
    await reglerVente(venteId, champ(fd, "date"), u, u.espace, moyen && moyen !== "aucun" ? moyen : null);
    revalidatePath(`/${u.espace}`, "layout");
    return { ok: true, message: "Règlement enregistré : l'encaissement entre dans le fonds de roulement à sa date." };
  });
}

/** Corrige ou retire le règlement d'une vente déjà réglée. */
export async function modifierReglementAction(venteId: string, fd: FormData, espace: string = "pm"): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    const retirer = fd.get("nonReglee") === "on";
    const moyen = champ(fd, "moyen");
    await modifierReglement(venteId, { date: retirer ? null : champ(fd, "date"), moyen: moyen && moyen !== "aucun" ? moyen : null }, u, u.espace);
    revalidatePath(`/${u.espace}`, "layout");
    revalidatePath("/tableau-de-bord");
    return { ok: true, message: retirer ? "Vente remise en « non réglée » : l'encaissement est retiré." : "Règlement corrigé." };
  });
}

export async function livraisonAction(venteId: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    await majLivraison(
      venteId,
      { etat: champ(fd, "etat"), date: champ(fd, "date") || null, creneau: champ(fd, "creneau") || null, ville: champ(fd, "ville") || null, effective: champ(fd, "effective") || null },
      u,
    );
    revalidatePath("/pm", "layout");
    return { ok: true, message: "Livraison mise à jour." };
  });
}

/**
 * Vente saisie pour Maison Maya ou Amari (salon, boutique, revendeur,
 * Shopify hors import…). Mêmes règles que la Parfumerie Mobile, sans zone ni
 * livraison. Idempotente.
 */
export async function declarerVenteMarque(espace: string, donnees: unknown): Promise<Resultat<IssueVente>> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    if (u.espace === "pm") throw new ErreurMetier("Les ventes de la Parfumerie Mobile se saisissent depuis l'écran Nouvelle vente.");
    const parse = schemaVente.safeParse(donnees);
    if (!parse.success) throw new ErreurMetier("Saisie incomplète ou mal formée. Vérifiez les champs.");
    const s = parse.data;
    const issue = await enregistrerVente({ ...s, zoneId: null, zoneProvenance: "NON_RENSEIGNEE", livraison: null, lieuDepart: null, lieuArrivee: null }, u, { espace: u.espace });
    revalidatePath(`/${u.espace}`, "layout");
    revalidatePath("/tableau-de-bord");
    return { ok: true, message: issue.statut === "deja" ? `Vente ${issue.numero} déjà enregistrée : aucun doublon créé.` : `Vente ${issue.numero} enregistrée.`, donnees: issue };
  });
}

/**
 * Testeur fini, déclaré depuis l'écran de vente (vendeur ou administrateur de
 * la Parfumerie Mobile). Avec `remettre`, un testeur neuf du même parfum est
 * posé au même emplacement : il sort du camion s'il y en a à bord.
 */
export async function testeurFiniAction(testeurId: string, remettre: boolean): Promise<Resultat<{ neufId: string | null }>> {
  return executer(async () => {
    const u = await verifierSaisieVente();
    const { neuf } = await retirerTesteur("pm", testeurId, aujourdhui(), u, { remettre, origine: u.role === "VENDEUR" ? "VENDEUR" : "CRM" });
    revalidatePath("/pm", "layout");
    revalidatePath("/vendeur", "layout");
    return {
      ok: true,
      message: neuf ? "Testeur remplacé : le neuf est prêt pour les décantes." : "Testeur déclaré fini.",
      donnees: { neufId: neuf?.id ?? null },
    };
  });
}
