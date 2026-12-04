"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { verifierEspaceAdmin } from "@/lib/auth/acces";
import { deplacerVersCamion, planifierAjustementShopify, saisirStockLieu } from "@/lib/services/stock";
import { ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";

const schemaChargement = z.object({
  lignes: z.array(z.object({ formatId: z.string().min(1), quantite: z.number().int() })).min(1).max(500),
  motif: z.string().trim().max(200).optional(),
});

function rafraichir() {
  revalidatePath("/pm", "layout");
  revalidatePath("/pm/stock");
  revalidatePath("/pm/catalogue", "layout");
  revalidatePath("/tournee");
  revalidatePath("/vendeur", "layout");
  revalidatePath("/tableau-de-bord");
}

/**
 * Chargement du camion depuis le dépôt (quantité > 0) ou retour au dépôt
 * (quantité < 0), plusieurs articles à la fois. Tout passe ou rien ne passe.
 */
export async function chargerCamion(donnees: unknown): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const p = schemaChargement.safeParse(donnees);
    if (!p.success) throw new ErreurMetier("Chargement mal formé.");
    const lignes = p.data.lignes.filter((l) => l.quantite !== 0);
    if (lignes.length === 0) throw new ErreurMetier("Indiquez au moins une quantité à charger ou à rendre.");
    const charges = lignes.filter((l) => l.quantite > 0).reduce((a, l) => a + l.quantite, 0);
    const rendus = lignes.filter((l) => l.quantite < 0).reduce((a, l) => a - l.quantite, 0);
    await prisma.$transaction(async (tx) => {
      const formats = await tx.format.count({ where: { id: { in: lignes.map((l) => l.formatId) }, activiteId: "pm" } });
      if (formats !== new Set(lignes.map((l) => l.formatId)).size) throw new ErreurMetier("Article introuvable dans la Parfumerie Mobile.");
      for (const l of lignes) {
        const m = await deplacerVersCamion(tx, { formatId: l.formatId, quantite: l.quantite, auteur: u, motif: p.data.motif });
        // Shopify suit le dépôt : ce qui part dans le camion n'est plus en vente sur le site.
        await planifierAjustementShopify(tx, { formatId: l.formatId, delta: -l.quantite, cle: `camion:${m.id}` });
      }
      await journaliser(
        {
          activiteId: "pm",
          auteur: u,
          action: "stock.camion",
          entite: "Format",
          resume: [charges && `${charges} unité(s) chargée(s) dans le camion`, rendus && `${rendus} rendue(s) au dépôt`].filter(Boolean).join(", "),
          details: { lignes },
          motif: p.data.motif || null,
        },
        tx,
      );
    }, { timeout: 30000 });
    rafraichir();
    return { ok: true, message: [charges && `${charges} unité(s) chargée(s)`, rendus && `${rendus} rendue(s) au dépôt`].filter(Boolean).join(" · ") + "." };
  });
}

/** Seuil d'alerte « bientôt en rupture dans le camion » d'un format. */
export async function majSeuilCamion(formatId: string, seuil: number): Promise<Resultat> {
  return executer(async () => {
    await verifierEspaceAdmin("pm");
    if (!Number.isInteger(seuil) || seuil < 0 || seuil > 999) throw new ErreurMetier("Seuil entier entre 0 et 999.");
    const maj = await prisma.format.updateMany({ where: { id: formatId, activiteId: "pm" }, data: { seuilCamion: seuil } });
    if (maj.count === 0) throw new ErreurMetier("Article introuvable.");
    rafraichir();
    return { ok: true, message: `Alerte à ${seuil} unité(s) ou moins.` };
  });
}

/** Applique le même seuil d'alerte à tous les formats actifs. */
export async function seuilCamionPourTous(seuil: number): Promise<Resultat> {
  return executer(async () => {
    await verifierEspaceAdmin("pm");
    if (!Number.isInteger(seuil) || seuil < 0 || seuil > 999) throw new ErreurMetier("Seuil entier entre 0 et 999.");
    const maj = await prisma.format.updateMany({ where: { activiteId: "pm", etat: "ACTIF" }, data: { seuilCamion: seuil } });
    rafraichir();
    return { ok: true, message: `Seuil de ${seuil} appliqué à ${maj.count} article(s).` };
  });
}

/** Saisie directe du stock du camion ou du dépôt depuis sa ligne (voir saisirStockLieu). */
export async function fixerStockLieu(formatId: string, emplacement: "CAMION" | "DEPOT", valeur: number): Promise<Resultat<{ delta: number }>> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    const delta = await saisirStockLieu({ formatId, emplacement, valeur, auteur: u });
    rafraichir();
    const lieu = emplacement === "CAMION" ? "camion" : "dépôt";
    return { ok: true, message: delta === 0 ? "Stock inchangé." : `Stock ${lieu} : ${delta > 0 ? "+" : ""}${delta}.`, donnees: { delta } };
  });
}
