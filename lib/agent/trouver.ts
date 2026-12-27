import { prisma } from "@/lib/db";
import { euros } from "@/lib/argent";
import { dateCourte } from "@/lib/dates";
import { ESPACES, estEspace, estMarqueMaison, LISTE_ESPACES, type EspaceId } from "@/lib/domaine";
import { estClientDePassage, normaliserNomClient } from "@/lib/calcul/clients";
import { ErreurMetier } from "@/lib/services/resultat";
import { masquerTelephone } from "./masque";

/**
 * Retrouve ce dont parle la personne. Une seule réponse possible : on la prend.
 * Plusieurs, ou aucune : on renvoie les choix, l'assistant doit demander.
 */
export class Ambigu extends ErreurMetier {
  constructor(message: string, public choix: string[]) {
    super(message);
    this.name = "Ambigu";
  }
}

const cle = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const contientTout = (texte: string, demande: string) => { const t = cle(texte); return cle(demande).split(" ").every((m) => t.includes(m)); };

export function lireEspace(x: string | undefined): EspaceId | undefined {
  if (!x) return undefined;
  if (estEspace(x)) return x;
  const trouve = LISTE_ESPACES.filter((e) => cle(ESPACES[e].nom).includes(cle(x)) || cle(x).includes(cle(ESPACES[e].court)));
  if (trouve.length === 1) return trouve[0];
  throw new Ambigu(`Espace « ${x} » inconnu.`, LISTE_ESPACES.map((e) => `${ESPACES[e].nom} (espace: ${e})`));
}

const inclure = { reference: { include: { prixTouche: true } } } as const;
export async function articles(espace?: EspaceId) {
  return prisma.format.findMany({ where: { activiteId: espace ?? { in: [...LISTE_ESPACES] }, etat: "ACTIF", reference: { etat: "ACTIF" } }, include: inclure, orderBy: [{ reference: { libelle: "asc" } }, { contenanceMl: "asc" }] });
}
export type Article = Awaited<ReturnType<typeof articles>>[number];

export const nomArticle = (f: { libelle: string; reference: { libelle: string } }) => `${f.reference.libelle} ${f.libelle}`;
export function decrireStock(f: { activiteId: string; quantite: number; quantiteCamion: number }): string {
  return estMarqueMaison(f.activiteId) ? `${f.quantite} en stock` : `${f.quantiteCamion} dans le camion, ${f.quantite - f.quantiteCamion} au dépôt`;
}
const choixArticle = (f: Article) => `${nomArticle(f)} · ${ESPACES[f.activiteId as EspaceId].nom} · ${euros(f.prixVenteCents)} · ${decrireStock(f)} (sku: ${f.sku}, espace: ${f.activiteId})`;

/** Références qui correspondent à une recherche libre : nom exact d'abord, sinon tous les mots. */
export function filtrerArticles(tous: Article[], parfum: string): Article[] {
  const q = cle(parfum);
  const exacts = tous.filter((f) => f.id === parfum || cle(f.sku) === q || cle(f.reference.code) === q || cle(f.reference.libelle) === q);
  if (exacts.length) return exacts;
  return tous.filter((f) => contientTout(`${f.reference.libelle} ${f.libelle} ${f.reference.code} ${f.sku} ${f.reference.marque ?? ""}`, parfum));
}

export async function trouverArticle(p: { parfum: string; format?: string; espace?: string }): Promise<Article> {
  const espace = lireEspace(p.espace);
  const tous = await articles(espace);
  let trouves = filtrerArticles(tous, p.parfum);
  if (trouves.length === 0) {
    const mots = cle(p.parfum).split(" ").filter((m) => m.length > 2);
    const proches = tous.filter((f) => mots.some((m) => cle(f.reference.libelle).includes(m.slice(0, Math.max(4, m.length - 3)))));
    throw new Ambigu(`Aucun parfum ne correspond à « ${p.parfum} »${espace ? ` dans ${ESPACES[espace].nom}` : ""}. Demande le nom exact.`, proches.slice(0, 8).map(choixArticle));
  }
  if (p.format) {
    const f = cle(p.format).replace(/\s/g, "");
    const parFormat = trouves.filter((x) => cle(x.libelle).replace(/\s/g, "") === f || (x.contenanceMl !== null && (f === String(x.contenanceMl) || f === `${x.contenanceMl}ml`)));
    if (parFormat.length === 0) throw new Ambigu(`Pas de format « ${p.format} » pour « ${p.parfum} ». Demande lequel.`, trouves.slice(0, 12).map(choixArticle));
    trouves = parFormat;
  }
  if (trouves.length > 1) throw new Ambigu(`Plusieurs articles correspondent à « ${p.parfum}${p.format ? ` ${p.format}` : ""} ». Demande lequel, puis rappelle l'outil avec son sku et son espace.`, trouves.slice(0, 12).map(choixArticle));
  return trouves[0];
}

const chiffres = (t: string) => t.replace(/\D/g, "").replace(/^(?:00)?33(?=\d{9}$)/, "0");

/** Clients par nom, ou par numéro de téléphone complet (jamais par morceau de numéro). */
export async function chercherClients(espace: EspaceId, q: string) {
  const clients = await prisma.client.findMany({ where: { activiteId: espace }, include: { ventes: { where: { statut: "CONFIRMEE" }, orderBy: { dateVente: "desc" }, take: 1, select: { dateVente: true } }, carte: { select: { id: true, numero: true, telephone: true, email: true } } }, orderBy: { updatedAt: "desc" } });
  const n = chiffres(q);
  if (n.length >= 10) return clients.filter((c) => [c.telephone, c.carte?.telephone].some((t) => t && chiffres(t) === n));
  if (q.includes("@")) return clients.filter((c) => [c.email, c.carte?.email].some((e) => e?.toLowerCase() === q.trim().toLowerCase()));
  const mots = normaliserNomClient(q).split(" ").filter(Boolean);
  return mots.length ? clients.filter((c) => c.id === q || mots.every((m) => c.nomNormalise.includes(m))) : [];
}
type ClientTrouve = Awaited<ReturnType<typeof chercherClients>>[number];
const choixClient = (c: ClientTrouve) => `${c.nom}${c.telephone ? ` · ${masquerTelephone(c.telephone)}` : ""}${c.ventes[0] ? ` · dernier achat le ${dateCourte(c.ventes[0].dateVente)}` : ""} (client_id: ${c.id})`;

/** Client d'une vente : fiche existante, nouveau client annoncé comme tel, ou client de passage. */
export async function trouverClientVente(espace: EspaceId, p: { client: string; client_id?: string; nouveau_client?: boolean }): Promise<{ id: string | null; nom: string; nouveau: boolean }> {
  if (p.client_id) {
    const c = await prisma.client.findFirst({ where: { id: p.client_id, activiteId: espace } });
    if (!c) throw new ErreurMetier("Ce client_id n'existe pas dans cet espace. Cherche le client à nouveau.");
    return { id: c.id, nom: c.nom, nouveau: false };
  }
  const nom = p.client.trim().replace(/\s+/g, " ");
  if (estClientDePassage(nom)) return { id: null, nom, nouveau: false };
  const trouves = await chercherClients(espace, nom);
  const exact = trouves.find((c) => c.nomNormalise === normaliserNomClient(nom));
  if (p.nouveau_client) {
    if (exact) throw new Ambigu(`Une fiche « ${exact.nom} » existe déjà : demande un nom qui les distingue (ex. avec le nom de famille).`, [choixClient(exact)]);
    return { id: null, nom, nouveau: true };
  }
  if (exact && trouves.length === 1) return { id: exact.id, nom: exact.nom, nouveau: false };
  if (trouves.length) throw new Ambigu(`Plusieurs clients possibles pour « ${nom} ». Demande lequel, puis rappelle l'outil avec client_id, ou nouveau_client: true si c'est quelqu'un d'autre.`, trouves.slice(0, 10).map(choixClient));
  return { id: null, nom, nouveau: true };
}

export async function trouverClient(espace: EspaceId, q: string): Promise<ClientTrouve> {
  const trouves = await chercherClients(espace, q);
  if (trouves.length === 1) return trouves[0];
  if (!trouves.length) throw new Ambigu(`Aucun client ne correspond à « ${q} » dans ${ESPACES[espace].nom}. Demande le nom exact.`, []);
  throw new Ambigu(`Plusieurs clients correspondent à « ${q} ». Demande lequel, puis utilise son client_id.`, trouves.slice(0, 10).map(choixClient));
}

export const inclureVente = { lignes: { include: { format: { select: { activiteId: true } } } }, vendeur: { select: { nom: true } }, auteur: { select: { nom: true } } } as const;
export async function trouverVente(numero: string) {
  const n = numero.trim().toUpperCase().replace(/\s/g, "");
  const v = await prisma.vente.findFirst({ where: { OR: [{ numero: n }, { id: numero }] }, include: { ...inclureVente, corrections: { orderBy: { createdAt: "desc" } } } });
  if (!v) throw new ErreurMetier(`Vente « ${numero} » introuvable. Le numéro ressemble à V26-00012 : retrouve-la avec lister_ventes.`);
  return v;
}
