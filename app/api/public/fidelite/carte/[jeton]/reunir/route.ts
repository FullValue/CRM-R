import { envoyerEnsuite } from "@/lib/fidelite/apres";
import { regrouperCartes } from "@/lib/fidelite/doublons";
import { depasseLimite, json, preflight, vueParJeton } from "@/lib/fidelite/public";
import { ErreurMetier } from "@/lib/services/resultat";

/** Deux cartes dans le même iPhone : le client choisit de n'en garder qu'une. */
export async function POST(req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  if (await depasseLimite(req, "reunir", 20, 60)) return json({ message: "Trop d'essais. Réessaie dans une heure." }, 429);
  const { jeton } = await params;
  if (!/^[\w-]{20,64}$/.test(jeton)) return json({ message: "Carte introuvable." }, 404);
  try {
    const r = await regrouperCartes(jeton);
    envoyerEnsuite({ carteId: r.gardeeId });
    envoyerEnsuite({ carteId: r.retireeId });
    return json({ jeton: r.jeton, retiree: r.retiree, carte: await vueParJeton(r.jeton) });
  } catch (e) {
    if (e instanceof ErreurMetier) return json({ message: e.message }, 409);
    console.error("[fidelite] réunion", e instanceof Error ? e.message : e);
    return json({ message: "Ça n'a pas abouti. Réessaie dans un instant." }, 500);
  }
}
export const OPTIONS = preflight;
