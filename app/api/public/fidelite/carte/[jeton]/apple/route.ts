import { prisma } from "@/lib/db";
import { fabriquerPass } from "@/lib/fidelite/apple";
import { configApple } from "@/lib/fidelite/config";
import { json } from "@/lib/fidelite/public";

/** Fichier .pkpass : l'iPhone propose aussitôt « Ajouter » à Apple Wallet. */
export async function GET(_req: Request, { params }: { params: Promise<{ jeton: string }> }) {
  if (!configApple()) return json({ message: "Apple Wallet n'est pas encore raccordé." }, 503);
  const c = await prisma.carteFidelite.findUnique({ where: { jeton: (await params).jeton } });
  const pass = c && (await fabriquerPass(c.id));
  if (!pass) return json({ message: "Carte introuvable." }, 404);
  return new Response(new Uint8Array(pass), {
    headers: { "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": 'attachment; filename="carte-rdm.pkpass"', "Cache-Control": "no-store" },
  });
}
