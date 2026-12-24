import { depasseLimite, json, lireCorps, preflight, vueParNumero } from "@/lib/fidelite/public";

/** Numéro de carte tapé dans le panier : existe-t-il, et combien de points ? */
export async function POST(req: Request) {
  if (await depasseLimite(req, "numero", 40, 60)) return json({ message: "Trop d'essais. Réessaie dans une heure." }, 429);
  const c = await lireCorps(req);
  const vue = typeof c?.numero === "string" ? await vueParNumero(c.numero.slice(0, 40)) : null;
  return vue ? json(vue) : json({ message: "On ne trouve pas cette carte. Vérifie le numéro, sous le QR code." }, 404);
}
export const OPTIONS = preflight;
