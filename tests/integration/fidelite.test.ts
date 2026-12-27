/** Carte de fidélité : inscription, points des ventes, cadeaux, messages, commandes du site. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, corrigerVente, enregistrerVente, supprimerVente, type SaisieVente } from "@/lib/services/ventes";
import { ajusterPoints, crediterMontant, evenementSite, inscrire, lireCarteScannee, programmeFidelite, rattacherVente, remettreRecompense } from "@/lib/fidelite/cartes";
import { detecterInactifs, traiterFile } from "@/lib/fidelite/messages";
import { apercuCarte } from "@/lib/fidelite/apercu";
import forge from "node-forge";
import { contenuPass, fabriquerPass } from "@/lib/fidelite/apple";
import { rafraichirToutesLesCartes } from "@/lib/fidelite/canaux";
import { importerCommande } from "@/lib/shopify/commandes";
import { alignerCommandeSite, depuisNotification, etatCommandesSite, montantFidelite, releverCommandesSite, type CommandeSite } from "@/lib/fidelite/commandes-site";
import { vueCarte, vueParNumero } from "@/lib/fidelite/public";
import { autreCarteDuTelephone, regrouperCartes } from "@/lib/fidelite/doublons";
import { GET as routeCadeaux } from "@/app/api/public/fidelite/route-cadeaux/route";
import { ErreurShopify } from "@/lib/shopify/client";
import { aujourdhui } from "@/lib/dates";
import type { UtilisateurCourant } from "@/lib/auth/acces";

let admin: UtilisateurCourant;
let formatId: string;
const auj = aujourdhui();
let n = 0;
const personne = (p: Partial<Parameters<typeof inscrire>[0]> = {}) => {
  n++;
  return { prenom: "Lina", nom: `Fidèle ${"Z".repeat(Math.floor((n - 1) / 26))}${String.fromCharCode(65 + ((n - 1) % 26))}`, telephone: `06 00 00 00 ${String(n).padStart(2, "0")}`, email: `lina${n}@test.fr`, accordMessages: true, ...p };
};
const vente = (p: Partial<SaisieVente>): SaisieVente => ({
  cleIdempotence: `fid-${Math.random().toString(36).slice(2)}-${Date.now()}`, client: "Client", dateVente: auj, canal: "TERRAIN", sourceStock: "DEPOT", zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj,
  lignes: [{ formatId, quantite: 1, prixUnitaireCents: 12000 }], ...p,
});
const carteDe = async (id: string) => {
  const a = (await apercuCarte({ id }))!;
  return { ...a, cadeaux: a.disponibles.map((d) => d.icone).sort() };
};

beforeAll(async () => {
  await prisma.activite.upsert({ where: { id: "pm" }, create: { id: "pm", nom: "Parfumerie Mobile" }, update: {} });
  const a = await prisma.utilisateur.create({ data: { email: "fid@test", nom: "Admin Fid", role: "ADMIN", motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }] } } });
  admin = { id: a.id, nom: a.nom, email: a.email, role: "ADMIN", gestionnaire: true, prixModifiable: true, espaces: ["pm"] };
  const ref = await prisma.reference.create({ data: { activiteId: "pm", code: "PM-FID", libelle: "Parfum fidélité" } });
  formatId = (await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: "PM-FID-50", libelle: "50 ml", prixVenteCents: 12000, quantite: 500 } })).id;
  await programmeFidelite();
});

describe("inscription", () => {
  it("crée la carte, la fiche client et le message de bienvenue", async () => {
    const r = await inscrire(personne());
    expect(r.statut).toBe("creee");
    const c = await carteDe(r.carteId);
    expect(c.carte.numero).toMatch(/^RDM-/);
    expect(c.points).toBe(0);
    expect(c.prochain).toMatchObject({ manquants: 100 });
    expect(await prisma.envoiFidelite.count({ where: { carteId: r.carteId, declencheur: "INSCRIPTION" } })).toBe(1);
  });
  it("même téléphone ou même e-mail : pas de deuxième carte", async () => {
    const p = personne();
    const a = await inscrire(p);
    expect(await inscrire({ ...personne(), telephone: p.telephone.replaceAll(" ", "") })).toMatchObject({ statut: "existe", carteId: a.carteId });
    expect(await inscrire({ ...personne(), email: p.email.toUpperCase() })).toMatchObject({ statut: "existe", carteId: a.carteId });
  });
  it("saisie invalide refusée champ par champ", async () => {
    await expect(inscrire({ prenom: "", nom: "<b>", telephone: "12", email: "x", accordMessages: false })).rejects.toMatchObject({ champs: { prenom: expect.any(String), nom: expect.any(String), telephone: expect.any(String), email: expect.any(String) } });
  });
  it("reprend la fiche au même téléphone, jamais celle d'un homonyme", async () => {
    const fiche = await prisma.client.create({ data: { activiteId: "pm", nom: "Sami Test", nomNormalise: "sami test", telephone: "06.11.22.33.44" } });
    const memeTel = await inscrire(personne({ prenom: "Samy", nom: "Test", telephone: "+33611223344" }));
    expect((await prisma.carteFidelite.findUniqueOrThrow({ where: { id: memeTel.carteId } })).clientId).toBe(fiche.id);
    const homonyme = await inscrire(personne({ prenom: "Sami", nom: "Test" }));
    expect((await prisma.carteFidelite.findUniqueOrThrow({ where: { id: homonyme.carteId } })).clientId).not.toBe(fiche.id);
  });
});

describe("points des ventes", () => {
  it("la vente donne ses points, la correction et l'annulation les ajustent", async () => {
    const i = await inscrire(personne());
    const { carte } = await carteDe(i.carteId);
    const v = await enregistrerVente(vente({ clientId: carte.clientId }), admin);
    expect(v.fidelite).toMatchObject({ gagnes: 120, points: 120 });
    expect((await carteDe(i.carteId)).cadeaux).toEqual(["HUILE"]);
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: v.venteId } });
    const corr = { motif: "Prix corrigé", client: (await prisma.vente.findUniqueOrThrow({ where: { id: v.venteId } })).client, commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: false };
    await corrigerVente(v.venteId, { ...corr, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 9000, coutUnitaireCents: null }] }, admin);
    expect(await carteDe(i.carteId)).toMatchObject({ points: 90, cadeaux: [] });
    await corrigerVente(v.venteId, { ...corr, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 30000, coutUnitaireCents: null }] }, admin);
    expect(await carteDe(i.carteId)).toMatchObject({ points: 300, cadeaux: ["CIRE", "HUILE"] });
    await annulerVente(v.venteId, { motif: "Retour", retourStock: false }, admin);
    expect(await carteDe(i.carteId)).toMatchObject({ points: 0, cadeaux: [] });
  });
  it("panier avec un parfum de marque : points du total, un seul message, correction et suppression suivies chez la marque", async () => {
    await prisma.activite.upsert({ where: { id: "maya" }, create: { id: "maya", nom: "Maison Maya" }, update: {} });
    const ref = await prisma.reference.create({ data: { activiteId: "maya", code: "MM-FID", libelle: "Maya fidélité" } });
    const f = await prisma.format.create({ data: { activiteId: "maya", referenceId: ref.id, sku: "MM-FID-50", libelle: "50 ml", prixVenteCents: 5000, quantite: 10 } });
    const zone = await prisma.zone.create({ data: { activiteId: "pm", libelle: "Zone fid", ville: "Paris", lat: 48.8, lng: 2.3, rayonKm: 5 } });
    const i = await inscrire(personne());
    const { carte } = await carteDe(i.carteId);
    const v = await enregistrerVente(vente({ clientId: carte.clientId, zoneId: zone.id, zoneProvenance: "SAISIE", lignes: [{ formatId, quantite: 1, prixUnitaireCents: 4000 }, { formatId: f.id, quantite: 1, prixUnitaireCents: 5000 }] }), admin);
    expect(v.fidelite).toEqual({ gagnes: 90, points: 90 });
    const envois = await prisma.envoiFidelite.findMany({ where: { carteId: i.carteId, declencheur: "ACHAT" } });
    expect(envois.map((e) => e.titre)).toEqual(["+90 points"]);
    const maya = v.ventes.find((x) => x.espace === "maya")!;
    const l = await prisma.ligneVente.findFirstOrThrow({ where: { venteId: maya.venteId } });
    const client = (await prisma.client.findUniqueOrThrow({ where: { id: carte.clientId } })).nom;
    await corrigerVente(maya.venteId, { motif: "Prix corrigé", client, commentaire: null, dateVente: auj, zoneId: null, coutCommandeCents: null, repercuterStock: false, lignes: [{ id: l.id, quantite: 1, prixUnitaireCents: 3000, coutUnitaireCents: null }] }, admin, "maya");
    expect((await carteDe(i.carteId)).points).toBe(70);
    expect(await prisma.vente.findUniqueOrThrow({ where: { id: maya.venteId } })).toMatchObject({ clientId: carte.clientId, zoneId: zone.id });
    await supprimerVente(maya.venteId, { retourStock: true }, admin, "maya");
    expect((await carteDe(i.carteId)).points).toBe(40);
  });
  it("carte scannée après une vente Maya du mobile : points rattachés", async () => {
    const f = await prisma.format.findFirstOrThrow({ where: { activiteId: "maya", sku: "MM-FID-50" } });
    const i = await inscrire(personne());
    const v = await enregistrerVente(vente({ client: "Client de passage", lignes: [{ formatId: f.id, quantite: 1, prixUnitaireCents: 5000 }] }), admin);
    expect((await lireCarteScannee((await carteDe(i.carteId)).carte.numero)).ventes.map((x) => x.id)).toContain(v.venteId);
    expect(await rattacherVente(i.carteId, v.venteId, admin)).toMatchObject({ gagnes: 50 });
  });
  it("une vente supprimée reprend ses points", async () => {
    const i = await inscrire(personne());
    const v = await enregistrerVente(vente({ clientId: (await carteDe(i.carteId)).carte.clientId }), admin);
    expect((await carteDe(i.carteId)).points).toBe(120);
    expect((await supprimerVente(v.venteId, { retourStock: true }, admin)).cartes).toEqual([i.carteId]);
    expect(await carteDe(i.carteId)).toMatchObject({ points: 0, cadeaux: [] });
  });
  it("vente relancée avec la même clé : points comptés une fois", async () => {
    const i = await inscrire(personne());
    const s = vente({ clientId: (await carteDe(i.carteId)).carte.clientId });
    await enregistrerVente(s, admin);
    await enregistrerVente(s, admin);
    expect((await carteDe(i.carteId)).points).toBe(120);
  });
  it("carte scannée après la vente : rattachement une seule fois", async () => {
    const a = await inscrire(personne());
    const b = await inscrire(personne());
    const v = await enregistrerVente(vente({ client: "Client de passage" }), admin);
    const lue = await lireCarteScannee((await carteDe(a.carteId)).carte.numero.toLowerCase());
    expect(lue.ventes.map((x) => x.id)).toContain(v.venteId);
    expect(await rattacherVente(a.carteId, v.venteId, admin)).toMatchObject({ gagnes: 120 });
    await expect(rattacherVente(b.carteId, v.venteId, admin)).rejects.toThrow("déjà donné");
    await expect(rattacherVente(a.carteId, v.venteId, admin)).rejects.toThrow("déjà donné");
  });
  it("montant saisi : double clic sans double crédit", async () => {
    const i = await inscrire(personne());
    await crediterMontant(i.carteId, 4590, "tentative-1", admin);
    await expect(crediterMontant(i.carteId, 4590, "tentative-1", admin)).rejects.toThrow("déjà");
    expect((await carteDe(i.carteId)).points).toBe(45);
  });
  it("carte bloquée : aucun point", async () => {
    const i = await inscrire(personne());
    const c = await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { statut: "BLOQUEE" } });
    await enregistrerVente(vente({ clientId: c.clientId }), admin);
    expect((await carteDe(i.carteId)).points).toBe(0);
    await expect(lireCarteScannee(c.numero)).rejects.toThrow("bloquée");
  });
});

describe("cadeaux", () => {
  it("quatre paliers puis nouveau tour ; un cadeau se remet une fois et reste acquis", async () => {
    const i = await inscrire(personne());
    await ajusterPoints(i.carteId, 1050, "Reprise de points", admin);
    const c = await carteDe(i.carteId);
    expect(c.cadeaux).toEqual(["CIRE", "FLACON", "HUILE", "MYSTERE"]);
    expect(c.carte.tour).toBe(2);
    expect(c.points).toBe(50);
    const huile = c.disponibles.find((d) => d.icone === "HUILE")!;
    await remettreRecompense(huile.id, admin);
    await expect(remettreRecompense(huile.id, admin)).rejects.toThrow("déjà été remis");
    await ajusterPoints(i.carteId, -1000, "Erreur de saisie", admin);
    expect(await carteDe(i.carteId)).toMatchObject({ points: 50, cadeaux: [] });
    await ajusterPoints(i.carteId, 100, "Remise en ordre", admin);
    expect((await carteDe(i.carteId)).cadeaux).toEqual([]);
  });
});

describe("points à la main", () => {
  it("ajoute, débloque le cadeau, retire, et refuse une carte bloquée ou un nombre faux", async () => {
    const i = await inscrire(personne());
    expect(await ajusterPoints(i.carteId, 100, "Points offerts", admin)).toEqual({ points: 100, gagnes: 100 });
    expect((await carteDe(i.carteId)).cadeaux).toEqual(["HUILE"]);
    expect(await ajusterPoints(i.carteId, -30, "Points retirés", admin)).toMatchObject({ points: 70 });
    expect((await carteDe(i.carteId)).cadeaux).toEqual([]);
    for (const n of [0, 1.5, 10_001, Number.NaN]) await expect(ajusterPoints(i.carteId, n, "Points offerts", admin)).rejects.toThrow("invalide");
    await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { statut: "BLOQUEE" } });
    await expect(ajusterPoints(i.carteId, 10, "Points offerts", admin)).rejects.toThrow("bloquée");
  });
});

describe("messages", () => {
  it("textes complétés, un seul envoi, pas de relance sans accord", async () => {
    const i = await inscrire(personne({ accordMessages: false }));
    await crediterMontant(i.carteId, 8000, "tentative-m1", admin);
    await traiterFile({ carteId: i.carteId });
    await traiterFile({ carteId: i.carteId });
    const envois = await prisma.envoiFidelite.findMany({ where: { carteId: i.carteId } });
    expect(envois.map((e) => e.declencheur).sort()).toEqual(["ACHAT", "INSCRIPTION"]);
    expect(envois.every((e) => e.statut === "ENVOYE" && e.canaux === "CARTE")).toBe(true);
    const achat = envois.find((e) => e.declencheur === "ACHAT")!;
    expect(achat.titre).toBe("+80 points");
    expect(achat.message).toBe("Merci Lina ! Tu as 80 points. Plus que 20 avant : une huile parfumée offerte.");
  });
  it("panier du site : une relance par jour, annulée par un achat", async () => {
    const i = await inscrire(personne());
    expect(await evenementSite(i.jeton, "PANIER_SITE")).toBe(true);
    await evenementSite(i.jeton, "PANIER_SITE");
    expect(await evenementSite("faux-jeton", "PANIER_SITE")).toBe(false);
    const panier = () => prisma.envoiFidelite.findMany({ where: { carteId: i.carteId, declencheur: "PANIER_SITE" } });
    expect((await panier()).map((e) => e.statut)).toEqual(["PREVU"]);
    await crediterMontant(i.carteId, 5000, "tentative-p1", admin);
    expect((await panier()).map((e) => e.statut)).toEqual(["ANNULE"]);
  });
  it("client inactif : une seule relance pour la même période", async () => {
    const i = await inscrire(personne());
    await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { dernierAchatLe: new Date(Date.now() - 70 * 86_400_000) } });
    await detecterInactifs();
    await detecterInactifs();
    expect(await prisma.envoiFidelite.count({ where: { carteId: i.carteId, declencheur: "INACTIVITE" } })).toBe(1);
  });
});

describe("site et Wallet", () => {
  const commande = (p: Partial<CommandeSite> = {}): CommandeSite => ({ id: `c${++n}`, nom: "#1001", creeLe: new Date(), payee: true, annulee: false, articlesCents: 6000, encaisseCents: 6500, ...p });

  it("commande du site : points sur les articles payés, sans livraison, même sans article connu du CRM", async () => {
    const p = personne();
    const i = await inscrire(p);
    const { carte } = await carteDe(i.carteId);
    await alignerCommandeSite(commande({ numeroCarte: carte.numero }));
    expect((await carteDe(i.carteId)).points).toBe(60);
    await alignerCommandeSite(commande({ email: p.email.toUpperCase() }));
    await alignerCommandeSite(commande({ telephone: p.telephone }));
    const a = await carteDe(i.carteId);
    expect(a.points).toBe(180);
    expect(a.cadeaux).toEqual(["HUILE"]);
    expect(a.carte.mouvements[0].libelle).toBe("Commande #1001 sur le site");
  });
  it("commande relue : jamais deux fois ; remboursée ou annulée : les points repartent", async () => {
    const i = await inscrire(personne());
    const numeroCarte = (await carteDe(i.carteId)).carte.numero;
    const c = commande({ numeroCarte, articlesCents: 12000, encaisseCents: 12500 });
    expect(await alignerCommandeSite(c)).toBe(i.carteId);
    expect(await alignerCommandeSite(c)).toBeNull();
    expect((await carteDe(i.carteId)).cadeaux).toEqual(["HUILE"]);
    await alignerCommandeSite({ ...c, articlesCents: 8000, encaisseCents: 8500 });
    expect(await carteDe(i.carteId)).toMatchObject({ points: 80, cadeaux: [] });
    // Remboursement en argent sans retour d'article.
    await alignerCommandeSite({ ...c, articlesCents: 8000, encaisseCents: 5000 });
    expect((await carteDe(i.carteId)).points).toBe(50);
    await alignerCommandeSite({ ...c, annulee: true });
    await alignerCommandeSite({ ...c, annulee: true });
    expect((await carteDe(i.carteId)).points).toBe(0);
  });
  it("deux lectures au même instant ne créditent qu'une fois", async () => {
    const i = await inscrire(personne());
    const c = commande({ numeroCarte: (await carteDe(i.carteId)).carte.numero });
    await Promise.all([alignerCommandeSite(c), alignerCommandeSite(c)]);
    expect((await carteDe(i.carteId)).points).toBe(60);
  });
  it("aucun point : non payée, sans carte, carte bloquée, ou achat d'avant la carte reconnu par e-mail", async () => {
    const p = personne();
    const i = await inscrire(p);
    const numeroCarte = (await carteDe(i.carteId)).carte.numero;
    expect(await alignerCommandeSite(commande({ numeroCarte, payee: false }))).toBeNull();
    expect(await alignerCommandeSite(commande({ email: "inconnu@test.fr" }))).toBeNull();
    expect(await alignerCommandeSite(commande({ email: p.email, creeLe: new Date(Date.now() - 86_400_000) }))).toBeNull();
    await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { statut: "BLOQUEE" } });
    expect(await alignerCommandeSite(commande({ numeroCarte }))).toBeNull();
    expect((await carteDe(i.carteId)).points).toBe(0);
    expect(montantFidelite({ payee: true, annulee: false, articlesCents: 0, encaisseCents: 500 })).toBe(0);
  });
  it("commande importée aussi comme vente : les points ne sont comptés qu'une fois", async () => {
    const i = await inscrire(personne());
    const notif = { id: 990001, name: "#1002", created_at: new Date().toISOString(), financial_status: "paid", current_subtotal_price: "50.00", total_price: "55.00", line_items: [{ sku: "PM-FID-50", quantity: 1, price: "50.00" }], note_attributes: [{ name: "Carte RDM", value: (await carteDe(i.carteId)).carte.numero }] };
    await importerCommande("pm", notif);
    await alignerCommandeSite(depuisNotification(notif));
    expect((await carteDe(i.carteId)).points).toBe(50);
    await alignerCommandeSite(depuisNotification({ ...notif, financial_status: "partially_refunded", refunds: [{ transactions: [{ kind: "refund", status: "success", amount: "25.00" }] }] }));
    expect((await carteDe(i.carteId)).points).toBe(30);
  });
  it("relevé : pages suivies, e-mails masqués par Shopify, panne reprise au passage suivant", async () => {
    const i = await inscrire(personne());
    const numero = (await carteDe(i.carteId)).carte.numero;
    const b = await prisma.boutique.create({ data: { activiteId: "pm", nom: "Site", domaine: "test.myshopify.com", jetonChiffre: "x" } });
    const noeud = (id: number, montant: string) => ({ id: `gid://shopify/Order/${id}`, name: `#${id}`, createdAt: new Date().toISOString(), updatedAt: new Date(Date.now() + id).toISOString(), cancelledAt: null, displayFinancialStatus: "PAID", customAttributes: [{ key: "Carte RDM", value: numero }], currentSubtotalPriceSet: { shopMoney: { amount: montant } }, netPaymentSet: { shopMoney: { amount: montant } } });
    const pages: Record<string, unknown> = { debut: { orders: { pageInfo: { hasNextPage: true, endCursor: "p2" }, nodes: [noeud(7001, "20.00")] } }, p2: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [noeud(7002, "30.50")] } } };
    let panne = true;
    const lecteur = (async (_b: unknown, requete: string, v: Record<string, unknown>) => {
      if (/email phone/.test(requete)) throw new ErreurShopify("This app is not approved to use the email field.");
      if (v.apres && panne) throw new ErreurShopify("Shopify a répondu 502.", true);
      return pages[(v.apres as string) ?? "debut"];
    }) as Parameters<typeof releverCommandesSite>[0];
    expect(await releverCommandesSite(lecteur)).toMatchObject({ lues: 1, erreur: "Shopify a répondu 502." });
    expect((await etatCommandesSite())?.ok).toBe(false);
    panne = false;
    expect(await releverCommandesSite(lecteur)).toMatchObject({ lues: 2, cartes: [i.carteId] });
    expect((await etatCommandesSite())?.ok).toBe(true);
    await releverCommandesSite(lecteur);
    expect((await carteDe(i.carteId)).points).toBe(50);
    await prisma.boutique.delete({ where: { id: b.id } });
  });
  it("numéro tapé dans le panier : points sans identité, refus si inconnu ou bloqué", async () => {
    const i = await inscrire(personne());
    const { numero } = (await carteDe(i.carteId)).carte;
    expect(await vueParNumero(` ${numero.toLowerCase().replaceAll("-", " ")} `)).toEqual({ numero, points: 0 });
    expect(await vueParNumero("RDM-0000-0000")).toBeNull();
    await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { statut: "BLOQUEE" } });
    expect(await vueParNumero(numero)).toBeNull();
  });
  it("la carte Apple contient le QR code, les points et le prochain cadeau", async () => {
    const i = await inscrire(personne());
    const a = (await apercuCarte({ id: i.carteId }))!;
    const pass = contenuPass(a, { passTypeId: "pass.test", teamId: "TEAM" });
    expect(pass.barcodes[0].message).toBe(a.carte.numero);
    expect(JSON.stringify(pass.barcodes)).not.toContain(a.carte.jeton);
    expect(pass.storeCard.secondaryFields[0].value).toBe("Une huile parfumée offerte");
  });
  it("dernière offre : devant la carte, avec un lien vers le site ; un simple suivi ou une vieille offre n'y vont pas", async () => {
    const i = await inscrire(personne());
    const ids = { passTypeId: "pass.test", teamId: "TEAM" };
    const envoi = (titre: string, plus: object) => prisma.envoiFidelite.create({ data: { carteId: i.carteId, titre, message: "Texte.", prevuLe: new Date(), envoyeLe: new Date(), statut: "ENVOYE", cleUnique: titre, ...plus } });
    const devant = async () => contenuPass((await apercuCarte({ id: i.carteId }))!, ids).storeCard;
    await envoi("Vieille offre", { envoyeLe: new Date(Date.now() - 40 * 86_400_000) });
    await envoi("Suivi d'achat", { declencheur: "ACHAT" });
    expect((await devant()).secondaryFields[0].label).toBe("PROCHAIN CADEAU");
    // L'iPhone relit la carte pendant l'envoi : l'offre doit déjà y être.
    await envoi("-20 % ce week-end", { statut: "EN_COURS", envoyeLe: new Date(Date.now() + 1000) });
    const s = await devant();
    expect(s.secondaryFields).toEqual([{ key: "offre", label: "DERNIÈRE OFFRE", value: "-20 % ce week-end" }]);
    expect(s.backFields[0]).toMatchObject({ key: "message", value: "-20 % ce week-end : Texte." });
    const a = (await apercuCarte({ id: i.carteId }))!;
    expect(s.backFields.find((f) => f.key === "profiter")).toMatchObject({ value: expect.stringContaining(`/#offre=${a.carte.jeton}`), attributedValue: expect.stringMatching(/^<a href="[^"]+">/) });
    expect((await vueCarte(a)).offre).toMatchObject({ titre: "-20 % ce week-end" });
    await prisma.carteFidelite.update({ where: { id: i.carteId }, data: { accordMessages: false } });
    expect((await devant()).secondaryFields[0].label).toBe("PROCHAIN CADEAU");
  });
  it("cadeau renommé ou ajouté : la carte reprend les nouveaux noms et toutes les cartes sont à relire", async () => {
    const i = await inscrire(personne());
    const avant = (await apercuCarte({ id: i.carteId }))!;
    const p = await prisma.palierFidelite.create({ data: { programmeId: avant.programme.id, points: 40, libelle: "Une bougie surprise", icone: "CADEAU" } });
    await rafraichirToutesLesCartes("pm");
    const a = (await apercuCarte({ id: i.carteId }))!;
    const pass = contenuPass(a, { passTypeId: "pass.test", teamId: "TEAM" });
    expect(pass.storeCard.secondaryFields.map((c) => c.value)).toEqual(["Une bougie surprise", "40 points"]);
    expect(a.paliers).toHaveLength(avant.paliers.length + 1);
    expect(a.carte.majLe.getTime()).toBeGreaterThan(avant.carte.majLe.getTime());
    await prisma.palierFidelite.update({ where: { id: p.id }, data: { actif: false } });
  });
  it("fabrique une carte .pkpass signée, avec la route en trois tailles", async () => {
    // Certificat jetable : il prouve la fabrication, seul celui d'Apple est accepté par un iPhone.
    const cles = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = cles.publicKey;
    cert.serialNumber = "01";
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const nom = [{ name: "commonName", value: "Pass Type ID: pass.test" }, { shortName: "OU", value: "TEAM" }];
    cert.setSubject(nom);
    cert.setIssuer(nom);
    cert.sign(cles.privateKey, forge.md.sha256.create());
    const b64 = (s: string) => Buffer.from(s).toString("base64");
    const pem = b64(forge.pki.certificateToPem(cert));
    vi.stubEnv("APPLE_WALLET_PASS_TYPE_ID", "pass.test");
    vi.stubEnv("APPLE_WALLET_TEAM_ID", "TEAM");
    vi.stubEnv("APPLE_WALLET_CERTIFICAT", pem);
    vi.stubEnv("APPLE_WALLET_WWDR", pem);
    vi.stubEnv("APPLE_WALLET_CLE", b64(forge.pki.privateKeyToPem(cles.privateKey)));
    const i = await inscrire(personne());
    const pass = await fabriquerPass(i.carteId);
    const contenu = pass!.toString("latin1");
    for (const f of ["pass.json", "manifest.json", "signature", "strip.png", "strip@2x.png", "strip@3x.png", "logo.png", "icon.png"]) expect(contenu).toContain(f);
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("deux cartes dans le même téléphone", () => {
  const dansTelephone = (carteId: string, appareilId: string) => prisma.appareilWallet.create({ data: { carteId, appareilId, jetonPush: "a".repeat(64) } });
  const deux = async (appareil: string) => {
    const a = await inscrire(personne()), b = await inscrire(personne());
    await dansTelephone(a.carteId, appareil);
    await dansTelephone(b.carteId, appareil);
    return [a, b] as const;
  };
  it("repérées par l'iPhone, réunies sur la première avec tous les points", async () => {
    const [a, b] = await deux("iphone-1");
    await crediterMontant(a.carteId, 6000, "reunion-a1", admin);
    await crediterMontant(b.carteId, 5000, "reunion-b1", admin);
    const ancienne = await carteDe(a.carteId), recente = await carteDe(b.carteId);
    expect(await autreCarteDuTelephone(b.carteId)).toEqual({ numero: ancienne.carte.numero, points: 60, gardee: ancienne.carte.numero });
    const r = await regrouperCartes(b.jeton);
    expect(r).toMatchObject({ jeton: a.jeton, retiree: recente.carte.numero });
    const apres = await carteDe(a.carteId);
    // 60 + 50 : le premier cadeau se débloque, une seule fois.
    expect(apres.points).toBe(110);
    expect(apres.disponibles).toHaveLength(1);
    expect(await carteDe(b.carteId)).toMatchObject({ points: 0, carte: { statut: "BLOQUEE" } });
    await expect(regrouperCartes(b.jeton)).rejects.toThrow("Rien à réunir");
    expect(await autreCarteDuTelephone(a.carteId)).toBeNull();
  });
  it("double clic : les points ne passent qu'une fois", async () => {
    const [a, b] = await deux("iphone-2");
    await crediterMontant(b.carteId, 4000, "reunion-b2", admin);
    await Promise.allSettled([regrouperCartes(b.jeton), regrouperCartes(b.jeton)]);
    expect((await carteDe(a.carteId)).points).toBe(40);
  });
  it("une carte qui a déjà eu un cadeau est gardée ; deux entamées ne se réunissent pas", async () => {
    const [a, b] = await deux("iphone-3");
    await crediterMontant(b.carteId, 12000, "reunion-b3", admin);
    expect(await autreCarteDuTelephone(a.carteId)).toMatchObject({ gardee: (await carteDe(b.carteId)).carte.numero });
    await crediterMontant(a.carteId, 12000, "reunion-a3", admin);
    expect(await autreCarteDuTelephone(a.carteId)).toBeNull();
    await expect(regrouperCartes(a.jeton)).rejects.toThrow("Rien à réunir");
  });
  it("deux téléphones différents : aucune proposition", async () => {
    const a = await inscrire(personne()), b = await inscrire(personne());
    await dansTelephone(a.carteId, "iphone-4");
    await dansTelephone(b.carteId, "iphone-5");
    expect(await autreCarteDuTelephone(a.carteId)).toBeNull();
    await expect(regrouperCartes(b.jeton)).rejects.toThrow("Rien à réunir");
  });
});

describe("route animée du panier", () => {
  const demander = (points: string) => routeCadeaux(new Request(`http://localhost/api/public/fidelite/route-cadeaux?points=${points}`));
  it("dessine la route pour un nombre de points, refuse le reste", async () => {
    const r = await demander("120");
    expect(r.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await r.text();
    expect(svg).toContain("rt-pris");
    expect(svg).toContain("rt-cible");
    expect((await demander("-3")).status).toBe(400);
    expect((await demander("abc")).status).toBe(400);
  });
});
