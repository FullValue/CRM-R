"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { verifierMotDePasse } from "@/lib/auth/motdepasse";
import { codeJuste, codeProvisoire } from "@/lib/auth/code-provisoire";
import { ouvrirSession, fermerSession } from "@/lib/auth/session";
import { journaliser } from "@/lib/audit";

const MAX_ECHECS = 5;
const MAX_ECHECS_CODE = 40; // tous appareils confondus
const FENETRE_MS = 15 * 60 * 1000;

export type EtatConnexion = { erreur?: string; email?: string } | null;

export async function seConnecter(_p: EtatConnexion, fd: FormData): Promise<EtatConnexion> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const mdp = String(fd.get("motDePasse") ?? "");
  if (!email || !mdp) return { erreur: "Saisissez votre adresse e-mail et votre mot de passe.", email };

  const depuis = new Date(Date.now() - FENETRE_MS);
  const echecs = await prisma.tentativeConnexion.count({ where: { email, reussie: false, createdAt: { gte: depuis } } });
  if (echecs >= MAX_ECHECS) {
    return { erreur: "Trop de tentatives échouées. Réessayez dans 15 minutes ou contactez l'administrateur.", email };
  }

  const u = await prisma.utilisateur.findUnique({ where: { email } });
  const valide = u ? await verifierMotDePasse(mdp, u.motDePasseHash) : false;
  if (!u || !valide || !u.actif) {
    await prisma.tentativeConnexion.create({ data: { email, reussie: false } });
    await journaliser({
      action: "connexion.echec",
      entite: "Utilisateur",
      entiteId: u?.id ?? null,
      // Pas de mot de passe ni d'adresse complète dans le journal (SEC-01).
      resume: `Échec de connexion (${email.replace(/^(.).*(@.*)$/, "$1…$2")})${u && !u.actif ? " : compte désactivé" : ""}`,
    });
    return { erreur: u && !u.actif && valide ? "Ce compte est désactivé." : "Adresse e-mail ou mot de passe incorrect.", email };
  }
  await prisma.tentativeConnexion.create({ data: { email, reussie: true } });
  await ouvrirSession(u.id);
  await journaliser({ action: "connexion.succes", entite: "Utilisateur", entiteId: u.id, auteur: { id: u.id, nom: u.nom }, resume: "Connexion" });
  redirect(u.role === "VENDEUR" ? "/vendeur" : "/tableau-de-bord");
}

/** Entrée par le code provisoire, tant qu'il est valable (lib/auth/code-provisoire.ts). */
export async function seConnecterParCode(_p: EtatConnexion, fd: FormData): Promise<EtatConnexion> {
  const acces = codeProvisoire();
  if (!acces) redirect("/connexion");
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const cle = `code:${ip}`;
  const recents = { reussie: false, createdAt: { gte: new Date(Date.now() - FENETRE_MS) } };
  const [echecs, total] = await Promise.all([
    prisma.tentativeConnexion.count({ where: { ...recents, email: cle } }),
    prisma.tentativeConnexion.count({ where: { ...recents, email: { startsWith: "code:" } } }),
  ]);
  if (echecs >= MAX_ECHECS || total >= MAX_ECHECS_CODE) return { erreur: "Trop d'essais. Réessaie dans 15 minutes, ou entre avec ton mot de passe." };

  if (!codeJuste(String(fd.get("code") ?? "").trim(), acces.code)) {
    await prisma.tentativeConnexion.create({ data: { email: cle, reussie: false } });
    return { erreur: "Code incorrect." };
  }
  const u = await prisma.utilisateur.findFirst({ where: { actif: true, role: "ADMIN", gestionnaire: true }, orderBy: { createdAt: "asc" } });
  if (!u) return { erreur: "Aucun compte de direction actif." };
  await prisma.tentativeConnexion.create({ data: { email: cle, reussie: true } });
  await ouvrirSession(u.id, acces.fin);
  await journaliser({ action: "connexion.code", entite: "Utilisateur", entiteId: u.id, auteur: { id: u.id, nom: u.nom }, resume: "Connexion par le code provisoire" });
  redirect("/tableau-de-bord");
}

export async function seDeconnecter() {
  await fermerSession();
  redirect("/connexion");
}
