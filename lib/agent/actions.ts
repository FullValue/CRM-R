import { createHash } from "node:crypto";
import { dansTransaction, enEssai, prisma } from "@/lib/db";
import { ESPACES, type EspaceId } from "@/lib/domaine";
import { ErreurMetier } from "@/lib/services/resultat";
import type { ContexteAgent } from "./cles";
import { OUTILS_ECRITURE } from "./ecriture";
import type { OutilEcriture, Preparation, Suite } from "./types";

/**
 * Écriture en deux temps. 1) L'opération est réellement exécutée puis annulée :
 * le récapitulatif montre son effet exact. 2) À la confirmation, elle est
 * rejouée ; si son effet n'est plus celui du récapitulatif (stock ou prix changé
 * entre-temps), rien n'est écrit. Tout tient dans une transaction : l'écriture
 * et sa trace passent ensemble, ou pas du tout.
 */
const VALIDITE_MS = 10 * 60_000;
const JUMELLE_MS = 30 * 60_000;

const photoStock = async () => new Map((await prisma.format.findMany({ select: { id: true, quantite: true, quantiteCamion: true } })).map((f) => [f.id, f]));

/** Joue l'opération et relève ses effets sur le stock. */
async function derouler(p: Preparation, ctx: ContexteAgent, cle: string) {
  // Marge large : l'heure de la base peut différer de celle du serveur ; les mouvements déjà connus sont écartés un à un.
  const debut = new Date(Date.now() - 10 * 60_000);
  const deja = { auteurId: ctx.auteur.id, createdAt: { gte: debut } };
  const [avant, connus] = await Promise.all([photoStock(), prisma.mouvementStock.findMany({ where: deja, select: { id: true } })]);
  const r = await p.executer(cle);
  const touches = await prisma.mouvementStock.findMany({ where: { ...deja, id: { notIn: connus.map((m) => m.id) } }, distinct: ["formatId"], select: { format: { include: { reference: true } } } });
  const stock = touches.map(({ format: f }) => {
    const a = avant.get(f.id) ?? { quantite: 0, quantiteCamion: 0 };
    const nom = `Stock ${f.reference.libelle} ${f.libelle} (${ESPACES[f.activiteId as EspaceId].nom})`;
    if (f.activiteId !== "pm") return `${nom} : ${a.quantite} → ${f.quantite}`;
    const lieux = [["camion", a.quantiteCamion, f.quantiteCamion], ["dépôt", a.quantite - a.quantiteCamion, f.quantite - f.quantiteCamion]] as const;
    return `${nom} : ${lieux.filter(([, x, y]) => x !== y).map(([l, x, y]) => `${l} ${x} → ${y}`).join(", ") || "inchangé"}`;
  });
  return { ...r, recap: [...p.lignes, ...(r.constats ?? []), ...stock.sort()] };
}
const empreinteDe = (titre: string, recap: string[]) => createHash("sha256").update(JSON.stringify([titre, recap])).digest("hex");

export async function preparerAction(outil: OutilEcriture, args: Record<string, unknown>, ctx: ContexteAgent) {
  const { rectification_confirmee: code, ...demandeBrute } = args;
  const demande = JSON.stringify(demandeBrute);
  const p = await outil.preparer(demandeBrute, ctx);
  const alertes = [...(p.alertes ?? [])];
  // Deux demandes identiques coup sur coup : presque toujours une répétition, pas deux opérations.
  const jumelle = await prisma.actionAgent.findFirst({ where: { cleId: ctx.cleId, outil: outil.nom, demande, statut: "FAITE", traiteeLe: { gt: new Date(Date.now() - JUMELLE_MS) } }, orderBy: { traiteeLe: "desc" } });
  if (jumelle) alertes.push(`La même demande vient d'être enregistrée (${jumelle.resultat}). Est-ce vraiment une deuxième fois ?`);
  // La valeur inhabituelle n'est admise que si la même demande a déjà été signalée, puis confirmée.
  const signalee = typeof code === "string" && code ? await prisma.actionAgent.findFirst({ where: { id: code, cleId: ctx.cleId, outil: outil.nom, demande, statut: "A_RECTIFIER", expireLe: { gt: new Date() } } }) : null;
  const bloquee = alertes.length > 0 && !signalee;
  const essai = await enEssai(() => derouler(p, ctx, "essai"));
  const expireLe = new Date(Date.now() + VALIDITE_MS);
  const a = await prisma.actionAgent.create({
    data: { cleId: ctx.cleId, outil: outil.nom, args: demande, demande, titre: p.titre, recap: JSON.stringify(essai.recap), alertes: alertes.length ? JSON.stringify(alertes) : null, empreinte: empreinteDe(p.titre, essai.recap), statut: bloquee ? "A_RECTIFIER" : "A_CONFIRMER", expireLe },
  });
  if (signalee) await prisma.actionAgent.update({ where: { id: signalee.id }, data: { statut: "ABANDONNEE", traiteeLe: new Date() } });
  if (bloquee)
    return {
      statut: "A_RECTIFIER", rien_n_est_enregistre: true, titre: p.titre, valeurs_inhabituelles: alertes, code_rectification: a.id,
      a_faire: `Lis ces valeurs inhabituelles à la personne et demande une rectification. Si elle corrige : rappelle ${outil.nom} avec la bonne valeur. Si elle confirme clairement que c'est voulu : rappelle ${outil.nom} avec exactement les mêmes valeurs et rectification_confirmee: "${a.id}". Ne confirme jamais à sa place.`,
    };
  return {
    statut: "A_CONFIRMER", rien_n_est_enregistre: true, titre: p.titre, recapitulatif: essai.recap, ...(alertes.length ? { inhabituel_mais_confirme: alertes } : {}), code_confirmation: a.id, valable: "10 minutes, une seule fois",
    a_faire: `Montre ce récapitulatif complet à la personne et attends son « oui ». Ensuite seulement, appelle confirmer avec code: "${a.id}". Si elle veut changer quelque chose, rappelle ${outil.nom}.`,
  };
}

class Perime extends Error {}

export async function confirmerAction(code: string, ctx: ContexteAgent): Promise<{ reponse: Record<string, unknown>; suites: Suite[] }> {
  const a = await prisma.actionAgent.findFirst({ where: { id: code, cleId: ctx.cleId } });
  if (!a) throw new ErreurMetier("Code de confirmation inconnu. Refais la demande pour obtenir un nouveau récapitulatif.");
  if (a.statut === "FAITE") return { reponse: { statut: "DEJA_ENREGISTRE", message: a.resultat, note: "Cette demande était déjà enregistrée : rien n'a été fait en double." }, suites: [] };
  if (a.statut === "A_RECTIFIER") throw new ErreurMetier("Cette demande contient une valeur inhabituelle : fais-la d'abord corriger ou confirmer par la personne, puis rappelle l'outil.");
  if (a.statut !== "A_CONFIRMER") throw new ErreurMetier("Ce récapitulatif n'est plus valable. Refais la demande.");
  const clore = (statut: string, erreur?: string) => prisma.actionAgent.updateMany({ where: { id: a.id, statut: "A_CONFIRMER" }, data: { statut, erreur: erreur ?? null, traiteeLe: new Date() } });
  if (a.expireLe < new Date()) {
    await clore("PERIMEE", "Délai de 10 minutes dépassé");
    throw new ErreurMetier("Ce récapitulatif a plus de 10 minutes : rien n'a été enregistré. Refais la demande.");
  }
  const outil = OUTILS_ECRITURE.find((o) => o.nom === a.outil);
  if (!outil || (outil.campagnes && !ctx.campagnes)) throw new ErreurMetier("Cette opération n'est pas autorisée.");
  try {
    const r = await dansTransaction(async () => {
      // Réservée d'abord : deux confirmations simultanées ne peuvent pas passer toutes les deux.
      const prise = await prisma.actionAgent.updateMany({ where: { id: a.id, statut: "A_CONFIRMER" }, data: { statut: "FAITE", traiteeLe: new Date() } });
      if (prise.count === 0) throw new ErreurMetier("Cette demande vient déjà d'être confirmée.");
      const p = await outil.preparer(JSON.parse(a.args), ctx);
      const fait = await derouler(p, ctx, a.id);
      if (empreinteDe(p.titre, fait.recap) !== a.empreinte) throw new Perime();
      await prisma.actionAgent.update({ where: { id: a.id }, data: { resultat: fait.message } });
      return fait;
    });
    return { reponse: { statut: "ENREGISTRE", message: r.message, detail: r.recap }, suites: r.suites ?? [] };
  } catch (e) {
    if (e instanceof Perime) {
      await clore("PERIMEE", "Le stock, le prix ou la fiche a changé depuis le récapitulatif");
      throw new ErreurMetier("Quelque chose a changé depuis le récapitulatif (stock, prix ou fiche) : rien n'a été enregistré. Refais la demande et montre le nouveau récapitulatif.");
    }
    if (e instanceof ErreurMetier) await clore("ECHEC", e.message);
    throw e;
  }
}

export async function abandonnerAction(code: string, ctx: ContexteAgent) {
  const n = await prisma.actionAgent.updateMany({ where: { id: code, cleId: ctx.cleId, statut: { in: ["A_CONFIRMER", "A_RECTIFIER"] } }, data: { statut: "ABANDONNEE", traiteeLe: new Date() } });
  return { message: n.count ? "Demande abandonnée : rien n'a été enregistré." : "Rien à abandonner." };
}
