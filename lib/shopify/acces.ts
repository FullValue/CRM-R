import { chiffrer, dechiffrer } from "@/lib/chiffrement";

/**
 * Jeton d'accès Admin API d'une boutique, toujours côté serveur.
 *
 * - App du Dev Dashboard installée dans la même organisation Shopify que la
 *   boutique : flux « client_credentials ». Shopify rend un jeton de 24 h sans
 *   jeton de rafraîchissement ; on le garde chiffré avec son échéance, on le
 *   réutilise jusqu'à 5 min avant, puis on le redemande avec les mêmes
 *   identifiants.
 * - Jeton saisi sans échéance : jeton permanent d'une ancienne app
 *   personnalisée créée dans l'admin Shopify ; il est utilisé tel quel.
 *
 * Une app gérée par une autre organisation n'est pas admissible à ce flux
 * (Shopify répond shop_not_permitted) : il faudrait l'installation OAuth avec
 * jetons hors ligne expirants, non implémentée ici.
 */

export const MARGE_RENOUVELLEMENT_MS = 5 * 60 * 1000;

export type BoutiqueAcces = {
  id: string;
  domaine: string | null;
  jetonChiffre: string | null;
  jetonExpireLe: Date | null;
  clientId: string | null;
  secretChiffre: string | null;
};

export class ErreurAcces extends Error {
  constructor(
    message: string,
    public incertain = false,
  ) {
    super(message);
  }
}

export type DependancesAcces = {
  fetch: typeof fetch;
  maintenant: () => Date;
  /** Mémorise le nouveau jeton (chiffré) et son échéance. */
  enregistrer: (id: string, data: { jetonChiffre: string | null; jetonExpireLe: Date | null }) => Promise<void>;
};

async function enregistrerEnBase(id: string, data: { jetonChiffre: string | null; jetonExpireLe: Date | null }) {
  const { prisma } = await import("@/lib/db");
  await prisma.boutique.update({ where: { id }, data });
}

export const DEPENDANCES_PAR_DEFAUT: DependancesAcces = { fetch: (...a) => fetch(...a), maintenant: () => new Date(), enregistrer: enregistrerEnBase };

export function modeAcces(b: BoutiqueAcces): "identifiants" | "permanent" | "aucun" {
  if (b.clientId && b.secretChiffre) return "identifiants";
  if (b.jetonChiffre && !b.jetonExpireLe) return "permanent";
  return "aucun";
}

function lire(chiffre: string, quoi: string): string {
  try {
    return dechiffrer(chiffre);
  } catch {
    throw new ErreurAcces(`${quoi} illisible : vérifiez la clé de chiffrement du serveur (CHIFFREMENT_CLE).`);
  }
}

const ERREURS_OAUTH: Record<string, string> = {
  app_not_installed: "L'app n'est pas installée sur cette boutique : installez-la depuis le Dev Dashboard.",
  shop_not_permitted: "Cette boutique n'est pas dans la même organisation Shopify que l'app : le flux client_credentials n'est pas admissible.",
  application_cannot_be_found: "Client ID inconnu de Shopify : vérifiez l'identifiant de l'app.",
  invalid_client: "Identifiants client refusés par Shopify : vérifiez le Client ID et le secret.",
};

/** Demande un nouveau jeton de 24 h (client_credentials) et le mémorise chiffré. */
export async function renouvelerJeton(b: BoutiqueAcces, d: DependancesAcces = DEPENDANCES_PAR_DEFAUT): Promise<string> {
  if (!b.domaine) throw new ErreurAcces("Boutique non configurée : domaine manquant.");
  if (!b.clientId || !b.secretChiffre) throw new ErreurAcces("Identifiants client absents.");
  const secret = lire(b.secretChiffre, "Secret client");
  let rep: Response;
  try {
    rep = await d.fetch(`https://${b.domaine}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: b.clientId, client_secret: secret }).toString(),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new ErreurAcces("Shopify ne répond pas à la demande de jeton (délai dépassé ou réseau).", true);
  }
  // Le corps n'est jamais journalisé : en cas de succès il contient le jeton.
  const json = (await rep.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string; error_description?: string } | null;
  if (!rep.ok || !json?.access_token) {
    if (rep.status === 429) throw new ErreurAcces("Limite de requêtes Shopify atteinte : réessayer plus tard.", true);
    if (rep.status >= 500) throw new ErreurAcces(`Shopify a répondu ${rep.status} à la demande de jeton.`, true);
    const code = json?.error ?? "";
    const connu = Object.entries(ERREURS_OAUTH).find(([k]) => code.includes(k) || json?.error_description?.includes(k));
    // La description de Shopify ne contient jamais le secret ; tronquée par prudence.
    const detail = json?.error_description ? ` : ${json.error_description.slice(0, 200)}` : "";
    throw new ErreurAcces(connu ? connu[1] : `Jeton refusé par Shopify (${rep.status}${code ? ` · ${code}` : ""})${detail}.`);
  }
  const duree = typeof json.expires_in === "number" && json.expires_in > 0 ? json.expires_in : 86399;
  const jetonExpireLe = new Date(d.maintenant().getTime() + duree * 1000);
  const jetonChiffre = chiffrer(json.access_token);
  await d.enregistrer(b.id, { jetonChiffre, jetonExpireLe });
  // Réutilisé dans la même requête (boucles de rapprochement, etc.).
  b.jetonChiffre = jetonChiffre;
  b.jetonExpireLe = jetonExpireLe;
  return json.access_token;
}

/** Jeton valide : réutilisé jusqu'à son échéance (moins 5 min), sinon renouvelé. */
export async function jetonValide(b: BoutiqueAcces, d: DependancesAcces = DEPENDANCES_PAR_DEFAUT): Promise<string> {
  const mode = modeAcces(b);
  if (mode === "aucun") throw new ErreurAcces("Boutique non configurée : identifiants client ou jeton manquants.");
  if (mode === "permanent") return lire(b.jetonChiffre!, "Jeton");
  const encoreValide = b.jetonChiffre && b.jetonExpireLe && b.jetonExpireLe.getTime() - MARGE_RENOUVELLEMENT_MS > d.maintenant().getTime();
  if (encoreValide) return lire(b.jetonChiffre!, "Jeton");
  return renouvelerJeton(b, d);
}
