/** Connecteur Muse : clés, lecture masquée, écriture en deux temps, garde-fous. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { contexteDepuisJeton, couperCle, creerCle, type ContexteAgent } from "@/lib/agent/cles";
import { repondre } from "@/lib/agent/protocole";
import { OUTILS_LECTURE } from "@/lib/agent/lecture";
import { inscrire, programmeFidelite } from "@/lib/fidelite/cartes";
import { ajouterJours, aujourdhui } from "@/lib/dates";
import { LISTE_ESPACES } from "@/lib/domaine";

let samuel: ContexteAgent, raphael: ContexteAgent;
let jetonSamuel: string;
const moi = { id: "direction", nom: "Direction" };
let n = 0;

async function appel(ctx: ContexteAgent, name: string, args: Record<string, unknown> = {}) {
  const r = await repondre({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }, ctx);
  const res = (r.reponse as { result: { isError?: boolean; content: { text: string }[] } }).result;
  const texte = res.content[0].text;
  return { erreur: !!res.isError, texte, d: (res.isError ? {} : JSON.parse(texte)) as Record<string, never> & { statut?: string; code_confirmation?: string; code_rectification?: string; recapitulatif?: string[]; message?: string; valeurs_inhabituelles?: string[]; lignes?: Record<string, string>[] }, suites: r.suites };
}
const photo = async () => JSON.stringify(await Promise.all([prisma.vente.count(), prisma.client.count(), prisma.mouvementStock.count(), prisma.mouvementTresorerie.count(), prisma.depense.count(), prisma.reference.count(), prisma.prixTouche.count(), prisma.compteur.findMany({ orderBy: { cle: "asc" } }), prisma.journalAudit.count(), prisma.format.findMany({ select: { id: true, quantite: true, quantiteCamion: true, prixVenteCents: true }, orderBy: { id: "asc" } })]));
/** Prépare (rien ne doit bouger), puis confirme. */
async function faire(ctx: ContexteAgent, nom: string, args: Record<string, unknown>) {
  const avant = await photo();
  const p = await appel(ctx, nom, args);
  expect(p.erreur, p.texte).toBe(false);
  expect(p.d.statut, p.texte).toBe("A_CONFIRMER");
  expect(await photo()).toBe(avant);
  const c = await appel(ctx, "confirmer", { code: p.d.code_confirmation });
  expect(c.d.statut, c.texte).toBe("ENREGISTRE");
  return { recap: p.d.recapitulatif!, message: c.d.message!, code: p.d.code_confirmation!, suites: c.suites };
}
const stock = async (sku: string) => { const f = await prisma.format.findFirstOrThrow({ where: { sku } }); return [f.quantite, f.quantiteCamion]; };

beforeAll(async () => {
  for (const id of LISTE_ESPACES) await prisma.activite.upsert({ where: { id }, create: { id, nom: id }, update: {} });
  const s = await prisma.utilisateur.create({ data: { email: "samuel@agent-test", nom: "Samuel Test", role: "VENDEUR", motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }] } } });
  const r = await prisma.utilisateur.create({ data: { email: "raphael@agent-test", nom: "Raphaël Test", role: "VENDEUR", motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }] } } });
  jetonSamuel = (await creerCle(s.id, false, moi)).jeton;
  samuel = (await contexteDepuisJeton(jetonSamuel))!;
  raphael = (await contexteDepuisJeton((await creerCle(r.id, true, moi)).jeton))!;
  const produit = async (activiteId: string, code: string, libelle: string, formats: [string, number, number, number, number][]) => {
    const ref = await prisma.reference.create({ data: { activiteId, code, libelle } });
    for (const [l, ml, prix, q, cam] of formats) await prisma.format.create({ data: { activiteId, referenceId: ref.id, sku: `${code}-${ml}`, libelle: l, contenanceMl: ml, prixVenteCents: prix, quantite: q, quantiteCamion: cam } });
    return ref.id;
  };
  await produit("sansmarque", "AG-ALM", "Agalmeria", [["50 ml", 50, 6000, 20, 0], ["10 ml", 10, 1500, 20, 0]]);
  await produit("pm", "AG-KHA", "Agkhamrah", [["100 ml", 100, 4500, 30, 12]]);
  await produit("maya", "AG-DBL", "Agdouble", [["50 ml", 50, 9000, 5, 0]]);
  await produit("pm", "AG-DBLP", "Agdouble", [["50 ml", 50, 9000, 5, 5]]);
  for (const nom of ["Agsarah Martin", "Agsarah Petit"]) await prisma.client.create({ data: { activiteId: "pm", nom, nomNormalise: nom.toLowerCase(), telephone: nom.endsWith("Martin") ? "06 12 34 56 78" : null, email: nom.endsWith("Martin") ? "sarah.martin@test.fr" : null, note: "Rappeler au 07 11 22 33 44" } });
  await prisma.poste.create({ data: { activiteId: "sansmarque", libelle: "Agpublicité" } });
});

// Base partagée : d'autres fichiers vérifient des totaux de trésorerie et de dépenses.
afterAll(async () => {
  await prisma.mouvementTresorerie.deleteMany({ where: { auteurNom: { startsWith: "Muse de " } } });
  await prisma.depense.deleteMany({ where: { auteurNom: { startsWith: "Muse de " } } });
});

describe("clés", () => {
  it("une clé inconnue, coupée, ou d'un compte désactivé n'ouvre rien", async () => {
    expect(await contexteDepuisJeton(null)).toBeNull();
    expect(await contexteDepuisJeton("crm_faux")).toBeNull();
    const u = await prisma.utilisateur.create({ data: { email: "autre@agent-test", nom: "Autre", role: "VENDEUR", motDePasseHash: "x" } });
    const a = await creerCle(u.id, false, moi);
    const b = await creerCle(u.id, false, moi);
    expect(await contexteDepuisJeton(a.jeton)).toBeNull(); // remplacée
    const ctx = await contexteDepuisJeton(b.jeton);
    expect(ctx?.auteur.nom).toBe("Muse de Autre");
    await prisma.utilisateur.update({ where: { id: u.id }, data: { actif: false } });
    expect(await contexteDepuisJeton(b.jeton)).toBeNull();
    await prisma.utilisateur.update({ where: { id: u.id }, data: { actif: true } });
    await couperCle(ctx!.cleId, moi);
    expect(await contexteDepuisJeton(b.jeton)).toBeNull();
    // Le compte technique ne peut pas se connecter, et la base ne garde pas la clé en clair.
    expect(await prisma.utilisateur.findUniqueOrThrow({ where: { id: ctx!.auteur.id } })).toMatchObject({ actif: false });
    expect(JSON.stringify(await prisma.cleAgent.findMany())).not.toContain(b.jeton);
  });
});

describe("protocole", () => {
  it("présente ses consignes et ses outils ; les campagnes seulement à qui y a droit", async () => {
    const init = (await repondre({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, samuel)).reponse as { result: { protocolVersion: string; instructions: string } };
    expect(init.result.protocolVersion).toBe("2025-03-26");
    expect(init.result.instructions).toContain("Samuel Test");
    expect((await repondre({ jsonrpc: "2.0", method: "notifications/initialized" }, samuel)).reponse).toBeNull();
    const noms = async (c: ContexteAgent) => ((await repondre({ jsonrpc: "2.0", id: 2, method: "tools/list" }, c)).reponse as { result: { tools: { name: string; inputSchema: { type: string } }[] } }).result.tools;
    const s = await noms(samuel), r = await noms(raphael);
    expect(s.every((t) => t.inputSchema.type === "object")).toBe(true);
    expect(s.some((t) => /supprimer|compte|mot_de_passe|pin/.test(t.name))).toBe(false);
    expect(s.map((t) => t.name)).not.toContain("lancer_campagne");
    expect(r.map((t) => t.name)).toContain("lancer_campagne");
    expect((await appel(samuel, "lancer_campagne", { titre: "x", message: "y", groupe: "TOUS" })).erreur).toBe(true);
  });
});

describe("lecture", () => {
  it("tous les outils de lecture répondent, sans rien écrire", async () => {
    const avant = await photo();
    const args: Record<string, Record<string, unknown>> = { voir_vente: {}, voir_client: { client: "Agsarah Martin" }, chercher_clients: { recherche: "Agsarah" }, couts_de_revient: { espace: "sansmarque" }, parametres_depenses: { espace: "sansmarque" } };
    for (const o of OUTILS_LECTURE.filter((x) => x.nom !== "voir_vente")) {
      const r = await appel(samuel, o.nom, args[o.nom] ?? {});
      expect(r.erreur, `${o.nom} : ${r.texte}`).toBe(false);
    }
    expect(await photo()).toBe(avant);
  });
  it("masque téléphones et e-mails partout, mais retrouve un client par son numéro complet", async () => {
    const r = await appel(samuel, "voir_client", { client: "0612345678" });
    expect(r.texte).toContain("Agsarah Martin");
    expect(r.texte).toContain("06 •• •• •• 78");
    expect(r.texte).toContain("s•••@test.fr");
    expect(r.texte).not.toMatch(/34 ?56|sarah\.martin@|11 22 33/);
    expect((await appel(samuel, "chercher_clients", { recherche: "061234" })).d).toMatchObject({ total: 0 });
  });
});

describe("demande floue : le CRM renvoie les choix, il ne devine pas", () => {
  const base = { client: "client de passage", moyen_paiement: "carte" };
  it.each([
    ["plusieurs formats", { ...base, articles: [{ parfum: "Agalmeria" }] }, /Plusieurs articles[\s\S]*50 ml[\s\S]*10 ml|Plusieurs articles[\s\S]*10 ml[\s\S]*50 ml/],
    ["même nom dans deux espaces", { ...base, articles: [{ parfum: "Agdouble" }] }, /Maison Maya[\s\S]*Parfumerie Mobile|Parfumerie Mobile[\s\S]*Maison Maya/],
    ["parfum inconnu", { ...base, articles: [{ parfum: "Agalmira" }] }, /Aucun parfum[\s\S]*Agalmeria/],
    ["deux clientes", { ...base, client: "Agsarah", articles: [{ parfum: "Agkhamrah" }] }, /Plusieurs clients[\s\S]*Agsarah Martin[\s\S]*Agsarah Petit|Plusieurs clients[\s\S]*Agsarah Petit[\s\S]*Agsarah Martin/],
    ["paiement absent", { client: "client de passage", articles: [{ parfum: "Agkhamrah" }] }, /comment le client a payé/],
    ["date future", { ...base, date: ajouterJours(aujourdhui(), 1), articles: [{ parfum: "Agkhamrah" }] }, /futur/],
    ["champ inventé", { ...base, articles: [{ parfum: "Agkhamrah", prix: 30 }] }, /mal formée/],
    ["trop de décimales", { ...base, articles: [{ parfum: "Agkhamrah", prix_unitaire: 45.123 }] }, /Prix invalide/],
    ["stock insuffisant", { ...base, articles: [{ parfum: "Agdouble", espace: "maya", quantite: 6 }] }, /Stock insuffisant/],
  ])("%s", async (_n, args, attendu) => {
    const avant = await photo();
    const r = await appel(samuel, "enregistrer_vente", args);
    expect(r.erreur).toBe(true);
    expect(r.texte).toMatch(attendu);
    expect(await photo()).toBe(avant);
  });
});

describe("vente", () => {
  it("récapitule l'effet exact, enregistre au nom de Muse avec Samuel comme vendeur, une seule fois", async () => {
    const r = await faire(samuel, "enregistrer_vente", { client: "Agnouvelle Cliente", moyen_paiement: "carte", articles: [{ parfum: "agalmeria", format: "50", quantite: 2 }, { parfum: "Agkhamrah" }] });
    expect(r.recap.join("\n")).toMatch(/NOUVEAU CLIENT/);
    expect(r.recap).toContain("Stock Agalmeria 50 ml (Sans marque) : 20 → 18");
    expect(r.recap).toContain("Stock Agkhamrah 100 ml (Parfumerie Mobile) : camion 12 → 11");
    expect(r.recap.join("\n").replace(/[\u00a0\u202f]/g, " ")).toContain("Chiffre d'affaires : Parfumerie Mobile 45,00 €, Sans marque 120,00 €");
    const ventes = await prisma.vente.findMany({ where: { client: "Agnouvelle Cliente" }, include: { vendeur: true, auteur: true }, orderBy: { activiteId: "asc" } });
    expect(ventes.map((v) => [v.activiteId, v.montantCents, v.vendeur.nom, v.auteur.nom])).toEqual([["pm", 4500, "Samuel Test", "Muse de Samuel"], ["sansmarque", 12000, "Samuel Test", "Muse de Samuel"]]);
    const encore = await appel(samuel, "confirmer", { code: r.code });
    expect(encore.d.statut).toBe("DEJA_ENREGISTRE");
    expect(await prisma.vente.count({ where: { client: "Agnouvelle Cliente" } })).toBe(2);
  });
  it("deux confirmations simultanées : une seule vente", async () => {
    const p = await appel(samuel, "enregistrer_vente", { client: "Agsimultanée", moyen_paiement: "especes", articles: [{ parfum: "Agkhamrah" }] });
    const r = await Promise.all([1, 2, 3].map(() => appel(samuel, "confirmer", { code: p.d.code_confirmation })));
    expect(r.filter((x) => x.d.statut === "ENREGISTRE")).toHaveLength(1);
    expect(await prisma.vente.count({ where: { client: "Agsimultanée" } })).toBe(1);
  });
  it("le stock ou le prix a changé entre-temps : rien n'est écrit", async () => {
    const args = { client: "Agpérimé", moyen_paiement: "especes", articles: [{ parfum: "Agkhamrah" }] };
    const p = await appel(samuel, "enregistrer_vente", args);
    await prisma.format.updateMany({ where: { sku: "AG-KHA-100" }, data: { quantite: { decrement: 1 }, quantiteCamion: { decrement: 1 } } });
    const avant = await photo();
    const c = await appel(samuel, "confirmer", { code: p.d.code_confirmation });
    expect(c.texte).toMatch(/a changé/);
    expect(await photo()).toBe(avant);
    const q = await appel(samuel, "enregistrer_vente", args);
    await prisma.format.updateMany({ where: { sku: "AG-KHA-100" }, data: { prixVenteCents: 4600 } });
    expect((await appel(samuel, "confirmer", { code: q.d.code_confirmation })).texte).toMatch(/a changé/);
    await prisma.format.updateMany({ where: { sku: "AG-KHA-100" }, data: { prixVenteCents: 4500 } });
    expect(await prisma.vente.count({ where: { client: "Agpérimé" } })).toBe(0);
  });
  it("récapitulatif trop vieux, abandonné, ou d'une autre Muse : refusé", async () => {
    const args = { client: "Agrefus", moyen_paiement: "especes", articles: [{ parfum: "Agkhamrah" }] };
    const a = await appel(samuel, "enregistrer_vente", args);
    expect((await appel(raphael, "confirmer", { code: a.d.code_confirmation })).texte).toMatch(/inconnu/);
    await prisma.actionAgent.update({ where: { id: a.d.code_confirmation }, data: { expireLe: new Date(Date.now() - 1) } });
    expect((await appel(samuel, "confirmer", { code: a.d.code_confirmation })).texte).toMatch(/plus de 10 minutes/);
    const b = await appel(samuel, "enregistrer_vente", args);
    await appel(samuel, "abandonner", { code: b.d.code_confirmation });
    expect((await appel(samuel, "confirmer", { code: b.d.code_confirmation })).texte).toMatch(/plus valable/);
    expect(await prisma.vente.count({ where: { client: "Agrefus" } })).toBe(0);
  });
  it("modifier, régler, annuler", async () => {
    await faire(samuel, "enregistrer_vente", { client: "Agsuivi", non_payee: true, articles: [{ parfum: "Agkhamrah", quantite: 3 }] });
    const v = () => prisma.vente.findFirstOrThrow({ where: { client: "Agsuivi" } });
    const { numero } = await v();
    const avant = await stock("AG-KHA-100");
    const m = await faire(raphael, "modifier_vente", { numero, motif: "Erreur de quantité", lignes: [{ ligne: 1, quantite: 1 }] });
    expect(m.recap.join("\n")).toMatch(/quantité 3 → 1/);
    expect(await stock("AG-KHA-100")).toEqual([avant[0] + 2, avant[1] + 2]);
    await faire(samuel, "regler_vente", { numero, moyen: "virement" });
    expect(await v()).toMatchObject({ regleeLe: aujourdhui(), moyenPaiement: "VIREMENT", montantCents: 4500 });
    const a = await faire(samuel, "annuler_vente", { numero, motif: "Client a rendu", articles_revenus_en_stock: true });
    expect(a.recap.join("\n")).toMatch(/Remboursement/);
    expect((await v()).statut).toBe("ANNULEE");
    expect(await stock("AG-KHA-100")).toEqual([avant[0] + 3, avant[1] + 3]);
  });
});

describe("demande inhabituelle : rectification demandée", () => {
  it("bloque, puis n'accepte que la même demande clairement confirmée", async () => {
    const args = { client: "Agdouze", moyen_paiement: "carte", articles: [{ parfum: "Agalmeria", format: "10 ml", quantite: 12, prix_unitaire: 5 }] };
    const p = await appel(samuel, "enregistrer_vente", args);
    expect(p.d.statut).toBe("A_RECTIFIER");
    expect(p.d.valeurs_inhabituelles).toHaveLength(2);
    expect((await appel(samuel, "confirmer", { code: p.d.code_rectification })).erreur).toBe(true);
    const autre = await appel(samuel, "enregistrer_vente", { ...args, client: "Agautre", rectification_confirmee: p.d.code_rectification });
    expect(autre.d.statut).toBe("A_RECTIFIER");
    expect((await appel(samuel, "enregistrer_vente", { ...args, rectification_confirmee: "inventé" })).d.statut).toBe("A_RECTIFIER");
    const ok = await appel(samuel, "enregistrer_vente", { ...args, rectification_confirmee: p.d.code_rectification });
    expect(ok.d.statut).toBe("A_CONFIRMER");
    expect((await appel(samuel, "confirmer", { code: ok.d.code_confirmation })).d.statut).toBe("ENREGISTRE");
    expect(await prisma.vente.findFirstOrThrow({ where: { client: "Agdouze" } })).toMatchObject({ montantCents: 6000 });
  });
  it("signale une demande identique qui vient d'être enregistrée", async () => {
    const args = { client: "Agrépétée", moyen_paiement: "carte", articles: [{ parfum: "Agkhamrah" }] };
    await faire(samuel, "enregistrer_vente", args);
    const p = await appel(samuel, "enregistrer_vente", args);
    expect(p.d.statut).toBe("A_RECTIFIER");
    expect(p.d.valeurs_inhabituelles!.join()).toMatch(/deuxième fois/);
  });
  it("vieille date et gros montant", async () => {
    expect((await appel(samuel, "ajouter_mouvement_tresorerie", { type: "sortie", montant: 900, libelle: "Loyer" })).d.statut).toBe("A_RECTIFIER");
    expect((await appel(samuel, "ajouter_depense", { espace: "sansmarque", libelle: "Pub", montant: 20, poste: "agpub", date: ajouterJours(aujourdhui(), -30) })).d.statut).toBe("A_RECTIFIER");
    expect((await appel(samuel, "ajuster_stock", { parfum: "Agalmeria", format: "50", operation: "ajouter", quantite: 80, motif: "Livraison" })).d.statut).toBe("A_RECTIFIER");
  });
});

describe("le reste du quotidien", () => {
  it("clients : création et modification, l'ancien numéro reste masqué", async () => {
    await faire(samuel, "creer_client", { nom: "Agfiche", telephone: "0699887766" });
    const m = await faire(samuel, "modifier_client", { client: "Agfiche", telephone: "0611223399" });
    expect(m.recap.join()).toBe("Téléphone : 06 •• •• •• 66 → 0611223399");
    expect((await prisma.client.findFirstOrThrow({ where: { nom: "Agfiche" } })).telephone).toBe("0611223399");
  });
  it("stock, camion, lot, testeur", async () => {
    expect((await appel(samuel, "ajuster_stock", { parfum: "Agkhamrah", operation: "ajouter", quantite: 2, motif: "Retour" })).texte).toMatch(/camion ou du dépôt/);
    const [q, c] = await stock("AG-KHA-100");
    await faire(samuel, "ajuster_stock", { parfum: "Agkhamrah", operation: "stock_reel", quantite: c + 1, lieu: "camion", motif: "Comptage" });
    await faire(samuel, "charger_camion", { sens: "charger", articles: [{ parfum: "Agkhamrah", quantite: 2 }] });
    expect(await stock("AG-KHA-100")).toEqual([q + 1, c + 3]);
    const l = await faire(samuel, "receptionner_lot", { espace: "pm", articles: [{ parfum: "Agkhamrah", quantite: 10, cout_unitaire: "18,50" }], frais_communs: 10 });
    const lot = await prisma.lot.findFirstOrThrow({ where: { numero: /Lot (\S+)/.exec(l.message)![1] }, include: { lignes: true } });
    expect(lot.lignes[0].coutUnitaireCents).toBe(1950);
    await faire(samuel, "poser_testeur", { parfum: "Agkhamrah", emplacement: "Camion" });
    const t = await prisma.testeur.findFirstOrThrow({ where: { reference: { libelle: "Agkhamrah" } } });
    await faire(samuel, "enregistrer_vente", { client: "client de passage", moyen_paiement: "especes", articles: [{ parfum: "Agkhamrah", type: "decante", ml: 10, prix_unitaire: 8 }] });
    await faire(samuel, "finir_testeur", { testeur_id: t.id, remplacer: false });
  });
  it("catalogue et coûts", async () => {
    await faire(samuel, "creer_parfum", { espace: "Sans marque", nom: "Agnuit", code: "AG-NUI", format: "50 ml", contenance_ml: 50, sku: "AG-NUI-50", prix: 55, stock_depart: 4 });
    await faire(samuel, "ajouter_format", { parfum: "Agnuit", format: "10 ml", contenance_ml: 10, sku: "AG-NUI-10", prix: 14 });
    const p = await faire(samuel, "changer_prix", { parfum: "Agnuit", format: "50 ml", nouveau_prix: 60 });
    expect(p.recap[0].replace(/[\u00a0\u202f]/g, " ")).toBe("Prix de vente : 55,00 € → 60,00 €");
    await faire(samuel, "saisir_cout", { parfum: "Agnuit", format: "50 ml", cout: 4.5 });
    const c = await appel(samuel, "chercher_parfums", { recherche: "Agnuit" });
    expect(c.texte).toContain("4,50 € (coût de production saisi)");
  });
  it("dépenses et trésorerie : ajout, modification, annulation", async () => {
    await faire(samuel, "ajouter_depense", { espace: "sansmarque", libelle: "Agaffiches", montant: "120,00", poste: "agpublicite" });
    const d = await prisma.depense.findFirstOrThrow({ where: { libelle: "Agaffiches" } });
    await faire(samuel, "modifier_depense", { depense_id: d.id, montant: 130, motif: "Facture corrigée" });
    await faire(samuel, "annuler_depense", { depense_id: d.id, motif: "Doublon" });
    expect(await prisma.depense.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({ montantCents: 13000, statut: "ANNULEE" });
    await faire(samuel, "ajouter_mouvement_tresorerie", { type: "sortie", montant: 60, libelle: "Agessence" });
    const m = await prisma.mouvementTresorerie.findFirstOrThrow({ where: { libelle: "Agessence" } });
    await faire(samuel, "modifier_mouvement_tresorerie", { mouvement_id: m.id, montant: 65 });
    await faire(samuel, "annuler_mouvement_tresorerie", { mouvement_id: m.id, motif: "Erreur" });
    expect(await prisma.mouvementTresorerie.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ montantCents: 6500, annule: true });
  });
  it("fidélité : points, et une seule campagne par jour pour Raphaël", async () => {
    await programmeFidelite();
    const i = await inscrire({ prenom: "Agfid", nom: "Cliente", telephone: "06 55 44 33 22", email: "agfid@test.fr", accordMessages: true });
    const p = await faire(samuel, "ajouter_points", { carte: "Agfid Cliente", montant_achat: 40 });
    expect(p.recap.join()).toContain("+40 points, nouveau solde : 40");
    expect(p.suites).toEqual([{ carteId: i.carteId }]);
    const avant = await prisma.envoiFidelite.count();
    const c = await appel(raphael, "lancer_campagne", { titre: "Noël", message: "Passe nous voir", groupe: "TOUS" });
    expect(c.d.recapitulatif!.join()).toContain("Message : Passe nous voir");
    expect(await prisma.envoiFidelite.count()).toBe(avant);
    const fin = await appel(raphael, "confirmer", { code: c.d.code_confirmation });
    expect(fin.suites).toEqual([{ campagne: true }]);
    expect((await appel(raphael, "lancer_campagne", { titre: "Encore", message: "Une autre", groupe: "TOUS" })).texte).toMatch(/Une seule par jour/);
  });
});
