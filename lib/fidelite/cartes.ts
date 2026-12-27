import { randomBytes } from "node:crypto";
import { prisma, estDoublon, type Tx } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { estClientDePassage, normaliserNomClient } from "@/lib/calcul/clients";
import type { EspaceId } from "@/lib/domaine";
import { SAISIES_MOBILE } from "@/lib/ventes-mobile";
import { ErreurMetier } from "@/lib/services/resultat";
import { DECLENCHEURS, ESPACE_FIDELITE, PALIERS_DEFAUT, SCENARIOS_DEFAUT, type Declencheur } from "./domaine";
import { annulerPrevus, programmer } from "./messages";
import { dansPhrase, avancer, lireNumero, normaliserTelephone, numeroDepuisOctets, pointsEnCours, pointsPourMontant, prochainPalier, trier } from "./parcours";

type Auteur = { id: string; nom: string } | null;

/** Programme de l'espace, créé avec les paliers et scénarios proposés à la première lecture. */
export async function programmeFidelite(activiteId: string = ESPACE_FIDELITE) {
  const lire = () => prisma.programmeFidelite.findUnique({ where: { activiteId }, include: { paliers: { orderBy: { points: "asc" } } } });
  const existant = await lire();
  if (existant) return existant;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.programmeFidelite.create({ data: { activiteId, paliers: { create: PALIERS_DEFAUT } } });
      for (const s of SCENARIOS_DEFAUT)
        await tx.scenarioFidelite.create({
          data: { activiteId, nom: s.nom, declencheur: s.declencheur, seuil: s.seuil ?? DECLENCHEURS[s.declencheur].seuil?.defaut ?? null, etapes: { create: s.etapes.map((e, ordre) => ({ ...e, ordre })) } },
        });
    });
  } catch (e) {
    // Deux premières visites simultanées : l'autre a créé le programme.
    if (!estDoublon(e)) throw e;
  }
  return (await lire())!;
}

/** `accordMessages` : offres activées d'office à l'inscription. `accordMessagesLe` ne date que le choix fait par le client lui-même sur sa carte. */
export type SaisieInscription = { prenom: string; nom: string; telephone: string; email: string; accordMessages: boolean };
export type IssueInscription = { statut: "creee" | "existe"; carteId: string; jeton: string };

function validerInscription(s: SaisieInscription) {
  const propre = (v: string) => v.trim().replace(/\s+/g, " ");
  const prenom = propre(s.prenom);
  const nom = propre(s.nom);
  const email = s.email.trim().toLowerCase();
  const telephone = normaliserTelephone(s.telephone);
  const champs: Record<string, string> = {};
  const nomValide = (v: string) => v.length >= 1 && v.length <= 60 && /\p{L}/u.test(v) && !/[<>{}[\]\\/@:]/.test(v);
  if (!nomValide(prenom)) champs.prenom = "Indique ton prénom.";
  if (!nomValide(nom)) champs.nom = "Indique ton nom.";
  if (!telephone) champs.telephone = "Numéro de téléphone invalide.";
  if (email.length > 160 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) champs.email = "Adresse e-mail invalide.";
  if (!champs.nom && !champs.prenom && estClientDePassage(`${prenom} ${nom}`)) champs.nom = "Indique ton nom.";
  if (Object.keys(champs).length) throw new ErreurMetier("Certains champs sont à corriger.", champs);
  return { prenom, nom, email, telephone: telephone! };
}

/**
 * Fiche client de la nouvelle carte : même téléphone ou e-mail, sinon même nom
 * si la fiche n'a aucune coordonnée, sinon une nouvelle fiche. Un homonyme
 * dont les coordonnées diffèrent n'est jamais rattaché à la fiche d'un autre.
 */
async function ficheDeCarte(tx: Tx, activiteId: string, s: { prenom: string; nom: string; telephone: string; email: string }) {
  const complet = `${s.prenom} ${s.nom}`;
  const libres = await tx.client.findMany({ where: { activiteId, carte: null, OR: [{ telephone: { not: null } }, { email: s.email }] } });
  const parContact = libres.find((c) => normaliserTelephone(c.telephone) === s.telephone) ?? libres.find((c) => c.email?.toLowerCase() === s.email);
  if (parContact)
    return tx.client.update({ where: { id: parContact.id }, data: { telephone: parContact.telephone ?? s.telephone, email: parContact.email ?? s.email } });
  const memeNom = await tx.client.findUnique({ where: { activiteId_nomNormalise: { activiteId, nomNormalise: normaliserNomClient(complet) } }, include: { carte: true } });
  if (!memeNom) return tx.client.create({ data: { activiteId, nom: complet, nomNormalise: normaliserNomClient(complet), telephone: s.telephone, email: s.email } });
  if (!memeNom.carte && !memeNom.telephone && !memeNom.email) return tx.client.update({ where: { id: memeNom.id }, data: { telephone: s.telephone, email: s.email } });
  // Homonyme : les noms de fiche sont uniques, on distingue par la fin du téléphone.
  for (const fin of [s.telephone.slice(-4), s.telephone.slice(-6), s.telephone]) {
    const nom = `${complet} (${fin})`;
    const nomNormalise = normaliserNomClient(nom);
    if (!(await tx.client.findUnique({ where: { activiteId_nomNormalise: { activiteId, nomNormalise } } })))
      return tx.client.create({ data: { activiteId, nom, nomNormalise, telephone: s.telephone, email: s.email } });
  }
  throw new ErreurMetier("Cette fiche existe déjà.");
}

/** Crée la carte (site ou CRM). Un téléphone ou un e-mail déjà inscrit renvoie « existe ». */
export async function inscrire(saisie: SaisieInscription, options: { source?: "SITE" | "CRM"; auteur?: Auteur; activiteId?: EspaceId } = {}): Promise<IssueInscription> {
  const activiteId = options.activiteId ?? ESPACE_FIDELITE;
  const s = validerInscription(saisie);
  const programme = await programmeFidelite(activiteId);
  if (!programme.actif) throw new ErreurMetier("Le programme de fidélité est fermé pour le moment.");
  const deja = () => prisma.carteFidelite.findFirst({ where: { activiteId, OR: [{ telephoneNormalise: s.telephone }, { email: s.email }] } });
  const existante = await deja();
  if (existante) return { statut: "existe", carteId: existante.id, jeton: existante.jeton };
  try {
    return await prisma.$transaction(async (tx) => {
      const fiche = await ficheDeCarte(tx, activiteId, s);
      const carte = await tx.carteFidelite.create({
        data: {
          activiteId, clientId: fiche.id, numero: numeroDepuisOctets(randomBytes(8)), jeton: randomBytes(24).toString("base64url"),
          prenom: s.prenom, nom: s.nom, telephone: saisie.telephone.trim(), telephoneNormalise: s.telephone, email: s.email,
          accordMessages: saisie.accordMessages, source: options.source ?? "SITE",
        },
      });
      if (programme.bonusBienvenue > 0)
        await crediter(tx, carte.id, programme.bonusBienvenue, { type: "BIENVENUE", libelle: "Cadeau de bienvenue", cleUnique: `bienvenue:${carte.id}`, auteur: options.auteur ?? null });
      await programmer(tx, carte, "INSCRIPTION", `inscription:${carte.id}`);
      await journaliser({ activiteId, auteur: options.auteur, action: "fidelite.inscription", entite: "CarteFidelite", entiteId: carte.id, resume: `Carte de fidélité ${carte.numero} créée (${options.source === "CRM" ? "CRM" : "site"})` }, tx);
      return { statut: "creee" as const, carteId: carte.id, jeton: carte.jeton };
    });
  } catch (e) {
    if (estDoublon(e)) {
      const c = await deja();
      if (c) return { statut: "existe", carteId: c.id, jeton: c.jeton };
    }
    throw e;
  }
}

/** Panier de plusieurs ventes : seule la dernière créditée écrit au client, avec les points de toutes. */
type AnnoncePoints = { silencieux?: boolean; dejaGagnes?: number };

/**
 * Ajoute ou retire des points, débloque ou retire les cadeaux correspondants et
 * programme les messages. Idempotent par `cleUnique`. Un cadeau déjà remis au
 * client n'est jamais repris.
 */
export async function crediter(tx: Tx, carteId: string, points: number, m: { type: string; libelle: string; cleUnique: string; venteId?: string | null; auteur?: Auteur } & AnnoncePoints) {
  // Écriture d'abord : en PostgreSQL, elle verrouille la carte pendant le calcul.
  const c = await tx.carteFidelite.update({ where: { id: carteId }, data: { majLe: new Date() } });
  if (points === 0 || (await tx.mouvementPoints.findUnique({ where: { cleUnique: m.cleUnique }, select: { id: true } }))) return null;
  const paliers = await tx.palierFidelite.findMany({ where: { programme: { activiteId: c.activiteId }, actif: true } });
  const r = avancer({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour }, points, paliers);
  await tx.mouvementPoints.create({ data: { carteId, type: m.type, points: r.total - c.pointsTotal, libelle: m.libelle, cleUnique: m.cleUnique, venteId: m.venteId ?? null, auteurNom: m.auteur?.nom ?? null } });
  await tx.carteFidelite.update({
    where: { id: carteId },
    data: { pointsTotal: r.total, pointsBase: r.base, tour: r.tour, ...(m.type === "ACHAT" && points > 0 ? { dernierAchatLe: new Date() } : {}) },
  });
  const enCours = pointsEnCours(r);
  const contexte = { gagnes: points + (m.dejaGagnes ?? 0), points: undefined as number | undefined };

  if (points > 0) {
    if (m.type === "ACHAT") {
      await annulerPrevus(tx, carteId, ["PANIER_SITE", "INACTIVITE", "PROCHE_PALIER"]);
      if (!m.silencieux) await programmer(tx, c, "ACHAT", `achat:${m.cleUnique}`, contexte);
    }
    const existantes = await tx.recompenseFidelite.findMany({ where: { carteId } });
    for (const { palier, tour } of r.acquis) {
      const e = existantes.find((x) => x.palierId === palier.id && x.tour === tour);
      if (e && e.statut !== "RETIREE") continue;
      // Palier ajouté après coup sous des points déjà acquis au même tour : débloqué aussi.
      const rec = e
        ? await tx.recompenseFidelite.update({ where: { id: e.id }, data: { statut: "DISPONIBLE", debloqueeLe: new Date() } })
        : await tx.recompenseFidelite.create({ data: { carteId, palierId: palier.id, tour, libelle: palier.libelle, icone: palier.icone, points: palier.points } });
      await programmer(tx, c, "PALIER_ATTEINT", `palier:${rec.id}`, { cadeau: dansPhrase(palier.libelle) });
    }
    const suivant = prochainPalier(enCours, paliers);
    if (suivant && !m.silencieux) await programmer(tx, c, "PROCHE_PALIER", `proche:${carteId}:${suivant.palier.id}:${r.tour}`, { points: suivant.manquants });
  } else {
    await tx.recompenseFidelite.updateMany({
      where: { carteId, statut: "DISPONIBLE", OR: [{ tour: { gt: r.tour } }, { tour: r.tour, points: { gt: enCours } }] },
      data: { statut: "RETIREE" },
    });
    if (!(await tx.recompenseFidelite.count({ where: { carteId, statut: "DISPONIBLE" } }))) await annulerPrevus(tx, carteId, ["PALIER_ATTEINT"]);
  }
  return { points: enCours, gagnes: r.total - c.pointsTotal };
}

/**
 * Met les points d'une vente en accord avec elle : création, correction,
 * annulation ou changement de client. Appelé dans la transaction de la vente ;
 * sans carte, ne fait rien.
 */
export async function alignerPointsVente(tx: Tx, venteId: string, auteur: Auteur = null, annonce: AnnoncePoints = {}) {
  const v = await tx.vente.findUnique({ where: { id: venteId }, include: { points: true, fiche: { include: { carte: true } } } });
  // Commande du site : ses points suivent le montant payé (commandes-site.ts), jamais les deux.
  if (!v || v.canal === "SHOPIFY") return null;
  const carte = v.fiche?.carte ?? null;
  if (!carte && v.points.length === 0) return null;
  const programme = await tx.programmeFidelite.findUnique({ where: { activiteId: carte?.activiteId ?? v.activiteId } });
  const attribues = new Map<string, number>();
  for (const p of v.points) attribues.set(p.carteId, (attribues.get(p.carteId) ?? 0) + p.points);
  const cible = v.statut === "CONFIRMEE" && programme ? pointsPourMontant(v.montantCents, programme.pointsParEuro) : 0;
  let resultat: { carteId: string; points: number; gagnes: number } | null = null;
  // Client retiré ou remplacé : ses points repartent.
  for (const [carteId, points] of attribues)
    if (carteId !== carte?.id && points !== 0)
      await crediter(tx, carteId, -points, { type: v.statut === "ANNULEE" ? "ANNULATION" : "CORRECTION", libelle: `Vente ${v.numero}`, cleUnique: `vente:${v.id}:${v.points.length}:${carteId}`, venteId, auteur });
  if (carte) {
    const ecart = cible - (attribues.get(carte.id) ?? 0);
    // Programme en pause ou carte bloquée : aucun gain nouveau, mais les retraits passent.
    if (ecart !== 0 && (ecart < 0 || (programme?.actif && carte.statut === "ACTIVE"))) {
      const premier = !v.points.some((p) => p.carteId === carte.id);
      const r = await crediter(tx, carte.id, ecart, {
        type: v.statut === "ANNULEE" ? "ANNULATION" : premier ? "ACHAT" : "CORRECTION",
        libelle: `Achat ${v.numero}`, cleUnique: `vente:${v.id}:${v.points.length}`, venteId, auteur, ...annonce,
      });
      if (r) resultat = { carteId: carte.id, ...r };
    }
  }
  return resultat;
}

/** Carte lue par le vendeur, avec les ventes récentes qui n'ont pas encore donné de points. */
export async function lireCarteScannee(brut: string, activiteId: string = ESPACE_FIDELITE) {
  const numero = lireNumero(brut);
  if (!numero) throw new ErreurMetier("Ce QR code n'est pas une carte RDM.");
  const c = await prisma.carteFidelite.findUnique({ where: { numero }, include: { recompenses: { where: { statut: "DISPONIBLE" }, orderBy: { points: "asc" } }, client: true } });
  if (!c || c.activiteId !== activiteId) throw new ErreurMetier("Carte introuvable.");
  if (c.statut !== "ACTIVE") throw new ErreurMetier("Cette carte est bloquée.");
  const programme = await programmeFidelite(activiteId);
  const paliers = trier(programme.paliers.filter((p) => p.actif));
  const points = pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour });
  const depuis = new Date(Date.now() - 2 * 86_400_000);
  const ventes = await prisma.vente.findMany({
    where: { AND: [activiteId === ESPACE_FIDELITE ? SAISIES_MOBILE : { activiteId }], statut: "CONFIRMEE", canal: { not: "SHOPIFY" }, saisieLe: { gte: depuis }, points: { none: {} }, OR: [{ clientId: null }, { clientId: c.clientId }, { fiche: { carte: null } }] },
    include: { lignes: { select: { quantite: true, referenceLibelle: true } } },
    orderBy: { saisieLe: "desc" },
    take: 6,
  });
  return {
    id: c.id, numero: c.numero, prenom: c.prenom, nom: c.nom, clientId: c.clientId, clientNom: c.client.nom, points, tour: c.tour,
    pointsParEuro: programme.pointsParEuro,
    paliers: paliers.map((p) => ({ id: p.id, points: p.points, libelle: p.libelle, icone: p.icone })),
    recompenses: c.recompenses.map((r) => ({ id: r.id, libelle: r.libelle, icone: r.icone })),
    ventes: ventes.map((v) => ({ id: v.id, numero: v.numero, client: v.client, montantCents: v.montantCents, saisieLe: v.saisieLe.toISOString(), articles: v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle}`).join(", ") })),
  };
}
export type CarteScannee = Awaited<ReturnType<typeof lireCarteScannee>>;

/** Carte donnée dans l'adresse (« Nouvelle vente » après un scan) ; ignorée si elle ne vaut rien. */
export async function carteDepuisLien(numero: string | undefined): Promise<CarteScannee | null> {
  if (!numero) return null;
  return lireCarteScannee(numero).catch((e) => {
    if (e instanceof ErreurMetier) return null;
    throw e;
  });
}

async function carteActive(tx: Tx, id: string) {
  const c = await tx.carteFidelite.findUnique({ where: { id } });
  if (!c || c.activiteId !== ESPACE_FIDELITE) throw new ErreurMetier("Carte introuvable.");
  if (c.statut !== "ACTIVE") throw new ErreurMetier("Cette carte est bloquée.");
  return c;
}

/** Rattache une vente déjà enregistrée à la carte scannée : client et points. */
export async function rattacherVente(carteId: string, venteId: string, auteur: NonNullable<Auteur>) {
  return prisma.$transaction(async (tx) => {
    const c = await carteActive(tx, carteId);
    const v = await tx.vente.findFirst({ where: { id: venteId, ...(c.activiteId === ESPACE_FIDELITE ? SAISIES_MOBILE : { activiteId: c.activiteId }) }, include: { points: { select: { id: true } }, fiche: { include: { carte: true } } } });
    if (!v) throw new ErreurMetier("Vente introuvable.");
    if (v.statut !== "CONFIRMEE") throw new ErreurMetier("Cette vente est annulée.");
    if (v.canal === "SHOPIFY") throw new ErreurMetier("Les commandes du site donnent leurs points toutes seules.");
    if (v.points.length || (v.fiche?.carte && v.fiche.carte.id !== carteId)) throw new ErreurMetier("Cette vente a déjà donné des points.");
    if (v.clientId !== c.clientId) {
      const fiche = await tx.client.findUniqueOrThrow({ where: { id: c.clientId } });
      await tx.vente.update({ where: { id: venteId }, data: { clientId: c.clientId, client: fiche.nom } });
    }
    const r = await alignerPointsVente(tx, venteId, auteur);
    if (!r) throw new ErreurMetier("Aucun point à ajouter pour cette vente.");
    await journaliser({ activiteId: c.activiteId, auteur, action: "fidelite.points", entite: "CarteFidelite", entiteId: carteId, resume: `${r.gagnes} points pour la vente ${v.numero} (${c.numero})` }, tx);
    return r;
  });
}

/** Points pour un achat qui n'est pas dans le CRM : montant saisi par le vendeur. */
export async function crediterMontant(carteId: string, montantCents: number | null, cle: string, auteur: NonNullable<Auteur>) {
  if (montantCents === null || montantCents <= 0) throw new ErreurMetier("Montant invalide.", { montant: "Indique un montant, ex. 45,90." });
  if (montantCents > 500_000) throw new ErreurMetier("Montant trop élevé.", { montant: "5 000 € au maximum par achat." });
  if (cle.length < 8) throw new ErreurMetier("Tentative invalide.");
  return prisma.$transaction(async (tx) => {
    const c = await carteActive(tx, carteId);
    const programme = await tx.programmeFidelite.findUniqueOrThrow({ where: { activiteId: c.activiteId } });
    if (!programme.actif) throw new ErreurMetier("Le programme de fidélité est en pause.");
    const points = pointsPourMontant(montantCents, programme.pointsParEuro);
    if (points === 0) throw new ErreurMetier("Ce montant ne donne aucun point.");
    const r = await crediter(tx, carteId, points, { type: "ACHAT", libelle: `Achat de ${(montantCents / 100).toFixed(2).replace(".", ",")} €`, cleUnique: `montant:${carteId}:${cle}`, auteur });
    if (!r) throw new ErreurMetier("Ces points ont déjà été ajoutés.");
    await journaliser({ activiteId: c.activiteId, auteur, action: "fidelite.points", entite: "CarteFidelite", entiteId: carteId, resume: `${points} points ajoutés à ${c.numero}`, details: { montantCents } }, tx);
    return r;
  });
}

/** Le vendeur remet le cadeau : il ne peut l'être qu'une fois. */
export async function remettreRecompense(recompenseId: string, auteur: NonNullable<Auteur>) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.recompenseFidelite.findUnique({ where: { id: recompenseId }, include: { carte: true } });
    if (!r) throw new ErreurMetier("Cadeau introuvable.");
    await carteActive(tx, r.carteId);
    const pris = await tx.recompenseFidelite.updateMany({ where: { id: recompenseId, statut: "DISPONIBLE" }, data: { statut: "REMISE", remiseLe: new Date(), remisePar: auteur.nom } });
    if (pris.count === 0) throw new ErreurMetier("Ce cadeau a déjà été remis.");
    await tx.carteFidelite.update({ where: { id: r.carteId }, data: { majLe: new Date() } });
    if (!(await tx.recompenseFidelite.count({ where: { carteId: r.carteId, statut: "DISPONIBLE" } }))) await annulerPrevus(tx, r.carteId, ["PALIER_ATTEINT"]);
    await programmer(tx, r.carte, "RECOMPENSE_REMISE", `remise:${r.id}`, { cadeau: dansPhrase(r.libelle) });
    await journaliser({ activiteId: r.carte.activiteId, auteur, action: "fidelite.cadeau", entite: "CarteFidelite", entiteId: r.carteId, resume: `Cadeau remis : ${r.libelle} (${r.carte.numero})` }, tx);
    return { carteId: r.carteId, libelle: r.libelle };
  });
}

/** Ajustement manuel par un administrateur, avec motif. */
export async function ajusterPoints(carteId: string, points: number, motif: string, auteur: NonNullable<Auteur>) {
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 10_000) throw new ErreurMetier("Nombre de points invalide.", { points: "Un nombre entier, de 1 à 10 000." });
  if (motif.length < 3) throw new ErreurMetier("Le motif est obligatoire.", { motif: "Motif obligatoire." });
  return prisma.$transaction(async (tx) => {
    const c = await carteActive(tx, carteId);
    const r = await crediter(tx, carteId, points, { type: "AJUSTEMENT", libelle: motif.slice(0, 120), cleUnique: `ajustement:${randomBytes(12).toString("hex")}`, auteur });
    await journaliser({ activiteId: c.activiteId, auteur, action: "fidelite.ajustement", entite: "CarteFidelite", entiteId: carteId, resume: `${points > 0 ? "+" : ""}${points} points sur ${c.numero}`, motif }, tx);
    return r!;
  });
}

/** Événement venu du site : article mis au panier. Une relance par jour au plus. */
export async function evenementSite(jeton: string, type: Declencheur) {
  if (type !== "PANIER_SITE") return false;
  const c = await prisma.carteFidelite.findUnique({ where: { jeton } });
  if (!c || c.statut !== "ACTIVE") return false;
  await prisma.$transaction(async (tx) => {
    await programmer(tx, c, "PANIER_SITE", `panier:${c.id}:${new Date().toISOString().slice(0, 10)}`);
  });
  return true;
}

/** Carte d'une commande Shopify : numéro transmis par le site, sinon e-mail, sinon téléphone. */
export async function carteDeCommande(activiteId: string, c: { numero?: string | null; email?: string | null; telephone?: string | null }) {
  const numero = c.numero ? lireNumero(c.numero) : null;
  const telephone = normaliserTelephone(c.telephone);
  for (const where of [numero && { numero }, c.email && { email: c.email.trim().toLowerCase() }, telephone && { telephoneNormalise: telephone }]) {
    if (!where) continue;
    const carte = await prisma.carteFidelite.findFirst({ where: { activiteId, statut: "ACTIVE", ...where }, include: { client: true } });
    if (carte) return { carteId: carte.id, clientId: carte.clientId, nom: carte.client.nom, creeeLe: carte.createdAt, parNumero: "numero" in where };
  }
  return null;
}
