"use server";

import { revalidatePath } from "next/cache";
import { AccesRefuse, utilisateurCourant, verifierGestionnaire } from "@/lib/auth/acces";
import { definirPin, estZonePin, ouvrirZone, pinInvalide, verifierPin, ZONES_PIN } from "@/lib/auth/pin";
import { journaliser } from "@/lib/audit";
import { champ, ErreurMetier, executer, type Resultat } from "@/lib/services/resultat";

/** Saisie du code d'une partie : l'ouvre et referme la précédente. */
export async function deverrouiller(zone: string, fd: FormData): Promise<Resultat<{ accueil: string }>> {
  return executer(async () => {
    const u = await utilisateurCourant();
    if (!u) throw new AccesRefuse("Session expirée : reconnectez-vous.");
    if (!estZonePin(zone) || u.role !== "ADMIN") throw new AccesRefuse();
    if (zone === "direction" ? false : !u.espaces.includes(zone)) throw new AccesRefuse();
    const issue = await verifierPin(zone, champ(fd, "pin"), u.id);
    if (!issue.ok) throw new ErreurMetier(issue.message, { pin: issue.message });
    await ouvrirZone(zone, u.id);
    return { ok: true, donnees: { accueil: ZONES_PIN[zone].accueil } };
  });
}

/** Direction : définit, change ou retire le code d'une partie. */
export async function enregistrerPin(zone: string, fd: FormData): Promise<Resultat> {
  return executer(async () => {
    const g = await verifierGestionnaire();
    if (!estZonePin(zone)) throw new ErreurMetier("Partie inconnue.");
    const nom = ZONES_PIN[zone].nom;
    if (fd.get("retirer") === "1") {
      await definirPin(zone, null);
      await journaliser({ auteur: g, action: "pin.retrait", entite: "Reglage", resume: `Code PIN retiré : ${nom}` });
      revalidatePath("/admin/reglages");
      return { ok: true, message: `${nom} : plus de code PIN.` };
    }
    const pin = champ(fd, "pin");
    const err = pinInvalide(pin);
    if (err) throw new ErreurMetier(err, { pin: err });
    if (pin !== champ(fd, "confirmation")) throw new ErreurMetier("Les deux codes diffèrent.", { confirmation: "Les deux codes diffèrent." });
    await definirPin(zone, pin);
    // La direction reste ouverte pour la personne qui règle les codes.
    if (zone === "direction") await ouvrirZone("direction", g.id);
    await journaliser({ auteur: g, action: "pin.definition", entite: "Reglage", resume: `Code PIN défini : ${nom}` });
    revalidatePath("/admin/reglages");
    return { ok: true, message: `${nom} : code PIN enregistré.` };
  });
}
