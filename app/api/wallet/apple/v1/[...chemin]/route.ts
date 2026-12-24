import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { fabriquerPass } from "@/lib/fidelite/apple";
import { configApple } from "@/lib/fidelite/config";

/**
 * Service web d'Apple Wallet : l'iPhone s'y inscrit quand la carte est ajoutée,
 * puis vient relire la carte à chaque notification.
 *   POST|DELETE devices/{appareil}/registrations/{type}/{carte}
 *   GET         devices/{appareil}/registrations/{type}?passesUpdatedSince=…
 *   GET         passes/{type}/{carte}
 */
type Ctx = { params: Promise<{ chemin: string[] }> };
const vide = (status: number) => new Response(null, { status });

async function carteAutorisee(req: Request, type: string, id: string) {
  if (configApple()?.passTypeId !== type) return null;
  const recu = Buffer.from((req.headers.get("authorization") ?? "").replace(/^ApplePass\s+/i, ""));
  const c = await prisma.carteFidelite.findUnique({ where: { id } });
  if (!c) return null;
  const attendu = Buffer.from(c.jeton);
  return recu.length === attendu.length && timingSafeEqual(recu, attendu) ? c : null;
}

export async function POST(req: Request, { params }: Ctx) {
  const [quoi, appareilId, , type, carteId] = (await params).chemin;
  if (quoi === "log") return vide(200);
  if (quoi !== "devices" || !carteId) return vide(404);
  const c = await carteAutorisee(req, type, carteId);
  if (!c) return vide(401);
  const corps = (await req.json().catch(() => null)) as { pushToken?: unknown } | null;
  if (typeof corps?.pushToken !== "string" || !/^[0-9a-f]{32,200}$/i.test(corps.pushToken)) return vide(400);
  const ou = { appareilId_carteId: { appareilId, carteId } };
  const connu = await prisma.appareilWallet.findUnique({ where: ou });
  await prisma.appareilWallet.upsert({ where: ou, create: { appareilId, carteId, jetonPush: corps.pushToken }, update: { jetonPush: corps.pushToken } });
  if (!c.appleAjouteeLe) await prisma.carteFidelite.update({ where: { id: carteId }, data: { appleAjouteeLe: new Date() } });
  return vide(connu ? 200 : 201);
}

export async function DELETE(req: Request, { params }: Ctx) {
  const [quoi, appareilId, , type, carteId] = (await params).chemin;
  if (quoi !== "devices" || !carteId) return vide(404);
  if (!(await carteAutorisee(req, type, carteId))) return vide(401);
  await prisma.appareilWallet.deleteMany({ where: { appareilId, carteId } });
  return vide(200);
}

export async function GET(req: Request, { params }: Ctx) {
  const chemin = (await params).chemin;
  if (chemin[0] === "passes" && chemin[2]) {
    const c = await carteAutorisee(req, chemin[1], chemin[2]);
    if (!c) return vide(401);
    const depuis = Date.parse(req.headers.get("if-modified-since") ?? "");
    if (depuis >= Math.floor(c.majLe.getTime() / 1000) * 1000) return vide(304);
    const pass = await fabriquerPass(c.id);
    if (!pass) return vide(404);
    return new Response(new Uint8Array(pass), { headers: { "Content-Type": "application/vnd.apple.pkpass", "Last-Modified": c.majLe.toUTCString(), "Cache-Control": "no-store" } });
  }
  if (chemin[0] === "devices" && chemin[3] && chemin[3] === configApple()?.passTypeId) {
    const depuis = Number(new URL(req.url).searchParams.get("passesUpdatedSince") ?? 0) || 0;
    const appareils = await prisma.appareilWallet.findMany({ where: { appareilId: chemin[1], carte: { majLe: { gt: new Date(depuis) } } }, include: { carte: { select: { id: true, majLe: true } } } });
    if (!appareils.length) return vide(204);
    return Response.json({ serialNumbers: appareils.map((a) => a.carte.id), lastUpdated: String(Math.max(...appareils.map((a) => a.carte.majLe.getTime()))) });
  }
  return vide(404);
}
