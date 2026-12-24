import { depasseLimite, json, preflight, vueParJeton } from "@/lib/fidelite/public";

/** Carte d'un client, à partir de son jeton secret (gardé sur son téléphone). */
export async function GET(req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  if (await depasseLimite(req, "carte", 300, 60)) return json({ message: "Trop d'appels." }, 429);
  const vue = await vueParJeton((await params).jeton);
  return vue ? json(vue) : json({ message: "Carte introuvable." }, 404);
}
export const OPTIONS = preflight;
