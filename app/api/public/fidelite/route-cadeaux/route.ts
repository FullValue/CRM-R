import { bandeRoute } from "@/lib/fidelite/bande";
import { programmeFidelite } from "@/lib/fidelite/cartes";
import { depasseLimite, ENTETES, json, preflight } from "@/lib/fidelite/public";
import { trier } from "@/lib/fidelite/parcours";

/** La route animée de la carte, pour un nombre de points donné : le panier y montre l'arrivée après la commande. */
export async function GET(req: Request) {
  const points = Number(new URL(req.url).searchParams.get("points"));
  if (!Number.isInteger(points) || points < 0 || points > 1_000_000) return json({ message: "Nombre de points invalide." }, 400);
  if (await depasseLimite(req, "route", 600, 60)) return json({ message: "Trop d'appels." }, 429);
  const { paliers } = await programmeFidelite();
  return new Response(bandeRoute(trier(paliers.filter((p) => p.actif)), points), { headers: { ...ENTETES, "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
export const OPTIONS = preflight;
