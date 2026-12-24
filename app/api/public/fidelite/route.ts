import { json, preflight, programmePublic } from "@/lib/fidelite/public";

/** Programme de fidélité affiché par la barre et le pop-up du site. Aucune donnée personnelle. */
export async function GET() {
  return json(await programmePublic());
}
export const OPTIONS = preflight;
