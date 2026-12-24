import { envoyerEnsuite } from "@/lib/fidelite/apres";
import { envoyerEmail } from "@/lib/fidelite/canaux";
import { inscrire } from "@/lib/fidelite/cartes";
import { configEmail, inscriptionsBloquees, lienCarte } from "@/lib/fidelite/config";
import { depasseLimite, json, lireCorps, preflight, vueParJeton } from "@/lib/fidelite/public";
import { ErreurMetier } from "@/lib/services/resultat";
import { prisma } from "@/lib/db";

/**
 * Inscription depuis le site. Une carte existante n'est jamais montrée à celui
 * qui saisit le téléphone ou l'e-mail d'un autre : son lien part par e-mail à
 * l'adresse déjà enregistrée.
 */
export async function POST(req: Request) {
  if (inscriptionsBloquees()) return json({ statut: "ferme", message: "Les inscriptions ouvrent bientôt." }, 503);
  if (await depasseLimite(req, "inscription", 30, 60)) return json({ statut: "erreur", message: "Trop d'essais. Réessaie dans une heure." }, 429);
  const c = await lireCorps(req);
  if (!c) return json({ statut: "erreur", message: "Formulaire illisible." }, 400);
  // Champ invisible : seul un robot le remplit.
  if (c.site_web) return json({ statut: "existe", emailEnvoye: false });
  const t = (k: string) => (typeof c[k] === "string" ? (c[k] as string).slice(0, 200) : "");
  try {
    const r = await inscrire({ prenom: t("prenom"), nom: t("nom"), telephone: t("telephone"), email: t("email"), accordMessages: c.accord === true });
    if (r.statut === "existe") {
      let emailEnvoye = false;
      if (configEmail() && !(await depasseLimite(new Request(req.url, { headers: { "x-real-ip": r.carteId } }), "rappel", 3, 1440))) {
        const carte = await prisma.carteFidelite.findUniqueOrThrow({ where: { id: r.carteId } });
        emailEnvoye = await envoyerEmail(carte.email, "Ta carte RDM", `${carte.prenom}, voici le lien vers ta carte de fidélité.`, lienCarte(carte.jeton)).catch(() => false);
      }
      return json({ statut: "existe", emailEnvoye });
    }
    envoyerEnsuite({ carteId: r.carteId });
    return json({ statut: "creee", jeton: r.jeton, carte: await vueParJeton(r.jeton) }, 201);
  } catch (e) {
    if (e instanceof ErreurMetier) return json({ statut: "erreur", message: e.message, champs: e.champs }, 422);
    console.error("[fidelite] inscription", e instanceof Error ? e.message : e);
    return json({ statut: "erreur", message: "L'inscription n'a pas abouti. Réessaie dans un instant." }, 500);
  }
}
export const OPTIONS = preflight;
