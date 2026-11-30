import { PrismaClient } from "@prisma/client";

const globalPourPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Variables examinées dans le même ordre que prisma/preparer-postgresql.mjs. */
const VARIABLES_POSTGRESQL = ["DATABASE_URL_POOLED", "DATABASE_URL", "POSTGRES_URL", "PRISMA_DATABASE_URL"];

/**
 * URL PostgreSQL avec un réservoir de connexions dimensionné pour Vercel :
 * une même instance (Fluid Compute) sert plusieurs requêtes à la fois, et les
 * préchargements de liens en déclenchent des rafales. Par défaut Prisma
 * n'ouvre que 5 connexions et abandonne après 10 s d'attente (erreur P2024,
 * « Cette page n'a pas pu être chargée »). Les valeurs déjà présentes dans
 * l'URL sont respectées. Hors PostgreSQL (SQLite en local) : inchangé.
 */
function urlPostgresql(): string | undefined {
  const nom = VARIABLES_POSTGRESQL.find((n) => /^postgres(?:ql)?:\/\//i.test(process.env[n] ?? ""));
  if (!nom) return undefined;
  const url = new URL(process.env[nom]!);
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "10");
  if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "30");
  return url.toString();
}

function creerClient() {
  const url = urlPostgresql();
  return url ? new PrismaClient({ datasourceUrl: url }) : new PrismaClient();
}

export const prisma = globalPourPrisma.prisma ?? creerClient();

// Une seule instance par processus, en production comme en développement.
globalPourPrisma.prisma = prisma;

/** Client transactionnel Prisma. */
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/** Erreur Prisma de contrainte d'unicité. */
export function estDoublon(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}
