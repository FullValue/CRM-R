import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { lireSession } from "./session";
import { prisma } from "@/lib/db";
import { estDeverrouille, exigerDeverrouille } from "./pin";

/**
 * Accès sans connexion, provisoire : avec CRM_SANS_CONNEXION=1, une visite sans
 * session ouvre le compte de l'administrateur désigné. Retirer la variable
 * rétablit l'écran de connexion, sans autre changement.
 */
export const SANS_CONNEXION = process.env.CRM_SANS_CONNEXION === "1";

async function utilisateurParDefaut() {
  if (!SANS_CONNEXION) return null;
  return prisma.utilisateur.findFirst({
    where: { actif: true, role: "ADMIN" },
    include: { habilitations: true },
    orderBy: [{ gestionnaire: "desc" }, { createdAt: "asc" }],
  });
}
import { estEspace, type EspaceId, type Role } from "@/lib/domaine";

export type UtilisateurCourant = {
  id: string;
  nom: string;
  email: string;
  role: Role;
  gestionnaire: boolean;
  prixModifiable: boolean;
  espaces: EspaceId[];
  /** Entré avec le code provisoire : les comptes et mots de passe restent fermés. */
  parCode?: boolean;
};

/** Utilisateur de la requête, ou null (mémorisé pour la durée du rendu). */
export const utilisateurCourant = cache(async (): Promise<UtilisateurCourant | null> => {
  const s = await lireSession();
  const u = s?.utilisateur ?? (await utilisateurParDefaut());
  if (!u) return null;
  return {
    id: u.id,
    nom: u.nom,
    email: u.email,
    role: u.role as Role,
    gestionnaire: u.gestionnaire,
    prixModifiable: u.prixModifiable,
    espaces: u.habilitations.map((h) => h.activiteId).filter(estEspace),
    parCode: s?.parCode ?? false,
  };
});

/** Exige une session ; sinon renvoie vers la connexion. */
export async function exigerUtilisateur(): Promise<UtilisateurCourant> {
  const u = await utilisateurCourant();
  if (!u) redirect("/connexion");
  return u;
}

/** Erreur d'autorisation lisible, levée par les actions serveur. */
export class AccesRefuse extends Error {
  constructor(message = "Accès refusé : cet espace ou cette action ne vous est pas attribué.") {
    super(message);
    this.name = "AccesRefuse";
  }
}

/** Page administrateur d'un espace : vérifie rôle et habilitation côté serveur (ACC-01, R01). */
export async function exigerEspaceAdmin(espace: string): Promise<UtilisateurCourant & { espace: EspaceId }> {
  const u = await exigerUtilisateur();
  if (!estEspace(espace)) notFound();
  if (u.role !== "ADMIN") redirect("/acces-refuse");
  if (!u.espaces.includes(espace)) redirect(`/acces-refuse?espace=${espace}`);
  // Code PIN de l'espace : une seule partie déverrouillée à la fois.
  await exigerDeverrouille(espace, u);
  return { ...u, espace };
}

/** Variante pour actions serveur : lève au lieu de rediriger. */
export async function verifierEspaceAdmin(espace: string): Promise<UtilisateurCourant & { espace: EspaceId }> {
  const u = await utilisateurCourant();
  if (!u) throw new AccesRefuse("Session expirée : reconnectez-vous.");
  if (!estEspace(espace) || u.role !== "ADMIN" || !u.espaces.includes(espace)) throw new AccesRefuse();
  if (!(await estDeverrouille(espace, u))) throw new AccesRefuse("Espace verrouillé : saisissez son code PIN.");
  return { ...u, espace };
}

export async function exigerAdmin() {
  const u = await exigerUtilisateur();
  if (u.role !== "ADMIN") redirect("/acces-refuse");
  return u;
}

/** Administrateur désigné : comptes, réglages et liaisons. */
export async function exigerGestionnaire() {
  const u = await exigerAdmin();
  if (!u.gestionnaire) redirect("/acces-refuse");
  await exigerDeverrouille("direction", u);
  return u;
}

export async function verifierGestionnaire() {
  const u = await utilisateurCourant();
  if (!u) throw new AccesRefuse("Session expirée : reconnectez-vous.");
  if (u.role !== "ADMIN" || !u.gestionnaire) throw new AccesRefuse();
  if (!(await estDeverrouille("direction", u))) throw new AccesRefuse("Direction verrouillée : saisissez son code PIN.");
  return u;
}

/** Comptes et mots de passe : réservés à une vraie connexion, pour que le code provisoire s'arrête bien à sa date. */
export async function verifierGestionnaireComptes() {
  const u = await verifierGestionnaire();
  if (u.parCode) throw new AccesRefuse("Pour modifier un compte, déconnecte-toi puis entre avec ton mot de passe.");
  return u;
}

/** Saisie de vente : vendeur ou administrateur habilité à la Parfumerie Mobile. */
export async function verifierSaisieVente() {
  const u = await utilisateurCourant();
  if (!u) throw new AccesRefuse("Session expirée : reconnectez-vous. Votre saisie est conservée.");
  if (!u.espaces.includes("pm")) throw new AccesRefuse("Vous n'êtes pas affecté à la Parfumerie Mobile.");
  // Un administrateur saisit depuis l'espace Parfumerie Mobile : il doit l'avoir déverrouillé.
  if (u.role === "ADMIN" && !(await estDeverrouille("pm", u))) throw new AccesRefuse("Parfumerie Mobile verrouillée : saisissez son code PIN.");
  return u;
}
