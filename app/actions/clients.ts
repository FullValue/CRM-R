"use server";

import { revalidatePath } from "next/cache";
import { AccesRefuse, verifierEspaceAdmin, verifierSaisieVente } from "@/lib/auth/acces";
import { estEspace } from "@/lib/domaine";
import { rechercherClients, type ClientTrouve } from "@/lib/requetes/clients";
import { modifierClient } from "@/lib/services/clients";
import { champ, executer, type Resultat } from "@/lib/services/resultat";

/**
 * Recherche d'un client pendant la saisie d'une vente. Le vendeur cherche dans
 * la Parfumerie Mobile ; un administrateur, dans un espace qui lui est attribué.
 */
export async function chercherClients(espace: string, q: string): Promise<ClientTrouve[]> {
  if (!estEspace(espace) || typeof q !== "string" || q.length > 120) return [];
  // Une recherche refusée (session expirée, espace verrouillé) ne casse pas la
  // saisie : la liste reste vide et l'enregistrement dira pourquoi.
  try {
    if (espace === "pm") await verifierSaisieVente();
    else await verifierEspaceAdmin(espace);
  } catch (e) {
    if (e instanceof AccesRefuse) return [];
    throw e;
  }
  return rechercherClients(espace, q);
}

export async function modifierClientAction(espace: string, id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin(espace);
    if (!estEspace(u.espace)) throw new AccesRefuse();
    await modifierClient(u.espace, id, { nom: champ(fd, "nom"), telephone: champ(fd, "telephone") || null, email: champ(fd, "email") || null, note: champ(fd, "note") || null }, u);
    revalidatePath(`/${u.espace}/clients`, "layout");
    return { ok: true, message: "Fiche client mise à jour." };
  });
}
