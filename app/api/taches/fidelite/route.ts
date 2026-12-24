import { handleSchedule } from "@vercel/schedules";
import { detecterInactifs, traiterFile } from "@/lib/fidelite/messages";
import { oublierLimites } from "@/lib/fidelite/public";

/**
 * Tous les quarts d'heure : messages arrivés à échéance, clients inactifs.
 * Fonction privée (vercel.json) : seul le planificateur de Vercel l'appelle.
 */
export const maxDuration = 300;
export const POST = handleSchedule(async () => {
  await detecterInactifs();
  const bilan = await traiterFile();
  await oublierLimites();
  console.log("[fidelite] file traitée", JSON.stringify(bilan));
});
