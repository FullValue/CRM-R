/**
 * Commande de la Parfumerie Mobile du 02/12/2026 (liste fournie par la
 * direction) : fiches, formats, prix de revente, lots d'achat au prix pièce
 * et testeurs. Appliquée UNE seule fois (repère « commande-pm.2026-12-02 ») ;
 * ensuite tout se modifie dans l'admin.
 *
 * Règles de lecture de la liste :
 * - « xN » = nombre de pièces ; « 100€ pièce » = prix d'achat unitaire ;
 *   « revente » = prix de vente. « 40pcs » (Blackout) = 40 € la pièce.
 * - « dont 1 testeur » : une des pièces devient testeur (sortie du stock, coût
 *   amorti par les ventes). Un testeur acheté à part (Coya, 50 €) ou offert
 *   (Saimeti, 0 €) entre dans son propre lot, au bon coût, avant la commande.
 * - Phenom : 405 € au total pour 4 pièces à 100 € → 5 € de frais sur le lot.
 * - Une fiche existante (même marque et même nom) est réutilisée, pas doublée.
 *
 * Usage : npx tsx prisma/commande-pm.ts [--forcer]
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { creerLot, mettreEnPlaceTesteur } from "../lib/services/lots";
import { appliquerMouvement } from "../lib/services/stock";

const REPERE = "commande-pm.2026-12-02";
const DATE = "2026-12-02";

type Article = {
  marque: string | null;
  libelle: string;
  /** Formats de la fiche : contenance (ml) ou variante (« Jasmin »). */
  formats: { libelle: string; ml: number | null; quantite: number }[];
  achatCents: number;
  reventeCents: number;
  /** Pièces de la commande mises en testeur (même coût que la commande). */
  testeursInclus?: number;
  /** Testeur acheté à part ou offert, à ce coût. */
  testeurAPart?: { coutCents: number; note: string };
  fraisCents?: number;
  famille?: string;
};

const FLACON = (quantite: number) => [{ libelle: "Flacon", ml: null, quantite }];

export const COMMANDE_PM: Article[] = [
  { marque: "Laboya", libelle: "Coya", formats: FLACON(4), achatCents: 10000, reventeCents: 15000, testeurAPart: { coutCents: 5000, note: "Testeur acheté à part (50 €)" } },
  { marque: "Nishane", libelle: "Ani", formats: FLACON(1), achatCents: 13000, reventeCents: 18000 },
  { marque: "Nishane", libelle: "Hundred Silent Ways", formats: FLACON(1), achatCents: 13000, reventeCents: 18000 },
  { marque: "Nota", libelle: "Sugar", formats: FLACON(2), achatCents: 8500, reventeCents: 15000 },
  { marque: "Nota", libelle: "Loca", formats: FLACON(2), achatCents: 8500, reventeCents: 15000 },
  { marque: "Byron", libelle: "Mula Mula Bleu", formats: [{ libelle: "15 ml", ml: 15, quantite: 2 }], achatCents: 2500, reventeCents: 5000 },
  { marque: "Byron", libelle: "Mula Mula Rouge", formats: [{ libelle: "15 ml", ml: 15, quantite: 3 }], achatCents: 2500, reventeCents: 5000 },
  { marque: "Byron", libelle: "Daiquiri", formats: [{ libelle: "15 ml", ml: 15, quantite: 2 }], achatCents: 2500, reventeCents: 5000 },
  { marque: "Byron", libelle: "Pirate 2.0", formats: [{ libelle: "15 ml", ml: 15, quantite: 1 }], achatCents: 2500, reventeCents: 5000 },
  { marque: "Phenom", libelle: "Crème de Santal", formats: FLACON(4), achatCents: 10000, reventeCents: 16000, testeursInclus: 1, fraisCents: 500 },
  { marque: "Saimeti", libelle: "Fading Sun", formats: FLACON(10), achatCents: 5700, reventeCents: 14000, testeurAPart: { coutCents: 0, note: "Testeur offert" } },
  {
    marque: null,
    libelle: "Cire d'abeille",
    famille: "Cire parfumée",
    formats: [
      { libelle: "Jasmin", ml: null, quantite: 30 },
      { libelle: "Fleur d'oranger", ml: null, quantite: 26 },
      { libelle: "Rose", ml: null, quantite: 6 },
    ],
    achatCents: 350,
    reventeCents: 1500,
  },
  { marque: "Arabian Oud", libelle: "Kashmir Musk", formats: [{ libelle: "50 ml", ml: 50, quantite: 1 }], achatCents: 3500, reventeCents: 7000 },
  { marque: "Arabian Oud", libelle: "Only White", formats: FLACON(1), achatCents: 3500, reventeCents: 7000 },
  { marque: "Blackout", libelle: "Ruby Crush", formats: FLACON(2), achatCents: 4000, reventeCents: 8000, testeursInclus: 1 },
  { marque: "Blackout", libelle: "Peach Vibes", formats: FLACON(2), achatCents: 4000, reventeCents: 8000, testeursInclus: 1 },
  { marque: "Blackout", libelle: "Absolut Delight", formats: FLACON(2), achatCents: 4000, reventeCents: 8000, testeursInclus: 1 },
];

function cle(s: string | null | undefined) {
  return (s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function suffixe(f: { libelle: string; ml: number | null }) {
  return f.ml ? String(f.ml) : cle(f.libelle).replace(/ /g, "").slice(0, 3).toUpperCase() || "FL";
}

/** Fiches, formats, lots et testeurs de la commande. Renvoie le nombre de fiches traitées (0 si déjà fait). */
export async function importerCommandePm({ forcer = false } = {}) {
  if (!forcer && (await prisma.reglage.findUnique({ where: { cle: REPERE } }))) return 0;
  if (!(await prisma.activite.findUnique({ where: { id: "pm" } }))) return 0;
  const admin = await prisma.utilisateur.findFirst({ where: { role: "ADMIN", actif: true }, orderBy: [{ gestionnaire: "desc" }, { createdAt: "asc" }] });
  if (!admin) return 0;
  const auteur = { id: admin.id, nom: admin.nom };

  const existantes = await prisma.reference.findMany({ where: { activiteId: "pm" }, include: { formats: true } });
  let numero = Math.max(0, ...existantes.map((r) => Number(/^PM-(\d+)$/.exec(r.code)?.[1] ?? 0)));

  for (const a of COMMANDE_PM) {
    let ref = existantes.find((r) => cle(r.libelle) === cle(a.libelle) && (cle(r.marque) === cle(a.marque) || !r.marque || !a.marque));
    if (!ref) {
      const code = `PM-${String(++numero).padStart(3, "0")}`;
      ref = await prisma.reference.create({ data: { activiteId: "pm", code, libelle: a.libelle, marque: a.marque, famille: a.famille ?? null }, include: { formats: true } });
    } else if (ref.etat !== "ACTIF") {
      await prisma.reference.update({ where: { id: ref.id }, data: { etat: "ACTIF" } });
    }
    const formats: { id: string; quantite: number }[] = [];
    for (const f of a.formats) {
      const existant =
        ref.formats.find((x) => (f.ml ? x.contenanceMl === f.ml : cle(x.libelle) === cle(f.libelle))) ??
        (a.formats.length === 1 && ref.formats.length === 1 ? ref.formats[0] : undefined);
      const format = existant
        ? await prisma.format.update({ where: { id: existant.id }, data: { prixVenteCents: a.reventeCents, etat: "ACTIF" } })
        : await prisma.format.create({
            data: { activiteId: "pm", referenceId: ref.id, sku: `${ref.code}-${suffixe(f)}`, libelle: f.libelle, contenanceMl: f.ml, prixVenteCents: a.reventeCents, quantite: 0 },
          });
      formats.push({ id: format.id, quantite: f.quantite });
    }
    const nom = [a.marque, a.libelle].filter(Boolean).join(" ");
    const noteCommande = `Commande du 02/12/2026 · ${nom}${a.testeursInclus ? ` (dont ${a.testeursInclus} testeur)` : ""}`;
    // Reprise après une interruption : un article déjà réceptionné n'est pas refait.
    if (await prisma.lot.findFirst({ where: { activiteId: "pm", note: noteCommande, statut: "ACTIF" } })) continue;

    // Testeur acheté à part ou offert : son propre lot, puis mise en place.
    if (a.testeurAPart && !(await prisma.lot.findFirst({ where: { activiteId: "pm", note: `${a.testeurAPart.note} · ${nom}`, statut: "ACTIF" } }))) {
      await creerLot("pm", { type: "ACHAT", dateLot: DATE, fournisseur: a.marque, fraisCents: 0, note: `${a.testeurAPart.note} · ${nom}`, lignes: [{ formatId: formats[0].id, quantite: 1, coutAchatCents: a.testeurAPart.coutCents }] }, auteur);
      await mettreEnPlaceTesteur("pm", { formatId: formats[0].id, date: DATE, emplacement: null, note: a.testeurAPart.note }, auteur);
    }
    await creerLot(
      "pm",
      {
        type: "ACHAT",
        dateLot: DATE,
        fournisseur: a.marque,
        fraisCents: a.fraisCents ?? 0,
        note: noteCommande,
        lignes: formats.map((f) => ({ formatId: f.id, quantite: f.quantite, coutAchatCents: a.achatCents })),
      },
      auteur,
    );
    for (let i = 0; i < (a.testeursInclus ?? 0); i++) {
      await mettreEnPlaceTesteur("pm", { formatId: formats[0].id, date: DATE, emplacement: null, note: "Pièce de la commande mise en testeur" }, auteur);
    }
  }
  await prisma.reglage.upsert({ where: { cle: REPERE }, create: { cle: REPERE, valeur: new Date().toISOString() }, update: { valeur: new Date().toISOString() } });
  console.log(`Commande Parfumerie Mobile du 02/12/2026 importée : ${COMMANDE_PM.length} fiche(s).`);
  return COMMANDE_PM.length;
}

/**
 * Les fiches Byron de la commande rejoignent la marque déjà présente au
 * catalogue (« Byron Parfums ») ; un parfum qui y existait déjà (Daïquiri
 * 75 ml) reçoit le format 15 ml au lieu d'une seconde fiche. Une seule fois.
 */
export async function fusionnerByron() {
  const repere = "commande-pm.2026-12-02.byron";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  const refs = await prisma.reference.findMany({ where: { activiteId: "pm" }, include: { formats: true } });
  const maison = refs.find((r) => cle(r.marque).startsWith("byron") && r.marque !== "Byron")?.marque;
  if (maison) {
    for (const r of refs.filter((x) => x.marque === "Byron")) {
      const jumelle = refs.find((x) => x.id !== r.id && x.marque === maison && cle(x.libelle) === cle(r.libelle));
      if (!jumelle) {
        await prisma.reference.update({ where: { id: r.id }, data: { marque: maison } });
        continue;
      }
      // Le format 15 ml (et ses lots) passe sur la fiche existante ; la fiche vide est archivée.
      for (const f of r.formats) {
        if (jumelle.formats.some((x) => x.contenanceMl === f.contenanceMl && f.contenanceMl !== null)) continue;
        await prisma.format.update({ where: { id: f.id }, data: { referenceId: jumelle.id } });
        await prisma.testeur.updateMany({ where: { formatId: f.id }, data: { referenceId: jumelle.id } });
        await prisma.ligneVente.updateMany({ where: { formatId: f.id }, data: { referenceId: jumelle.id, referenceCode: jumelle.code, referenceLibelle: jumelle.libelle } });
      }
      if ((await prisma.format.count({ where: { referenceId: r.id } })) === 0) await prisma.reference.update({ where: { id: r.id }, data: { etat: "ARCHIVE" } });
      console.log(`Byron : ${r.libelle} rattaché à la fiche ${jumelle.code} ${jumelle.libelle}.`);
    }
  }
  await prisma.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
}

/**
 * Rattachements complémentaires (marque comparée sans tenir compte de la
 * casse ni des espaces) : Daiquiri → Daïquiri, Pirate 2.0 → Pirates 2.0.
 * Le format de la commande passe sur la fiche existante ; s'il y existe déjà
 * dans la même contenance, ses lots et son stock y sont reportés.
 */
export async function rattacherByron() {
  const repere = "commande-pm.2026-12-02.byron-2";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  const paires: [string, string][] = [["daiquiri", "daiquiri"], ["pirate 2 0", "pirates 2 0"]];
  const refs = await prisma.reference.findMany({ where: { activiteId: "pm" }, include: { formats: true, testeurs: true } });
  const byron = refs.filter((r) => cle(r.marque).startsWith("byron"));
  for (const [source, cible] of paires) {
    const nouvelles = byron.filter((r) => cle(r.libelle) === source && r.formats.some((f) => f.sku.startsWith(r.code) && f.contenanceMl === 15));
    for (const r of nouvelles) {
      const jumelle = byron.find((x) => x.id !== r.id && cle(x.libelle) === cible && !x.formats.some((f) => f.contenanceMl === 15));
      if (!jumelle) continue;
      for (const f of r.formats) {
        await prisma.format.update({ where: { id: f.id }, data: { referenceId: jumelle.id } });
        await prisma.testeur.updateMany({ where: { formatId: f.id }, data: { referenceId: jumelle.id } });
        await prisma.ligneVente.updateMany({ where: { formatId: f.id }, data: { referenceId: jumelle.id, referenceCode: jumelle.code, referenceLibelle: jumelle.libelle } });
      }
      await prisma.reference.update({ where: { id: r.id }, data: { etat: "ARCHIVE" } });
      console.log(`Byron : ${r.libelle} (15 ml) rattaché à la fiche ${jumelle.code} ${jumelle.libelle}.`);
    }
  }
  await prisma.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
}

/**
 * Stock réel de la Parfumerie Mobile après la remise à zéro du 19/12/2026 :
 * la même liste (quantités, coûts, reventes, testeurs) est réenregistrée en
 * lots d'achat, une fois. Rien n'est modifié sur Shopify.
 */
export async function reprendreStockPm() {
  const repere = "commande-pm.reprise-2026-12-19";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  await importerCommandePm({ forcer: true });
  await prisma.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
}

/**
 * Autres articles du site RDM (hors « sur demande » et kit découverte), une
 * pièce par format, au prix du site. Prix d'achat inconnu : entrée de stock
 * tracée sans lot, le coût reste « non renseigné » jusqu'à sa saisie.
 */
type ArticleSite = { marque: string; libelle: string; famille: string | null; formats: { libelle: string; ml: number | null; prixCents: number }[] };

const MAYA = (libelle: string, famille: string): ArticleSite => ({
  marque: "Maison Maya",
  libelle,
  famille,
  formats: [
    { libelle: "2 ml", ml: 2, prixCents: 590 },
    { libelle: "10 ml", ml: 10, prixCents: 2490 },
    { libelle: "50 ml", ml: 50, prixCents: 10000 },
  ],
});
const FLACON_SITE = (prixCents: number) => [{ libelle: "Flacon", ml: null, prixCents }];

export const ARTICLES_SITE: ArticleSite[] = [
  { marque: "Saimeti", libelle: "Daylight", famille: "Fruité, Gourmand", formats: FLACON_SITE(16000) },
  { marque: "Atelier des Fèves", libelle: "Liqueur Framboise", famille: "Fruité, Gourmand", formats: FLACON_SITE(8500) },
  { marque: "In Senso", libelle: "Note Secrète", famille: "Oriental, Vanille", formats: FLACON_SITE(18000) },
  { marque: "Oman Luxury", libelle: "Wanderlust", famille: "Boisé, Frais", formats: FLACON_SITE(19000) },
  { marque: "Oman Luxury", libelle: "Caden", famille: "Ambré, Gourmand", formats: FLACON_SITE(19000) },
  { marque: "Les Princes du Golfe", libelle: "Cherry of Cashmere", famille: "Fruité, Oriental", formats: FLACON_SITE(17000) },
  { marque: "Les Princes du Golfe", libelle: "Exquisite Pear", famille: "Oriental, Vanille", formats: FLACON_SITE(17000) },
  { marque: "Katana", libelle: "Vanille Nacré", famille: "Gourmand, Vanille", formats: FLACON_SITE(18900) },
  { marque: "Les Eaux Primordiales", libelle: "Ambre Supermassive", famille: "Ambré, Épicé", formats: [{ libelle: "100 ml", ml: 100, prixCents: 31500 }, { libelle: "50 ml", ml: 50, prixCents: 21500 }] },
  { marque: "Maison 4 Saisons", libelle: "Le Jardin de Lilas", famille: "Floral", formats: FLACON_SITE(18500) },
  MAYA("Place Vendôme", "Floral, Vanille"),
  MAYA("Suave", "Floral, Gourmand"),
  MAYA("Royal Safran", "Boisé, Épicé"),
  MAYA("Mandoria", "Floral, Gourmand"),
  MAYA("Noyau Blanc", "Boisé, Gourmand"),
  MAYA("Réveil en Lusitanie", "Floral, Hespéridé"),
];

export async function ajouterArticlesSite() {
  const repere = "pm.articles-site-2026-12-19";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return 0;
  if (!(await prisma.activite.findUnique({ where: { id: "pm" } }))) return 0;
  const admin = await prisma.utilisateur.findFirst({ where: { role: "ADMIN", actif: true }, orderBy: [{ gestionnaire: "desc" }, { createdAt: "asc" }] });
  if (!admin) return 0;
  const auteur = { id: admin.id, nom: admin.nom };
  const existantes = await prisma.reference.findMany({ where: { activiteId: "pm" }, include: { formats: true } });
  let numero = Math.max(0, ...existantes.map((r) => Number(/^PM-(\d+)$/.exec(r.code)?.[1] ?? 0)));
  let pieces = 0;
  for (const a of ARTICLES_SITE) {
    let ref = existantes.find((r) => cle(r.libelle) === cle(a.libelle) && cle(r.marque) === cle(a.marque));
    if (!ref) {
      const code = `PM-${String(++numero).padStart(3, "0")}`;
      ref = await prisma.reference.create({ data: { activiteId: "pm", code, libelle: a.libelle, marque: a.marque, famille: a.famille }, include: { formats: true } });
    }
    for (const f of a.formats) {
      const existant = ref.formats.find((x) => (f.ml ? x.contenanceMl === f.ml : cle(x.libelle) === cle(f.libelle)));
      const format =
        existant ??
        (await prisma.format.create({ data: { activiteId: "pm", referenceId: ref.id, sku: `${ref.code}-${suffixe(f)}`, libelle: f.libelle, contenanceMl: f.ml, prixVenteCents: f.prixCents, quantite: 0 } }));
      if (format.quantite > 0) continue;
      await prisma.$transaction((tx) =>
        appliquerMouvement(tx, { formatId: format.id, quantite: 1, type: "ENTREE", origine: "CRM", auteur, motif: "Stock du site RDM (19/12/2026) · prix d'achat à renseigner", cleUnique: `${repere}:${format.id}` }),
      );
      pieces++;
    }
  }
  await prisma.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
  console.log(`Articles du site RDM ajoutés à la Parfumerie Mobile : ${ARTICLES_SITE.length} fiche(s), ${pieces} pièce(s).`);
  return pieces;
}

/**
 * Fiches renommées à tort par le complément Vanora (appariement par nom) :
 * Nota « Sugar » avait reçu la marque et les notes de Fazaya « Sugar » ;
 * Daiquiri, la marque « Byron Parfums » au lieu de « Byron ». Une fois.
 */
export async function corrigerMarquesPm() {
  const repere = "pm.marques-corrigees-2026-12-19";
  if (await prisma.reglage.findUnique({ where: { cle: repere } })) return;
  const sugar = await prisma.reference.updateMany({
    where: { activiteId: "pm", libelle: "Sugar", marque: "Fazaya" },
    data: { marque: "Nota", famille: null, notesTete: null, notesCoeur: null, notesFond: null, accords: null, description: null },
  });
  const daiquiri = await prisma.reference.updateMany({ where: { activiteId: "pm", libelle: "Daiquiri", marque: "Byron Parfums" }, data: { marque: "Byron" } });
  await prisma.reglage.create({ data: { cle: repere, valeur: new Date().toISOString() } });
  console.log(`Marques Parfumerie Mobile corrigées : Sugar ${sugar.count}, Daiquiri ${daiquiri.count}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importerCommandePm({ forcer: process.argv.includes("--forcer") })
    .then(() => fusionnerByron())
    .then(() => rattacherByron())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
