/** Suppression définitive d'une vente, dans chaque espace. */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, enregistrerVente, supprimerVente, type SaisieVente } from "@/lib/services/ventes";
import { creerLot } from "@/lib/services/lots";
import { importerCommande } from "@/lib/shopify/commandes";
import { aujourdhui } from "@/lib/dates";
import { LISTE_ESPACES, type EspaceId } from "@/lib/domaine";
import type { UtilisateurCourant } from "@/lib/auth/acces";

const auj = aujourdhui();
let admin: UtilisateurCourant;
const ids = {} as Record<EspaceId, string>;
const vente = (lignes: SaisieVente["lignes"], p: Partial<SaisieVente> = {}): SaisieVente => ({
  cleIdempotence: `sup-${Math.random().toString(36).slice(2)}-${Date.now()}`, client: "Client à supprimer", dateVente: auj, canal: "TERRAIN",
  zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj, lignes, ...p,
});
const ligne = (e: EspaceId, quantite = 2) => ({ formatId: ids[e], quantite, prixUnitaireCents: null });
const etat = (e: EspaceId) => prisma.format.findUniqueOrThrow({ where: { id: ids[e] }, select: { quantite: true, quantiteCamion: true } });
const flux = (numero: string) => prisma.mouvementTresorerie.count({ where: { libelle: { endsWith: ` ${numero}` } } });

beforeAll(async () => {
  for (const id of LISTE_ESPACES) await prisma.activite.upsert({ where: { id }, create: { id, nom: id }, update: {} });
  const a = await prisma.utilisateur.create({ data: { email: "suppression@test", nom: "Admin Sup", role: "ADMIN", motDePasseHash: "x", habilitations: { create: LISTE_ESPACES.map((activiteId) => ({ activiteId })) } } });
  admin = { id: a.id, nom: a.nom, email: a.email, role: "ADMIN", gestionnaire: true, prixModifiable: true, espaces: [...LISTE_ESPACES] };
  for (const e of LISTE_ESPACES) {
    const r = await prisma.reference.create({ data: { activiteId: e, code: "SUP-1", libelle: `Parfum ${e}` } });
    ids[e] = (await prisma.format.create({ data: { activiteId: e, referenceId: r.id, sku: "SUP-1-50", libelle: "50 ml", prixVenteCents: 5000, quantite: 10, quantiteCamion: e === "pm" ? 6 : 0 } })).id;
  }
});

describe("supprimer une vente", () => {
  it.each(LISTE_ESPACES)("%s : la vente, son encaissement et sa sortie de stock disparaissent", async (e) => {
    const avant = await etat(e);
    const v = await enregistrerVente(vente([ligne(e)]), admin, { espace: e });
    expect(await flux(v.numero)).toBe(1);
    await supprimerVente(v.venteId, { retourStock: true }, admin, e);
    expect(await prisma.vente.findUnique({ where: { id: v.venteId } })).toBeNull();
    expect(await prisma.ligneVente.count({ where: { venteId: v.venteId } })).toBe(0);
    expect(await flux(v.numero)).toBe(0);
    expect(await etat(e)).toEqual(avant);
    expect(await prisma.mouvementStock.count({ where: { venteId: v.venteId } })).toBe(0);
    expect(await prisma.journalAudit.count({ where: { activiteId: e, action: "vente.suppression", resume: { contains: v.numero } } })).toBe(1);
    await expect(supprimerVente(v.venteId, { retourStock: true }, admin, e)).rejects.toThrow("introuvable");
  });

  it("vente Maya faite dans la Parfumerie Mobile : le stock et la série de Maya sont rendus", async () => {
    await creerLot("maya", { type: "PRODUCTION", dateLot: auj, fournisseur: null, fraisCents: 0, note: null, lignes: [{ formatId: ids.maya, quantite: 5, coutJusCents: 700, coutFlaconnageCents: 0, coutAutresCents: 0 }] }, admin);
    const avant = await etat("maya");
    const v = await enregistrerVente(vente([ligne("maya"), ligne("pm")]), admin);
    const partMaya = v.ventes.find((x) => x.espace === "maya")!;
    await expect(supprimerVente(partMaya.venteId, { retourStock: true }, admin)).rejects.toThrow("introuvable");
    await supprimerVente(partMaya.venteId, { retourStock: true }, admin, "maya");
    expect(await etat("maya")).toEqual(avant);
    expect(await prisma.ligneLot.findFirstOrThrow({ where: { formatId: ids.maya } })).toMatchObject({ quantite: 5, restant: 5 });
  });

  it("sans remise en stock, les articles restent sortis", async () => {
    const avant = await etat("amari");
    const v = await enregistrerVente(vente([ligne("amari")]), admin, { espace: "amari" });
    await supprimerVente(v.venteId, { retourStock: false }, admin, "amari");
    expect((await etat("amari")).quantite).toBe(avant.quantite - 2);
  });

  it("vente déjà annulée : stock rendu une seule fois, remboursement retiré aussi", async () => {
    const avant = await etat("sansmarque");
    const v = await enregistrerVente(vente([ligne("sansmarque")]), admin, { espace: "sansmarque" });
    await annulerVente(v.venteId, { motif: "Erreur", retourStock: true }, admin, "sansmarque");
    expect(await flux(v.numero)).toBe(2);
    await supprimerVente(v.venteId, { retourStock: true }, admin, "sansmarque");
    expect(await flux(v.numero)).toBe(0);
    expect(await etat("sansmarque")).toEqual(avant);
  });

  it("une commande du site supprimée n'est pas recréée par une notification répétée", async () => {
    const commande = { id: 987654, name: "#987654", processed_at: new Date().toISOString(), line_items: [{ sku: "SUP-1-50", quantity: 1, price: "50.00" }] };
    expect(await importerCommande("maya", commande)).toContain("créée");
    const v = await prisma.vente.findUniqueOrThrow({ where: { cleIdempotence: "shopify:987654" } });
    await supprimerVente(v.id, { retourStock: false }, admin, "maya");
    expect(await importerCommande("maya", commande)).toContain("ignorée");
    expect(await prisma.vente.count({ where: { cleIdempotence: "shopify:987654" } })).toBe(0);
  });
});
