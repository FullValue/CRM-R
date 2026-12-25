import { prisma } from "@/lib/db";
import { configApple, configEmail, configGoogle, lienCarte, lienSite } from "./config";
import { notifierApple } from "./apple";
import { majObjetGoogle, messageGoogle } from "./google";

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** E-mail aux couleurs de RDM (service Resend). */
export async function envoyerEmail(a: string, titre: string, message: string, lien: string, bouton = "Voir ma carte") {
  const c = configEmail();
  if (!c) return false;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f4f2;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#0a0a0a"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:480px;background:#fff;border-radius:18px" cellpadding="0" cellspacing="0"><tr><td style="padding:36px 32px"><p style="margin:0 0 28px;font-size:14px;font-weight:600">RDM Parfumerie</p><h1 style="margin:0 0 12px;font-size:26px;line-height:1.15;letter-spacing:-.5px">${echapper(titre)}</h1><p style="margin:0 0 28px;font-size:16px;line-height:1.5;color:#444">${echapper(message)}</p><a href="${echapper(lien)}" style="display:inline-block;background:#0a0a0a;color:#fff;text-decoration:none;border-radius:99px;padding:14px 26px;font-size:16px">${echapper(bouton)}</a></td></tr></table><p style="max-width:440px;margin:20px auto 0;font-size:12px;line-height:1.5;color:#777">Tu reçois cet e-mail car tu as une carte de fidélité RDM. Tu peux arrêter les messages depuis ta carte.</p></td></tr></table></body></html>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${c.cle}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: c.expediteur, to: [a], subject: titre, html, text: `${message}\n\n${lien}` }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`E-mail refusé (${r.status})`);
  return true;
}

/**
 * Diffuse un message sur tous les canaux raccordés. La page de la carte le
 * montre toujours ; Apple et Google Wallet le notifient sur l'écran verrouillé.
 */
export async function diffuser(carteId: string, m: { id: string; titre: string; message: string; offre?: boolean }) {
  const canaux = ["CARTE"];
  const erreurs: string[] = [];
  const c = await prisma.carteFidelite.findUnique({ where: { id: carteId }, include: { appareils: true } });
  if (!c) return { canaux, erreurs };
  const essayer = async (canal: string, fn: () => Promise<boolean>) => {
    try {
      if (await fn()) canaux.push(canal);
    } catch (e) {
      erreurs.push(`${canal} : ${e instanceof Error ? e.message : "erreur"}`);
    }
  };
  if (configApple() && c.appareils.length) await essayer("APPLE", async () => (await notifierApple(c.appareils)) > 0);
  if (configGoogle() && c.googleAjouteeLe) await essayer("GOOGLE", async () => (await majObjetGoogle(c.id)) && (await messageGoogle(c.id, m)));
  if (configEmail()) await essayer("EMAIL", () => m.offre ? envoyerEmail(c.email, m.titre, m.message, lienSite(c.jeton, "offre"), "Voir l'offre") : envoyerEmail(c.email, m.titre, m.message, lienCarte(c.jeton)));
  return { canaux, erreurs };
}

/** Points modifiés sans message : les cartes Wallet se mettent à jour en silence. */
export async function rafraichirWallets(carteId: string) {
  const c = await prisma.carteFidelite.findUnique({ where: { id: carteId }, include: { appareils: true } });
  if (!c) return;
  await Promise.allSettled([
    configApple() && c.appareils.length ? notifierApple(c.appareils) : null,
    configGoogle() && c.googleAjouteeLe ? majObjetGoogle(c.id) : null,
  ]);
}

/** Cadeau ajouté, renommé ou retiré : toutes les cartes installées se redessinent, sans notification. */
export async function rafraichirToutesLesCartes(activiteId: string) {
  await prisma.carteFidelite.updateMany({ where: { activiteId }, data: { majLe: new Date() } });
  if (configApple()) {
    const appareils = await prisma.appareilWallet.findMany({ where: { carte: { activiteId } }, select: { id: true, jetonPush: true } });
    await notifierApple(appareils).catch((e) => console.error("[fidelite] Apple Wallet", e instanceof Error ? e.message : e));
  }
  if (configGoogle()) {
    const cartes = await prisma.carteFidelite.findMany({ where: { activiteId, googleAjouteeLe: { not: null } }, select: { id: true } });
    for (let i = 0; i < cartes.length; i += 10) await Promise.allSettled(cartes.slice(i, i + 10).map((c) => majObjetGoogle(c.id)));
  }
}
