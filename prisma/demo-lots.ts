/**
 * Données de démonstration FICTIVES des lots, testeurs et amortissements :
 *  - Parfumerie Mobile : deux commandes de produits finis par marque, à des
 *    prix d'achat différents ; les ventes existantes sont rattachées à leurs
 *    lots dans l'ordre chronologique (FIFO) ;
 *  - Maison Maya et Amari : une série de production par format (jus,
 *    flaconnage, autres), puis des ventes tous canaux (Shopify, boutique,
 *    salons, revendeurs) et deux transferts vers la Parfumerie Mobile ;
 *  - testeurs sur les références les plus vendues ;
 *  - investissements de la Parfumerie Mobile amortis par Amari (camion, CRM…).
 *
 * Additif et idempotent : repère « demo.lots » dans les réglages.
 * Usage : npx tsx prisma/demo-lots.ts   (appelé par le seed et en production)
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { ajouterJours, aujourdhui } from "../lib/dates";
import { rentabiliteVente } from "../lib/calcul/vente";
import { consommerFifo, creerAmortissement, mettreEnPlaceTesteur, transfererVersPm } from "../lib/services/lots";
import { enregistrerVente } from "../lib/services/ventes";
import { estEspace, type EspaceId, type Role } from "../lib/domaine";
import type { UtilisateurCourant } from "../lib/auth/acces";

const REPERE = "demo.lots";

let graine = 20261129;
function alea() {
  graine = (graine * 1103515245 + 12345) % 2147483648;
  return graine / 2147483648;
}
function choix<T>(t: readonly T[]): T {
  return t[Math.floor(alea() * t.length)];
}

async function administrateur(): Promise<UtilisateurCourant | null> {
  const u =
    (await prisma.utilisateur.findUnique({ where: { email: "direction@crm.test" }, include: { habilitations: true } })) ??
    (await prisma.utilisateur.findFirst({ where: { actif: true, role: "ADMIN" }, orderBy: [{ gestionnaire: "desc" }, { createdAt: "asc" }], include: { habilitations: true } }));
  if (!u) return null;
  return { id: u.id, nom: u.nom, email: u.email, role: u.role as Role, gestionnaire: u.gestionnaire, prixModifiable: true, espaces: u.habilitations.map((h) => h.activiteId).filter(estEspace) };
}

async function numeroLot(espace: EspaceId, date: string) {
  const annee = date.slice(2, 4);
  const cle = `lot-${espace}-20${annee}`;
  const c = await prisma.compteur.upsert({ where: { cle }, create: { cle, valeur: 1 }, update: { valeur: { increment: 1 } } });
  return `L${espace === "pm" ? "P" : espace === "maya" ? "M" : "A"}${annee}-${String(c.valeur).padStart(3, "0")}`;
}

/** Ventes confirmées déjà sorties par format, avant une date. */
async function venduParFormat(espace: EspaceId) {
  const lignes = await prisma.ligneVente.findMany({ where: { vente: { activiteId: espace, statut: "CONFIRMEE" } }, select: { formatId: true, quantite: true, vente: { select: { dateVente: true } } } });
  return lignes;
}

/** Rattache après coup les ventes existantes à leurs lots, dans l'ordre chronologique. */
async function rattacherVentes(espace: EspaceId) {
  const lignes = await prisma.ligneVente.findMany({
    where: { vente: { activiteId: espace, statut: "CONFIRMEE" }, consommations: { none: {} } },
    include: { vente: { select: { id: true, dateVente: true, saisieLe: true, coutCommandeCents: true } } },
  });
  lignes.sort((a, b) => a.vente.dateVente.localeCompare(b.vente.dateVente) || a.vente.saisieLe.getTime() - b.vente.saisieLe.getTime());
  const ventes = new Set<string>();
  for (const l of lignes) {
    await prisma.$transaction(async (tx) => {
      const r = await consommerFifo(tx, l.formatId, l.quantite, { ligneVenteId: l.id }, l.coutUnitaireCents);
      if (r.lots) await tx.ligneVente.update({ where: { id: l.id }, data: { coutUnitaireCents: r.coutUnitaireCents, coutSource: r.coutUnitaireCents === null ? "ABSENT" : "LOT" } });
    });
    ventes.add(l.vente.id);
  }
  for (const id of ventes) {
    const v = await prisma.vente.findUniqueOrThrow({ where: { id }, include: { lignes: true } });
    const r = rentabiliteVente(v.lignes, v.coutCommandeCents);
    await prisma.vente.update({ where: { id }, data: { coutCents: r.coutCents, coutSource: r.coutSource } });
  }
  return lignes.length;
}

export async function enrichirLots() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) {
    console.log("Lots de démonstration déjà installés : rien à faire.");
    return;
  }
  const admin = await administrateur();
  if (!admin) {
    console.log("Aucun administrateur : lots de démonstration non installés.");
    return;
  }
  const auj = aujourdhui();
  const dateA = ajouterJours(auj, -50);
  const dateB = ajouterJours(auj, -15);

  // 1. Parfumerie Mobile : deux commandes par marque, la seconde un peu plus chère.
  const formatsPm = await prisma.format.findMany({ where: { activiteId: "pm" }, include: { reference: true } });
  const ventesPm = await venduParFormat("pm");
  const parMarque = new Map<string, typeof formatsPm>();
  for (const f of formatsPm) {
    const m = f.reference.marque ?? f.reference.famille ?? "Divers";
    if (m === "Maison Maya" || m === "Amari") continue;
    parMarque.set(m, [...(parMarque.get(m) ?? []), f]);
  }
  for (const [marque, formats] of parMarque) {
    const lignesA: { formatId: string; quantite: number; cout: number }[] = [];
    const lignesB: typeof lignesA = [];
    for (const f of formats) {
      const vendus = ventesPm.filter((l) => l.formatId === f.id);
      const total = f.quantite + vendus.reduce((a, l) => a + l.quantite, 0);
      if (total <= 0) continue;
      const avantB = vendus.filter((l) => l.vente.dateVente < dateB).reduce((a, l) => a + l.quantite, 0);
      const a = Math.min(total, avantB + Math.ceil((total - avantB) * 0.4));
      lignesA.push({ formatId: f.id, quantite: a, cout: Math.round(f.prixVenteCents * 0.38) });
      if (total - a > 0) lignesB.push({ formatId: f.id, quantite: total - a, cout: Math.round(f.prixVenteCents * 0.41) });
    }
    for (const [date, lignes, frais] of [[ajouterJours(dateA, -Math.floor(alea() * 6)), lignesA, 1500 + Math.floor(alea() * 2500)], [ajouterJours(dateB, -Math.floor(alea() * 4)), lignesB, 1200 + Math.floor(alea() * 2000)]] as const) {
      if (lignes.length === 0) continue;
      await prisma.lot.create({
        data: {
          activiteId: "pm",
          numero: await numeroLot("pm", date),
          type: "ACHAT",
          dateLot: date,
          fournisseur: `Distributeur ${marque}`,
          note: "Commande de démonstration (stock existant rattaché)",
          auteurNom: "Démo",
          // Frais déjà inclus dans le coût unitaire ci-dessous.
          lignes: { create: lignes.map((l) => ({ formatId: l.formatId, quantite: l.quantite, restant: l.quantite, coutAchatCents: l.cout, coutUnitaireCents: l.cout + Math.round(frais / lignes.reduce((s, x) => s + x.quantite, 0)) })) },
        },
      });
    }
  }
  const rattachees = await rattacherVentes("pm");

  // 2. Maya et Amari : une série de production par format, stock existant compris.
  for (const espace of ["maya", "amari"] as const) {
    const formats = await prisma.format.findMany({ where: { activiteId: espace }, include: { reference: true } });
    const vendus = await venduParFormat(espace);
    const lignes = formats
      .map((f) => {
        const q = f.quantite + vendus.filter((l) => l.formatId === f.id).reduce((a, l) => a + l.quantite, 0);
        const ml = f.contenanceMl ?? 50;
        // Deux marques de parfum : mêmes postes de coût, tarifs propres.
        const jus = Math.round(ml * (espace === "maya" ? 11 : 10));
        const flacon = espace === "maya" ? (ml >= 50 ? 106 : 87) : (ml >= 50 ? 135 : 90);
        const autres = espace === "maya" ? (ml >= 50 ? 250 : 120) : (ml >= 50 ? 210 : 110);
        return { formatId: f.id, quantite: q, jus, flacon, autres };
      })
      .filter((l) => l.quantite > 0);
    if (lignes.length === 0) continue;
    const date = ajouterJours(auj, -70);
    const frais = espace === "maya" ? 42000 : 9000;
    const unites = lignes.reduce((a, l) => a + l.quantite, 0);
    await prisma.lot.create({
      data: {
        activiteId: espace,
        numero: await numeroLot(espace, date),
        type: "PRODUCTION",
        dateLot: date,
        fournisseur: espace === "maya" ? "Atelier de Grasse" : "Atelier de Grasse (série Amari)",
        fraisCents: frais,
        note: "Série de démonstration (stock existant rattaché)",
        auteurNom: "Démo",
        lignes: {
          create: lignes.map((l) => ({
            formatId: l.formatId,
            quantite: l.quantite,
            restant: l.quantite,
            coutJusCents: l.jus,
            coutFlaconnageCents: l.flacon,
            coutAutresCents: l.autres,
            coutUnitaireCents: l.jus + l.flacon + l.autres + Math.round(frais / unites),
          })),
        },
      },
    });
    await rattacherVentes(espace);

    // Ventes de la marque, tous canaux, sur les 45 derniers jours.
    const clients = espace === "maya"
      ? ["Boutique Les Senteurs", "Inès B.", "Concept store Lumière", "Julien R.", "Parfumerie du Marais", "Claire D.", "Hôtel Le Royal"]
      : ["Marché de Noël Bellecour", "Léa F.", "Épicerie fine Tabac & Co", "Nicolas P.", "Salon Maison & Objet", "Sophie M."];
    for (let i = 0; i < (espace === "maya" ? 26 : 30); i++) {
      const dispo = await prisma.format.findMany({ where: { activiteId: espace, etat: "ACTIF", quantite: { gte: 3 } }, select: { id: true } });
      if (dispo.length === 0) break;
      const canal = choix(["SHOPIFY", "SHOPIFY", "SHOPIFY", "BOUTIQUE", "SALON", "B2B"] as const);
      const date = ajouterJours(auj, -Math.floor(alea() * 45));
      const f = choix(dispo);
      await enregistrerVente(
        {
          cleIdempotence: canal === "SHOPIFY" ? `shopify:demo-${espace}-${i}` : `demo-${espace}-${i}`,
          client: canal === "SHOPIFY" ? choix(["Camille L.", "Hugo T.", "Sarah K.", "Yasmine A.", "Paul V."]) : choix(clients),
          dateVente: date,
          canal,
          zoneId: null,
          zoneProvenance: "NON_RENSEIGNEE",
          lignes: [{ formatId: f.id, quantite: canal === "B2B" ? 3 : alea() < 0.75 ? 1 : 2, prixUnitaireCents: null }],
          regleeLe: canal === "B2B" && alea() < 0.5 ? null : date,
          moyenPaiement: canal === "SHOPIFY" ? "CARTE" : choix(["CARTE", "ESPECES", "VIREMENT"] as const),
          commentaire: canal === "SHOPIFY" ? `Commande Shopify #${1040 + i}` : undefined,
        },
        admin,
        { espace, depuisShopify: canal === "SHOPIFY" },
      );
    }
  }

  // 3. Transferts Maya / Amari → Parfumerie Mobile, puis quelques ventes terrain.
  const vendeur = await prisma.utilisateur.findUnique({ where: { email: "vendeur@crm.test" }, include: { habilitations: true } });
  for (const code of ["MM-JAS", "MM-ROY", "AA-FIG"]) {
    const f = await prisma.format.findFirst({ where: { reference: { code }, activiteId: { in: ["maya", "amari"] }, quantite: { gte: 6 } }, orderBy: { prixVenteCents: "desc" } });
    if (!f) continue;
    await transfererVersPm({ formatSourceId: f.id, quantite: 5, dateLot: ajouterJours(auj, -12), note: "Réassort du camion" }, admin);
    const cible = await prisma.format.findFirst({ where: { activiteId: "pm", reference: { code } } });
    if (!cible) continue;
    for (let k = 0; k < 2; k++) {
      const date = ajouterJours(auj, -Math.floor(alea() * 10));
      await enregistrerVente(
        { cleIdempotence: `demo-transfert-${code}-${k}`, sourceStock: "DEPOT", client: choix(["Client de passage", "Mme Roux", "M. Haddad"]), dateVente: date, canal: "TERRAIN", zoneId: null, zoneProvenance: "NON_RENSEIGNEE", lignes: [{ formatId: cible.id, quantite: 1, prixUnitaireCents: null }], regleeLe: date, moyenPaiement: "CARTE" },
        vendeur ? { id: vendeur.id, nom: vendeur.nom, email: vendeur.email, role: "VENDEUR", gestionnaire: false, prixModifiable: false, espaces: ["pm"] } : admin,
      );
    }
  }

  // 4. Testeurs sur les références les plus vendues de chaque activité.
  for (const [espace, nb, emplacements] of [["pm", 8, ["Camion", "Marché Croix-Rousse", "Présentoir Bellecour"]], ["maya", 3, ["Boutique", "Salon"]], ["amari", 2, ["Stand marché"]]] as const) {
    const ventes = await prisma.ligneVente.groupBy({ by: ["formatId"], where: { vente: { activiteId: espace, statut: "CONFIRMEE" } }, _sum: { quantite: true }, orderBy: { _sum: { quantite: "desc" } }, take: nb * 2 });
    let poses = 0;
    for (const v of ventes) {
      if (poses >= nb) break;
      const f = await prisma.format.findUnique({ where: { id: v.formatId } });
      if (!f || f.quantite < 2) continue;
      await mettreEnPlaceTesteur(espace, { formatId: f.id, date: ajouterJours(auj, -40 + poses * 3), emplacement: choix(emplacements), note: null }, admin);
      poses++;
    }
  }

  // 5. Investissements de la Parfumerie Mobile, amortis par la marge d'Amari.
  for (const a of [
    { libelle: "Création du CRM et du site", montantCents: 240000, dateDebut: ajouterJours(auj, -90), note: "2 000 € en espèces + 400 € réglés en parfums" },
    { libelle: "Achat du camion", montantCents: 480000, dateDebut: ajouterJours(auj, -60), note: "Camion de la Parfumerie Mobile, acheté d'occasion" },
    { libelle: "Aménagement du camion", montantCents: 65000, dateDebut: ajouterJours(auj, -40), note: "Étagères, éclairage et présentoirs" },
  ]) {
    await creerAmortissement("amari", { ...a, posteId: null }, admin);
  }

  await prisma.reglage.create({ data: { cle: REPERE, valeur: auj } });
  console.log(`Lots de démonstration installés : ${rattachees} ligne(s) de vente rattachée(s) à leurs lots.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  enrichirLots()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
