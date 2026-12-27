import { prisma } from "@/lib/db";
import { dateParis } from "@/lib/dates";
import { estEspace } from "@/lib/domaine";
import type { UtilisateurCourant } from "@/lib/auth/acces";
import { annulerVente, enregistrerVente, ENTITE_VENTE_SUPPRIMEE } from "@/lib/services/ventes";
import { carteDeCommande } from "@/lib/fidelite/cartes";

/**
 * Import des commandes Shopify payées comme ventes de l'activité propriétaire
 * de la boutique (canal Shopify). Rapprochement des articles par SKU ; une
 * commande déjà importée n'est jamais doublée (clé « shopify:<id> »).
 */

type CommandeShopify = {
  id: number | string;
  name?: string;
  created_at?: string;
  processed_at?: string;
  email?: string | null;
  phone?: string | null;
  customer?: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null } | null;
  /** Le site y inscrit le numéro de la carte de fidélité (attribut du panier). */
  note_attributes?: { name?: string; value?: string }[];
  line_items?: { sku?: string | null; title?: string; quantity: number; price: string; total_discount?: string }[];
  note?: string | null;
};

/** Compte système des imports : l'administrateur désigné le plus ancien. */
async function auteurSysteme(): Promise<UtilisateurCourant | null> {
  const u = await prisma.utilisateur.findFirst({
    where: { actif: true, role: "ADMIN" },
    orderBy: [{ gestionnaire: "desc" }, { createdAt: "asc" }],
    include: { habilitations: true },
  });
  if (!u) return null;
  return { id: u.id, nom: "Import Shopify", email: u.email, role: "ADMIN", gestionnaire: u.gestionnaire, prixModifiable: true, espaces: u.habilitations.map((h) => h.activiteId).filter(estEspace) };
}

export async function importerCommande(activiteId: string, c: CommandeShopify): Promise<string> {
  if (!estEspace(activiteId)) return "Activité inconnue";
  // Vente supprimée à la main dans le CRM : une notification répétée ne la recrée pas.
  if (await prisma.journalAudit.findFirst({ where: { entite: ENTITE_VENTE_SUPPRIMEE, entiteId: `shopify:${c.id}` }, select: { id: true } })) return `Commande ${c.name ?? c.id} supprimée dans le CRM : ignorée`;
  const auteur = await auteurSysteme();
  if (!auteur) return "Aucun administrateur actif pour porter l'import";
  const lignes: { formatId: string; quantite: number; prixUnitaireCents: number }[] = [];
  const ignores: string[] = [];
  for (const li of c.line_items ?? []) {
    const f = li.sku ? await prisma.format.findFirst({ where: { activiteId, sku: li.sku } }) : null;
    if (!f || li.quantity < 1) {
      ignores.push(li.sku || li.title || "article sans SKU");
      continue;
    }
    const remise = Math.round(Number(li.total_discount ?? 0) * 100);
    const prix = Math.max(0, Math.round(Number(li.price) * 100) - Math.round(remise / li.quantity));
    const deja = lignes.find((l) => l.formatId === f.id);
    if (deja) deja.quantite += li.quantity;
    else lignes.push({ formatId: f.id, quantite: li.quantity, prixUnitaireCents: prix });
  }
  if (lignes.length === 0) return `Aucun article rapproché (${ignores.join(", ") || "commande vide"})`;
  const date = dateParis(new Date(c.processed_at ?? c.created_at ?? Date.now()));
  const client = [c.customer?.first_name, c.customer?.last_name].filter(Boolean).join(" ") || `Client Shopify ${c.name ?? ""}`.trim();
  // Carte de fidélité du client : la vente rejoint sa fiche et lui donne ses points.
  const carte = await carteDeCommande(activiteId, {
    numero: c.note_attributes?.find((a) => a.name === "Carte RDM")?.value,
    email: c.email ?? c.customer?.email,
    telephone: c.phone ?? c.customer?.phone,
  });
  const issue = await enregistrerVente(
    {
      cleIdempotence: `shopify:${c.id}`,
      client: carte?.nom ?? client,
      clientId: carte?.clientId ?? null,
      commentaire: [`Commande Shopify ${c.name ?? c.id}`, ignores.length ? `Non rapprochés : ${ignores.join(", ")}` : ""].filter(Boolean).join(" · ").slice(0, 500),
      dateVente: date,
      canal: "SHOPIFY",
      zoneId: null,
      zoneProvenance: "NON_RENSEIGNEE",
      lignes,
      regleeLe: date,
      moyenPaiement: "CARTE",
    },
    auteur,
    { espace: activiteId, depuisShopify: true },
  );
  return issue.statut === "deja" ? `Commande ${c.name ?? c.id} déjà importée (${issue.numero})` : `Vente ${issue.numero} créée${ignores.length ? `, ${ignores.length} article(s) non rapproché(s)` : ""}`;
}

/** Commande annulée sur Shopify : la vente importée est annulée et remboursée. */
export async function annulerCommande(activiteId: string, c: CommandeShopify): Promise<string> {
  if (!estEspace(activiteId)) return "Activité inconnue";
  const vente = await prisma.vente.findUnique({ where: { cleIdempotence: `shopify:${c.id}` } });
  if (!vente || vente.statut === "ANNULEE") return "Aucune vente active à annuler";
  const auteur = await auteurSysteme();
  if (!auteur) return "Aucun administrateur actif pour porter l'import";
  // Le stock des articles liés suit l'inventaire Shopify : pas de remise en stock locale.
  await annulerVente(vente.id, { motif: `Commande ${c.name ?? c.id} annulée sur Shopify`, retourStock: false }, auteur, activiteId);
  return `Vente ${vente.numero} annulée`;
}
