import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { journaliser } from "@/lib/audit";
import { LISTE_ESPACES } from "@/lib/domaine";
import { ErreurMetier } from "@/lib/services/resultat";
import type { UtilisateurCourant } from "@/lib/auth/acces";

/**
 * Clés des assistants (Muse) branchés au CRM. Une clé appartient à une personne
 * et n'est montrée qu'une fois : la base ne garde que son empreinte.
 */
export const DOMAINE_COMPTES_AGENT = "@agent.invalid";
const PREFIXE = "crm_";
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");

export type ContexteAgent = {
  cleId: string;
  campagnes: boolean;
  /** Signe les saisies : « Muse de Samuel ». */
  auteur: UtilisateurCourant;
  /** Personne qui parle à l'assistant : vendeur de ses ventes. */
  titulaire: { id: string; nom: string };
};

/** Crée la clé d'une personne ; ses anciennes clés sont coupées. Renvoie la clé en clair, une seule fois. */
export async function creerCle(titulaireId: string, campagnes: boolean, par: { id: string; nom: string }) {
  const titulaire = await prisma.utilisateur.findFirst({ where: { id: titulaireId, actif: true } });
  if (!titulaire || titulaire.email.endsWith(DOMAINE_COMPTES_AGENT)) throw new ErreurMetier("Choisissez un compte actif.", { titulaireId: "Compte inconnu." });
  const jeton = PREFIXE + randomBytes(32).toString("base64url");
  const email = `muse.${titulaire.id}${DOMAINE_COMPTES_AGENT}`;
  const nom = `Muse de ${titulaire.nom.split(" ")[0]}`;
  await prisma.$transaction(async (tx) => {
    // Compte technique : inactif et sans mot de passe valable, il ne peut jamais ouvrir de session.
    const compte = await tx.utilisateur.upsert({ where: { email }, create: { email, nom, role: "VENDEUR", actif: false, motDePasseHash: "aucun" }, update: { nom, actif: false } });
    await tx.cleAgent.updateMany({ where: { titulaireId, revoqueeLe: null }, data: { revoqueeLe: new Date(), revoqueePar: par.nom } });
    const cle = await tx.cleAgent.create({ data: { titulaireId, compteId: compte.id, jetonHash: empreinte(jeton), apercu: jeton.slice(-4), campagnes, creePar: par.nom } });
    await journaliser({ auteur: par, action: "agent.cle_creation", entite: "CleAgent", entiteId: cle.id, resume: `Clé créée pour ${nom}${campagnes ? " (campagnes autorisées)" : ""}` }, tx);
  });
  return { jeton, nom };
}

export async function couperCle(id: string, par: { id: string; nom: string }) {
  const cle = await prisma.cleAgent.findUnique({ where: { id }, include: { compte: { select: { nom: true } } } });
  if (!cle) throw new ErreurMetier("Clé introuvable.");
  if (cle.revoqueeLe) throw new ErreurMetier("Cette clé est déjà coupée.");
  await prisma.cleAgent.update({ where: { id }, data: { revoqueeLe: new Date(), revoqueePar: par.nom } });
  await journaliser({ auteur: par, action: "agent.cle_coupee", entite: "CleAgent", entiteId: id, resume: `Clé de ${cle.compte.nom} coupée` });
}

/** Contexte d'une clé valide, ou null : clé inconnue, coupée, ou personne désactivée. */
export async function contexteDepuisJeton(jeton: string | null): Promise<ContexteAgent | null> {
  if (!jeton || !jeton.startsWith(PREFIXE) || jeton.length > 100) return null;
  const cle = await prisma.cleAgent.findUnique({ where: { jetonHash: empreinte(jeton) }, include: { titulaire: true, compte: true } });
  if (!cle || cle.revoqueeLe || !cle.titulaire.actif) return null;
  if (!cle.utiliseeLe || Date.now() - cle.utiliseeLe.getTime() > 60_000) await prisma.cleAgent.update({ where: { id: cle.id }, data: { utiliseeLe: new Date() } });
  return {
    cleId: cle.id,
    campagnes: cle.campagnes,
    titulaire: { id: cle.titulaire.id, nom: cle.titulaire.nom },
    auteur: { id: cle.compte.id, nom: cle.compte.nom, email: cle.compte.email, role: "ADMIN", gestionnaire: false, prixModifiable: true, espaces: [...LISTE_ESPACES] },
  };
}
