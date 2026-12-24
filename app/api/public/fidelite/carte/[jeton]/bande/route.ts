import { apercuCarte } from "@/lib/fidelite/apercu";
import { bandePng } from "@/lib/fidelite/bande";
import { depasseLimite, json } from "@/lib/fidelite/public";

/** Image de la route des cadeaux, relue par Google Wallet à chaque changement (1032 x 336). */
export async function GET(req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  if (await depasseLimite(req, "bande", 3000, 60)) return json({ message: "Trop de demandes." }, 429);
  const { jeton } = await params;
  const a = /^[\w-]{20,64}$/.test(jeton) ? await apercuCarte({ jeton }) : null;
  if (!a) return json({ message: "Carte introuvable." }, 404);
  return new Response(new Uint8Array(await bandePng(a.paliers, a.points, 1032, 336)), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } });
}
