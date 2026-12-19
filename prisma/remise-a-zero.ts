/**
 * Remise à zéro du 19/12/2026, appliquée UNE fois (repère « remise-a-zero.2026-12 »).
 *
 * Amari et Parfumerie Mobile : ventes, clients, trésorerie, dépenses, stocks,
 * séries et lots, testeurs, imports, parfums (références, formats, prix) et
 * registre de coûts d'Amari sont effacés.
 * Maison Maya : rien n'est effacé ; seul son stock passe à zéro (mouvement
 * d'ajustement tracé, séries vidées).
 *
 * Restent : comptes et accès, codes PIN, réglages, zones (Île-de-France et
 * Oise) et leurs créneaux, postes, détails, participants et leurs
 * pourcentages, coûts fixes, immobilisations (amortissements), boutiques.
 *
 * Crée ensuite l'espace « Sans marque » (repère « espace.sansmarque ») : copie
 * de la structure d'Amari (postes, détails et parts, participants, coûts
 * fixes, accès, code PIN), sans aucune donnée ni immobilisation.
 *
 * Usage local : npx tsx prisma/remise-a-zero.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { appliquerMouvement } from "../lib/services/stock";

const REPERE = "remise-a-zero.2026-12";
const REPERE_SANS_MARQUE = "espace.sansmarque";
const VIDES = ["amari", "pm"];

async function viderEspaces() {
  const dans = { in: VIDES };
  await prisma.$transaction(
    async (tx) => {
      const n: Record<string, number> = {};
      // Ventes (lignes, corrections et imputations aux lots suivent en cascade).
      n.operationsShopify = (await tx.operationSync.deleteMany({ where: { format: { activiteId: dans } } })).count;
      n.ventes = (await tx.vente.deleteMany({ where: { activiteId: dans } })).count;
      n.tresorerie = (await tx.mouvementTresorerie.deleteMany({ where: { activiteId: dans } })).count;
      n.clients = (await tx.client.deleteMany({ where: { activiteId: dans } })).count;
      n.depenses = (await tx.depense.deleteMany({ where: { activiteId: dans } })).count;
      // Stock, séries, testeurs, puis le catalogue lui-même.
      n.mouvements = (await tx.mouvementStock.deleteMany({ where: { format: { activiteId: dans } } })).count;
      n.testeurs = (await tx.testeur.deleteMany({ where: { activiteId: dans } })).count;
      n.lots = (await tx.lot.deleteMany({ where: { activiteId: dans } })).count;
      n.imports = (await tx.importLot.deleteMany({ where: { activiteId: dans } })).count;
      n.formats = (await tx.format.deleteMany({ where: { activiteId: dans } })).count;
      n.references = (await tx.reference.deleteMany({ where: { activiteId: dans } })).count;
      // Registre de coûts d'Amari (valeurs de démonstration). Celui de Maya (RDM) reste.
      n.composants = (await tx.composantMaya.deleteMany({ where: { activiteId: "amari" } })).count;
      n.faconnages = (await tx.faconnageMaya.deleteMany({ where: { activiteId: "amari" } })).count;
      n.parametres = (await tx.parametreMaya.deleteMany({ where: { activiteId: "amari" } })).count;
      n.journal = (await tx.journalAudit.deleteMany({ where: { activiteId: dans } })).count;
      // Numérotation des ventes et des lots repartie de 1.
      for (const e of VIDES) {
        await tx.compteur.deleteMany({ where: { OR: [{ cle: { startsWith: `vente-${e}-` } }, { cle: { startsWith: `lot-${e}-` } }] } });
      }
      console.log("Amari et Parfumerie Mobile vidés :", n);
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

/** Maison Maya : stock à zéro, par un ajustement tracé ; le reste ne bouge pas. */
async function stockMayaAZero() {
  const formats = await prisma.format.findMany({ where: { activiteId: "maya", quantite: { not: 0 } }, select: { id: true, quantite: true } });
  await prisma.$transaction(
    async (tx) => {
      for (const f of formats) {
        await appliquerMouvement(tx, { formatId: f.id, quantite: -f.quantite, type: "AJUSTEMENT", origine: "CRM", motif: "Remise à zéro du stock", politique: "AUTORISER" });
      }
      // Plus rien en stock : plus rien à puiser dans les séries.
      await tx.ligneLot.updateMany({ where: { lot: { activiteId: "maya" }, restant: { not: 0 } }, data: { restant: 0 } });
      await tx.format.updateMany({ where: { activiteId: "maya" }, data: { quantite: 0, quantiteCamion: 0 } });
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
  console.log(`Maison Maya : stock remis à zéro sur ${formats.length} format(s).`);
}

export async function remettreAZero() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  await viderEspaces();
  await stockMayaAZero();
  await prisma.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
}

/** Espace « Sans marque » : même structure qu'Amari, sans données. */
export async function creerSansMarque() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE_SANS_MARQUE } })) return;
  await prisma.$transaction(async (tx) => {
    const A = "amari";
    const S = "sansmarque";
    await tx.activite.upsert({
      where: { id: S },
      create: { id: S, nom: "Sans marque", description: "Autre projet, sur le modèle d'Amari : catalogue, ventes, dépenses, postes et parts.", ordre: 4 },
      update: {},
    });
    const postes = new Map<string, string>();
    for (const p of await tx.poste.findMany({ where: { activiteId: A } })) {
      postes.set(p.id, (await tx.poste.create({ data: { activiteId: S, libelle: p.libelle, actif: p.actif } })).id);
    }
    const participants = new Map<string, string>();
    for (const p of await tx.participant.findMany({ where: { activiteId: A } })) {
      participants.set(p.id, (await tx.participant.create({ data: { activiteId: S, nom: p.nom, partDefautBp: p.partDefautBp, actif: p.actif } })).id);
    }
    for (const d of await tx.detailPoste.findMany({ where: { activiteId: A }, include: { parts: true } })) {
      await tx.detailPoste.create({
        data: {
          activiteId: S,
          posteId: postes.get(d.posteId)!,
          libelle: d.libelle,
          note: d.note,
          actif: d.actif,
          parts: { create: d.parts.map((p) => ({ participantId: participants.get(p.participantId)!, pourcentageBp: p.pourcentageBp })) },
        },
      });
    }
    for (const c of await tx.coutFixe.findMany({ where: { activiteId: A } })) {
      await tx.coutFixe.create({ data: { activiteId: S, libelle: c.libelle, posteId: postes.get(c.posteId)!, montantCents: c.montantCents, periodicite: c.periodicite, actif: c.actif } });
    }
    // Les comptes qui ont accès à Amari ont aussi accès à « Sans marque ».
    for (const h of await tx.habilitation.findMany({ where: { activiteId: A } })) {
      await tx.habilitation.upsert({ where: { utilisateurId_activiteId: { utilisateurId: h.utilisateurId, activiteId: S } }, create: { utilisateurId: h.utilisateurId, activiteId: S }, update: {} });
    }
    const pin = await tx.reglage.findUnique({ where: { cle: `pin.${A}` } });
    if (pin) await tx.reglage.upsert({ where: { cle: `pin.${S}` }, create: { cle: `pin.${S}`, valeur: pin.valeur }, update: {} });
    if (!(await tx.boutique.findFirst({ where: { activiteId: S } }))) await tx.boutique.create({ data: { activiteId: S, nom: "Boutique Sans marque" } });
    await tx.reglage.create({ data: { cle: REPERE_SANS_MARQUE, valeur: new Date().toISOString() } });
    console.log(`Espace « Sans marque » créé : ${postes.size} poste(s), ${participants.size} participant(s).`);
  });
}

/**
 * Anciennes zones lyonnaises, désactivées depuis le passage en Île-de-France
 * et Oise : retirées le 19/12/2026 (repère « zones.lyon-retirees »), avec
 * leurs créneaux et fermetures. Île-de-France et Oise restent. Une vente
 * encore rattachée garde le libellé de sa zone.
 */
const ZONES_LYON = ["Lyon Presqu'île", "Lyon Part-Dieu", "Villeurbanne Gratte-Ciel", "Vénissieux Centre", "Bron", "Caluire-et-Cuire", "Oullins"];

export async function retirerZonesLyon() {
  const repere = "zones.lyon-retirees";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  await prisma.$transaction(async (tx) => {
    const zones = await tx.zone.findMany({ where: { activiteId: "pm", active: false, libelle: { in: ZONES_LYON } }, select: { id: true } });
    const ids = zones.map((z) => z.id);
    await tx.vente.updateMany({ where: { zoneId: { in: ids } }, data: { zoneId: null } });
    const n = (await tx.zone.deleteMany({ where: { id: { in: ids } } })).count;
    await tx.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
    console.log(`Zones lyonnaises retirées : ${n}.`);
  });
}

/**
 * Référence Maison Maya « Jasmin de Minuit » (MM-JAS), retirée à la demande
 * le 19/12/2026 (repère « reference.mm-jas-retiree ») : effacée avec ses
 * formats, mouvements, testeurs et lignes de séries. Si une vente la contient,
 * elle est seulement archivée, pour ne pas modifier les ventes passées.
 */
export async function retirerJasminDeMinuit() {
  const repere = "reference.mm-jas-retiree";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  await prisma.$transaction(async (tx) => {
    const ref = await tx.reference.findFirst({ where: { activiteId: "maya", code: "MM-JAS" }, include: { formats: { select: { id: true } } } });
    if (ref) {
      const formats = { in: ref.formats.map((f) => f.id) };
      if (await tx.ligneVente.count({ where: { formatId: formats } })) {
        await tx.format.updateMany({ where: { id: formats }, data: { etat: "ARCHIVE" } });
        await tx.reference.update({ where: { id: ref.id }, data: { etat: "ARCHIVE" } });
        console.log("Jasmin de Minuit : présente dans des ventes, archivée.");
      } else {
        await tx.operationSync.deleteMany({ where: { formatId: formats } });
        await tx.mouvementStock.deleteMany({ where: { formatId: formats } });
        await tx.testeur.deleteMany({ where: { referenceId: ref.id } });
        const lots = (await tx.ligneLot.findMany({ where: { formatId: formats }, select: { lotId: true } })).map((l) => l.lotId);
        await tx.ligneLot.deleteMany({ where: { formatId: formats } });
        // Une série qui ne contenait que ce parfum n'a plus de raison d'être.
        await tx.lot.deleteMany({ where: { id: { in: lots }, lignes: { none: {} } } });
        await tx.format.deleteMany({ where: { id: formats } });
        await tx.reference.delete({ where: { id: ref.id } });
        console.log("Jasmin de Minuit : référence effacée.");
      }
    }
    await tx.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
  });
}

/**
 * Maison Maya : commandes (ventes) et fiches clients effacées le 19/12/2026
 * (repère « maya.ventes-clients-effaces »), avec ce qui en découle :
 * règlements en trésorerie, sorties de stock liées, journal des ventes et des
 * clients. Le catalogue, le registre RDM et les séries restent. Puis
 * « Jasmin de Minuit », qui n'était gardée qu'à cause de ces ventes, est
 * effacée pour de bon.
 */
export async function effacerVentesClientsMaya() {
  const repere = "maya.ventes-clients-effaces";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  await prisma.$transaction(
    async (tx) => {
      const ventes = (await tx.vente.findMany({ where: { activiteId: "maya" }, select: { id: true } })).map((v) => v.id);
      const n: Record<string, number> = {};
      n.operationsShopify = (await tx.operationSync.deleteMany({ where: { venteId: { in: ventes } } })).count;
      n.mouvements = (await tx.mouvementStock.deleteMany({ where: { venteId: { in: ventes } } })).count;
      n.tresorerie = (await tx.mouvementTresorerie.deleteMany({ where: { activiteId: "maya", OR: [{ venteId: { not: null } }, { origine: "VENTE" }] } })).count;
      n.ventes = (await tx.vente.deleteMany({ where: { activiteId: "maya" } })).count;
      n.clients = (await tx.client.deleteMany({ where: { activiteId: "maya" } })).count;
      n.journal = (await tx.journalAudit.deleteMany({ where: { activiteId: "maya", entite: { in: ["Vente", "Client"] } } })).count;
      await tx.compteur.deleteMany({ where: { cle: { startsWith: "vente-maya-" } } });
      // Jasmin de Minuit, archivée faute de pouvoir toucher aux ventes : effacée.
      const ref = await tx.reference.findFirst({ where: { activiteId: "maya", code: "MM-JAS" }, include: { formats: { select: { id: true } } } });
      if (ref) {
        const formats = { in: ref.formats.map((f) => f.id) };
        await tx.operationSync.deleteMany({ where: { formatId: formats } });
        await tx.mouvementStock.deleteMany({ where: { formatId: formats } });
        await tx.testeur.deleteMany({ where: { referenceId: ref.id } });
        const lots = (await tx.ligneLot.findMany({ where: { formatId: formats }, select: { lotId: true } })).map((l) => l.lotId);
        await tx.ligneLot.deleteMany({ where: { formatId: formats } });
        await tx.lot.deleteMany({ where: { id: { in: lots }, lignes: { none: {} } } });
        await tx.format.deleteMany({ where: { id: formats } });
        await tx.reference.delete({ where: { id: ref.id } });
        n.jasmin = 1;
      }
      await tx.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
      console.log("Maison Maya, ventes et clients effacés :", n);
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  remettreAZero()
    .then(() => creerSansMarque())
    .then(() => retirerZonesLyon())
    .then(() => retirerJasminDeMinuit())
    .then(() => effacerVentesClientsMaya())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
