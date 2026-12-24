import { prisma } from "@/lib/db";
import { evenementSite } from "@/lib/fidelite/cartes";
import { depasseLimite, json, lireCorps, preflight } from "@/lib/fidelite/public";

/** Gestes du client sur le site : panier rempli, chaîne WhatsApp ouverte, accord aux messages. */
export async function POST(req: Request) {
  if (await depasseLimite(req, "evenement", 120, 60)) return json({ ok: false }, 429);
  const c = await lireCorps(req);
  const jeton = typeof c?.jeton === "string" ? c.jeton : "";
  if (!/^[\w-]{20,64}$/.test(jeton)) return json({ ok: false }, 400);
  if (c?.type === "panier") return json({ ok: await evenementSite(jeton, "PANIER_SITE") });
  if (c?.type === "whatsapp") {
    await prisma.carteFidelite.updateMany({ where: { jeton, whatsappLe: null }, data: { whatsappLe: new Date() } });
    return json({ ok: true });
  }
  if (c?.type === "messages") {
    const accord = c.accord === true;
    await prisma.carteFidelite.updateMany({ where: { jeton }, data: { accordMessages: accord, accordMessagesLe: accord ? new Date() : null } });
    return json({ ok: true, accord });
  }
  return json({ ok: false }, 400);
}
export const OPTIONS = preflight;
