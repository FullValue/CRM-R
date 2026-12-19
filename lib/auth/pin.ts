import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { hacherMotDePasse, verifierMotDePasse } from "./motdepasse";

/**
 * Codes PIN par partie du CRM : la direction (vue d'ensemble, administration,
 * tournée) et chaque espace. Un seul espace est déverrouillé à la fois pour un
 * navigateur : passer à une autre partie redemande son code. Sans code défini,
 * la partie reste ouverte (aux seuls comptes autorisés, comme avant).
 * Le compte de direction (gestionnaire) passe d'une partie à l'autre sans code :
 * les codes ne s'appliquent qu'aux comptes employés.
 */
export const ZONES_PIN = {
  direction: { nom: "Direction", accueil: "/tableau-de-bord" },
  pm: { nom: "Parfumerie Mobile", accueil: "/pm/tableau-de-bord" },
  maya: { nom: "Maison Maya", accueil: "/maya/catalogue" },
  amari: { nom: "Amari", accueil: "/amari/finances" },
  sansmarque: { nom: "Sans marque", accueil: "/sansmarque/finances" },
} as const;
export type ZonePin = keyof typeof ZONES_PIN;
export const LISTE_ZONES_PIN = Object.keys(ZONES_PIN) as ZonePin[];

export function estZonePin(x: unknown): x is ZonePin {
  return typeof x === "string" && Object.hasOwn(ZONES_PIN, x);
}

const COOKIE = "crm_verrou";
const DUREE_MS = 12 * 60 * 60 * 1000;
const ESSAIS_MAX = 5;
const FENETRE_MS = 15 * 60 * 1000;
const cleReglage = (zone: ZonePin) => `pin.${zone}`;
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");

export function pinInvalide(pin: string): string | null {
  return /^\d{4,8}$/.test(pin) ? null : "Le code PIN fait de 4 à 8 chiffres.";
}

/** Codes définis (empreintes), lus une fois par requête. */
const codes = cache(async (): Promise<Partial<Record<ZonePin, string>>> => {
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: "pin." } } });
  const res: Partial<Record<ZonePin, string>> = {};
  for (const l of lignes) {
    const zone = l.cle.slice(4);
    if (estZonePin(zone) && l.valeur) res[zone] = l.valeur;
  }
  return res;
});

export async function zonesProtegees(): Promise<Record<ZonePin, boolean>> {
  const c = await codes();
  return Object.fromEntries(LISTE_ZONES_PIN.map((z) => [z, Boolean(c[z])])) as Record<ZonePin, boolean>;
}

/** Zone déverrouillée par ce navigateur pour cet utilisateur, ou null. */
const zoneOuverte = cache(async (utilisateurId: string): Promise<ZonePin | null> => {
  const jeton = (await cookies()).get(COOKIE)?.value;
  if (!jeton) return null;
  const d = await prisma.deverrouillage.findUnique({ where: { jetonHash: empreinte(jeton) } });
  if (!d || d.utilisateurId !== utilisateurId || d.expireLe < new Date() || !estZonePin(d.zone)) return null;
  return d.zone;
});

/** Compte concerné par les codes : la direction (gestionnaire) en est dispensée. */
export type PorteurPin = { id: string; gestionnaire: boolean };

export async function estDeverrouille(zone: ZonePin, u: PorteurPin): Promise<boolean> {
  if (u.gestionnaire) return true;
  const [c, ouverte] = await Promise.all([codes(), zoneOuverte(u.id)]);
  return !c[zone] || ouverte === zone;
}

/** Page : renvoie vers la saisie du code si la partie est verrouillée. */
export async function exigerDeverrouille(zone: ZonePin, u: PorteurPin) {
  if (!(await estDeverrouille(zone, u))) redirect(`/verrou?zone=${zone}`);
}

/** Marque une zone comme ouverte pour ce navigateur (remplace la précédente). */
export async function ouvrirZone(zone: ZonePin, utilisateurId: string) {
  const jar = await cookies();
  const actuel = jar.get(COOKIE)?.value;
  if (actuel) await prisma.deverrouillage.deleteMany({ where: { jetonHash: empreinte(actuel) } });
  const jeton = randomBytes(32).toString("base64url");
  const expireLe = new Date(Date.now() + DUREE_MS);
  await prisma.deverrouillage.create({ data: { jetonHash: empreinte(jeton), utilisateurId, zone, expireLe } });
  jar.set(COOKIE, jeton, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expireLe });
}

/** Referme toutes les parties (déconnexion). */
export async function fermerZones() {
  const jar = await cookies();
  const jeton = jar.get(COOKIE)?.value;
  if (jeton) await prisma.deverrouillage.deleteMany({ where: { jetonHash: empreinte(jeton) } });
  jar.delete(COOKIE);
}

export type IssuePin = { ok: true } | { ok: false; message: string };

/** Vérifie le code d'une zone ; 5 erreurs en 15 minutes bloquent la zone pour cet utilisateur. */
export async function verifierPin(zone: ZonePin, pin: string, utilisateurId: string): Promise<IssuePin> {
  const stocke = (await codes())[zone];
  if (!stocke) return { ok: true };
  const cle = `pin:${zone}:${utilisateurId}`;
  const echecs = await prisma.tentativeConnexion.count({ where: { email: cle, reussie: false, createdAt: { gt: new Date(Date.now() - FENETRE_MS) } } });
  if (echecs >= ESSAIS_MAX) return { ok: false, message: "Trop d'essais : réessayez dans 15 minutes." };
  const bon = /^\d{4,8}$/.test(pin) && (await verifierMotDePasse(pin, stocke));
  await prisma.tentativeConnexion.create({ data: { email: cle, reussie: bon } });
  if (!bon) {
    const reste = ESSAIS_MAX - echecs - 1;
    return { ok: false, message: reste > 0 ? `Code incorrect. ${reste} essai${reste > 1 ? "s" : ""} restant${reste > 1 ? "s" : ""}.` : "Code incorrect. Zone bloquée 15 minutes." };
  }
  return { ok: true };
}

/** Définit (ou retire, avec null) le code d'une zone. */
export async function definirPin(zone: ZonePin, pin: string | null) {
  if (pin === null) {
    await prisma.reglage.deleteMany({ where: { cle: cleReglage(zone) } });
    return;
  }
  const err = pinInvalide(pin);
  if (err) throw new Error(err);
  const valeur = await hacherMotDePasse(pin);
  await prisma.reglage.upsert({ where: { cle: cleReglage(zone) }, create: { cle: cleReglage(zone), valeur }, update: { valeur } });
}
