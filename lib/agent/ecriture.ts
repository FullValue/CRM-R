import { z } from "zod";
import { prisma } from "@/lib/db";
import { euros, saisieVersBp, saisieVersCents } from "@/lib/argent";
import { aujourdhui, dateCourte, estDateIso } from "@/lib/dates";
import { CANAUX, ESPACES, estEspaceDepenses, estMarqueMaison, MOYENS_PAIEMENT, type EspaceId, type MoyenPaiement } from "@/lib/domaine";
import { ErreurMetier } from "@/lib/services/resultat";
import { annulerVente, corrigerVente, enregistrerVente, modifierReglement, reglerVente, type LigneSaisie } from "@/lib/services/ventes";
import { creerClient, modifierClient } from "@/lib/services/clients";
import { chargerVersCamion, mouvementManuel, saisirStockLieu } from "@/lib/services/stock";
import { annulerLot, creerLot, mettreEnPlaceTesteur, retirerTesteur, transfererVersPm } from "@/lib/services/lots";
import { annulerDepense, creerDepense, modifierDepense, type SaisieDepense } from "@/lib/services/depenses";
import { ajouterMouvement, annulerMouvement, modifierMouvement } from "@/lib/services/tresorerie";
import { ajouterFormatProduit, changerPrixVente, creerProduit, saisirCout } from "@/lib/services/catalogue";
import { ajusterPoints, crediterMontant, rattacherVente } from "@/lib/fidelite/cartes";
import { cartesDuSegment, lancerCampagne } from "@/lib/fidelite/messages";
import { ESPACE_FIDELITE, SEGMENTS, type Segment } from "@/lib/fidelite/domaine";
import { lireNumero } from "@/lib/fidelite/parcours";
import { lireReglages } from "@/lib/reglages";
import { masquerTexte } from "./masque";
import { alerteDate, alerteMontant, alertePrix, alerteQuantite, alerteStock } from "./seuils";
import { Ambigu, articles, lireEspace, nomArticle, trouverArticle, trouverClient, trouverClientVente, trouverVente, type Article } from "./trouver";
import { ecriture, type OutilEcriture } from "./types";

const montant = z.union([z.number(), z.string()]);
const cents = (v: number | string, quoi = "Montant"): number => {
  const c = saisieVersCents(typeof v === "number" ? (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? v.toFixed(2) : "invalide") : v);
  if (c === null) throw new ErreurMetier(`${quoi} invalide : « ${v} ». Un montant en euros, avec deux décimales au plus (ex. 45 ou 12,50).`);
  return c;
};
const jour = (d: string | undefined, quoi = "Date") => {
  const v = d ?? aujourdhui();
  if (!estDateIso(v)) throw new ErreurMetier(`${quoi} invalide : « ${d} ». Format attendu : AAAA-MM-JJ.`);
  if (v > aujourdhui()) throw new ErreurMetier(`${quoi} dans le futur : ${dateCourte(v)}. Demande la bonne date.`);
  return v;
};
const date = z.string().optional().describe("AAAA-MM-JJ, aujourd'hui par défaut");
const article = {
  parfum: z.string().min(1).describe("Nom du parfum, ou son sku"),
  format: z.string().optional().describe("ex. 50 ml. À demander s'il y en a plusieurs."),
  espace: z.string().optional().describe("maya, amari, sansmarque ou pm, si le parfum existe dans plusieurs espaces"),
};
const MOYENS = { especes: "ESPECES", carte: "CARTE", virement: "VIREMENT" } as const;
const moyen = z.enum(["especes", "carte", "virement"]);
const lieuDemande = z.enum(["camion", "depot"]).optional().describe("Parfumerie Mobile : d'où sort ou où entre le stock");
const ou = (f: Article) => `${nomArticle(f)} (${ESPACES[f.activiteId as EspaceId].nom})`;
const espaceDepenses = (e: string) => { const x = lireEspace(e); if (!x || !estEspaceDepenses(x)) throw new ErreurMetier("Les dépenses se saisissent pour amari ou sansmarque. Demande lequel. Pour la Parfumerie Mobile, utilise ajouter_mouvement_tresorerie."); return x; };
const coutLot = (x: number | string | undefined, quoi: string) => (x === undefined ? null : cents(x, quoi));

async function trouverPoste(espace: EspaceId, nom: string) {
  const postes = await prisma.poste.findMany({ where: { activiteId: espace, actif: true } });
  const min = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const exact = postes.filter((p) => min(p.libelle) === min(nom)), proches = postes.filter((p) => min(p.libelle).includes(min(nom)));
  const t = exact.length ? exact : proches;
  if (t.length !== 1) throw new Ambigu(`Poste de dépense « ${nom} » ${t.length ? "ambigu" : "inconnu"}. Demande lequel.`, (t.length ? t : postes).map((p) => p.libelle));
  return t[0];
}
async function lireParts(espace: EspaceId, parts: { participant: string; pourcentage: number }[] | undefined): Promise<Pick<SaisieDepense, "modeRepartition" | "parts"> & { texte: string }> {
  if (!parts?.length) return { modeRepartition: "AUCUNE", parts: [], texte: "Sans répartition" };
  const tous = await prisma.participant.findMany({ where: { activiteId: espace } });
  const lues = parts.map((p) => {
    const t = tous.filter((x) => x.nom.toLowerCase().includes(p.participant.toLowerCase()));
    if (t.length !== 1) throw new Ambigu(`Participant « ${p.participant} » ${t.length ? "ambigu" : "inconnu"}. Demande lequel.`, tous.map((x) => x.nom));
    return { id: t[0].id, nom: t[0].nom, bp: saisieVersBp(String(p.pourcentage)) };
  });
  return { modeRepartition: "POURCENTAGE", parts: lues.map((l) => ({ participantId: l.id, valeur: l.bp })), texte: `Répartition : ${parts.map((p, i) => `${lues[i].nom} ${p.pourcentage} %`).join(", ")}` };
}

/** Carte par numéro, ou par client : une seule réponse possible, sinon on demande. */
async function trouverCarte(q: string) {
  const numero = lireNumero(q);
  const c = numero ? await prisma.carteFidelite.findUnique({ where: { numero } }) : null;
  if (c) return c;
  const client = await trouverClient(ESPACE_FIDELITE, q);
  if (!client.carte) throw new ErreurMetier(`${client.nom} n'a pas de carte de fidélité.`);
  return prisma.carteFidelite.findUniqueOrThrow({ where: { id: client.carte.id } });
}
const nomCarte = (c: { prenom: string; nom: string; numero: string }) => `Carte de ${c.prenom} ${c.nom} (${c.numero})`;

export const OUTILS_ECRITURE: OutilEcriture[] = [
  // ------------------------------------------------------------------ Ventes
  ecriture({
    nom: "enregistrer_vente",
    description: "Prépare une vente. Chaque parfum compte dans le chiffre d'affaires et le stock de sa marque : un panier de plusieurs marques donne une vente par marque. Demande toujours le client, l'article exact, la quantité et le moyen de paiement s'ils manquent.",
    schema: z.strictObject({
      client: z.string().min(2).describe("Nom du client, ou « client de passage »"),
      client_id: z.string().optional(), nouveau_client: z.boolean().optional().describe("true seulement si la personne confirme que c'est un nouveau client"),
      articles: z.array(z.strictObject({
        ...article, type: z.enum(["flacon", "blister", "decante"]).default("flacon"),
        quantite: z.number().int().min(1).max(999).default(1), prix_unitaire: montant.optional().describe("Prix catalogue si absent. Obligatoire pour une décante."), ml: z.number().int().min(1).max(500).optional().describe("Décante : quantité en ml"),
      })).min(1).max(20),
      moyen_paiement: moyen.optional(), plusieurs_moyens: z.array(z.strictObject({ moyen, montant })).optional().describe("Paiement en plusieurs fois, ex. 30 en carte et 20 en espèces"),
      non_payee: z.boolean().optional().describe("true si le client n'a pas encore payé"),
      date, canal: z.enum(["terrain", "whatsapp", "boutique", "autre"]).default("terrain"),
      stock: lieuDemande, commentaire: z.string().max(400).optional(), ville: z.string().max(120).optional(),
    }),
    preparer: async (a, ctx) => {
      const canal = a.canal.toUpperCase();
      if (!Object.hasOwn(CANAUX, canal)) throw new ErreurMetier("Canal inconnu.");
      if (!a.non_payee && !a.moyen_paiement && !a.plusieurs_moyens?.length) throw new ErreurMetier("Demande comment le client a payé : espèces, carte, virement, ou pas encore payé.");
      const [client, reglages] = [await trouverClientVente("pm", a), await lireReglages()];
      if (reglages["vente.zone_obligatoire"] === "OUI") throw new ErreurMetier("La zone de vente est obligatoire dans les réglages : cette vente se saisit dans le CRM.");
      const jourVente = jour(a.date, "Date de vente");
      const lignes: LigneSaisie[] = [], textes: string[] = [], alertes: string[] = [...alerteDate(jourVente)];
      let total = 0;
      for (const x of a.articles) {
        if (x.type === "decante") {
          const t = (await prisma.testeur.findMany({ where: { activiteId: "pm", statut: "ACTIF" }, include: { reference: true, format: true } })).filter((y) => y.id === x.parfum || y.reference.libelle.toLowerCase().includes(x.parfum.toLowerCase()));
          if (t.length !== 1) throw new Ambigu(`${t.length ? "Plusieurs testeurs" : "Aucun testeur en place"} pour « ${x.parfum} ». Demande lequel.`, t.map((y) => `${y.reference.libelle} ${y.format.libelle}, posé le ${dateCourte(y.dateMiseEnPlace)} (parfum: ${y.id})`));
          if (!x.ml || x.prix_unitaire === undefined) throw new ErreurMetier("Pour une décante, demande la quantité en ml et le prix.");
          const prix = cents(x.prix_unitaire, "Prix");
          lignes.push({ formatId: "", quantite: 1, prixUnitaireCents: prix, type: "DECANTE", testeurId: t[0].id, decanteMl: x.ml });
          textes.push(`Décante ${x.ml} ml de ${t[0].reference.libelle} : ${euros(prix)}`);
          total += prix;
          continue;
        }
        const f = await trouverArticle(x);
        const prix = x.prix_unitaire === undefined ? f.prixVenteCents : cents(x.prix_unitaire, "Prix");
        if (x.prix_unitaire === undefined && prix === 0) throw new ErreurMetier(`${ou(f)} n'a pas de prix au catalogue. Demande le prix de vente.`);
        lignes.push({ formatId: f.id, quantite: x.quantite, prixUnitaireCents: prix, type: x.type === "blister" ? "BLISTER" : "COMPLET" });
        textes.push(`${x.quantite} × ${ou(f)}${x.type === "blister" ? " sous blister" : ""} à ${euros(prix)}${prix !== f.prixVenteCents ? ` (catalogue : ${euros(f.prixVenteCents)})` : ""} = ${euros(prix * x.quantite)}`);
        alertes.push(...alertePrix(nomArticle(f), prix, f.prixVenteCents), ...alerteQuantite(nomArticle(f), x.quantite));
        total += prix * x.quantite;
      }
      const reglements = a.plusieurs_moyens?.map((m) => ({ moyen: MOYENS[m.moyen], montantCents: cents(m.montant) })) ?? null;
      const paiement = a.non_payee ? null : reglements ? "MIXTE" : MOYENS[a.moyen_paiement!];
      const source = a.stock === "depot" ? "DEPOT" : a.stock === "camion" ? "CAMION" : null;
      return {
        titre: `Vente de ${euros(total)} à ${client.nom}`,
        alertes,
        lignes: [
          `Client : ${client.nom}${client.nouveau ? " (NOUVEAU CLIENT, sa fiche sera créée)" : ""}`, ...textes, `Total : ${euros(total)}`,
          a.non_payee ? "Paiement : pas encore payé" : `Paiement : ${reglements ? reglements.map((r) => `${MOYENS_PAIEMENT[r.moyen]} ${euros(r.montantCents)}`).join(" + ") : MOYENS_PAIEMENT[paiement as MoyenPaiement]}`,
          `Date : ${dateCourte(jourVente)} · Canal : ${CANAUX[canal as keyof typeof CANAUX]} · Vendeur : ${ctx.titulaire.nom}`,
          ...(a.commentaire ? [`Commentaire : ${a.commentaire}`] : []),
        ],
        executer: async (cle) => {
          const r = await enregistrerVente(
            { cleIdempotence: `muse-${cle}`, client: client.nom, clientId: client.id, commentaire: a.commentaire, dateVente: jourVente, canal, vendeurId: ctx.titulaire.id, zoneId: null, zoneProvenance: "NON_RENSEIGNEE", lignes, regleeLe: a.non_payee ? null : jourVente, moyenPaiement: paiement, reglements, ville: a.ville ?? null, sourceStock: source },
            ctx.auteur,
          );
          return {
            message: `Vente ${r.numero} enregistrée : ${euros(r.montantCents)}.`,
            constats: [`Chiffre d'affaires : ${r.ventes.map((v) => `${ESPACES[v.espace].nom} ${euros(v.montantCents)}`).join(", ")}`, ...(r.fidelite ? [`Carte de fidélité : +${r.fidelite.gagnes} points`] : [])],
            suites: r.fidelite ? r.ventes.map((v) => ({ venteId: v.venteId })) : [],
          };
        },
      };
    },
  }),
  ecriture({
    nom: "modifier_vente",
    description: "Prépare la correction d'une vente : client, date, canal, commentaire, ou les lignes (numéro de ligne donné par voir_vente). Quantité 0 = retirer l'article. Pour ajouter un article oublié, enregistre une nouvelle vente.",
    schema: z.strictObject({
      numero: z.string(), motif: z.string().min(3).describe("Raison de la correction"),
      client: z.string().min(2).optional(), date: z.string().optional(), canal: z.enum(["terrain", "whatsapp", "boutique", "autre"]).optional(), commentaire: z.string().max(500).optional(),
      lignes: z.array(z.strictObject({ ligne: z.number().int().min(1), quantite: z.number().int().min(0).max(999).optional(), prix_unitaire: montant.optional(), cout_unitaire: montant.optional() })).optional(),
      stock_a_corriger: z.boolean().default(true).describe("false si l'écart de quantité ne correspond à aucun flacon réel"),
    }),
    preparer: async (a, ctx) => {
      const v = await trouverVente(a.numero);
      const formats = new Map((await prisma.format.findMany({ where: { id: { in: v.lignes.map((l) => l.formatId) } } })).map((f) => [f.id, f]));
      const changements: string[] = [], alertes: string[] = [];
      const dateVente = a.date ? jour(a.date, "Date de vente") : v.dateVente;
      const canal = a.canal && a.canal.toUpperCase() !== v.canal ? a.canal.toUpperCase() : v.canal;
      if (canal !== v.canal && v.canal === "SHOPIFY") throw new ErreurMetier("Le canal d'une commande du site ne se change pas.");
      if (a.client && a.client.trim() !== v.client) changements.push(`Client : ${v.client} → ${a.client.trim()}`);
      if (dateVente !== v.dateVente) { changements.push(`Date : ${dateCourte(v.dateVente)} → ${dateCourte(dateVente)}`); alertes.push(...alerteDate(dateVente)); }
      if (canal !== v.canal) changements.push(`Canal : ${CANAUX[v.canal as keyof typeof CANAUX] ?? v.canal} → ${CANAUX[canal as keyof typeof CANAUX]}`);
      if (a.commentaire !== undefined && a.commentaire !== (v.commentaire ?? "")) changements.push(`Commentaire : ${a.commentaire || "effacé"}`);
      for (const l of a.lignes ?? []) if (l.ligne > v.lignes.length) throw new ErreurMetier(`La vente ${v.numero} n'a que ${v.lignes.length} ligne(s).`);
      const lignes = v.lignes.map((l, i) => {
        const m = a.lignes?.find((x) => x.ligne === i + 1), nom = `${l.referenceLibelle} ${l.formatLibelle}`;
        const n = { id: l.id, quantite: m?.quantite ?? l.quantite, prixUnitaireCents: m?.prix_unitaire === undefined ? l.prixUnitaireCents : cents(m.prix_unitaire, "Prix"), coutUnitaireCents: m?.cout_unitaire === undefined ? l.coutUnitaireCents : cents(m.cout_unitaire, "Coût") };
        if (n.quantite !== l.quantite) { changements.push(n.quantite === 0 ? `${nom} : retiré de la vente` : `${nom} : quantité ${l.quantite} → ${n.quantite}`); alertes.push(...alerteQuantite(nom, n.quantite)); }
        if (n.prixUnitaireCents !== l.prixUnitaireCents) { changements.push(`${nom} : prix ${euros(l.prixUnitaireCents)} → ${euros(n.prixUnitaireCents)}`); if (l.typeVente !== "DECANTE") alertes.push(...alertePrix(nom, n.prixUnitaireCents, formats.get(l.formatId)?.prixVenteCents ?? 0)); }
        if (n.coutUnitaireCents !== l.coutUnitaireCents) changements.push(`${nom} : coût ${euros(l.coutUnitaireCents)} → ${euros(n.coutUnitaireCents)}`);
        return n;
      });
      if (!changements.length) throw new ErreurMetier("Rien à modifier : demande ce qui doit changer.");
      const nouveau = lignes.reduce((s, l) => s + l.quantite * l.prixUnitaireCents, 0);
      return {
        titre: `Modifier la vente ${v.numero} de ${v.client}`, alertes,
        lignes: [`Vente du ${dateCourte(v.dateVente)}, ${ESPACES[v.activiteId as EspaceId].nom}, vendeur ${v.vendeur.nom}`, ...changements, `Total : ${euros(v.montantCents)} → ${euros(nouveau)}`, `Motif : ${a.motif}`],
        executer: async () => {
          await corrigerVente(v.id, { motif: a.motif, client: a.client?.trim() ?? v.client, commentaire: a.commentaire ?? v.commentaire, dateVente, zoneId: v.zoneId, coutCommandeCents: v.coutCommandeCents, canal, repercuterStock: a.stock_a_corriger, lignes }, ctx.auteur, v.activiteId as EspaceId);
          return { message: `Vente ${v.numero} modifiée.`, suites: [{ venteId: v.id }] };
        },
      };
    },
  }),
  ecriture({
    nom: "annuler_vente",
    description: "Prépare l'annulation d'une vente. Elle reste au journal, sort du chiffre d'affaires, et le client est considéré comme remboursé si elle était payée. Demande si les articles sont revenus en stock.",
    schema: z.strictObject({ numero: z.string(), motif: z.string().min(3), articles_revenus_en_stock: z.boolean().describe("À demander à la personne") }),
    preparer: async (a, ctx) => {
      const v = await trouverVente(a.numero);
      return {
        titre: `Annuler la vente ${v.numero} de ${v.client}`,
        lignes: [`Vente du ${dateCourte(v.dateVente)}, ${ESPACES[v.activiteId as EspaceId].nom}, vendeur ${v.vendeur.nom}, ${euros(v.montantCents)}`, ...v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle} ${l.formatLibelle}`), v.regleeLe ? `Remboursement de ${euros(v.montantCents)} enregistré aujourd'hui` : "Vente non payée : aucun remboursement", a.articles_revenus_en_stock ? "Les articles reviennent en stock" : "Les articles ne reviennent pas en stock", `Motif : ${a.motif}`],
        executer: async () => {
          await annulerVente(v.id, { motif: a.motif, retourStock: a.articles_revenus_en_stock }, ctx.auteur, v.activiteId as EspaceId);
          return { message: `Vente ${v.numero} annulée.`, suites: [{ venteId: v.id }] };
        },
      };
    },
  }),
  ecriture({
    nom: "regler_vente",
    description: "Prépare l'encaissement d'une vente non payée, ou la correction de sa date ou de son moyen de paiement. « remettre_non_payee » retire l'encaissement.",
    schema: z.strictObject({ numero: z.string(), moyen: moyen.optional(), date, remettre_non_payee: z.boolean().optional() }),
    preparer: async (a, ctx) => {
      const v = await trouverVente(a.numero), e = v.activiteId as EspaceId;
      if (!a.remettre_non_payee && !a.moyen) throw new ErreurMetier("Demande le moyen de paiement : espèces, carte ou virement.");
      const le = a.date ? jour(a.date, "Date de règlement") : (v.regleeLe ?? aujourdhui());
      const avant = v.regleeLe ? `payée le ${dateCourte(v.regleeLe)} (${MOYENS_PAIEMENT[v.moyenPaiement as MoyenPaiement] ?? "moyen non précisé"})` : "non payée";
      const m = a.moyen ? MOYENS[a.moyen] : null;
      return {
        titre: `Règlement de la vente ${v.numero} de ${v.client}`, alertes: a.date ? alerteDate(le) : [],
        lignes: [`Montant : ${euros(v.montantCents)}`, `Avant : ${avant}`, `Après : ${a.remettre_non_payee ? "non payée, l'encaissement est retiré" : `payée le ${dateCourte(le)} (${MOYENS_PAIEMENT[m!]})`}`],
        executer: async () => {
          if (a.remettre_non_payee) await modifierReglement(v.id, { date: null, moyen: null }, ctx.auteur, e);
          else if (v.regleeLe) await modifierReglement(v.id, { date: le, moyen: m }, ctx.auteur, e);
          else await reglerVente(v.id, le, ctx.auteur, e, m);
          return { message: `Règlement de la vente ${v.numero} mis à jour.` };
        },
      };
    },
  }),
  // ----------------------------------------------------------------- Clients
  ecriture({
    nom: "creer_client",
    description: "Prépare une nouvelle fiche client. Une vente crée déjà la fiche toute seule.",
    schema: z.strictObject({ nom: z.string().min(2), telephone: z.string().optional(), email: z.string().optional(), note: z.string().max(1000).optional(), espace: z.string().default("pm") }),
    preparer: async (a, ctx) => {
      const e = lireEspace(a.espace) ?? "pm";
      return {
        titre: `Nouveau client ${a.nom}`,
        lignes: [`Espace : ${ESPACES[e].nom}`, `Téléphone : ${a.telephone ?? "non renseigné"}`, `E-mail : ${a.email ?? "non renseigné"}`, ...(a.note ? [`Note : ${a.note}`] : [])],
        executer: async () => { await creerClient(e, { nom: a.nom, telephone: a.telephone ?? null, email: a.email ?? null, note: a.note ?? null }, ctx.auteur); return { message: `Client ${a.nom} ajouté.` }; },
      };
    },
  }),
  ecriture({
    nom: "modifier_client",
    description: "Prépare la modification d'une fiche client (nom, téléphone, e-mail, note). Ne donne que ce qui change.",
    schema: z.strictObject({ client: z.string().describe("Nom exact ou client_id"), espace: z.string().default("pm"), nom: z.string().optional(), telephone: z.string().optional(), email: z.string().optional(), note: z.string().max(1000).optional() }),
    preparer: async (a, ctx) => {
      const e = lireEspace(a.espace) ?? "pm", c = await trouverClient(e, a.client);
      const n = { nom: a.nom ?? c.nom, telephone: a.telephone ?? c.telephone, email: a.email ?? c.email, note: a.note ?? c.note };
      const ch = (["nom", "telephone", "email", "note"] as const).filter((k) => n[k] !== c[k]).map((k) => `${{ nom: "Nom", telephone: "Téléphone", email: "E-mail", note: "Note" }[k]} : ${masquerTexte(c[k] ?? "vide")} → ${n[k] || "vide"}`);
      if (!ch.length) throw new ErreurMetier("Rien à modifier : demande ce qui doit changer.");
      return { titre: `Modifier la fiche de ${c.nom}`, lignes: ch, executer: async () => { await modifierClient(e, c.id, n, ctx.auteur); return { message: `Fiche de ${n.nom} mise à jour.` }; } };
    },
  }),
  // ------------------------------------------------------------------- Stock
  ecriture({
    nom: "ajuster_stock",
    description: "Prépare un ajout, un retrait ou une correction de stock après comptage. Pour la Parfumerie Mobile, demande si c'est le camion ou le dépôt.",
    schema: z.strictObject({ ...article, operation: z.enum(["ajouter", "retirer", "stock_reel"]).describe("stock_reel : quantité comptée réellement présente"), quantite: z.number().int().min(0).max(100000), lieu: lieuDemande, motif: z.string().min(3) }),
    preparer: async (a, ctx) => {
      const f = await trouverArticle(a), e = f.activiteId as EspaceId;
      if (e === "pm" && !a.lieu) throw new ErreurMetier("Demande si c'est le stock du camion ou du dépôt.");
      const lieu = e === "pm" && a.lieu === "camion" ? "CAMION" : "DEPOT";
      const actuel = lieu === "CAMION" ? f.quantiteCamion : f.quantite - f.quantiteCamion;
      const ecart = a.operation === "ajouter" ? a.quantite : a.operation === "retirer" ? -a.quantite : a.quantite - actuel;
      if (ecart === 0) throw new ErreurMetier(`Le stock est déjà à ${actuel} : rien à changer.`);
      return {
        titre: `Stock de ${ou(f)}`, alertes: alerteStock(nomArticle(f), ecart),
        lignes: [`${{ ajouter: "Ajout", retirer: "Retrait", stock_reel: "Correction après comptage" }[a.operation]} : ${ecart > 0 ? "+" : ""}${ecart}${e === "pm" ? ` (${lieu === "CAMION" ? "camion" : "dépôt"})` : ""}`, `Motif : ${a.motif}`],
        executer: async () => {
          if (a.operation === "stock_reel") await saisirStockLieu({ espace: e, formatId: f.id, emplacement: lieu, valeur: a.quantite, auteur: ctx.auteur });
          else await mouvementManuel({ espace: e, formatId: f.id, delta: ecart, type: ecart > 0 ? "ENTREE" : "AJUSTEMENT", motif: a.motif, emplacement: lieu, politique: "BLOQUER", auteur: ctx.auteur });
          return { message: `Stock de ${nomArticle(f)} mis à jour.` };
        },
      };
    },
  }),
  ecriture({
    nom: "charger_camion",
    description: "Prépare un chargement du camion depuis le dépôt, ou un retour au dépôt (Parfumerie Mobile).",
    schema: z.strictObject({ sens: z.enum(["charger", "rendre_au_depot"]), articles: z.array(z.strictObject({ parfum: article.parfum, format: article.format, quantite: z.number().int().min(1) })).min(1).max(100), motif: z.string().max(200).optional() }),
    preparer: async (a, ctx) => {
      const l: { f: Article; q: number }[] = [];
      for (const x of a.articles) l.push({ f: await trouverArticle({ ...x, espace: "pm" }), q: x.quantite });
      return {
        titre: a.sens === "charger" ? "Charger le camion" : "Rendre au dépôt", alertes: l.flatMap((x) => alerteStock(nomArticle(x.f), x.q)),
        lignes: l.map((x) => `${x.q} × ${nomArticle(x.f)}`),
        executer: async () => { const r = await chargerVersCamion(l.map((x) => ({ formatId: x.f.id, quantite: a.sens === "charger" ? x.q : -x.q })), a.motif ?? null, ctx.auteur); return { message: a.sens === "charger" ? `${r.charges} unité(s) chargée(s) dans le camion.` : `${r.rendus} unité(s) rendue(s) au dépôt.` }; },
      };
    },
  }),
  // -------------------------------------------------------------------- Lots
  ecriture({
    nom: "receptionner_lot",
    description: "Prépare la réception d'une commande (Parfumerie Mobile) ou d'une série de production (maya, amari, sansmarque). Les unités entrent en stock avec leur coût.",
    schema: z.strictObject({
      espace: z.string(), date, fournisseur: z.string().max(120).optional(), frais_communs: montant.optional().describe("Transport, douane… répartis sur les lignes"), note: z.string().max(500).optional(),
      articles: z.array(z.strictObject({ parfum: article.parfum, format: article.format, quantite: z.number().int().min(1).max(100000), cout_unitaire: montant.optional().describe("Prix d'achat, ou coût de production total d'un flacon"), cout_jus: montant.optional(), cout_flaconnage: montant.optional(), cout_autres: montant.optional() })).min(1).max(50),
    }),
    preparer: async (a, ctx) => {
      const e = lireEspace(a.espace);
      if (!e) throw new ErreurMetier("Demande dans quel espace réceptionner.");
      const marque = estMarqueMaison(e), le = jour(a.date, "Date de réception");
      const l: { f: Article; x: (typeof a.articles)[number]; saisie: Parameters<typeof creerLot>[1]["lignes"][number] }[] = [];
      for (const x of a.articles) {
        const f = await trouverArticle({ ...x, espace: e });
        const detail = [x.cout_jus, x.cout_flaconnage, x.cout_autres].some((y) => y !== undefined);
        if (x.cout_unitaire === undefined && !(marque && detail)) throw new ErreurMetier(`Demande le coût d'un ${nomArticle(f)}.`);
        l.push({ f, x, saisie: { formatId: f.id, quantite: x.quantite, coutAchatCents: marque ? null : coutLot(x.cout_unitaire, "Coût"), coutJusCents: coutLot(x.cout_jus, "Coût"), coutFlaconnageCents: coutLot(x.cout_flaconnage, "Coût"), coutAutresCents: marque && !detail ? coutLot(x.cout_unitaire, "Coût") : coutLot(x.cout_autres, "Coût") } });
      }
      const frais = a.frais_communs === undefined ? 0 : cents(a.frais_communs, "Frais");
      return {
        titre: `${marque ? "Série de production" : "Commande"} pour ${ESPACES[e].nom}`, alertes: [...alerteDate(le), ...l.flatMap((y) => alerteStock(nomArticle(y.f), y.x.quantite))],
        lignes: [`Date : ${dateCourte(le)}${a.fournisseur ? ` · Fournisseur : ${a.fournisseur}` : ""}`, ...l.map(({ f, x, saisie: s }) => `${x.quantite} × ${nomArticle(f)} à ${euros((s.coutAchatCents ?? 0) + (s.coutJusCents ?? 0) + (s.coutFlaconnageCents ?? 0) + (s.coutAutresCents ?? 0))} l'unité`), `Frais communs : ${euros(frais)}`],
        executer: async () => { const r = await creerLot(e, { type: marque ? "PRODUCTION" : "ACHAT", dateLot: le, fournisseur: a.fournisseur ?? null, fraisCents: frais, note: a.note ?? null, lignes: l.map((y) => y.saisie) }, ctx.auteur); return { message: `Lot ${r.numero} réceptionné.` }; },
      };
    },
  }),
  ecriture({
    nom: "annuler_lot",
    description: "Prépare l'annulation d'un lot dont aucune unité n'est encore sortie.",
    schema: z.strictObject({ numero: z.string(), motif: z.string().min(3) }),
    preparer: async (a, ctx) => {
      const lot = await prisma.lot.findUnique({ where: { numero: a.numero.trim().toUpperCase() }, include: { lignes: { include: { format: { include: { reference: true } } } } } });
      if (!lot) throw new ErreurMetier(`Lot « ${a.numero} » introuvable : retrouve-le avec lister_lots.`);
      return { titre: `Annuler le lot ${lot.numero}`, lignes: [`${ESPACES[lot.activiteId as EspaceId].nom}, reçu le ${dateCourte(lot.dateLot)}`, ...lot.lignes.map((l) => `${l.quantite} × ${nomArticle(l.format)}`), `Motif : ${a.motif}`], executer: async () => { await annulerLot(lot.activiteId as EspaceId, lot.id, a.motif, ctx.auteur); return { message: `Lot ${lot.numero} annulé.` }; } };
    },
  }),
  ecriture({
    nom: "transferer_vers_parfumerie_mobile",
    description: "Prépare le transfert d'unités d'une marque vers le stock de la Parfumerie Mobile. Attention : une fois transférées, leurs ventes comptent pour la Parfumerie Mobile, plus pour la marque.",
    schema: z.strictObject({ ...article, quantite: z.number().int().min(1), date, note: z.string().max(500).optional() }),
    preparer: async (a, ctx) => {
      const f = await trouverArticle(a), le = jour(a.date);
      return { titre: `Transférer ${ou(f)} vers la Parfumerie Mobile`, alertes: [...alerteStock(nomArticle(f), a.quantite), ...alerteDate(le)], lignes: [`${a.quantite} × ${ou(f)}, le ${dateCourte(le)}`, "Leurs ventes compteront dans le chiffre d'affaires de la Parfumerie Mobile"], executer: async () => { await transfererVersPm({ formatSourceId: f.id, quantite: a.quantite, dateLot: le, note: a.note ?? null }, ctx.auteur); return { message: "Transfert enregistré." }; } };
    },
  }),
  ecriture({
    nom: "poser_testeur",
    description: "Prépare la mise en place d'un testeur : une unité sort du stock.",
    schema: z.strictObject({ ...article, emplacement: z.string().max(120).optional(), date }),
    preparer: async (a, ctx) => {
      const f = await trouverArticle(a), le = jour(a.date);
      return { titre: `Testeur ${ou(f)}`, alertes: alerteDate(le), lignes: [`Posé le ${dateCourte(le)}${a.emplacement ? `, emplacement : ${a.emplacement}` : ""}`], executer: async () => { const t = await mettreEnPlaceTesteur(f.activiteId as EspaceId, { formatId: f.id, date: le, emplacement: a.emplacement ?? null, note: null }, ctx.auteur); return { message: `Testeur ${nomArticle(f)} en place.`, constats: [`Coût du testeur : ${euros((await prisma.testeur.findUniqueOrThrow({ where: { id: t.id } })).coutCents)}`] }; } };
    },
  }),
  ecriture({
    nom: "finir_testeur",
    description: "Prépare la fin d'un testeur vide ou abîmé. « remplacer » en pose un neuf au même endroit.",
    schema: z.strictObject({ testeur_id: z.string().describe("Donné par lister_testeurs"), remplacer: z.boolean(), date }),
    preparer: async (a, ctx) => {
      const t = await prisma.testeur.findUnique({ where: { id: a.testeur_id }, include: { reference: true, format: true } });
      if (!t) throw new ErreurMetier("Testeur introuvable : prends son testeur_id dans lister_testeurs.");
      const le = jour(a.date);
      return { titre: `Testeur ${t.reference.libelle} ${t.format.libelle} fini`, alertes: alerteDate(le), lignes: [`Fini le ${dateCourte(le)}`, a.remplacer ? "Un testeur neuf est posé au même endroit" : "Il n'est pas remplacé"], executer: async () => { await retirerTesteur(t.activiteId as EspaceId, t.id, le, ctx.auteur, { remettre: a.remplacer }); return { message: a.remplacer ? "Testeur remplacé." : "Testeur déclaré fini." }; } };
    },
  }),
  // --------------------------------------------------------------- Catalogue
  ecriture({
    nom: "creer_parfum",
    description: "Prépare un nouveau parfum au catalogue, avec son premier format.",
    schema: z.strictObject({ espace: z.string(), nom: z.string().min(2), code: z.string().describe("Code de référence, ex. SM-NUIT"), format: z.string().describe("ex. 50 ml"), contenance_ml: z.number().int().min(1).max(5000).optional(), sku: z.string().describe("Code du format, ex. SM-NUIT-50"), prix: montant, stock_depart: z.number().int().min(0).default(0).describe("Au dépôt pour la Parfumerie Mobile"), cout: montant.optional(), marque: z.string().optional(), famille: z.string().optional(), pas_un_doublon: z.boolean().default(false).describe("true si un parfum au nom proche existe et que la personne confirme que c'en est un autre") }),
    preparer: async (a, ctx) => {
      const e = lireEspace(a.espace);
      if (!e) throw new ErreurMetier("Demande dans quel espace créer ce parfum.");
      const prix = cents(a.prix, "Prix"), cout = a.cout === undefined ? null : cents(a.cout, "Coût");
      return {
        titre: `Nouveau parfum ${a.nom} dans ${ESPACES[e].nom}`, alertes: alerteStock(a.nom, a.stock_depart),
        lignes: [`Code : ${a.code.toUpperCase()} · Format : ${a.format} (${a.sku.toUpperCase()})`, `Prix de vente : ${euros(prix)}`, `Coût : ${cout === null ? "à renseigner" : euros(cout)}`, ...(a.marque ? [`Marque : ${a.marque}`] : [])],
        executer: async () => { await creerProduit(e, { code: a.code.trim().toUpperCase(), libelle: a.nom.trim(), famille: a.famille ?? null, marque: a.marque ?? null, format: { libelle: a.format, sku: a.sku.trim().toUpperCase(), prixVenteCents: prix, contenanceMl: a.contenance_ml ?? null }, stock: { depot: a.stock_depart, camion: 0 }, coutCents: cout, accepterSimilaire: a.pas_un_doublon }, ctx.auteur); return { message: `${a.nom} ajouté au catalogue.` }; },
      };
    },
  }),
  ecriture({
    nom: "ajouter_format",
    description: "Prépare un nouveau format pour un parfum existant (ex. un 10 ml).",
    schema: z.strictObject({ parfum: article.parfum, espace: article.espace, format: z.string().describe("ex. 10 ml"), contenance_ml: z.number().int().min(1).max(5000).optional(), sku: z.string(), prix: montant, stock_depart: z.number().int().min(0).default(0) }),
    preparer: async (a, ctx) => {
      const tous = (await articles(lireEspace(a.espace))), q = a.parfum.toLowerCase();
      const refs = [...new Map(tous.filter((f) => f.sku.toLowerCase() === q || f.reference.code.toLowerCase() === q || f.reference.libelle.toLowerCase() === q).map((f) => [f.referenceId, f])).values()];
      if (refs.length !== 1) throw new Ambigu(`${refs.length ? "Plusieurs parfums s'appellent" : "Aucun parfum ne s'appelle exactement"} « ${a.parfum} ». Demande lequel.`, refs.map(ou));
      const f = refs[0], prix = cents(a.prix, "Prix");
      return { titre: `Nouveau format ${a.format} pour ${f.reference.libelle}`, alertes: alerteStock(a.format, a.stock_depart), lignes: [`Espace : ${ESPACES[f.activiteId as EspaceId].nom} · Code : ${a.sku.toUpperCase()}`, `Prix de vente : ${euros(prix)}`], executer: async () => { await ajouterFormatProduit(f.activiteId as EspaceId, f.referenceId, { libelle: a.format, sku: a.sku.trim().toUpperCase(), prixVenteCents: prix, contenanceMl: a.contenance_ml ?? null }, { depot: a.stock_depart, camion: 0 }, ctx.auteur); return { message: `Format ${a.format} ajouté.` }; } };
    },
  }),
  ecriture({
    nom: "changer_prix",
    description: "Prépare un changement de prix de vente. Les ventes passées gardent leur prix.",
    schema: z.strictObject({ ...article, nouveau_prix: montant }),
    preparer: async (a, ctx) => {
      const f = await trouverArticle(a), prix = cents(a.nouveau_prix, "Prix");
      if (prix === f.prixVenteCents) throw new ErreurMetier(`Le prix est déjà de ${euros(prix)}.`);
      return { titre: `Prix de ${ou(f)}`, alertes: alertePrix(nomArticle(f), prix, f.prixVenteCents), lignes: [`Prix de vente : ${euros(f.prixVenteCents)} → ${euros(prix)}`], executer: async () => { await changerPrixVente(f.activiteId as EspaceId, f.id, prix, ctx.auteur); return { message: `Nouveau prix de ${nomArticle(f)} : ${euros(prix)}.` }; } };
    },
  }),
  ecriture({
    nom: "saisir_cout",
    description: "Prépare le coût d'un flacon fini (coût de production d'une marque, prix d'achat à la Parfumerie Mobile). Il s'applique aux prochaines ventes.",
    schema: z.strictObject({ ...article, cout: montant }),
    preparer: async (a, ctx) => {
      const f = await trouverArticle(a), c = cents(a.cout, "Coût");
      return { titre: `Coût de ${ou(f)}`, alertes: f.prixVenteCents > 0 && c > f.prixVenteCents ? [`${nomArticle(f)} : un coût de ${euros(c)} dépasse le prix de vente (${euros(f.prixVenteCents)}).`] : [], lignes: [`Nouveau coût : ${euros(c)} l'unité`, `Prix de vente : ${euros(f.prixVenteCents)}`], executer: async () => { await saisirCout(f.activiteId as EspaceId, f.id, c, ctx.auteur); return { message: `Coût de ${nomArticle(f)} enregistré : ${euros(c)}.` }; } };
    },
  }),
  // ------------------------------------------------------ Dépenses, trésorerie
  ecriture({
    nom: "ajouter_depense",
    description: "Prépare une dépense d'Amari ou de Sans marque. Les postes et participants possibles sont dans parametres_depenses.",
    schema: z.strictObject({ espace: z.string(), libelle: z.string().min(2), montant, poste: z.string(), date, payee: z.boolean().default(true), tiers: z.string().max(120).optional(), note: z.string().max(500).optional(), repartition: z.array(z.strictObject({ participant: z.string(), pourcentage: z.number().min(0).max(100) })).optional() }),
    preparer: async (a, ctx) => {
      const e = espaceDepenses(a.espace), m = cents(a.montant), le = jour(a.date), poste = await trouverPoste(e, a.poste), { texte, ...parts } = await lireParts(e, a.repartition);
      return { titre: `Dépense « ${a.libelle} » de ${euros(m)}`, alertes: [...alerteMontant(a.libelle, m), ...alerteDate(le)], lignes: [`Espace : ${ESPACES[e].nom} · Poste : ${poste.libelle}`, `Date : ${dateCourte(le)} · ${a.payee ? "Payée" : "Pas encore payée"}${a.tiers ? ` · ${a.tiers}` : ""}`, texte], executer: async () => { await creerDepense({ date: le, libelle: a.libelle, montantCents: m, posteId: poste.id, type: "PONCTUELLE", coutFixeId: null, tiers: a.tiers ?? null, note: a.note ?? null, dateReglement: a.payee ? le : null, ...parts }, ctx.auteur, e); return { message: "Dépense enregistrée." }; } };
    },
  }),
  ecriture({
    nom: "modifier_depense",
    description: "Prépare la modification d'une dépense (depense_id donné par lister_depenses). Ne donne que ce qui change. La répartition existante est gardée.",
    schema: z.strictObject({ depense_id: z.string(), motif: z.string().min(3), libelle: z.string().min(2).optional(), montant: montant.optional(), poste: z.string().optional(), date: z.string().optional(), note: z.string().max(500).optional() }),
    preparer: async (a, ctx) => {
      const d = await prisma.depense.findUnique({ where: { id: a.depense_id }, include: { poste: true, parts: true } });
      if (!d || !estEspaceDepenses(d.activiteId)) throw new ErreurMetier("Dépense introuvable : prends son depense_id dans lister_depenses.");
      const e = d.activiteId, m = a.montant === undefined ? d.montantCents : cents(a.montant), le = a.date ? jour(a.date) : d.date, poste = a.poste ? await trouverPoste(e, a.poste) : d.poste, libelle = a.libelle ?? d.libelle;
      if (d.modeRepartition === "MONTANT" && m !== d.montantCents) throw new ErreurMetier("Cette dépense est répartie par montants : change son montant dans le CRM pour refaire la répartition.");
      const ch = [libelle !== d.libelle && `Libellé : ${d.libelle} → ${libelle}`, m !== d.montantCents && `Montant : ${euros(d.montantCents)} → ${euros(m)}`, poste.id !== d.posteId && `Poste : ${d.poste.libelle} → ${poste.libelle}`, le !== d.date && `Date : ${dateCourte(d.date)} → ${dateCourte(le)}`, a.note !== undefined && a.note !== (d.note ?? "") && `Note : ${a.note || "effacée"}`].filter((x): x is string => !!x);
      if (!ch.length) throw new ErreurMetier("Rien à modifier : demande ce qui doit changer.");
      return {
        titre: `Modifier la dépense « ${d.libelle} »`, alertes: [...(m !== d.montantCents ? alerteMontant(libelle, m) : []), ...(le !== d.date ? alerteDate(le) : [])], lignes: [...ch, `Motif : ${a.motif}`],
        executer: async () => { await modifierDepense(d.id, { date: le, libelle, montantCents: m, posteId: poste.id, type: d.type as "FIXE" | "PONCTUELLE", coutFixeId: d.coutFixeId, detailId: poste.id === d.posteId ? d.detailId : null, tiers: d.tiers, note: a.note ?? d.note, dateReglement: d.dateReglement, modeRepartition: d.modeRepartition as SaisieDepense["modeRepartition"], parts: d.parts.map((p) => ({ participantId: p.participantId, valeur: d.modeRepartition === "POURCENTAGE" ? p.pourcentageBp : p.montantCents })), motif: a.motif }, ctx.auteur, e); return { message: "Dépense modifiée." }; },
      };
    },
  }),
  ecriture({
    nom: "annuler_depense",
    description: "Prépare l'annulation d'une dépense. Elle reste visible et sort des totaux.",
    schema: z.strictObject({ depense_id: z.string(), motif: z.string().min(3) }),
    preparer: async (a, ctx) => {
      const d = await prisma.depense.findUnique({ where: { id: a.depense_id } });
      if (!d || !estEspaceDepenses(d.activiteId)) throw new ErreurMetier("Dépense introuvable : prends son depense_id dans lister_depenses.");
      const e = d.activiteId;
      return { titre: `Annuler la dépense « ${d.libelle} »`, lignes: [`${euros(d.montantCents)}, le ${dateCourte(d.date)}, ${ESPACES[e].nom}`, `Motif : ${a.motif}`], executer: async () => { await annulerDepense(d.id, a.motif, ctx.auteur, e); return { message: "Dépense annulée." }; } };
    },
  }),
  ecriture({
    nom: "ajouter_mouvement_tresorerie",
    description: "Prépare un mouvement manuel du fonds de roulement de la Parfumerie Mobile. Jamais pour une vente : son encaissement est automatique.",
    schema: z.strictObject({ type: z.enum(["entree", "sortie", "ajustement", "solde_ouverture"]), montant, libelle: z.string().min(2), date, motif: z.string().max(300).optional().describe("Obligatoire pour un ajustement") }),
    preparer: async (a, ctx) => {
      const m = cents(a.montant), le = jour(a.date), type = { entree: "ENCAISSEMENT", sortie: "DECAISSEMENT", ajustement: "AJUSTEMENT", solde_ouverture: "OUVERTURE" }[a.type];
      return { titre: `${{ entree: "Entrée", sortie: "Sortie", ajustement: "Ajustement", solde_ouverture: "Solde d'ouverture" }[a.type]} de ${euros(m)}`, alertes: [...alerteMontant(a.libelle, m), ...alerteDate(le)], lignes: [`Libellé : ${a.libelle}`, `Date : ${dateCourte(le)}`, ...(a.motif ? [`Motif : ${a.motif}`] : [])], executer: async () => { await ajouterMouvement({ type, dateReglement: le, montantCents: m, libelle: a.libelle, motif: a.motif ?? null }, ctx.auteur); return { message: "Mouvement enregistré." }; } };
    },
  }),
  ecriture({
    nom: "modifier_mouvement_tresorerie",
    description: "Prépare la correction d'un mouvement manuel (mouvement_id donné par fonds_de_roulement).",
    schema: z.strictObject({ mouvement_id: z.string(), montant: montant.optional(), libelle: z.string().min(2).optional(), date: z.string().optional() }),
    preparer: async (a, ctx) => {
      const x = await prisma.mouvementTresorerie.findFirst({ where: { id: a.mouvement_id, activiteId: "pm" } });
      if (!x) throw new ErreurMetier("Mouvement introuvable : prends son mouvement_id dans fonds_de_roulement.");
      const m = a.montant === undefined ? x.montantCents : cents(a.montant), le = a.date ? jour(a.date) : x.dateReglement, libelle = a.libelle ?? x.libelle;
      const ch = [m !== x.montantCents && `Montant : ${euros(x.montantCents)} → ${euros(m)}`, libelle !== x.libelle && `Libellé : ${x.libelle} → ${libelle}`, le !== x.dateReglement && `Date : ${dateCourte(x.dateReglement)} → ${dateCourte(le)}`].filter((y): y is string => !!y);
      if (!ch.length) throw new ErreurMetier("Rien à modifier : demande ce qui doit changer.");
      return { titre: `Modifier le mouvement « ${x.libelle} »`, alertes: [...(m !== x.montantCents ? alerteMontant(libelle, m) : []), ...(le !== x.dateReglement ? alerteDate(le) : [])], lignes: ch, executer: async () => { await modifierMouvement(x.id, { type: x.type, dateReglement: le, montantCents: m, libelle, motif: x.motif }, ctx.auteur); return { message: "Mouvement modifié." }; } };
    },
  }),
  ecriture({
    nom: "annuler_mouvement_tresorerie",
    description: "Prépare l'annulation d'un mouvement manuel du fonds de roulement.",
    schema: z.strictObject({ mouvement_id: z.string(), motif: z.string().min(3) }),
    preparer: async (a, ctx) => {
      const x = await prisma.mouvementTresorerie.findFirst({ where: { id: a.mouvement_id, activiteId: "pm" } });
      if (!x) throw new ErreurMetier("Mouvement introuvable : prends son mouvement_id dans fonds_de_roulement.");
      return { titre: `Annuler le mouvement « ${x.libelle} »`, lignes: [`${euros(x.montantCents)}, le ${dateCourte(x.dateReglement)}`, `Motif : ${a.motif}`], executer: async () => { await annulerMouvement(x.id, a.motif, ctx.auteur); return { message: "Mouvement annulé." }; } };
    },
  }),
  // ---------------------------------------------------------------- Fidélité
  ecriture({
    nom: "ajouter_points",
    description: "Prépare un ajout ou un retrait de points sur une carte de fidélité : pour une vente déjà enregistrée (numero_vente), pour un achat hors CRM (montant_achat), ou à la main (points, négatif pour retirer). Une vente à un client qui a une carte donne déjà ses points toute seule.",
    schema: z.strictObject({ carte: z.string().describe("Numéro de carte RDM-…, nom du client ou client_id"), numero_vente: z.string().optional(), montant_achat: montant.optional(), points: z.number().int().min(-10000).max(10000).optional(), motif: z.string().max(120).optional() }),
    preparer: async (a, ctx) => {
      if ([a.numero_vente, a.montant_achat, a.points].filter((x) => x !== undefined).length !== 1) throw new ErreurMetier("Demande une seule chose : le numéro de la vente, le montant de l'achat, ou le nombre de points.");
      const c = await trouverCarte(a.carte), suites = [{ carteId: c.id }], titre = nomCarte(c);
      if (a.numero_vente) {
        const v = await trouverVente(a.numero_vente);
        return { titre, lignes: [`Points de la vente ${v.numero} (${euros(v.montantCents)}), qui passe au nom de ce client`], executer: async () => { const r = await rattacherVente(c.id, v.id, ctx.auteur); return { message: `${r.gagnes} points ajoutés.`, constats: [`+${r.gagnes} points, nouveau solde : ${r.points}`], suites }; } };
      }
      if (a.montant_achat !== undefined) {
        const m = cents(a.montant_achat);
        return { titre, alertes: alerteMontant("Achat", m), lignes: [`Points pour un achat de ${euros(m)} hors CRM`], executer: async (cle) => { const r = await crediterMontant(c.id, m, `muse-${cle}`, ctx.auteur); return { message: `${r.gagnes} points ajoutés.`, constats: [`+${r.gagnes} points, nouveau solde : ${r.points}`], suites }; } };
      }
      if (!a.motif) throw new ErreurMetier("Demande la raison de cet ajout ou retrait de points.");
      return { titre, alertes: Math.abs(a.points!) > 200 ? [`${a.points} points d'un coup.`] : [], lignes: [`${a.points! > 0 ? "Points offerts" : "Points retirés"} : ${Math.abs(a.points!)}`, `Motif : ${a.motif}`], executer: async () => { const r = await ajusterPoints(c.id, a.points!, a.motif!, ctx.auteur); return { message: "Points mis à jour.", constats: [`Nouveau solde : ${r.points} points`], suites }; } };
    },
  }),
  ecriture({
    nom: "lancer_campagne",
    campagnes: true,
    description: "Prépare un message envoyé à tout un groupe de clients fidélité. Une seule campagne par jour. Un message parti ne se rattrape pas : montre le texte exact et le nombre de destinataires.",
    schema: z.strictObject({ titre: z.string().trim().min(1).max(60), message: z.string().trim().min(1).max(240), groupe: z.enum(Object.keys(SEGMENTS) as [Segment, ...Segment[]]).describe("À demander : tous, cadeau à récupérer, proches d'un cadeau, inactifs, jamais acheté") }),
    preparer: async (a, ctx) => {
      if (!ctx.campagnes) throw new ErreurMetier("Cette Muse n'a pas le droit de lancer une campagne.");
      const recente = (await prisma.campagneFidelite.findMany({ where: { auteurNom: { startsWith: "Muse de " }, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 1 }))[0];
      if (recente) throw new ErreurMetier(`Une campagne (« ${recente.titre} ») est déjà partie dans les dernières 24 heures. Une seule par jour.`);
      const n = (await cartesDuSegment(ESPACE_FIDELITE, a.groupe)).length;
      if (!n) throw new ErreurMetier("Personne à prévenir dans ce groupe : aucun client n'y accepte les messages.");
      return { titre: `Campagne à ${n} client${n > 1 ? "s" : ""}`, lignes: [`Destinataires : ${SEGMENTS[a.groupe]}, ${n} qui ont accepté les messages`, `Titre : ${a.titre}`, `Message : ${a.message}`, "Envoi immédiat, impossible à rattraper"], executer: async () => { const r = await lancerCampagne(a.groupe, { titre: a.titre, message: a.message }, ctx.auteur); return { message: `Campagne lancée vers ${r.total} client(s).`, suites: [{ campagne: true }] }; } };
    },
  }),
];
