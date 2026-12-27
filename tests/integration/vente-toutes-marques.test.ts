/**
 * La Parfumerie Mobile vend tous les parfums : les siens et ceux des marques
 * maison, qui sortent du stock de leur marque et comptent dans son chiffre
 * d'affaires.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, corrigerVente, enregistrerVente, supprimerVente, type SaisieVente } from "@/lib/services/ventes";
import { donneesFormulaireVente } from "@/lib/requetes/pm";
import { SAISIES_MOBILE } from "@/lib/ventes-mobile";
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

  it("chaque parfum compte dans le chiffre d'affaires de sa marque, jamais dans celui de la Parfumerie Mobile", async () => {
    const r = await enregistrerVente(vente([ligne("pm"), ...MARQUES.map((m) => ligne(m, 2))]), vendeur);
    expect(r.montantCents).toBe(35000);
    expect(r.ventes.map((v) => [v.espace, v.montantCents])).toEqual([["pm", 5000], ["maya", 10000], ["amari", 10000], ["sansmarque", 10000]]);
    for (const x of r.ventes) {
      const v = await prisma.vente.findUniqueOrThrow({ where: { id: x.venteId }, include: { lignes: { include: { format: true } } } });
      expect([v.activiteId, v.montantCents, v.sourceStock]).toEqual([x.espace, x.montantCents, x.espace === "pm" ? "CAMION" : "DEPOT"]);
      expect(v.lignes.every((l) => l.format.activiteId === x.espace)).toBe(true);
      expect(await prisma.mouvementTresorerie.findMany({ where: { venteId: v.id }, select: { activiteId: true, montantCents: true } })).toEqual([{ activiteId: x.espace, montantCents: x.montantCents }]);
    }
    expect(await etat("pm")).toEqual({ quantite: 9, quantiteCamion: 3 });
    for (const m of MARQUES) expect(await etat(m)).toEqual({ quantite: 8, quantiteCamion: 0 });

    for (const x of r.ventes) await annulerVente(x.venteId, { motif: "Test retour", retourStock: true }, vendeur, x.espace);
    expect(await etat("pm")).toEqual({ quantite: 10, quantiteCamion: 4 });
    for (const m of MARQUES) expect(await etat(m)).toEqual({ quantite: 10, quantiteCamion: 0 });
  });

  it("un panier d'une seule marque ne crée aucune vente dans la Parfumerie Mobile ; une relance ne double rien", async () => {
    const s = vente([ligne("amari")], { client: "Panier Amari" });
    const [a, b] = await Promise.all([enregistrerVente(s, vendeur), enregistrerVente(s, vendeur)]);
    const c = await enregistrerVente(s, vendeur);
    expect(new Set([a.venteId, b.venteId, c.venteId]).size).toBe(1);
    expect(c).toMatchObject({ statut: "deja", numero: a.numero, ventes: [{ espace: "amari" }] });
    expect(await prisma.vente.findMany({ where: { client: "Panier Amari" }, select: { activiteId: true } })).toEqual([{ activiteId: "amari" }]);
    expect(await prisma.vente.count({ where: { ...SAISIES_MOBILE, auteurId: vendeur.id, client: "Panier Amari" } })).toBe(1);
    await supprimerVente(a.venteId, { retourStock: true }, vendeur, "amari");
  });

  it("paiement en plusieurs moyens et coût de commande répartis sans perdre un centime", async () => {
    const r = await enregistrerVente(vente([ligne("pm"), ligne("amari", 2)], { moyenPaiement: "MIXTE", reglements: [{ moyen: "CARTE", montantCents: 7000 }, { moyen: "ESPECES", montantCents: 8000 }], coutCommandeCents: 1000 }), vendeur);
    const [pm, amari] = await Promise.all(r.ventes.map((v) => prisma.vente.findUniqueOrThrow({ where: { id: v.venteId } })));
    expect([pm.moyenPaiement, pm.reglements]).toEqual(["CARTE", null]);
    expect([amari.moyenPaiement, JSON.parse(amari.reglements!)]).toEqual(["MIXTE", [{ moyen: "CARTE", montantCents: 2000 }, { moyen: "ESPECES", montantCents: 8000 }]]);
    expect([pm.coutCommandeCents, amari.coutCommandeCents]).toEqual([333, 667]);
    for (const v of r.ventes) await supprimerVente(v.venteId, { retourStock: true }, vendeur, v.espace);
  });

  it("une correction de quantité touche le stock de la marque", async () => {
    const r = await enregistrerVente(vente([ligne("amari", 3)]), vendeur);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId } });
    expect([l.coutUnitaireCents, l.coutSource]).toEqual([1200, "REVIENT"]);
    await corrigerVente(r.venteId, {
      motif: "Erreur de quantité", client: "Client toutes marques", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: true,
      lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 5000, coutUnitaireCents: 1200 }],
    }, vendeur, "amari");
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
