/**
 * Catalogue Maison Maya repris de la boutique maisonmayaparis.fr (relevé du
 * 30/11/2026) : noms, descriptions, pyramides olfactives, accords et prix
 * publics TTC des trois formats (2 ml, 10 ml, 50 ml).
 *
 * synchroniserCatalogueMaya() applique ces données UNE seule fois (repère
 * « catalogue-maya.site ») : ensuite, tout se modifie dans l'admin (fiche
 * produit, formats et prix) sans risque d'être écrasé au déploiement suivant.
 * Les stocks ne sont pas touchés ; un format absent est créé à 0. Les
 * références Maya absentes du site sont archivées (jamais supprimées).
 * Usage : npx tsx prisma/catalogue-maya.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";

export const MARQUE_MAYA = "Maison Maya";

export type ParfumMaya = {
  code: string;
  libelle: string;
  tete: string;
  coeur: string;
  fond: string;
  accords: string;
  famille: string;
  description: string;
};

/** Prix publics TTC, identiques pour tous les parfums de la maison. */
export const FORMATS_MAYA = [
  { ml: 50, prixVenteCents: 11900 },
  { ml: 10, prixVenteCents: 2490 },
  { ml: 2, prixVenteCents: 590 },
] as const;

export const PARFUMS_MAYA: ParfumMaya[] = [
  {
    code: "MM-REV",
    libelle: "Réveil en Lusitanie",
    tete: "Orange sanguine, Mandarine, Citron",
    coeur: "Abricot, Néroli, Jasmin, Gardénia",
    fond: "Vanille, Musc",
    accords: "Fruité, Agrumes",
    famille: "Hespéridé",
    description: "La vivacité ensoleillée de l'orange sanguine et de la mandarine adoucie par un sillage de vanille suave.",
  },
  {
    code: "MM-NBL",
    libelle: "Noyau Blanc",
    tete: "Amande",
    coeur: "Absolu d'iris, Caramel",
    fond: "Cacahuète pralinée, Fève de tonka, Bois de santal",
    accords: "Boisé, Gourmand",
    famille: "Gourmand",
    description: "Une gourmandise irrésistible mariant l'addiction de la cacahuète caramélisée et du toffee à l'élégance du santal.",
  },
  {
    code: "MM-MAN",
    libelle: "Mandoria",
    tete: "Amande, Fleur d'oranger",
    coeur: "Fleur d'amandier, Rose",
    fond: "Vanille, Fève de tonka, Amyris",
    accords: "Gourmand, Vanillé",
    famille: "Gourmand",
    description: "Une caresse régressive et florale mêlant la gourmandise de l'amande et de la fève tonka à l'éclat de la fleur d'oranger.",
  },
  {
    code: "MM-ROY",
    libelle: "Royal Safran",
    tete: "Bergamote, Poivre rose",
    coeur: "Romarin, Rose",
    fond: "Safran, Cuir, Cèdre",
    accords: "Cuir, Aromatique, Agrumes",
    famille: "Cuiré",
    description: "La noblesse épicée du safran rehaussée par la fraîcheur aromatique de la bergamote et du romarin.",
  },
  {
    code: "MM-SUA",
    libelle: "Suave",
    tete: "Poire, Citron",
    coeur: "Guimauve, Jasmin, Fleur d'oranger",
    fond: "Vanille, Bois de santal, Musc",
    accords: "Fruité, Sucré, Floral",
    famille: "Floral",
    description: "La tendresse réconfortante de la guimauve sublimée par l'élégance lumineuse d'un bouquet de fleurs blanches et d'oranger.",
  },
  {
    code: "MM-PLA",
    libelle: "Place Vendôme",
    tete: "Mandarine, Poivre blanc, Néroli",
    coeur: "Jasmin, Tubéreuse, Lys, Ambrette",
    fond: "Vanille, Bois de santal, Benjoin",
    accords: "Poudré, Boisé",
    famille: "Floral",
    description: "Quand le prestige et l'élégance dépassent un simple décor pour devenir une véritable signature olfactive. L'élégance majestueuse d'un lys intensément poudré sublimée par la richesse d'une vanille noble.",
  },
];

const REPERE = "catalogue-maya.site";

function cle(s: string) {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Données de fiche (sans les formats) d'un parfum Maison Maya. */
export function ficheMaya(p: ParfumMaya) {
  return {
    libelle: p.libelle,
    marque: MARQUE_MAYA,
    famille: p.famille,
    notesTete: p.tete,
    notesCoeur: p.coeur,
    notesFond: p.fond,
    accords: p.accords,
    description: p.description,
  };
}

/**
 * Aligne le catalogue Maison Maya sur le site, une seule fois. Rapproche par
 * code puis par nom ; crée la référence si elle manque. Renvoie le nombre de
 * références traitées (0 si déjà fait).
 */
export async function synchroniserCatalogueMaya({ forcer = false } = {}) {
  if (!forcer && (await prisma.reglage.findUnique({ where: { cle: REPERE } }))) return 0;
  if (!(await prisma.activite.findUnique({ where: { id: "maya" } }))) return 0;
  const existantes = await prisma.reference.findMany({ where: { activiteId: "maya" }, include: { formats: true } });
  let n = 0;
  for (const p of PARFUMS_MAYA) {
    const ref =
      existantes.find((r) => r.code === p.code) ??
      existantes.find((r) => cle(r.libelle) === cle(p.libelle)) ??
      (await prisma.reference.create({ data: { activiteId: "maya", code: p.code, ...ficheMaya(p) }, include: { formats: true } }));
    await prisma.reference.update({ where: { id: ref.id }, data: { ...ficheMaya(p), etat: "ACTIF" } });
    for (const f of FORMATS_MAYA) {
      const format = ref.formats.find((x) => x.contenanceMl === f.ml);
      if (format) {
        await prisma.format.update({ where: { id: format.id }, data: { prixVenteCents: f.prixVenteCents, libelle: `${f.ml} ml` } });
      } else {
        await prisma.format.create({
          data: { activiteId: "maya", referenceId: ref.id, sku: `${ref.code}-${f.ml}`, libelle: `${f.ml} ml`, contenanceMl: f.ml, prixVenteCents: f.prixVenteCents, quantite: 0 },
        });
      }
    }
    n++;
  }
  // Références de démonstration absentes du site : archivées (ventes et mouvements conservés).
  const codes: string[] = PARFUMS_MAYA.map((p) => p.code);
  const libelles = PARFUMS_MAYA.map((p) => cle(p.libelle));
  for (const r of existantes) {
    if (r.etat === "ACTIF" && !codes.includes(r.code) && !libelles.includes(cle(r.libelle))) {
      await prisma.reference.update({ where: { id: r.id }, data: { etat: "ARCHIVE" } });
      console.log(`Référence Maya absente du site archivée : ${r.code} ${r.libelle}.`);
    }
  }
  await prisma.reglage.upsert({ where: { cle: REPERE }, create: { cle: REPERE, valeur: new Date().toISOString() }, update: { valeur: new Date().toISOString() } });
  console.log(`Catalogue Maison Maya aligné sur le site : ${n} parfum(s).`);
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  synchroniserCatalogueMaya({ forcer: process.argv.includes("--forcer") })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
