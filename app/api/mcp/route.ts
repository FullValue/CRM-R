import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { contexteDepuisJeton } from "@/lib/agent/cles";
import { repondre } from "@/lib/agent/protocole";
import { envoyerEnsuite } from "@/lib/fidelite/apres";
import { traiterFile } from "@/lib/fidelite/messages";

/**
 * Point d'entrée des assistants (Muse) : connecteur MCP. La clé arrive en en-tête
 * (« Authorization: Bearer … »), ou dans l'adresse (?key=…) pour les assistants
 * qui ne savent pas envoyer d'en-tête. Voir docs/MUSE.md.
 */
const TAILLE_MAX = 200_000;
const json = (corps: unknown, status = 200, entetes: Record<string, string> = {}) => Response.json(corps, { status, headers: { "Cache-Control": "no-store", ...entetes } });

export async function POST(req: Request) {
  const jeton = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? new URL(req.url).searchParams.get("key");
  const ctx = await contexteDepuisJeton(jeton);
  if (!ctx) return json({ error: "Clé manquante, inconnue ou coupée." }, 401, { "WWW-Authenticate": "Bearer" });
  const texte = await req.text();
  if (texte.length > TAILLE_MAX) return json({ error: "Demande trop longue." }, 413);
  let corps: unknown;
  try {
    corps = JSON.parse(texte);
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON invalide" } }, 400);
  }
  const { reponse, suites, ecrit } = await repondre(corps, ctx);
  for (const s of suites) {
    if (s.campagne) after(() => traiterFile().then(() => undefined));
    else envoyerEnsuite(s);
  }
  if (ecrit) revalidatePath("/", "layout");
  return reponse === null ? new Response(null, { status: 202 }) : json(reponse);
}

export function GET() {
  return json({ error: "Connecteur MCP du CRM : utilise POST." }, 405, { Allow: "POST" });
}
