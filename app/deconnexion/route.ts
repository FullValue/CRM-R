import { NextResponse, type NextRequest } from "next/server";
import { fermerSession } from "@/lib/auth/session";
import { fermerZones } from "@/lib/auth/pin";

export async function POST(req: NextRequest) {
  await fermerZones();
  await fermerSession();
  return NextResponse.redirect(new URL("/connexion", req.url), { status: 303 });
}
