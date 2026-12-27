import { prisma, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { ErreurMetier } from "@/lib/services/resultat";
import { DECLENCHEURS, ESPACE_FIDELITE, estDeclencheur, type Declencheur, type Segment } from "./domaine";
import { dansPhrase, composer, heureConvenable, pointsEnCours, prochainPalier } from "./parcours";
import { diffuser } from "./canaux";
import { estOffre } from "./offres";

const MINUTE = 60_000;
const JOUR = 1440 * MINUTE;

type CarteScenario = { id: string; activiteId: string; accordMessages: boolean };

/**
 * Programme les messages des scénarios actifs d'un événement. Écrit dans la
 * file (EnvoiFidelite), dans la même transaction que l'événement : rien n'est
 * envoyé si l'événement est finalement annulé. `cle` identifie l'événement.
 */
export async function programmer(tx: Tx, carte: CarteScenario, declencheur: Declencheur, cle: string, contexte: { cadeau?: string; gagnes?: number; points?: number } = {}) {
  if (DECLENCHEURS[declencheur].marketing && !carte.accordMessages) return 0;
  const scenarios = await tx.scenarioFidelite.findMany({ where: { activiteId: carte.activiteId, declencheur, actif: true }, include: { etapes: { orderBy: { ordre: "asc" } } } });
  let n = 0;
  for (const s of scenarios) {
    if (declencheur === "PROCHE_PALIER" && (contexte.points ?? Infinity) > (s.seuil ?? 30)) continue;
    for (const e of s.etapes) {
      const cleUnique = `${cle}:${s.id}:${e.id}`;
      if (await tx.envoiFidelite.findUnique({ where: { cleUnique }, select: { id: true } })) continue;
      const figer = (m: string) => m.replaceAll("{cadeau}", contexte.cadeau ?? "{cadeau}").replaceAll("{gagnes}", contexte.gagnes === undefined ? "{gagnes}" : String(contexte.gagnes));
      await tx.envoiFidelite.create({
        data: { carteId: carte.id, scenarioId: s.id, declencheur, titre: figer(e.titre), message: figer(e.message), prevuLe: new Date(Date.now() + e.delaiMinutes * MINUTE), cleUnique },
      });
      n++;
    }
  }
  return n;
}

/** Retire de la file les relances devenues inutiles (achat fait, cadeau remis…). */
export async function annulerPrevus(tx: Tx, carteId: string, declencheurs: Declencheur[]) {
  await tx.envoiFidelite.updateMany({ where: { carteId, statut: "PREVU", declencheur: { in: declencheurs } }, data: { statut: "ANNULE" } });
}

/** Clients visés par une campagne. Seuls ceux qui ont accepté les messages en reçoivent. */
export async function cartesDuSegment(activiteId: string, segment: Segment) {
  const cartes = await prisma.carteFidelite.findMany({
    where: { activiteId, statut: "ACTIVE", accordMessages: true },
    select: { id: true, pointsTotal: true, pointsBase: true, dernierAchatLe: true, createdAt: true, _count: { select: { recompenses: { where: { statut: "DISPONIBLE" } } } } },
  });
  const paliers = await prisma.palierFidelite.findMany({ where: { programme: { activiteId }, actif: true } });
  const limite = new Date(Date.now() - 60 * JOUR);
  return cartes.filter((c) => {
    if (segment === "CADEAU_DISPONIBLE") return c._count.recompenses > 0;
    if (segment === "SANS_ACHAT") return !c.dernierAchatLe;
    if (segment === "INACTIFS_60") return (c.dernierAchatLe ?? c.createdAt) < limite;
    if (segment === "PROCHES") {
      const p = prochainPalier(Math.max(0, c.pointsTotal - c.pointsBase), paliers);
      return !!p && p.manquants < 50;
    }
    return true;
  });
}

/** Met en file un message pour tout un groupe de clients. L'envoi se fait ensuite (traiterFile). */
export async function lancerCampagne(segment: Segment, texte: { titre: string; message: string }, auteur: { id: string; nom: string }) {
  const cibles = await cartesDuSegment(ESPACE_FIDELITE, segment);
  if (!cibles.length) throw new ErreurMetier("Personne à prévenir dans ce groupe pour le moment.");
  return prisma.$transaction(async (tx) => {
    const c = await tx.campagneFidelite.create({ data: { activiteId: ESPACE_FIDELITE, ...texte, segment, total: cibles.length, auteurNom: auteur.nom } });
    await tx.envoiFidelite.createMany({ data: cibles.map((x) => ({ carteId: x.id, campagneId: c.id, ...texte, prevuLe: new Date(), cleUnique: `campagne:${c.id}:${x.id}` })) });
    await journaliser({ activiteId: ESPACE_FIDELITE, auteur, action: "fidelite.campagne", entite: "CampagneFidelite", entiteId: c.id, resume: `Notification « ${texte.titre} » envoyée à ${cibles.length} client(s)` }, tx);
    return { id: c.id, total: cibles.length };
  });
}

/** Clients sans achat depuis X jours : une seule relance par période d'inactivité. */
export async function detecterInactifs(maintenant = new Date()) {
  const scenarios = await prisma.scenarioFidelite.findMany({ where: { declencheur: "INACTIVITE", actif: true } });
  let n = 0;
  for (const activiteId of new Set(scenarios.map((s) => s.activiteId))) {
    const jours = Math.min(...scenarios.filter((s) => s.activiteId === activiteId).map((s) => s.seuil ?? 60));
    const limite = new Date(maintenant.getTime() - jours * JOUR);
    const cartes = await prisma.carteFidelite.findMany({
      where: { activiteId, statut: "ACTIVE", accordMessages: true, OR: [{ dernierAchatLe: { lt: limite } }, { dernierAchatLe: null, createdAt: { lt: limite } }] },
    });
    for (const c of cartes) {
      const depuis = (c.dernierAchatLe ?? c.createdAt).toISOString().slice(0, 10);
      n += await prisma.$transaction((tx) => programmer(tx, c, "INACTIVITE", `inactif:${c.id}:${depuis}`));
    }
  }
  return n;
}

/**
 * Envoie les messages arrivés à échéance. Chaque message est réservé avant
 * l'envoi (PREVU → EN_COURS) : deux exécutions simultanées n'envoient jamais
 * deux fois le même. `forcer` ignore les délais (bouton de test du CRM).
 */
export async function traiterFile(options: { forcer?: boolean; carteId?: string; limite?: number } = {}) {
  const maintenant = new Date();
  // Envoi interrompu (coupure du serveur) : signalé, jamais renvoyé à l'aveugle.
  await prisma.envoiFidelite.updateMany({ where: { statut: "EN_COURS", envoyeLe: { lt: new Date(maintenant.getTime() - 15 * MINUTE) } }, data: { statut: "ECHEC", erreur: "Envoi interrompu" } });
  const envois = await prisma.envoiFidelite.findMany({
    where: { statut: "PREVU", ...(options.carteId ? { carteId: options.carteId } : {}), ...(options.forcer ? {} : { prevuLe: { lte: maintenant } }) },
    include: { carte: { include: { recompenses: true } } },
    orderBy: { prevuLe: "asc" },
    take: options.limite ?? 200,
  });
  const paliers = new Map<string, { id: string; points: number; libelle: string }[]>();
  const bilan = { envoyes: 0, echecs: 0, reportes: 0, annules: 0 };
  for (const e of envois) {
    const marketing = !!e.campagneId || (!!e.declencheur && estDeclencheur(e.declencheur) && DECLENCHEURS[e.declencheur].marketing);
    if (e.carte.statut !== "ACTIVE" || (marketing && !e.carte.accordMessages)) {
      await prisma.envoiFidelite.updateMany({ where: { id: e.id, statut: "PREVU" }, data: { statut: "ANNULE" } });
      bilan.annules++;
      continue;
    }
    if (marketing && !e.campagneId && !options.forcer && !heureConvenable(maintenant)) {
      bilan.reportes++;
      continue;
    }
    const pris = await prisma.envoiFidelite.updateMany({ where: { id: e.id, statut: "PREVU" }, data: { statut: "EN_COURS", envoyeLe: new Date() } });
    if (pris.count === 0) continue;
    if (!paliers.has(e.carte.activiteId))
      paliers.set(e.carte.activiteId, await prisma.palierFidelite.findMany({ where: { programme: { activiteId: e.carte.activiteId }, actif: true } }));
    const points = pointsEnCours({ total: e.carte.pointsTotal, base: e.carte.pointsBase, tour: e.carte.tour });
    const prochain = prochainPalier(points, paliers.get(e.carte.activiteId)!);
    const valeurs = { prenom: e.carte.prenom, points, prochain: prochain ? dansPhrase(prochain.palier.libelle) : undefined, manquants: prochain?.manquants };
    const titre = composer(e.titre, valeurs);
    const message = composer(e.message, valeurs);
    // Texte définitif enregistré d'abord : la carte Apple le relit en base au moment du push.
    await prisma.envoiFidelite.update({ where: { id: e.id }, data: { titre, message } });
    await prisma.carteFidelite.update({ where: { id: e.carteId }, data: { majLe: new Date() } });
    const r = await diffuser(e.carteId, { id: e.id, titre, message, offre: estOffre(e) });
    await prisma.envoiFidelite.update({
      where: { id: e.id },
      data: { statut: "ENVOYE", envoyeLe: new Date(), canaux: r.canaux.join(","), erreur: r.erreurs.length ? r.erreurs.join(" ; ").slice(0, 300) : null },
    });
    if (r.erreurs.length) bilan.echecs++;
    bilan.envoyes++;
  }
  return bilan;
}
