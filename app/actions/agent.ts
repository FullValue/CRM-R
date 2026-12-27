"use server";

import { revalidatePath } from "next/cache";
import { verifierGestionnaire, verifierGestionnaireComptes } from "@/lib/auth/acces";
import { couperCle, creerCle } from "@/lib/agent/cles";
import { urlPublique } from "@/lib/fidelite/config";
import { champ, executer, type Resultat } from "@/lib/services/resultat";

/** Crée la clé d'une personne. Réservé à une vraie connexion : une clé survit au code provisoire. */
export async function creerCleAction(fd: FormData): Promise<Resultat<{ nom: string; adresse: string; jeton: string }>> {
  return executer(async () => {
    const g = await verifierGestionnaireComptes();
    const { jeton, nom } = await creerCle(champ(fd, "titulaireId"), fd.get("campagnes") === "on", g);
    revalidatePath("/admin/muse");
    return { ok: true, message: `Clé créée pour ${nom}.`, donnees: { nom, adresse: `${urlPublique()}/api/mcp`, jeton } };
  });
}

export async function couperCleAction(id: string): Promise<Resultat> {
  return executer(async () => {
    const g = await verifierGestionnaire();
    await couperCle(id, g);
    revalidatePath("/admin/muse");
    return { ok: true, message: "Clé coupée : cette Muse n'a plus accès au CRM." };
  });
}
