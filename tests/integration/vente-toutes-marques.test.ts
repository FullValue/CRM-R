/**
 * La Parfumerie Mobile vend tous les parfums : les siens et ceux des marques
 * maison, qui sortent du stock de leur marque (et y reviennent).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, corrigerVente, enregistrerVente, type SaisieVente } from "@/lib/services/ventes";
import { donneesFormulaireVente } from "@/lib/requetes/pm";
import { creerLot } from "@/lib/services/lots";
import { aujourdhui } from "@/lib/dates";
import type { EspaceId } from "@/lib/domaine";
import type { UtilisateurCourant } from "@/lib/auth/acces";

const auj = aujourdhui();
const MARQUES = ["maya", "amari", "sansmarque"] as const;
let vendeur: UtilisateurCourant;
const ids: Record<string, string> = {};

const vente = (lignes: SaisieVente["lignes"], p: Partial<SaisieVente> = {}): SaisieVente => ({
  cleIdempotence: `tm-${Math.random().toString(36).slice(2)}-${Date.now()}`, client: "Client toutes marques", dateVente: auj, canal: "TERRAIN",
  zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj, lignes, ...p,
});
const ligne = (e: string, quantite = 1) => ({ formatId: ids[e], quantite, prixUnitaireCents: null });
const etat = (e: string) => prisma.format.findUniqueOrThrow({ where: { id: ids[e] }, select: { quantite: true, quantiteCamion: true } });

beforeAll(async () => {
  for (const [id, nom] of [["pm", "Parfumerie Mobile"], ["maya", "Maison Maya"], ["amari", "Amari"], ["sansmarque", "Sans marque"]])
    await prisma.activite.upsert({ where: { id }, create: { id, nom }, update: {} });
  const v = await prisma.utilisateur.create({ data: { email: "toutes-marques@test", nom: "Vendeur TM", role: "VENDEUR", motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }] } } });
  vendeur = { id: v.id, nom: v.nom, email: v.email, role: "VENDEUR", gestionnaire: false, prixModifiable: false, espaces: ["pm"] };
  for (const e of ["pm", ...MARQUES]) {
    const r = await prisma.reference.create({ data: { activiteId: e, code: "TM-1", libelle: `Parfum ${e}` } });
    const f = await prisma.format.create({ data: { activiteId: e, referenceId: r.id, sku: "TM-1-50", libelle: "50 ml", prixVenteCents: 5000, quantite: 10, quantiteCamion: e === "pm" ? 4 : 0 } });
    ids[e] = f.id;
    if (e !== "maya") await prisma.prixTouche.create({ data: { referenceId: r.id, coutCents: 1200, dateEffet: new Date(Date.now() - 1000) } });
  }
});

describe("Vente de toutes les marques dans la Parfumerie Mobile", () => {
  it("propose les références des quatre espaces", async () => {
    const { catalogue } = await donneesFormulaireVente();
    for (const e of ["pm", ...MARQUES]) expect(catalogue.find((r) => r.formats.some((f) => f.id === ids[e]))?.espace).toBe(e);
  });

  it("une vente terrain sort du camion pour la Parfumerie Mobile, du stock de la marque pour les autres ; l'annulation rend tout", async () => {
    const r = await enregistrerVente(vente([ligne("pm"), ...MARQUES.map((m) => ligne(m, 2))]), vendeur);
    expect(await etat("pm")).toEqual({ quantite: 9, quantiteCamion: 3 });
    for (const m of MARQUES) expect(await etat(m)).toEqual({ quantite: 8, quantiteCamion: 0 });
    const v = await prisma.vente.findUniqueOrThrow({ where: { id: r.venteId } });
    expect([v.activiteId, v.montantCents, v.sourceStock]).toEqual(["pm", 35000, "CAMION"]);
    expect(await prisma.mouvementTresorerie.count({ where: { venteId: r.venteId, activiteId: "pm" } })).toBe(1);

    await annulerVente(r.venteId, { motif: "Test retour", retourStock: true }, vendeur);
    expect(await etat("pm")).toEqual({ quantite: 10, quantiteCamion: 4 });
    for (const m of MARQUES) expect(await etat(m)).toEqual({ quantite: 10, quantiteCamion: 0 });
  });

  it("une correction de quantité touche le stock de la marque", async () => {
    const r = await enregistrerVente(vente([ligne("amari", 3)]), vendeur);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId } });
    expect([l.coutUnitaireCents, l.coutSource]).toEqual([1200, "REVIENT"]);
    await corrigerVente(r.venteId, {
      motif: "Erreur de quantité", client: "Client toutes marques", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: true,
      lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 5000, coutUnitaireCents: 1200 }],
    }, vendeur);
    expect(await etat("amari")).toEqual({ quantite: 9, quantiteCamion: 0 });
  });

  it("le coût vient de la série de production de la marque", async () => {
    await creerLot("maya", { type: "PRODUCTION", dateLot: auj, fournisseur: null, fraisCents: 0, note: null, lignes: [{ formatId: ids.maya, quantite: 5, coutJusCents: 700, coutFlaconnageCents: 200, coutAutresCents: 0 }] }, vendeur);
    const r = await enregistrerVente(vente([ligne("maya", 2)]), vendeur);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId }, include: { consommations: true } });
    expect([l.coutUnitaireCents, l.coutSource, l.consommations.length]).toEqual([900, "LOT", 1]);
  });

  it("refuse au-delà du stock de la marque", async () => {
    await expect(enregistrerVente(vente([ligne("sansmarque", 11)]), vendeur)).rejects.toThrow("Stock insuffisant");
    expect((await etat("sansmarque")).quantite).toBe(10);
  });

  it("une marque ne vend toujours que ses propres articles", async () => {
    await expect(enregistrerVente(vente([ligne("amari")]), vendeur, { espace: "maya" as EspaceId })).rejects.toThrow("introuvable");
  });
});
