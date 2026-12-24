import { prisma } from "@/lib/db";
import { apercuCarte } from "@/lib/fidelite/apercu";
import { lienGoogle } from "@/lib/fidelite/google";
import { json } from "@/lib/fidelite/public";

/** Renvoie vers l'écran « Ajouter à Google Wallet » avec la carte signée. */
export async function GET(_req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  const a = await apercuCarte({ jeton: (await params).jeton });
  if (!a) return json({ message: "Carte introuvable." }, 404);
  const lien = lienGoogle(a);
  if (!lien) return json({ message: "Google Wallet n'est pas encore raccordé." }, 503);
  if (!a.carte.googleAjouteeLe) await prisma.carteFidelite.update({ where: { id: a.carte.id }, data: { googleAjouteeLe: new Date() } });
  return Response.redirect(lien, 302);
}
