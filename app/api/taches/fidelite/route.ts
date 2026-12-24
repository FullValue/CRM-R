import { handleSchedule } from "@vercel/schedules";
import { releverCommandesSite } from "@/lib/fidelite/commandes-site";
import { detecterInactifs, traiterFile } from "@/lib/fidelite/messages";
import { oublierLimites } from "@/lib/fidelite/public";

/**
 * Tous les quarts d'heure : points des commandes du site, messages arrivés à échéance, clients inactifs.
 * Fonction privée (vercel.json) : seul le planificateur de Vercel l'appelle.
 */
export const maxDuration = 300;
export const POST = handleSchedule(async () => {
  // Commandes du site d'abord : un achat récent évite un rappel « tu nous manques ».
  const site = await releverCommandesSite();
  if (site.lues || site.erreur) console.log("[fidelite] commandes du site", JSON.stringify({ lues: site.lues, cartes: site.cartes.length, erreur: site.erreur }));
  await detecterInactifs();
  const bilan = await traiterFile();
  await oublierLimites();
  console.log("[fidelite] file traitée", JSON.stringify(bilan));
});
