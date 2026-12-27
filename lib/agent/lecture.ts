import { z } from "zod";
import { prisma } from "@/lib/db";
import { euros, pourcent } from "@/lib/argent";
import { ajouterJours, aujourdhui, dateCourte, horodatage, PERIODES, periodePredefinie, estDateIso } from "@/lib/dates";
import { CANAUX, ESPACES, ESPACE_AMORTISSEMENTS, ESPACES_DEPENSES, estMarqueMaison, LISTE_ESPACES, SEUIL_STOCK_FAIBLE, TYPES_LOT, TYPES_MOUVEMENT, TYPES_TRESORERIE, type EspaceId } from "@/lib/domaine";
import { agregerVentes } from "@/lib/calcul/vente";
import { syntheseTresorerie } from "@/lib/calcul/tresorerie";
import { libellePaiement } from "@/lib/paiement";
import { coutsTesteurs } from "@/lib/requetes/couts-testeurs";
import { coutsFormatsMaya, registreMaya } from "@/lib/requetes/maya";
import { couvertureEspace } from "@/lib/requetes/couverture";
import { mlPreleves } from "@/lib/requetes/decantes";
import { resteDecantableMl, volumeTesteurMl } from "@/lib/calcul/decantes";
import { detailCarte, tableauFidelite, tableauNotifications } from "@/lib/requetes/fidelite";
import { SEGMENTS } from "@/lib/fidelite/domaine";
import { lireReglages } from "@/lib/reglages";
import { ErreurMetier } from "@/lib/services/resultat";
import { articles, chercherClients, decrireStock, filtrerArticles, inclureVente, lireEspace, nomArticle, trouverClient, trouverVente } from "./trouver";
import { lecture, type OutilLecture } from "./types";

const espace = z.string().optional().describe("maya, amari, sansmarque ou pm (Parfumerie Mobile). Vide = tous.");
const limite = z.number().int().min(1).max(200).default(50).describe("Nombre de lignes, 200 au plus.");
const periode = {
  periode: z.enum(["aujourdhui", ...PERIODES.map((p) => p.cle)] as [string, ...string[]]).optional().describe("aujourdhui, 7j, 30j (par défaut), mois, mois-precedent, annee, tout"),
  du: z.string().optional().describe("Date de début AAAA-MM-JJ, avec « au »"),
  au: z.string().optional().describe("Date de fin AAAA-MM-JJ"),
};
function lirePeriode(a: { periode?: string; du?: string; au?: string }) {
  if (a.du || a.au) {
    const debut = a.du ?? "2000-01-01", fin = a.au ?? aujourdhui();
    if (!estDateIso(debut) || !estDateIso(fin) || debut > fin) throw new ErreurMetier("Période invalide : dates au format AAAA-MM-JJ, début avant fin.");
    return { debut, fin };
  }
  return a.periode === "aujourdhui" ? { debut: aujourdhui(), fin: aujourdhui() } : periodePredefinie(a.periode);
}
const nomEspace = (e: string) => ESPACES[e as EspaceId]?.nom ?? e;
const espaces = (e: string | undefined): EspaceId[] => { const x = lireEspace(e); return x ? [x] : [...LISTE_ESPACES]; };
/** Une réponse coupée le dit : l'assistant ne doit pas prendre une page pour un total. */
const page = <T,>(total: number, lignes: T[]) => ({ total, affichees: lignes.length, ...(lignes.length < total ? { attention: "Liste incomplète : précise la recherche ou augmente « limite »." } : {}), lignes });

type VenteLue = Awaited<ReturnType<typeof trouverVente>>;
const resumeVente = (v: Omit<VenteLue, "corrections">) => ({
  numero: v.numero, date: dateCourte(v.dateVente), espace: nomEspace(v.activiteId), client: v.client, statut: v.statut === "ANNULEE" ? "Annulée" : "Confirmée",
  articles: v.lignes.map((l) => `${l.quantite} × ${l.referenceLibelle} ${l.formatLibelle} à ${euros(l.prixUnitaireCents)}`),
  total: euros(v.montantCents), cout: v.coutCents === null ? "à compléter" : euros(v.coutCents), marge: v.coutCents === null ? null : euros(v.montantCents - v.coutCents),
  paiement: v.regleeLe ? `${libellePaiement(v.moyenPaiement, v.reglements) ?? "Moyen non précisé"}, réglée le ${dateCourte(v.regleeLe)}` : "Non réglée",
  canal: CANAUX[v.canal as keyof typeof CANAUX] ?? v.canal, vendeur: v.vendeur.nom, saisie_par: v.auteur.nom,
});

export const OUTILS_LECTURE: OutilLecture[] = [
  lecture({
    nom: "tableau_de_bord",
    description: "Vue d'ensemble : date du jour, chiffre d'affaires, marge et ventes de chaque espace sur une période, stock, fonds de roulement, ce qui demande attention. À appeler en premier pour le contexte.",
    schema: z.strictObject(periode),
    lire: async (a, ctx) => {
      const p = lirePeriode(a);
      const [ventes, formats, flux, aRegler, sync, cadeaux, reglages] = await Promise.all([
        prisma.vente.findMany({ where: { dateVente: { gte: p.debut, lte: p.fin } }, select: { activiteId: true, statut: true, montantCents: true, coutCents: true } }),
        articles(),
        prisma.mouvementTresorerie.findMany({ where: { activiteId: "pm" } }),
        prisma.vente.aggregate({ where: { statut: "CONFIRMEE", regleeLe: null }, _count: { _all: true }, _sum: { montantCents: true } }),
        prisma.operationSync.count({ where: { statut: { not: "OK" } } }),
        prisma.recompenseFidelite.count({ where: { statut: "DISPONIBLE" } }),
        lireReglages(),
      ]);
      const total = agregerVentes(ventes);
      return {
        aujourdhui: aujourdhui(), assistant_de: ctx.titulaire.nom, periode: `${dateCourte(p.debut)} au ${dateCourte(p.fin)}`, montants: reglages["vente.base_montants"],
        total: { ventes: total.nbVentes, chiffre_affaires: euros(total.caCents), marge_estimee: euros(total.margeCents) },
        espaces: LISTE_ESPACES.map((e) => {
          const g = agregerVentes(ventes.filter((v) => v.activiteId === e)), f = formats.filter((x) => x.activiteId === e);
          return { espace: nomEspace(e), ventes: g.nbVentes, chiffre_affaires: euros(g.caCents), marge_estimee: euros(g.margeCents), ventes_sans_cout: g.nbVentes - g.nbCoutConnu, unites_en_stock: f.reduce((s, x) => s + x.quantite, 0), formats_en_rupture: f.filter((x) => x.quantite <= 0).length };
        }),
        fonds_de_roulement: euros(syntheseTresorerie(flux, p.debut, p.fin).soldeClotureCents),
        a_encaisser: `${aRegler._count._all} vente(s), ${euros(aRegler._sum.montantCents ?? 0)}`,
        ajustements_shopify_en_attente: sync, cadeaux_fidelite_a_remettre: cadeaux,
        vente_sans_stock: reglages["stock.politique"] === "AUTORISER" ? "autorisée" : "bloquée",
      };
    },
  }),
  lecture({
    nom: "chercher_parfums",
    description: "Cherche dans le catalogue des quatre espaces : prix, stock (dépôt et camion), coût, marge, notes olfactives. Sans recherche, liste tout. « dispo » filtre les ruptures ou le stock faible.",
    schema: z.strictObject({ recherche: z.string().max(80).optional(), espace, dispo: z.enum(["tous", "en_stock", "faible", "rupture"]).default("tous"), limite }),
    lire: async (a) => {
      const tous = await articles(lireEspace(a.espace));
      const f = (a.recherche ? filtrerArticles(tous, a.recherche) : tous).filter((x) => (a.dispo === "rupture" ? x.quantite <= 0 : a.dispo === "faible" ? x.quantite > 0 && x.quantite <= SEUIL_STOCK_FAIBLE : a.dispo === "en_stock" ? x.quantite > 0 : true));
      const vus = f.slice(0, a.limite);
      const couts = new Map((await Promise.all(LISTE_ESPACES.map((e) => coutsTesteurs(e, vus.filter((x) => x.activiteId === e).map((x) => x.id))))).flatMap((m) => [...m]));
      return page(f.length, vus.map((x) => {
        const c = couts.get(x.id);
        return {
          parfum: x.reference.libelle, format: x.libelle, espace: nomEspace(x.activiteId), sku: x.sku, marque: x.reference.marque, famille: x.reference.famille,
          prix: euros(x.prixVenteCents), stock: decrireStock(x), cout: c?.cents == null ? "à renseigner" : `${euros(c.cents)} (${c.source})`,
          ...(vus.length <= 10 ? { notes: [x.reference.notesTete, x.reference.notesCoeur, x.reference.notesFond].filter(Boolean).join(" / ") || null, description: x.reference.description } : {}),
        };
      }));
    },
  }),
  lecture({
    nom: "lister_ventes",
    description: "Journal des ventes, filtrable par période, espace, client, vendeur, parfum et état. Les ventes d'un parfum Maison Maya, Amari ou Sans marque sont dans l'espace de sa marque, même vendues depuis la Parfumerie Mobile.",
    schema: z.strictObject({ ...periode, espace, client: z.string().optional(), vendeur: z.string().optional(), parfum: z.string().optional(), etat: z.enum(["toutes", "confirmees", "annulees", "non_reglees", "cout_a_completer"]).default("toutes"), limite }),
    lire: async (a) => {
      const p = lirePeriode(a);
      const min = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const ventes = (await prisma.vente.findMany({
        where: {
          activiteId: { in: espaces(a.espace) }, dateVente: { gte: p.debut, lte: p.fin },
          ...(a.etat === "annulees" ? { statut: "ANNULEE" } : a.etat === "toutes" ? {} : { statut: "CONFIRMEE" }),
          ...(a.etat === "non_reglees" ? { regleeLe: null } : {}), ...(a.etat === "cout_a_completer" ? { coutSource: "A_COMPLETER" } : {}),
        },
        include: inclureVente, orderBy: [{ dateVente: "desc" }, { saisieLe: "desc" }],
      })).filter((v) => (!a.client || min(v.client).includes(min(a.client))) && (!a.vendeur || min(v.vendeur.nom).includes(min(a.vendeur))) && (!a.parfum || v.lignes.some((l) => min(`${l.referenceLibelle} ${l.formatLibelle}`).includes(min(a.parfum!)))));
      const g = agregerVentes(ventes);
      return { periode: `${dateCourte(p.debut)} au ${dateCourte(p.fin)}`, chiffre_affaires: euros(g.caCents), marge_estimee: euros(g.margeCents), ...page(ventes.length, ventes.slice(0, a.limite).map(resumeVente)) };
    },
  }),
  lecture({
    nom: "voir_vente",
    description: "Détail complet d'une vente par son numéro (ex. V26-00012) : lignes, coût, règlement, corrections. Donne les identifiants de ligne utiles à modifier_vente.",
    schema: z.strictObject({ numero: z.string() }),
    lire: async (a) => {
      const v = await trouverVente(a.numero);
      return {
        ...resumeVente(v), saisie_le: horodatage(v.saisieLe), zone: v.zoneLibelle, ville: v.ville, trajet: v.lieuDepart || v.lieuArrivee ? `${v.lieuDepart ?? "?"} → ${v.lieuArrivee ?? "?"}` : null, stock_pris: v.sourceStock === "CAMION" ? "camion" : "dépôt",
        commentaire: v.commentaire, motif_annulation: v.motifAnnulation,
        lignes: v.lignes.map((l, i) => ({ ligne: i + 1, article: `${l.referenceLibelle} ${l.formatLibelle}`, quantite: l.quantite, prix_unitaire: euros(l.prixUnitaireCents), cout_unitaire: euros(l.coutUnitaireCents) })),
        corrections: v.corrections.map((c) => ({ date: horodatage(c.createdAt), type: c.type, motif: c.motif, par: c.auteurNom })),
      };
    },
  }),
  lecture({
    nom: "statistiques_ventes",
    description: "Classements sur une période : meilleurs parfums, clients, vendeurs, canaux, et ventes par jour.",
    schema: z.strictObject({ ...periode, espace, combien: z.number().int().min(1).max(50).default(10) }),
    lire: async (a) => {
      const p = lirePeriode(a);
      const ventes = await prisma.vente.findMany({ where: { activiteId: { in: espaces(a.espace) }, statut: "CONFIRMEE", dateVente: { gte: p.debut, lte: p.fin } }, include: inclureVente });
      const classer = (paires: { cle: string; cents: number; unites: number }[]) => {
        const m = new Map<string, { cents: number; unites: number }>();
        for (const x of paires) { const e = m.get(x.cle) ?? { cents: 0, unites: 0 }; e.cents += x.cents; e.unites += x.unites; m.set(x.cle, e); }
        return [...m].sort((x, y) => y[1].cents - x[1].cents).slice(0, a.combien).map(([nom, e]) => ({ nom, chiffre_affaires: euros(e.cents), nombre: e.unites }));
      };
      const parJour = new Map<string, number>();
      for (const v of ventes) parJour.set(v.dateVente, (parJour.get(v.dateVente) ?? 0) + v.montantCents);
      const lignes = ventes.flatMap((v) => v.lignes);
      return {
        periode: `${dateCourte(p.debut)} au ${dateCourte(p.fin)}`,
        parfums: classer(lignes.map((l) => ({ cle: `${l.referenceLibelle} ${l.formatLibelle}`, cents: l.quantite * l.prixUnitaireCents, unites: l.quantite }))),
        clients: classer(ventes.map((v) => ({ cle: v.client, cents: v.montantCents, unites: 1 }))),
        vendeurs: classer(ventes.map((v) => ({ cle: v.vendeur.nom, cents: v.montantCents, unites: 1 }))),
        canaux: classer(ventes.map((v) => ({ cle: CANAUX[v.canal as keyof typeof CANAUX] ?? v.canal, cents: v.montantCents, unites: 1 }))),
        par_jour: [...parJour].sort(([x], [y]) => y.localeCompare(x)).slice(0, 31).map(([j, c]) => ({ jour: dateCourte(j), chiffre_affaires: euros(c) })),
      };
    },
  }),
  lecture({
    nom: "chercher_clients",
    description: "Cherche un client par nom, ou par numéro de téléphone ou e-mail complet. Les coordonnées affichées sont masquées en partie. Les clients des ventes de terrain sont dans l'espace pm.",
    schema: z.strictObject({ recherche: z.string().min(1).max(120), espace: z.string().default("pm"), limite }),
    lire: async (a) => {
      const c = await chercherClients(lireEspace(a.espace) ?? "pm", a.recherche);
      return page(c.length, c.slice(0, a.limite).map((x) => ({ client_id: x.id, nom: x.nom, telephone: x.telephone, email: x.email, dernier_achat: x.ventes[0] ? dateCourte(x.ventes[0].dateVente) : null, carte_fidelite: x.carte?.numero ?? null })));
    },
  }),
  lecture({
    nom: "voir_client",
    description: "Fiche d'un client : total dépensé, historique d'achat, note, carte de fidélité et points. « client » : son nom ou son client_id.",
    schema: z.strictObject({ client: z.string(), espace: z.string().default("pm") }),
    lire: async (a) => {
      const t = await trouverClient(lireEspace(a.espace) ?? "pm", a.client);
      const c = await prisma.client.findUniqueOrThrow({ where: { id: t.id }, include: { ventes: { include: inclureVente, orderBy: { dateVente: "desc" }, take: 30 } } });
      const s = await prisma.vente.aggregate({ where: { clientId: c.id, statut: "CONFIRMEE" }, _count: { _all: true }, _sum: { montantCents: true } });
      const carte = t.carte ? await detailCarte(t.carte.id) : null;
      return { client_id: c.id, nom: c.nom, telephone: c.telephone, email: c.email, note: c.note, achats: s._count._all, total_depense: euros(s._sum.montantCents ?? 0), carte: carte && { numero: carte.numero, points: carte.points, cadeaux_disponibles: carte.recompenses.filter((r) => r.statut === "DISPONIBLE").map((r) => r.libelle) }, dernieres_ventes: c.ventes.map(resumeVente) };
    },
  }),
  lecture({
    nom: "lister_clients",
    description: "Tous les clients d'un espace avec leurs achats, du plus gros acheteur au plus petit ou du plus récent au plus ancien.",
    schema: z.strictObject({ espace: z.string().default("pm"), tri: z.enum(["total", "recent"]).default("recent"), limite }),
    lire: async (a) => {
      const e = lireEspace(a.espace) ?? "pm";
      const [clients, g] = await Promise.all([prisma.client.findMany({ where: { activiteId: e } }), prisma.vente.groupBy({ by: ["clientId"], where: { statut: "CONFIRMEE", clientId: { not: null } }, _sum: { montantCents: true }, _count: { _all: true }, _max: { dateVente: true } })]);
      const s = new Map(g.map((x) => [x.clientId, x]));
      const l = clients.map((c) => ({ c, s: s.get(c.id) })).sort((x, y) => (a.tri === "total" ? (y.s?._sum.montantCents ?? 0) - (x.s?._sum.montantCents ?? 0) : (y.s?._max.dateVente ?? "").localeCompare(x.s?._max.dateVente ?? "")));
      return page(l.length, l.slice(0, a.limite).map(({ c, s: x }) => ({ client_id: c.id, nom: c.nom, telephone: c.telephone, achats: x?._count._all ?? 0, total: euros(x?._sum.montantCents ?? 0), dernier_achat: x?._max.dateVente ? dateCourte(x._max.dateVente) : null })));
    },
  }),
  lecture({
    nom: "mouvements_stock",
    description: "Historique des entrées et sorties de stock, du plus récent au plus ancien, pour un parfum ou un espace.",
    schema: z.strictObject({ espace, parfum: z.string().optional(), limite }),
    lire: async (a) => {
      const f = a.parfum ? filtrerArticles(await articles(lireEspace(a.espace)), a.parfum).map((x) => x.id) : null;
      const where = { format: { activiteId: { in: espaces(a.espace) } }, ...(f ? { formatId: { in: f } } : {}) };
      const [n, m] = await Promise.all([prisma.mouvementStock.count({ where }), prisma.mouvementStock.findMany({ where, include: { format: { include: { reference: true } } }, orderBy: { createdAt: "desc" }, take: a.limite })]);
      return page(n, m.map((x) => ({ date: horodatage(x.createdAt), article: nomArticle(x.format), espace: nomEspace(x.format.activiteId), type: TYPES_MOUVEMENT[x.type as keyof typeof TYPES_MOUVEMENT] ?? x.type, quantite: x.quantite, stock_apres: x.stockApres, lieu: x.format.activiteId === "pm" ? x.emplacement : null, par: x.auteurNom, motif: x.motif })));
    },
  }),
  lecture({
    nom: "lister_lots",
    description: "Commandes de produits finis (Parfumerie Mobile), séries de production (marques) et transferts, avec quantités restantes et coûts.",
    schema: z.strictObject({ espace, limite }),
    lire: async (a) => {
      const where = { activiteId: { in: espaces(a.espace) } };
      const [n, l] = await Promise.all([prisma.lot.count({ where }), prisma.lot.findMany({ where, include: { lignes: { include: { format: { include: { reference: true } } } } }, orderBy: [{ dateLot: "desc" }, { createdAt: "desc" }], take: a.limite })]);
      return page(n, l.map((x) => ({ numero: x.numero, espace: nomEspace(x.activiteId), type: TYPES_LOT[x.type as keyof typeof TYPES_LOT] ?? x.type, date: dateCourte(x.dateLot), fournisseur: x.fournisseur, frais: euros(x.fraisCents), statut: x.statut === "ANNULE" ? "Annulé" : "Actif", note: x.note, lignes: x.lignes.map((y) => `${nomArticle(y.format)} : ${y.quantite} reçus, ${y.restant} restants, ${euros(y.coutUnitaireCents)} l'unité`) })));
    },
  }),
  lecture({
    nom: "lister_testeurs",
    description: "Testeurs en place ou finis, avec leur coût et les millilitres encore disponibles en décante.",
    schema: z.strictObject({ espace, etat: z.enum(["actifs", "tous"]).default("actifs") }),
    lire: async (a) => {
      const t = await prisma.testeur.findMany({ where: { activiteId: { in: espaces(a.espace) }, ...(a.etat === "actifs" ? { statut: "ACTIF" } : {}) }, include: { reference: true, format: true }, orderBy: { dateMiseEnPlace: "desc" } });
      const pris = await mlPreleves(t.map((x) => x.id));
      return page(t.length, t.map((x) => ({ testeur_id: x.id, parfum: x.reference.libelle, format: x.format.libelle, espace: nomEspace(x.activiteId), etat: x.statut === "ACTIF" ? "En place" : `Fini le ${dateCourte(x.dateRetrait)}`, depuis: dateCourte(x.dateMiseEnPlace), emplacement: x.emplacement, cout: euros(x.coutCents), reste_ml: resteDecantableMl(volumeTesteurMl(x.format), pris.get(x.id) ?? 0) })));
    },
  }),
  lecture({
    nom: "couts_de_revient",
    description: "Coûts de production d'une marque (maya, amari, sansmarque) : détail par format, marge, et valeurs du registre (liquide, composants, façonnage).",
    schema: z.strictObject({ espace: z.string() }),
    lire: async (a) => {
      const e = lireEspace(a.espace);
      if (!e || !estMarqueMaison(e)) throw new ErreurMetier("Les coûts de revient existent pour maya, amari et sansmarque. Pour la Parfumerie Mobile, utilise chercher_parfums.");
      const [l, r] = await Promise.all([coutsFormatsMaya(e, null), registreMaya(e)]);
      return {
        espace: nomEspace(e),
        formats: l.map((x) => ({ format: x.libelle, sku: x.sku, cout: x.manquants.length ? `à compléter (${x.manquants.join(", ")})` : euros(x.completCents), origine: x.manquants.length ? null : x.saisi ? "saisi directement" : `liquide ${euros(x.liquideCents)}, conditionnement ${euros(x.conditionnementCents)}, façonnage ${euros(x.faconnageCents)}`, prix_ht: euros(x.prixHTCents), marge_ht: x.manquants.length ? null : euros(x.margeCents), taux_de_marque: x.manquants.length ? null : pourcent(x.tauxMarque) })),
        composants: r.composants.map((c) => `${c.libelle} ${c.contenanceMl} ml : ${c.coutUnitHT} € depuis le ${dateCourte(c.dateEffet.toISOString().slice(0, 10))}`),
        faconnage: r.faconnages.map((f) => `${f.contenanceMl} ml : ${f.coutFixeSerie} € pour ${f.qteLotRef} + ${f.coutVarUnitHT} € par flacon`),
      };
    },
  }),
  lecture({
    nom: "lister_depenses",
    description: "Dépenses d'Amari et de Sans marque sur une période, avec total par poste et part de chaque participant.",
    schema: z.strictObject({ ...periode, espace, limite }),
    lire: async (a) => {
      const p = lirePeriode(a);
      const where = { activiteId: { in: espaces(a.espace).filter((e) => (ESPACES_DEPENSES as readonly string[]).includes(e)) }, date: { gte: p.debut, lte: p.fin } };
      const d = await prisma.depense.findMany({ where, include: { poste: true, parts: true }, orderBy: { date: "desc" } });
      const actives = d.filter((x) => x.statut === "ACTIVE");
      const somme = (cles: { cle: string; cents: number }[]) => Object.entries(cles.reduce<Record<string, number>>((m, x) => ({ ...m, [x.cle]: (m[x.cle] ?? 0) + x.cents }), {})).map(([k, v]) => `${k} : ${euros(v)}`);
      return {
        periode: `${dateCourte(p.debut)} au ${dateCourte(p.fin)}`, total_depenses: euros(actives.reduce((s, x) => s + x.montantCents, 0)),
        par_poste: somme(actives.map((x) => ({ cle: x.poste.libelle, cents: x.montantCents }))), par_participant: somme(actives.flatMap((x) => x.parts.map((y) => ({ cle: y.participantNom, cents: y.montantCents })))),
        ...page(d.length, d.slice(0, a.limite).map((x) => ({ depense_id: x.id, date: dateCourte(x.date), espace: nomEspace(x.activiteId), libelle: x.libelle, montant: euros(x.montantCents), poste: x.poste.libelle, tiers: x.tiers, statut: x.statut === "ANNULEE" ? `Annulée : ${x.motifAnnulation}` : "Active", reglee_le: x.dateReglement ? dateCourte(x.dateReglement) : null, note: x.note }))),
      };
    },
  }),
  lecture({
    nom: "parametres_depenses",
    description: "Postes, détails, participants et coûts fixes utilisables pour saisir une dépense (amari ou sansmarque).",
    schema: z.strictObject({ espace: z.string() }),
    lire: async (a) => {
      const activiteId = lireEspace(a.espace);
      const [postes, participants, fixes, details] = await Promise.all([prisma.poste.findMany({ where: { activiteId } }), prisma.participant.findMany({ where: { activiteId } }), prisma.coutFixe.findMany({ where: { activiteId } }), prisma.detailPoste.findMany({ where: { activiteId } })]);
      return { postes: postes.map((p) => `${p.libelle}${p.actif ? "" : " (désactivé)"}`), participants: participants.map((p) => p.nom), couts_fixes: fixes.map((f) => `${f.libelle}${f.actif ? "" : " (arrêté)"}`), details: details.map((d) => d.libelle) };
    },
  }),
  lecture({
    nom: "fonds_de_roulement",
    description: "Trésorerie de la Parfumerie Mobile sur une période : solde, encaissements, décaissements et mouvements. Avec « espace », liste les flux d'une marque.",
    schema: z.strictObject({ ...periode, espace: z.string().default("pm"), limite }),
    lire: async (a) => {
      const p = lirePeriode(a), e = lireEspace(a.espace) ?? "pm";
      const flux = await prisma.mouvementTresorerie.findMany({ where: { activiteId: e }, orderBy: [{ dateReglement: "desc" }, { createdAt: "desc" }] });
      const s = syntheseTresorerie(flux, p.debut, p.fin), l = flux.filter((f) => f.dateReglement >= p.debut && f.dateReglement <= p.fin);
      return {
        espace: nomEspace(e), periode: `${dateCourte(p.debut)} au ${dateCourte(p.fin)}`, solde_debut: euros(s.soldeOuvertureCents), encaissements: euros(s.encaissementsCents), decaissements: euros(s.decaissementsCents), ajustements: euros(s.ajustementsCents), solde_fin: euros(s.soldeClotureCents),
        ...page(l.length, l.slice(0, a.limite).map((f) => ({ mouvement_id: f.id, date: dateCourte(f.dateReglement), type: TYPES_TRESORERIE[f.type as keyof typeof TYPES_TRESORERIE] ?? f.type, montant: euros(f.montantCents), libelle: f.libelle, origine: f.origine, annule: f.annule, motif: f.motif }))),
      };
    },
  }),
  lecture({
    nom: "investissements",
    description: "Investissements amortis (camion, CRM…) et leur remboursement par la marge des ventes.",
    schema: z.strictObject({ espace: z.string().default(ESPACE_AMORTISSEMENTS) }),
    lire: async (a) => {
      const c = await couvertureEspace(lireEspace(a.espace) ?? ESPACE_AMORTISSEMENTS);
      return { total: euros(c.totalCents), rembourse: euros(c.couvertCents), marge_libre: euros(c.margeLibreCents), lignes: c.amortissements.map((x) => ({ libelle: x.libelle, montant: euros(x.montantCents), depuis: dateCourte(x.dateDebut), rembourse: `${euros(x.couverture.couvertCents)} (${pourcent(x.couverture.taux, 0)})`, amorti_le: x.couverture.amortiLe ? dateCourte(x.couverture.amortiLe) : null })) };
    },
  }),
  lecture({
    nom: "cartes_fidelite",
    description: "Cartes de fidélité : chiffres clés et liste des clients avec leurs points, prochain cadeau et cadeaux à remettre. Recherche par nom, numéro de carte ou téléphone complet.",
    schema: z.strictObject({ recherche: z.string().max(120).optional(), filtre: z.enum(["toutes", "cadeau_a_remettre"]).default("toutes"), limite }),
    lire: async (a) => {
      // Un morceau de numéro ne doit pas permettre de deviner le reste.
      const n = (a.recherche ?? "").replace(/\D/g, "");
      if (n.length >= 3 && n.length < 10 && !/[a-z]/i.test(a.recherche ?? "")) throw new ErreurMetier("Donne le numéro de téléphone complet, ou le nom.");
      const t = await tableauFidelite(a.recherche, a.filtre === "cadeau_a_remettre" ? "cadeau" : undefined);
      return { cartes: t.total, nouvelles_30_jours: t.nouvelles, points_30_jours: t.points30, cadeaux_a_remettre: t.aRemettre, cadeaux_remis: t.cadeauxRemis, points_par_euro: t.programme.pointsParEuro, programme_actif: t.programme.actif, ...page(t.lignes.length, t.lignes.slice(0, a.limite).map((c) => ({ carte: c.numero, nom: c.nom, telephone: `0${c.telephone.replace(/\D/g, "").slice(-9)}`, email: c.email, statut: c.statut, points: c.points, prochain_cadeau: c.prochain && `${c.prochain.libelle}, encore ${c.prochain.manquants} points`, cadeaux: c.cadeaux, accepte_les_messages: c.accord }))) };
    },
  }),
  lecture({
    nom: "programme_fidelite",
    description: "Règles du programme : paliers et cadeaux, messages automatiques, campagnes passées, derniers messages envoyés, nombre de clients joignables par groupe.",
    schema: z.strictObject({}),
    lire: async () => {
      const [n, paliers] = await Promise.all([tableauNotifications(), prisma.palierFidelite.findMany({ orderBy: { points: "asc" } })]);
      return {
        paliers: paliers.map((p) => `${p.points} points : ${p.libelle}${p.actif ? "" : " (retiré)"}`), clients_joignables: n.joignables, groupes: SEGMENTS,
        messages_automatiques: n.scenarios.map((s) => ({ nom: s.nom, actif: s.actif, envoyes: s.envoyes, textes: s.etapes.map((e) => `${e.titre} : ${e.message}`) })),
        campagnes: n.campagnes.map((c) => ({ date: horodatage(c.createdAt), titre: c.titre, message: c.message, groupe: SEGMENTS[c.segment as keyof typeof SEGMENTS] ?? c.segment, destinataires: c.total, par: c.auteurNom })),
        derniers_messages: n.passes.slice(0, 20).map((e) => ({ client: `${e.carte.prenom} ${e.carte.nom}`, titre: e.titre, statut: e.statut, le: horodatage(e.envoyeLe ?? e.prevuLe) })),
      };
    },
  }),
  lecture({
    nom: "lister_zones",
    description: "Zones de vente de la Parfumerie Mobile.",
    schema: z.strictObject({}),
    lire: async () => (await prisma.zone.findMany({ orderBy: { libelle: "asc" } })).map((z0) => ({ zone: z0.libelle, ville: z0.ville, rayon_km: z0.rayonKm, active: z0.active })),
  }),
  lecture({
    nom: "journal_du_crm",
    description: "Dernières actions faites dans le CRM : qui, quoi, quand. « par » filtre sur une personne (ex. Samuel, Muse).",
    schema: z.strictObject({ espace, par: z.string().optional(), depuis_jours: z.number().int().min(1).max(365).default(7), limite }),
    lire: async (a) => {
      const l = (await prisma.journalAudit.findMany({
        // Les comptes, connexions, clés et réglages de sécurité restent hors de portée.
        where: { createdAt: { gte: new Date(`${ajouterJours(aujourdhui(), -a.depuis_jours)}T00:00:00Z`) }, ...(a.espace ? { activiteId: lireEspace(a.espace) } : { activiteId: { not: null } }), NOT: ["connexion.", "utilisateur.", "agent.", "pin.", "reglages"].map((x) => ({ action: { startsWith: x } })) },
        orderBy: { createdAt: "desc" }, take: 2000,
      })).filter((x) => !a.par || (x.auteurNom ?? "").toLowerCase().includes(a.par.toLowerCase()));
      return page(l.length, l.slice(0, a.limite).map((x) => ({ date: horodatage(x.createdAt), espace: x.activiteId ? nomEspace(x.activiteId) : null, action: x.resume, par: x.auteurNom, motif: x.motif })));
    },
  }),
];
