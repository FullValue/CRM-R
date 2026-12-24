/** Carte de fidélité : inscription, points des ventes, cadeaux, messages, commandes du site. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { annulerVente, corrigerVente, enregistrerVente, type SaisieVente } from "@/lib/services/ventes";
import { ajusterPoints, crediterMontant, evenementSite, inscrire, lireCarteScannee, programmeFidelite, rattacherVente, remettreRecompense } from "@/lib/fidelite/cartes";
import { detecterInactifs, traiterFile } from "@/lib/fidelite/messages";
import { apercuCarte } from "@/lib/fidelite/apercu";
import forge from "node-forge";
import { contenuPass, fabriquerPass } from "@/lib/fidelite/apple";
import { rafraichirToutesLesCartes } from "@/lib/fidelite/canaux";
import { importerCommande } from "@/lib/shopify/commandes";
import { aujourdhui } from "@/lib/dates";
import type { UtilisateurCourant } from "@/lib/auth/acces";

let admin: UtilisateurCourant;
let formatId: string;
const auj = aujourdhui();
let n = 0;
const personne = (p: Partial<Parameters<typeof inscrire>[0]> = {}) => {
  n++;
  return { prenom: "Lina", nom: `Fidèle ${String.fromCharCode(64 + n)}`, telephone: `06 00 00 00 ${String(n).padStart(2, "0")}`, email: `lina${n}@test.fr`, accordMessages: true, ...p };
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
  it("commande Shopify : rattachée par le numéro de carte puis par l'e-mail", async () => {
    const p = personne();
    const i = await inscrire(p);
    const { carte } = await carteDe(i.carteId);
    const base = { created_at: new Date().toISOString(), line_items: [{ sku: "PM-FID-50", quantity: 1, price: "50.00" }] };
    await importerCommande("pm", { id: "fid-1", ...base, note_attributes: [{ name: "Carte RDM", value: carte.numero }] });
    await importerCommande("pm", { id: "fid-2", ...base, email: p.email, customer: { first_name: "Autre", last_name: "Nom" } });
    expect((await carteDe(i.carteId)).points).toBe(100);
  });
  it("la carte Apple contient le QR code, les points et le prochain cadeau", async () => {
    const i = await inscrire(personne());
    const a = (await apercuCarte({ id: i.carteId }))!;
    const pass = contenuPass(a, { passTypeId: "pass.test", teamId: "TEAM" });
    expect(pass.barcodes[0].message).toBe(a.carte.numero);
    expect(JSON.stringify(pass.barcodes)).not.toContain(a.carte.jeton);
    expect(pass.storeCard.secondaryFields[0].value).toBe("Une huile parfumée offerte");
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
