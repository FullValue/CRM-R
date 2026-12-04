/**
 * Lots FIFO, testeurs, transferts et commandes Shopify sur base réelle.
 * Données isolées : codes et SKU propres à ce fichier.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, corrigerVente, enregistrerVente, type SaisieVente } from "@/lib/services/ventes";
import { saisirStockLieu } from "@/lib/services/stock";
import { ficheClient, rechercherClients } from "@/lib/requetes/clients";
import { annulerLot, creerLot, mettreEnPlaceTesteur, retirerTesteur, transfererVersPm } from "@/lib/services/lots";
import { importerCommande } from "@/lib/shopify/commandes";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { ajouterJours, aujourdhui } from "@/lib/dates";
import type { UtilisateurCourant } from "@/lib/auth/acces";

let admin: UtilisateurCourant;
let formatPm: string;
let formatMaya: string;
const auj = aujourdhui();

// Les lots entrent au dépôt : les ventes de test puisent donc au dépôt
// (une vente terrain sort sinon du camion par défaut, vide ici).
function vente(p: Partial<SaisieVente> & { lignes: SaisieVente["lignes"] }): SaisieVente {
  return { cleIdempotence: `lot-${Math.random().toString(36).slice(2)}-${Date.now()}`, client: "Client lot", dateVente: auj, canal: "TERRAIN", sourceStock: "DEPOT", zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj, ...p };
}
const restants = async (formatId: string) =>
  (await prisma.ligneLot.findMany({ where: { formatId }, include: { lot: true }, orderBy: { lot: { dateLot: "asc" } } })).map((l) => l.restant);

beforeAll(async () => {
  for (const [id, nom] of [["pm", "Parfumerie Mobile"], ["maya", "Maison Maya"], ["amari", "Atelier Amari"]]) {
    await prisma.activite.upsert({ where: { id }, create: { id, nom }, update: {} });
  }
  const a = await prisma.utilisateur.upsert({
    where: { email: "lots@test" },
    create: { email: "lots@test", nom: "Admin lots", role: "ADMIN", gestionnaire: true, motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }, { activiteId: "maya" }] } },
    update: {},
  });
  admin = { id: a.id, nom: a.nom, email: a.email, role: "ADMIN", gestionnaire: true, prixModifiable: true, espaces: ["pm", "maya"] };
  const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P1", libelle: "Oud test" } });
  formatPm = (await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P1-100", libelle: "100 ml", prixVenteCents: 18900, quantite: 0 } })).id;
  const refM = await prisma.reference.create({ data: { activiteId: "maya", code: "LOT-M1", libelle: "Jasmin test" } });
  formatMaya = (await prisma.format.create({ data: { activiteId: "maya", referenceId: refM.id, sku: "LOT-M1-50", libelle: "50 ml", prixVenteCents: 5200, quantite: 0 } })).id;
});

describe("Lots de produits finis (FIFO)", () => {
  it("la vente puise dans le lot le plus ancien puis dans le suivant, au coût de chacun", async () => {
    await creerLot("pm", { type: "ACHAT", dateLot: ajouterJours(auj, -20), fournisseur: "F1", fraisCents: 0, note: null, lignes: [{ formatId: formatPm, quantite: 2, coutAchatCents: 7000 }] }, admin);
    await creerLot("pm", { type: "ACHAT", dateLot: ajouterJours(auj, -5), fournisseur: "F1", fraisCents: 1000, note: null, lignes: [{ formatId: formatPm, quantite: 10, coutAchatCents: 7400 }] }, admin);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: formatPm } })).quantite).toBe(12);
    expect(await restants(formatPm)).toEqual([2, 10]);

    const r = await enregistrerVente(vente({ lignes: [{ formatId: formatPm, quantite: 3, prixUnitaireCents: null }] }), admin);
    const ligne = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId }, include: { consommations: true } });
    // 2 × 70 € + 1 × (74 € + 1 € de frais) = 215 € → 71,67 € l'unité.
    expect(ligne.coutSource).toBe("LOT");
    expect(ligne.coutUnitaireCents).toBe(7167);
    expect(ligne.consommations.map((c) => c.quantite).sort()).toEqual([1, 2]);
    expect(await restants(formatPm)).toEqual([0, 9]);
  });

  it("une correction à la baisse rend les unités au lot le plus récent prélevé", async () => {
    const r = await enregistrerVente(vente({ lignes: [{ formatId: formatPm, quantite: 2, prixUnitaireCents: null }] }), admin);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId } });
    expect(await restants(formatPm)).toEqual([0, 7]);
    await corrigerVente(r.venteId, { motif: "Une seule unité", client: "Client lot", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: true, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: l.prixUnitaireCents, coutUnitaireCents: l.coutUnitaireCents }] }, admin);
    expect(await restants(formatPm)).toEqual([0, 8]);
  });

  it("une annulation avec retour en stock rend les unités aux lots", async () => {
    const r = await enregistrerVente(vente({ lignes: [{ formatId: formatPm, quantite: 1, prixUnitaireCents: null }] }), admin);
    expect(await restants(formatPm)).toEqual([0, 7]);
    await annulerVente(r.venteId, { motif: "Restitué", retourStock: true }, admin);
    expect(await restants(formatPm)).toEqual([0, 8]);
  });

  it("un lot entamé ne peut plus être annulé", async () => {
    const lot = await prisma.lot.findFirstOrThrow({ where: { lignes: { some: { formatId: formatPm } } }, orderBy: { dateLot: "asc" } });
    await expect(annulerLot("pm", lot.id, "Erreur", admin)).rejects.toThrow(/déjà été vendues/);
  });
});

describe("Testeurs et marques maison", () => {
  it("un testeur sort une unité à son coût de lot et se rembourse par les ventes de la référence", async () => {
    const t = await mettreEnPlaceTesteur("pm", { formatId: formatPm, date: auj, emplacement: "Camion", note: null }, admin);
    const testeur = await prisma.testeur.findUniqueOrThrow({ where: { id: t.id } });
    expect(testeur.coutCents).toBe(7500);
    await enregistrerVente(vente({ lignes: [{ formatId: formatPm, quantite: 1, prixUnitaireCents: null }] }), admin);
    const c = await couvertureEspace("pm");
    // Marge de la vente : 189 € − 75 € = 114 € ≥ 75 € → testeur amorti.
    expect(c.testeurs.find((x) => x.id === t.id)?.couverture.amortiLe).toBe(auj);
  });

  it("sans lot, le coût du testeur est le prix d'achat (prix de touche) de la référence", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P2", libelle: "Xerjoff test" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P2-50", libelle: "50 ml", prixVenteCents: 32500, quantite: 3 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 14200, dateEffet: new Date(Date.now() - 1000) } });
    const t = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: null, note: null }, admin);
    expect((await prisma.testeur.findUniqueOrThrow({ where: { id: t.id } })).coutCents).toBe(14200);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite).toBe(2);
  });

  it("sans lot ni prix de touche, la mise en place est refusée", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P3", libelle: "Sans coût" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P3-50", libelle: "50 ml", prixVenteCents: 9000, quantite: 3 } });
    await expect(mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: null, note: null }, admin)).rejects.toThrow(/prix de touche/);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite).toBe(3);
  });

  it("une décante sur testeur entre dans le CA, ne sort aucun stock et amortit ce testeur", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P4", libelle: "Décante test" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P4-100", libelle: "100 ml", prixVenteCents: 15000, quantite: 3 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 6000, dateEffet: new Date(Date.now() - 1000) } });
    const t = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: "Camion", note: null }, admin);
    const stockAvant = (await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite;

    const r = await enregistrerVente(vente({ lignes: [{ formatId: "", quantite: 1, prixUnitaireCents: 2500, type: "DECANTE", testeurId: t.id, decanteMl: 10 }] }), admin);
    const v = await prisma.vente.findUniqueOrThrow({ where: { id: r.venteId }, include: { lignes: true } });
    expect(v.montantCents).toBe(2500);
    expect(v.lignes[0]).toMatchObject({ typeVente: "DECANTE", decanteMl: 10, testeurId: t.id, formatLibelle: "Décante 10 ml", coutSource: "TESTEUR" });
    // Sa part du testeur : 10 ml sur 100 ml d'un testeur à 60 € → 6 € ; marge 19 €.
    expect(v.lignes[0].coutUnitaireCents).toBe(600);
    expect(v.coutCents).toBe(600);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite).toBe(stockAvant);
    expect(await prisma.mouvementTresorerie.findUnique({ where: { venteId: r.venteId } })).toMatchObject({ montantCents: 2500 });
    const c = await couvertureEspace("pm");
    expect(c.testeurs.find((x) => x.id === t.id)?.couverture.couvertCents).toBe(2500);

    // Annulation avec « retour en stock » : la décante ne remet rien en stock.

    await annulerVente(r.venteId, { motif: "Erreur de saisie", retourStock: true }, admin);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite).toBe(stockAvant);
    expect((await couvertureEspace("pm")).testeurs.find((x) => x.id === t.id)?.couverture.couvertCents).toBe(0);
  });

  it("une décante ne peut ni précéder la mise en place du testeur, ni changer de quantité à la correction", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P5", libelle: "Décante datée" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P5-100", libelle: "100 ml", prixVenteCents: 15000, quantite: 2 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 6000, dateEffet: new Date(Date.now() - 1000) } });
    const t = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: "Camion", note: null }, admin);
    const ligne = { formatId: "", quantite: 1, prixUnitaireCents: 2000, type: "DECANTE" as const, testeurId: t.id, decanteMl: 5 };

    await expect(enregistrerVente(vente({ dateVente: ajouterJours(auj, -1), regleeLe: null, lignes: [ligne] }), admin)).rejects.toThrow(/mis en place/);

    const r = await enregistrerVente(vente({ lignes: [ligne] }), admin);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId } });
    const correction = { motif: "Erreur", client: "Client lot", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: true };
    await expect(corrigerVente(r.venteId, { ...correction, lignes: [{ id: l.id, quantite: 3, prixUnitaireCents: 2000, coutUnitaireCents: l.coutUnitaireCents }] }, admin)).rejects.toThrow(/décante/i);
    // Le prix, lui, se corrige.
    await corrigerVente(r.venteId, { ...correction, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 1800, coutUnitaireCents: l.coutUnitaireCents }] }, admin);
    expect((await prisma.vente.findUniqueOrThrow({ where: { id: r.venteId } })).montantCents).toBe(1800);
  });

  it("les décantes sont plafonnées au volume du testeur ; une annulation libère ses ml", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P6", libelle: "Testeur 30" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P6-30", libelle: "30 ml", contenanceMl: 30, prixVenteCents: 9000, quantite: 2 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 3000, dateEffet: new Date(Date.now() - 1000) } });
    const t = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: null, note: null }, admin);
    const dec = (ml: number) => ({ formatId: "", quantite: 1, prixUnitaireCents: 1000, type: "DECANTE" as const, testeurId: t.id, decanteMl: ml });

    // Deux lignes de la même vente se cumulent : 20 + 10 = 30 ml, tout le testeur.
    const r = await enregistrerVente(vente({ lignes: [dec(20), dec(10)] }), admin);
    expect((await prisma.ligneVente.findMany({ where: { venteId: r.venteId }, orderBy: { decanteMl: "desc" } })).map((l) => l.coutUnitaireCents)).toEqual([2000, 1000]);
    await expect(enregistrerVente(vente({ lignes: [dec(2)] }), admin)).rejects.toThrow(/vide.*fini/);

    // L'annulation rend les 30 ml ; au-delà du volume, le message donne le reste.
    await annulerVente(r.venteId, { motif: "Erreur de saisie", retourStock: false }, admin);
    await enregistrerVente(vente({ lignes: [dec(25)] }), admin);
    await expect(enregistrerVente(vente({ lignes: [dec(10)] }), admin)).rejects.toThrow(/ne reste que 5 ml/);
    await expect(enregistrerVente(vente({ lignes: [dec(4), dec(2)] }), admin)).rejects.toThrow(/ne reste que 1 ml/);
  });

  it("un testeur fini est remplacé par un neuf du même format, avec un volume tout neuf", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P7", libelle: "À remplacer" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P7-10", libelle: "10 ml", contenanceMl: 10, prixVenteCents: 3000, quantite: 3 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 1000, dateEffet: new Date(Date.now() - 1000) } });
    const ancien = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: "Camion", note: null }, admin);
    const dec = (testeurId: string) => ({ formatId: "", quantite: 1, prixUnitaireCents: 800, type: "DECANTE" as const, testeurId, decanteMl: 10 });
    await enregistrerVente(vente({ lignes: [dec(ancien.id)] }), admin);

    const { neuf } = await retirerTesteur("pm", ancien.id, auj, admin, { remettre: true });
    expect(await prisma.testeur.findUniqueOrThrow({ where: { id: ancien.id } })).toMatchObject({ statut: "RETIRE", dateRetrait: auj });
    expect(neuf).toMatchObject({ formatId: f.id, emplacement: "Camion", statut: "ACTIF" });
    expect((await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).quantite).toBe(1); // 3 − 2 testeurs
    await expect(enregistrerVente(vente({ lignes: [dec(ancien.id)] }), admin)).rejects.toThrow(/fini/);
    await enregistrerVente(vente({ lignes: [dec(neuf!.id)] }), admin);

    // Sans stock pour le neuf, rien ne change : l'ancien reste en place.
    await prisma.format.update({ where: { id: f.id }, data: { quantite: 0 } });
    await expect(retirerTesteur("pm", neuf!.id, auj, admin, { remettre: true })).rejects.toThrow(/insuffisant/);
    expect((await prisma.testeur.findUniqueOrThrow({ where: { id: neuf!.id } })).statut).toBe("ACTIF");
  });

  it("un testeur posé dans le camion sort du stock camion s'il y en a à bord, sinon du dépôt", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P8", libelle: "Testeur camion" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P8-50", libelle: "50 ml", contenanceMl: 50, prixVenteCents: 9000, quantite: 4, quantiteCamion: 1 } });
    await prisma.prixTouche.create({ data: { referenceId: ref.id, coutCents: 3000, dateEffet: new Date(Date.now() - 1000) } });
    const t = await mettreEnPlaceTesteur("pm", { formatId: f.id, date: auj, emplacement: "Camion", note: null }, admin);
    expect(await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ quantite: 3, quantiteCamion: 0 });
    // Camion vide : le neuf vient du dépôt.
    await retirerTesteur("pm", t.id, auj, admin, { remettre: true, origine: "VENDEUR" });
    expect(await prisma.format.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ quantite: 2, quantiteCamion: 0 });
    expect(await prisma.mouvementStock.findMany({ where: { formatId: f.id, type: "TESTEUR" }, orderBy: { createdAt: "asc" } })).toMatchObject([{ emplacement: "CAMION", origine: "CRM" }, { emplacement: "DEPOT", origine: "VENDEUR" }]);
  });

  it("le stock du camion et du dépôt se saisit directement : l'écart devient un mouvement tracé", async () => {
    const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "LOT-P9", libelle: "Saisie directe" } });
    const f = await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "LOT-P9-50", libelle: "50 ml", prixVenteCents: 9000, quantite: 10, quantiteCamion: 3 } });
    const lire = async () => { const x = await prisma.format.findUniqueOrThrow({ where: { id: f.id } }); return { camion: x.quantiteCamion, depot: x.quantite - x.quantiteCamion }; };

    expect(await saisirStockLieu({ formatId: f.id, emplacement: "CAMION", valeur: 5, auteur: admin })).toBe(2);
    expect(await lire()).toEqual({ camion: 5, depot: 7 });
    expect(await saisirStockLieu({ formatId: f.id, emplacement: "DEPOT", valeur: 4, auteur: admin })).toBe(-3);
    expect(await lire()).toEqual({ camion: 5, depot: 4 });
    expect(await saisirStockLieu({ formatId: f.id, emplacement: "DEPOT", valeur: 4, auteur: admin })).toBe(0);
    expect(await saisirStockLieu({ formatId: f.id, emplacement: "CAMION", valeur: 0, auteur: admin })).toBe(-5);
    expect(await lire()).toEqual({ camion: 0, depot: 4 });
    const m = await prisma.mouvementStock.findMany({ where: { formatId: f.id }, orderBy: { createdAt: "asc" } });
    expect(m.map((x) => [x.emplacement, x.quantite, x.motif])).toEqual([
      ["CAMION", 2, "Stock camion saisi : 3 → 5"],
      ["DEPOT", -3, "Stock dépôt saisi : 7 → 4"],
      ["CAMION", -5, "Stock camion saisi : 5 → 0"],
    ]);
    await expect(saisirStockLieu({ formatId: f.id, emplacement: "DEPOT", valeur: -1, auteur: admin })).rejects.toThrow(/positif/);
  });

  it("seuls espèces, carte et virement sont acceptés comme moyen de paiement", async () => {
    await expect(enregistrerVente(vente({ moyenPaiement: "LYDIA", lignes: [{ formatId: formatPm, quantite: 1, prixUnitaireCents: null }] }), admin)).rejects.toThrow(/corriger/);
    await expect(enregistrerVente(vente({ moyenPaiement: "CHEQUE", lignes: [{ formatId: formatPm, quantite: 1, prixUnitaireCents: null }] }), admin)).rejects.toThrow(/corriger/);
  });

  it("chaque vente rejoint la fiche de son client (casse et accents ignorés) ; un client de passage n'en a pas", async () => {
    const ligne = [{ formatId: formatPm, quantite: 1, prixUnitaireCents: 1000 }];
    const r1 = await enregistrerVente(vente({ client: "Mme Élodie Fiche", lignes: ligne }), admin);
    const r2 = await enregistrerVente(vente({ client: "  mme elodie   FICHE ", lignes: ligne }), admin);
    const r3 = await enregistrerVente(vente({ client: "Client de passage", lignes: ligne }), admin);
    const [v1, v2, v3] = await Promise.all([r1, r2, r3].map((r) => prisma.vente.findUniqueOrThrow({ where: { id: r.venteId } })));
    expect(v1.clientId).toBeTruthy();
    expect(v2.clientId).toBe(v1.clientId);
    expect(v2.client).toBe("Mme Élodie Fiche"); // le nom de la fiche fait foi
    expect(v3.clientId).toBeNull();

    // Fiche choisie dans la liste, puis correction du nom vers un autre client.
    const r4 = await enregistrerVente(vente({ client: "peu importe", clientId: v1.clientId, lignes: ligne }), admin);
    expect((await prisma.vente.findUniqueOrThrow({ where: { id: r4.venteId } })).clientId).toBe(v1.clientId);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r4.venteId } });
    await corrigerVente(r4.venteId, { motif: "Mauvais client", client: "M. Autre Fiche", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: false, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 1000, coutUnitaireCents: l.coutUnitaireCents }] }, admin);
    const v4 = await prisma.vente.findUniqueOrThrow({ where: { id: r4.venteId }, include: { fiche: true } });
    expect(v4.fiche?.nom).toBe("M. Autre Fiche");

    const f = await ficheClient("pm", v1.clientId!);
    expect(f).toMatchObject({ achats: 2, totalCents: 2000 });
    expect((await rechercherClients("pm", "ELODIE")).map((c) => c.nom)).toContain("Mme Élodie Fiche");
    // Une fiche d'un autre espace n'est jamais rattachée.
    const r5 = await enregistrerVente(vente({ client: "x", clientId: v1.clientId, lignes: [{ formatId: formatMaya, quantite: 1, prixUnitaireCents: 500 }] }), admin, { espace: "maya" }).catch((e) => e);
    if (!(r5 instanceof Error)) expect((await prisma.vente.findUniqueOrThrow({ where: { id: r5.venteId } })).clientId).not.toBe(v1.clientId);
  });

  it("une vente blister sort le stock comme un flacon complet et le signale dans le libellé", async () => {
    const r = await enregistrerVente(vente({ lignes: [{ formatId: formatPm, quantite: 1, prixUnitaireCents: null, type: "BLISTER" }] }), admin);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: r.venteId } });
    expect(l).toMatchObject({ typeVente: "BLISTER", formatLibelle: "100 ml · blister" });
  });

  it("une série Maya transférée à la Parfumerie Mobile garde son coût de revient", async () => {
    await creerLot("maya", { type: "PRODUCTION", dateLot: ajouterJours(auj, -30), fournisseur: "Grasse", fraisCents: 4200, note: null, lignes: [{ formatId: formatMaya, quantite: 100, coutJusCents: 550, coutFlaconnageCents: 106, coutAutresCents: 250 }] }, admin);
    const r = await transfererVersPm({ formatSourceId: formatMaya, quantite: 6, dateLot: auj, note: null }, admin);
    const ligne = await prisma.ligneLot.findFirstOrThrow({ where: { lotId: r.lot.id } });
    expect(ligne.coutUnitaireCents).toBe(948); // 5,50 + 1,06 + 2,50 + 42 € / 100
    expect((await prisma.format.findUniqueOrThrow({ where: { id: formatMaya } })).quantite).toBe(94);
    expect((await prisma.format.findUniqueOrThrow({ where: { id: ligne.formatId } })).quantite).toBe(6);
  });
});

describe("Commandes Shopify", () => {
  it("une commande payée devient une vente Shopify de la marque, sans doublon", async () => {
    const commande = { id: 900001, name: "#1001", created_at: new Date().toISOString(), customer: { first_name: "Inès", last_name: "B." }, line_items: [{ sku: "LOT-M1-50", quantity: 2, price: "52.00", total_discount: "4.00" }] };
    expect(await importerCommande("maya", commande)).toMatch(/créée/);
    expect(await importerCommande("maya", commande)).toMatch(/déjà importée/);
    const v = await prisma.vente.findUniqueOrThrow({ where: { cleIdempotence: "shopify:900001" }, include: { lignes: true } });
    expect(v.activiteId).toBe("maya");
    expect(v.canal).toBe("SHOPIFY");
    expect(v.montantCents).toBe(10000);
    expect(v.lignes[0].coutSource).toBe("LOT");
  });
});
