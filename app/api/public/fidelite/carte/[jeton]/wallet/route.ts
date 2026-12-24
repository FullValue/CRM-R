import { prisma } from "@/lib/db";
import { depasseLimite, json, preflight } from "@/lib/fidelite/public";

/** Interrogé après « Ajouter à Apple Wallet » : l'iPhone a-t-il bien rangé la carte ? */
export async function GET(req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  if (await depasseLimite(req, "wallet", 900, 60)) return json({ message: "Trop d'appels." }, 429);
  const { jeton } = await params;
  const c = /^[\w-]{20,64}$/.test(jeton) ? await prisma.carteFidelite.findUnique({ where: { jeton }, select: { _count: { select: { appareils: true } } } }) : null;
  return c ? json({ apple: c._count.appareils > 0 }) : json({ message: "Carte introuvable." }, 404);
}
export const OPTIONS = preflight;
