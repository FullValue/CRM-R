import { prisma, estDoublon } from "@/lib/db";
import { ErreurShopify, requeteShopify, type BoutiqueConnexion } from "@/lib/shopify/client";
import { informerCarte } from "./apres";
import { carteDeCommande, crediter, programmeFidelite } from "./cartes";
import { ESPACE_FIDELITE } from "./domaine";
import { pointsPourMontant } from "./parcours";

/**
 * Points des commandes du site. Ils viennent du montant payé, pas des articles :
 * une commande compte même si ses produits n'existent pas dans le CRM.
 * Les points suivent la commande : remboursée ou annulée, elle les rend.
 */

export type CommandeSite = {
  /** Identifiant numérique Shopify. */
  id: string;
  nom: string;
  creeLe: Date;
  /** Paiement encaissé (y compris remboursé ensuite). */
  payee: boolean;
  annulee: boolean;
  /** Articles, remises déduites, sans la livraison ni ce qui a été rendu. */
  articlesCents: number;
  /** Encaissé moins remboursé, livraison comprise. */
  encaisseCents: number;
  numeroCarte?: string | null;
  email?: string | null;
  telephone?: string | null;
};

export const ATTRIBUT_CARTE = "Carte RDM";
const PAYEE = new Set(["PAID", "PARTIALLY_REFUNDED", "REFUNDED"]);
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;

/** Montant qui donne des points : jamais la livraison, jamais ce qui a été remboursé. */
export function montantFidelite(c: Pick<CommandeSite, "payee" | "annulee" | "articlesCents" | "encaisseCents">): number {
  return c.payee && !c.annulee ? Math.max(0, Math.min(c.articlesCents, c.encaisseCents)) : 0;
}

/**
 * Met les points en accord avec la commande et renvoie la carte modifiée, ou
 * null. Rejouable sans risque : seul l'écart est ajouté ou retiré. La première
 * carte créditée garde la commande.
 */
export async function alignerCommandeSite(c: CommandeSite, activiteId: string = ESPACE_FIDELITE): Promise<string | null> {
  const prefixe = `shopify:${c.id}:`;
  const deja = await prisma.mouvementPoints.findMany({ where: { cleUnique: { startsWith: prefixe } }, select: { carteId: true, points: true } });
  let carteId = deja[0]?.carteId;
  if (!carteId) {
    const trouvee = await carteDeCommande(activiteId, { numero: c.numeroCarte, email: c.email, telephone: c.telephone });
    // Reconnue par ses coordonnées : seulement pour les achats faits depuis qu'elle a sa carte.
    if (!trouvee || (!trouvee.parNumero && c.creeLe < trouvee.creeeLe)) return null;
    carteId = trouvee.carteId;
  }
  const programme = await programmeFidelite(activiteId);
  const ecart = pointsPourMontant(montantFidelite(c), programme.pointsParEuro) - deja.reduce((n, m) => n + m.points, 0);
  if (ecart === 0) return null;
  const carte = await prisma.carteFidelite.findUniqueOrThrow({ where: { id: carteId }, select: { statut: true } });
  // Programme en pause ou carte bloquée : aucun gain, mais les retraits passent.
  if (ecart > 0 && (!programme.actif || carte.statut !== "ACTIVE")) return null;
  const type = ecart > 0 ? (deja.length ? "CORRECTION" : "ACHAT") : c.annulee ? "ANNULATION" : "CORRECTION";
  try {
    const r = await prisma.$transaction((tx) => crediter(tx, carteId, ecart, { type, libelle: `Commande ${c.nom} sur le site`, cleUnique: `${prefixe}${deja.length}` }));
    return r ? carteId : null;
  } catch (e) {
    // Notification et relevé au même instant : l'autre a déjà compté cette commande.
    if (estDoublon(e)) return null;
    throw e;
  }
}

/** Commande telle que l'envoient les notifications Shopify (REST). */
export function depuisNotification(p: Record<string, unknown>): CommandeSite {
  const o = p as {
    id: number | string; name?: string; created_at?: string; financial_status?: string; cancelled_at?: string | null; current_subtotal_price?: string; subtotal_price?: string; total_price?: string;
    refunds?: { transactions?: { kind?: string; status?: string; amount?: string }[] }[]; note_attributes?: { name?: string; value?: string }[];
    email?: string | null; phone?: string | null; customer?: { email?: string | null; phone?: string | null } | null;
  };
  const rendu = (o.refunds ?? []).flatMap((r) => r.transactions ?? []).filter((t) => t.kind === "refund" && t.status === "success").reduce((n, t) => n + cents(t.amount), 0);
  return {
    id: String(o.id), nom: o.name ?? String(o.id), creeLe: new Date(o.created_at ?? Date.now()),
    payee: PAYEE.has((o.financial_status ?? "").toUpperCase()), annulee: !!o.cancelled_at,
    articlesCents: cents(o.current_subtotal_price ?? o.subtotal_price), encaisseCents: cents(o.total_price) - rendu,
    numeroCarte: o.note_attributes?.find((a) => a.name === ATTRIBUT_CARTE)?.value, email: o.email ?? o.customer?.email, telephone: o.phone ?? o.customer?.phone,
  };
}

/* ---------- Relevé régulier des commandes ---------- */

type Montant = { shopMoney: { amount: string } } | null;
type NoeudCommande = {
  id: string; name: string; createdAt: string; updatedAt: string; cancelledAt: string | null; displayFinancialStatus: string | null;
  customAttributes: { key: string; value: string | null }[]; currentSubtotalPriceSet: Montant; netPaymentSet: Montant; email?: string | null; phone?: string | null;
};
type PageCommandes = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: NoeudCommande[] } };

const requete = (contact: boolean) => `query($q: String!, $apres: String) {
  orders(first: 50, after: $apres, sortKey: UPDATED_AT, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt updatedAt cancelledAt displayFinancialStatus
      customAttributes { key value }
      currentSubtotalPriceSet { shopMoney { amount } }
      netPaymentSet { shopMoney { amount } }
      ${contact ? "email phone" : ""}
    }
  }
}`;

export function depuisReleve(n: NoeudCommande): CommandeSite {
  return {
    id: n.id.split("/").pop()!, nom: n.name, creeLe: new Date(n.createdAt), payee: PAYEE.has(n.displayFinancialStatus ?? ""), annulee: !!n.cancelledAt,
    articlesCents: cents(n.currentSubtotalPriceSet?.shopMoney.amount), encaisseCents: cents(n.netPaymentSet?.shopMoney.amount),
    numeroCarte: n.customAttributes.find((a) => a.key === ATTRIBUT_CARTE)?.value, email: n.email, telephone: n.phone,
  };
}

const CLE_DEPUIS = "fidelite.site.depuis";
const CLE_ETAT = "fidelite.site.etat";
/** Relu à chaque passage : l'index de Shopify a parfois quelques minutes de retard. */
const RECOUVREMENT_MS = 15 * 60_000;
const PAGES_MAX = 20;

export type EtatCommandesSite = { ok: boolean; message: string; le: string };
const ecrire = (cle: string, valeur: string) => prisma.reglage.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });

export async function etatCommandesSite(): Promise<EtatCommandesSite | null> {
  const r = await prisma.reglage.findUnique({ where: { cle: CLE_ETAT } });
  try {
    return r && (JSON.parse(r.valeur) as EtatCommandesSite);
  } catch {
    return null;
  }
}

type Lecteur = <T>(b: BoutiqueConnexion, query: string, variables: Record<string, unknown>) => Promise<T>;

/**
 * Relit les commandes modifiées depuis le dernier passage. Rien n'est perdu si
 * le CRM ou Shopify s'arrête : le relevé suivant repart du même point.
 */
export async function releverCommandesSite(lireShopify: Lecteur = requeteShopify): Promise<{ lues: number; cartes: string[]; erreur?: string }> {
  const boutique = await prisma.boutique.findFirst({ where: { activiteId: ESPACE_FIDELITE, domaine: { not: null }, OR: [{ secretChiffre: { not: null } }, { jetonChiffre: { not: null } }] } });
  const premiere = await prisma.carteFidelite.findFirst({ where: { activiteId: ESPACE_FIDELITE }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  if (!boutique) return { lues: 0, cartes: [] };
  const connu = (await prisma.reglage.findUnique({ where: { cle: CLE_DEPUIS } }))?.valeur;
  const depuis = new Date(connu ?? premiere?.createdAt ?? Date.now());
  const q = `updated_at:>='${new Date(depuis.getTime() - RECOUVREMENT_MS).toISOString()}'`;
  const cartes = new Set<string>();
  let lues = 0;
  let repere = depuis;
  let bloque = false;
  try {
    let contact = true;
    const lirePage = async (apres: string | null) => {
      try {
        return await lireShopify<PageCommandes>(boutique, requete(contact), { q, apres });
      } catch (e) {
        // E-mail et téléphone dépendent de la formule Shopify : le numéro de carte suffit.
        if (!contact || !(e instanceof ErreurShopify) || !/not approved|email|phone/i.test(e.message)) throw e;
        contact = false;
        return lireShopify<PageCommandes>(boutique, requete(false), { q, apres });
      }
    };
    let apres: string | null = null;
    for (let page = 0; page < PAGES_MAX; page++) {
      const { orders }: PageCommandes = await lirePage(apres);
      for (const n of orders.nodes) {
        lues++;
        try {
          const carteId = await alignerCommandeSite(depuisReleve(n));
          if (carteId) cartes.add(carteId);
        } catch (e) {
          // Cette commande sera reprise au prochain passage ; les autres continuent.
          bloque = true;
          console.error(`[fidelite] commande ${n.name}`, e instanceof Error ? e.message : e);
        }
        if (!bloque && new Date(n.updatedAt) > repere) repere = new Date(n.updatedAt);
      }
      apres = orders.pageInfo.endCursor;
      if (!orders.pageInfo.hasNextPage) break;
    }
    await ecrire(CLE_DEPUIS, repere.toISOString());
    await ecrire(CLE_ETAT, JSON.stringify({ ok: true, message: contact ? "" : "Reconnues par le numéro de carte seulement.", le: new Date().toISOString() } satisfies EtatCommandesSite));
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 200) : "Erreur inattendue.";
    await ecrire(CLE_ETAT, JSON.stringify({ ok: false, message, le: new Date().toISOString() } satisfies EtatCommandesSite));
    return { lues, cartes: await informer(cartes), erreur: message };
  }
  return { lues, cartes: await informer(cartes) };
}

async function informer(cartes: Set<string>) {
  for (const id of cartes) await informerCarte(id).catch((e) => console.error("[fidelite] envoi", e instanceof Error ? e.message : e));
  return [...cartes];
}
