/**
 * Tout ce qui s'ajoute doit pouvoir se corriger et se retirer, sans fausser le
 * stock, les lots ni la trésorerie. Données isolées : codes propres à ce fichier.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { entrerStockDepart, supprimerFormat, supprimerReference } from "@/lib/services/catalogue";
import { saisirStockLieu } from "@/lib/services/stock";
import { annulerLot, creerAmortissement, creerLot, mettreEnPlaceTesteur, modifierAmortissement, modifierLot, modifierTesteur, remettreTesteur, retirerTesteur, supprimerTesteur, transfererVersPm } from "@/lib/services/lots";
import { annulerVente, corrigerVente, enregistrerVente, modifierReglement, reglerVente, type SaisieVente } from "@/lib/services/ventes";
import { creerClient, supprimerClient } from "@/lib/services/clients";
import { ajouterJours, aujourdhui } from "@/lib/dates";
import type { EspaceId } from "@/lib/domaine";
import type { UtilisateurCourant } from "@/lib/auth/acces";

let admin: UtilisateurCourant;
const auj = aujourdhui();
let n = 0;

async function produit(espace: EspaceId, formats = 1) {
  const code = `EDIT-${++n}`;
  const ref = await prisma.reference.create({ data: { activiteId: espace, code, libelle: `Parfum ${code}` } });
  const ids: string[] = [];
  for (let i = 0; i < formats; i++) ids.push((await prisma.format.create({ data: { activiteId: espace, referenceId: ref.id, sku: `${code}-${i}`, libelle: `${50 * (i + 1)} ml`, contenanceMl: 50 * (i + 1), prixVenteCents: 5000 } })).id);
  return { ref: ref.id, f: ids[0], ids };
}
const format = (id: string) => prisma.format.findUniqueOrThrow({ where: { id } });
const vente = (lignes: SaisieVente["lignes"], p: Partial<SaisieVente> = {}): SaisieVente => ({ cleIdempotence: `edit-${++n}-${Date.now()}`, client: "Client édition", dateVente: auj, canal: "BOUTIQUE", sourceStock: "DEPOT", zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj, moyenPaiement: "CARTE", lignes, ...p });
const ligne = (formatId: string, quantite: number) => ({ formatId, quantite, prixUnitaireCents: 5000 });
const lot = (type: "ACHAT" | "PRODUCTION", formatId: string, quantite: number, cents = 1000) => ({ type, dateLot: ajouterJours(auj, -3), fournisseur: "F", fraisCents: 0, note: null, lignes: [type === "ACHAT" ? { formatId, quantite, coutAchatCents: cents } : { formatId, quantite, coutJusCents: cents }] });

beforeAll(async () => {
  for (const [id, nom] of [["pm", "Parfumerie Mobile"], ["maya", "Maison Maya"], ["amari", "Amari"], ["sansmarque", "Sans marque"]]) await prisma.activite.upsert({ where: { id }, create: { id, nom }, update: {} });
  const a = await prisma.utilisateur.create({ data: { email: "edition@test", nom: "Admin édition", role: "ADMIN", gestionnaire: true, motDePasseHash: "x" } });
  admin = { id: a.id, nom: a.nom, email: a.email, role: "ADMIN", gestionnaire: true, prixModifiable: true, espaces: ["pm", "maya", "amari", "sansmarque"] };
});

describe("Produits et stock", () => {
  it("le stock de départ entre au dépôt et au camion, avec un mouvement par emplacement", async () => {
    const p = await produit("pm");
    await prisma.$transaction((tx) => entrerStockDepart(tx, p.f, { depot: 7, camion: 3 }, admin));
    expect(await format(p.f)).toMatchObject({ quantite: 10, quantiteCamion: 3 });
    expect(await prisma.mouvementStock.count({ where: { formatId: p.f } })).toBe(2);
  });

  it("le stock se saisit directement dans une marque maison, mais elle n'a pas de camion", async () => {
    const p = await produit("sansmarque");
    expect(await saisirStockLieu({ espace: "sansmarque", formatId: p.f, emplacement: "DEPOT", valeur: 12, auteur: admin })).toBe(12);
    expect(await saisirStockLieu({ espace: "sansmarque", formatId: p.f, emplacement: "DEPOT", valeur: 5, auteur: admin })).toBe(-7);
    expect((await format(p.f)).quantite).toBe(5);
    await expect(saisirStockLieu({ espace: "sansmarque", formatId: p.f, emplacement: "CAMION", valeur: 1, auteur: admin })).rejects.toThrow(/camion/);
    await expect(saisirStockLieu({ espace: "maya", formatId: p.f, emplacement: "DEPOT", valeur: 1, auteur: admin })).rejects.toThrow(/introuvable/);
  });

  it("un produit jamais utilisé s'efface, un produit vendu s'archive", async () => {
    const libre = await produit("pm", 2);
    await saisirStockLieu({ formatId: libre.f, emplacement: "DEPOT", valeur: 4, auteur: admin });
    await expect(supprimerFormat("maya", libre.f, admin)).rejects.toThrow(/introuvable/);
    await supprimerFormat("pm", libre.ids[1], admin);
    await expect(supprimerFormat("pm", libre.f, admin)).rejects.toThrow(/seul format/);
    await supprimerReference("pm", libre.ref, admin);
    expect(await prisma.reference.findUnique({ where: { id: libre.ref } })).toBeNull();

    const vendu = await produit("pm");
    await saisirStockLieu({ formatId: vendu.f, emplacement: "DEPOT", valeur: 4, auteur: admin });
    await enregistrerVente(vente([ligne(vendu.f, 1)]), admin);
    await expect(supprimerReference("pm", vendu.ref, admin)).rejects.toThrow(/archivez/);
  });
});

describe("Commandes et séries", () => {
  it("corriger une quantité, un coût ou une ligne se répercute sur le stock ; les ventes gardent leur coût", async () => {
    const a = await produit("pm");
    const b = await produit("pm");
    const l = await creerLot("pm", lot("ACHAT", a.f, 10), admin);
    const v = await enregistrerVente(vente([ligne(a.f, 4)]), admin);
    const id = l.lignes[0].id;
    const entete = { dateLot: auj, fournisseur: "Nouveau", fraisCents: 0, note: "corrigé" };
    await expect(modifierLot("pm", l.id, { ...entete, lignes: [{ id, formatId: a.f, quantite: 3, coutAchatCents: 1000 }] }, admin)).rejects.toThrow(/déjà sorties/);
    await expect(modifierLot("pm", l.id, { ...entete, lignes: [{ id: null, formatId: b.f, quantite: 3, coutAchatCents: 1000 }] }, admin)).rejects.toThrow(/ne peut pas être retirée/);
    await modifierLot("pm", l.id, { ...entete, lignes: [{ id, formatId: a.f, quantite: 6, coutAchatCents: 1200 }, { id: null, formatId: b.f, quantite: 5, coutAchatCents: 800 }] }, admin);
    expect((await format(a.f)).quantite).toBe(2);
    expect((await format(b.f)).quantite).toBe(5);
    expect(await prisma.ligneLot.findUnique({ where: { id } })).toMatchObject({ quantite: 6, restant: 2, coutUnitaireCents: 1200 });
    expect((await prisma.ligneVente.findFirstOrThrow({ where: { venteId: v.venteId } })).coutUnitaireCents).toBe(1000);
    // Une ligne intacte se retire, et son stock repart.
    await modifierLot("pm", l.id, { ...entete, lignes: [{ id, formatId: a.f, quantite: 6, coutAchatCents: 1200 }] }, admin);
    expect((await format(b.f)).quantite).toBe(0);
  });

  it("annuler un transfert rend les unités à la marque et à sa série", async () => {
    const m = await produit("sansmarque");
    const serie = await creerLot("sansmarque", lot("PRODUCTION", m.f, 10, 700), admin);
    const { lot: t } = await transfererVersPm({ formatSourceId: m.f, quantite: 4, dateLot: auj, note: null }, admin);
    expect(t.fournisseur).toBe("Sans marque");
    const cible = (await prisma.ligneLot.findFirstOrThrow({ where: { lotId: t.id } })).formatId;
    await expect(annulerLot("pm", t.id, "erreur", admin, ["pm"])).rejects.toThrow(/Sans marque/);
    expect((await format(cible)).quantite).toBe(4); // refus : rien n'a bougé
    await annulerLot("pm", t.id, "erreur", admin, admin.espaces);
    expect((await format(cible)).quantite).toBe(0);
    expect((await format(m.f)).quantite).toBe(10);
    expect((await prisma.ligneLot.findUniqueOrThrow({ where: { id: serie.lignes[0].id } })).restant).toBe(10);
  });
});

describe("Testeurs et amortissements", () => {
  it("un testeur se corrige, se remet en place, et sa suppression rend l'unité au stock et au lot", async () => {
    const p = await produit("maya");
    const l = await creerLot("maya", lot("PRODUCTION", p.f, 3, 900), admin);
    const t = await mettreEnPlaceTesteur("maya", { formatId: p.f, date: auj, emplacement: null, note: null }, admin);
    await modifierTesteur("maya", t.id, { date: ajouterJours(auj, -1), emplacement: "Boutique", note: null, coutCents: 1100 }, admin);
    await retirerTesteur("maya", t.id, auj, admin);
    await remettreTesteur("maya", t.id, admin);
    expect(await prisma.testeur.findUnique({ where: { id: t.id } })).toMatchObject({ statut: "ACTIF", dateRetrait: null, emplacement: "Boutique", coutCents: 1100 });
    await supprimerTesteur("maya", t.id, true, admin);
    expect((await format(p.f)).quantite).toBe(3);
    expect((await prisma.ligneLot.findUniqueOrThrow({ where: { id: l.lignes[0].id } })).restant).toBe(3);
    // Flacon perdu : le testeur part, le stock ne remonte pas.
    const t2 = await mettreEnPlaceTesteur("maya", { formatId: p.f, date: auj, emplacement: null, note: null }, admin);
    await supprimerTesteur("maya", t2.id, false, admin);
    expect((await format(p.f)).quantite).toBe(2);
  });

  it("un amortissement se corrige", async () => {
    const a = await creerAmortissement("amari", { libelle: "Camion", montantCents: 100000, dateDebut: auj, posteId: null, note: null }, admin);
    await expect(modifierAmortissement("amari", a.id, { libelle: "Camion", montantCents: 0, dateDebut: auj, posteId: null, note: null }, admin)).rejects.toThrow();
    await modifierAmortissement("amari", a.id, { libelle: "Camion blanc", montantCents: 120000, dateDebut: auj, posteId: null, note: null }, admin);
    expect(await prisma.amortissement.findUnique({ where: { id: a.id } })).toMatchObject({ libelle: "Camion blanc", montantCents: 120000 });
  });
});

describe("Ventes et clients", () => {
  it("la vente d'une marque se corrige : article retiré, canal changé, encaissement ajusté", async () => {
    const a = await produit("maya");
    const b = await produit("maya");
    for (const f of [a.f, b.f]) await creerLot("maya", lot("PRODUCTION", f, 5), admin);
    const v = await enregistrerVente(vente([ligne(a.f, 2), ligne(b.f, 1)]), admin, { espace: "maya" });
    const ls = await prisma.ligneVente.findMany({ where: { venteId: v.venteId } });
    const corriger = (q: (f: string) => number) => corrigerVente(v.venteId, { motif: "Erreur de saisie", client: "Client édition", commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: true, canal: "SALON", lignes: ls.map((l) => ({ id: l.id, quantite: q(l.formatId), prixUnitaireCents: l.prixUnitaireCents, coutUnitaireCents: l.coutUnitaireCents })) }, admin, "maya");
    await expect(corriger(() => 0)).rejects.toThrow(/au moins un article/);
    await corriger((f) => (f === b.f ? 0 : 2));
    const apres = await prisma.vente.findUniqueOrThrow({ where: { id: v.venteId }, include: { lignes: true } });
    expect(apres).toMatchObject({ canal: "SALON", montantCents: 10000 });
    expect(apres.lignes).toHaveLength(1);
    expect((await format(b.f)).quantite).toBe(5);
    expect((await prisma.ligneLot.findFirstOrThrow({ where: { formatId: b.f } })).restant).toBe(5);
    expect((await prisma.mouvementTresorerie.findUniqueOrThrow({ where: { venteId: v.venteId } })).montantCents).toBe(10000);
  });

  it("un règlement se corrige, se retire puis se remet, sans remboursement fantôme", async () => {
    const p = await produit("pm");
    await saisirStockLieu({ formatId: p.f, emplacement: "DEPOT", valeur: 5, auteur: admin });
    const v = await enregistrerVente(vente([ligne(p.f, 1)]), admin);
    const flux = () => prisma.mouvementTresorerie.findUniqueOrThrow({ where: { venteId: v.venteId } });
    await modifierReglement(v.venteId, { date: auj, moyen: "ESPECES" }, admin);
    expect(await prisma.vente.findUnique({ where: { id: v.venteId } })).toMatchObject({ regleeLe: auj, moyenPaiement: "ESPECES" });
    await expect(modifierReglement(v.venteId, { date: auj, moyen: "CHEQUE" }, admin)).rejects.toThrow(/non accepté/);
    await modifierReglement(v.venteId, { date: null, moyen: null }, admin);
    expect((await flux()).annule).toBe(true);
    await reglerVente(v.venteId, auj, admin, "pm", "VIREMENT");
    expect((await flux()).annule).toBe(false);
    await modifierReglement(v.venteId, { date: null, moyen: null }, admin);
    await annulerVente(v.venteId, { motif: "Jamais payée", retourStock: true }, admin);
    expect(await prisma.mouvementTresorerie.count({ where: { libelle: `Remboursement ${v.numero}` } })).toBe(0);
  });

  it("une fiche client se crée et se supprime ; ses ventes restent", async () => {
    const c = await creerClient("pm", { nom: "Mme Édition Test", telephone: null, email: null, note: null }, admin);
    await expect(creerClient("pm", { nom: "mme edition  test", telephone: null, email: null, note: null }, admin)).rejects.toThrow(/déjà/);
    const p = await produit("pm");
    await saisirStockLieu({ formatId: p.f, emplacement: "DEPOT", valeur: 5, auteur: admin });
    const v = await enregistrerVente(vente([ligne(p.f, 1)], { client: "Mme Édition Test", clientId: c.id }), admin);
    await supprimerClient("pm", c.id, admin);
    expect(await prisma.vente.findUnique({ where: { id: v.venteId } })).toMatchObject({ client: "Mme Édition Test", clientId: null });
  });
});
