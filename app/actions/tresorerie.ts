"use server";

import { revalidatePath } from "next/cache";
import { verifierEspaceAdmin } from "@/lib/auth/acces";
import { saisieVersCents } from "@/lib/argent";
import { champ, executer, type Resultat } from "@/lib/services/resultat";
import { ajouterMouvement, annulerMouvement, modifierMouvement } from "@/lib/services/tresorerie";

const lireMouvement = (fd: FormData) => ({ type: champ(fd, "type"), dateReglement: champ(fd, "date"), montantCents: saisieVersCents(champ(fd, "montant")), libelle: champ(fd, "libelle"), motif: champ(fd, "motif") || null });

export async function ajouterMouvementTresorerie(fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    await ajouterMouvement(lireMouvement(fd), u);
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement enregistré." };
  });
}

export async function modifierMouvementTresorerie(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    await modifierMouvement(id, lireMouvement(fd), u);
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement mis à jour." };
  });
}

export async function annulerMouvementTresorerie(id: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const u = await verifierEspaceAdmin("pm");
    await annulerMouvement(id, champ(fd, "motif"), u);
    revalidatePath("/pm/tresorerie");
    return { ok: true, message: "Mouvement annulé : il reste visible et sort du calcul." };
  });
}
