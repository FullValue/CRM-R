import { createHmac } from "node:crypto";
import QRCode from "qrcode";
import { prisma, estDoublon } from "@/lib/db";
import { apercuCarte, type ApercuCarte } from "./apercu";
import { programmeFidelite } from "./cartes";
import { bandeRoute, FOURGON, paquet, TEINTES } from "./bande";
import { etatCommandesSite } from "./commandes-site";
import { autreCarteDuTelephone } from "./doublons";
import { dessinCadeau } from "./objets";
import { etatRaccordements, lienCarte, lienSite, urlPublique } from "./config";
import { lireNumero, pointsEnCours, trier } from "./parcours";

/** API lue par le site RDM : elle ne donne rien sans le jeton secret de la carte. */

export const ENTETES = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};
export const json = (corps: unknown, status = 200) => Response.json(corps, { status, headers: ENTETES });
export const preflight = () => new Response(null, { status: 204, headers: ENTETES });

/** Corps JSON limité à 8 Ko, ou null. */
export async function lireCorps(req: Request): Promise<Record<string, unknown> | null> {
  const texte = await req.text();
  if (texte.length > 8192) return null;
  try {
    const o = JSON.parse(texte) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Limite d'appels par adresse IP, comptée en base (les serveurs ne partagent
 * pas leur mémoire). L'adresse n'est jamais stockée : seule une empreinte
 * illisible l'est, effacée par la tâche planifiée.
 */
export async function depasseLimite(req: Request, type: string, max: number, fenetreMin: number): Promise<boolean> {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const empreinte = createHmac("sha256", process.env.CHIFFREMENT_CLE || "local").update(ip).digest("hex").slice(0, 24);
  const fenetre = Math.floor(Date.now() / (fenetreMin * 60_000)) * fenetreMin;
  const cle = `limite-fid:${fenetre}:${type}:${empreinte}`;
  const compter = () => prisma.compteur.upsert({ where: { cle }, create: { cle, valeur: 1 }, update: { valeur: { increment: 1 } } });
  try {
    return (await compter()).valeur > max;
  } catch (e) {
    if (!estDoublon(e)) throw e;
    return (await compter()).valeur > max;
  }
}

/** Compteurs de limite de plus d'un jour. Les autres compteurs (numéros de vente) ne sont jamais touchés. */
export async function oublierLimites() {
  const hier = Math.floor(Date.now() / 60_000) - 1440;
  const cles = await prisma.compteur.findMany({ where: { cle: { startsWith: "limite-fid:" } }, select: { cle: true } });
  const vieilles = cles.filter((c) => Number(c.cle.split(":")[1]) < hier).map((c) => c.cle);
  if (vieilles.length) await prisma.compteur.deleteMany({ where: { cle: { in: vieilles } } });
}

/** « demo » : bouton visible en local tant que le compte Apple ou Google manque. */
const etatWallet = (pret: boolean) => (pret ? "pret" : process.env.NODE_ENV === "production" ? "absent" : "demo") as "pret" | "demo" | "absent";

export async function programmePublic() {
  const p = await programmeFidelite();
  const r = etatRaccordements();
  return {
    ouvert: p.actif && !r.bloque,
    nom: p.nom,
    titre: p.banniereTitre,
    texte: p.banniereTexte,
    pointsParEuro: p.pointsParEuro,
    bonusBienvenue: p.bonusBienvenue,
    whatsapp: p.lienWhatsapp,
    wallets: { apple: etatWallet(r.apple), google: etatWallet(r.google) },
    // Le panier ne promet des points que si les commandes du site sont bien relevées.
    panier: process.env.NODE_ENV !== "production" || !!(await etatCommandesSite())?.ok,
    paliers: trier(p.paliers.filter((x) => x.actif)).map((x) => ({ points: x.points, libelle: x.libelle, description: x.description, icone: x.icone, dessin: dessinCadeau(x.icone, String(x.points)) })),
    // Dessins de la scène animée : les mêmes que sur la carte Wallet.
    scene: { teintes: TEINTES, fourgon: FOURGON, avenir: paquet("cible"), pris: paquet("pris") },
  };
}

export async function qrSvg(numero: string) {
  const svg = await QRCode.toString(numero, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0A0A0A", light: "#FFFFFF" } });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Ce que voit le client. Ni téléphone, ni e-mail, ni nom complet. */
export async function vueCarte(a: ApercuCarte) {
  const r = etatRaccordements();
  const base = `${urlPublique()}/api/public/fidelite/carte/${a.carte.jeton}`;
  return {
    numero: a.carte.numero,
    prenom: a.carte.prenom,
    active: a.carte.statut === "ACTIVE",
    points: a.points,
    tour: a.carte.tour,
    pointsParEuro: a.programme.pointsParEuro,
    prochain: a.prochain ? { libelle: a.prochain.palier.libelle, points: a.prochain.palier.points, manquants: a.prochain.manquants } : null,
    paliers: a.paliers.map((p) => ({ points: p.points, libelle: p.libelle, description: p.description, icone: p.icone, dessin: dessinCadeau(p.icone, String(p.points)), atteint: p.points <= a.points })),
    cadeaux: a.disponibles.map((d) => ({ libelle: d.libelle, icone: d.icone })),
    offre: a.offre && { id: a.offre.id, titre: a.offre.titre, message: a.offre.message },
    messages: a.carte.envois.slice(0, 5).map((e) => ({ titre: e.titre, message: e.message, le: e.envoyeLe?.toISOString() ?? null })),
    historique: a.carte.mouvements.map((m) => ({ libelle: m.libelle, points: m.points, le: m.createdAt.toISOString() })),
    accordMessages: a.carte.accordMessages,
    route: bandeRoute(a.paliers, a.points),
    qr: await qrSvg(a.carte.numero),
    lien: lienCarte(a.carte.jeton),
    site: lienSite(a.carte.jeton),
    whatsapp: a.programme.lienWhatsapp,
    // Aperçu local : montre aussi ce qui n'est pas encore raccordé.
    demo: process.env.NODE_ENV !== "production",
    wallets: { apple: etatWallet(r.apple), google: etatWallet(r.google) },
    // Prouvé par l'iPhone lui-même : il s'inscrit au service Wallet dès que la carte est ajoutée.
    dansWallet: { apple: a.carte._count.appareils > 0 },
    // Une autre carte RDM est dans le même téléphone.
    autreCarte: a.carte._count.appareils > 0 ? await autreCarteDuTelephone(a.carte.id) : null,
    ajouter: { apple: `${base}/apple`, google: `${base}/google` },
  };
}
export type VueCarte = Awaited<ReturnType<typeof vueCarte>>;

/** Carte désignée par son numéro, tapé dans le panier : ses points, jamais l'identité du client. */
export async function vueParNumero(brut: string) {
  const numero = lireNumero(brut);
  const c = numero && (await prisma.carteFidelite.findUnique({ where: { numero } }));
  if (!c || c.statut !== "ACTIVE") return null;
  return { numero: c.numero, points: pointsEnCours({ total: c.pointsTotal, base: c.pointsBase, tour: c.tour }) };
}

export async function vueParJeton(jeton: string) {
  if (!/^[\w-]{20,64}$/.test(jeton)) return null;
  const a = await apercuCarte({ jeton });
  return a && (await vueCarte(a));
}
