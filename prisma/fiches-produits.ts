/**
 * Complète les fiches produits : marque, pyramide olfactive (tête, cœur,
 * fond, accords), famille olfactive et description.
 *  - Parfumerie Mobile : rapprochement par nom avec le fichier fournisseur
 *    prisma/donnees/vanora-parfums.csv (notes réelles du fichier) ;
 *  - Maison Maya : notes réelles du site (prisma/catalogue-maya.ts) ;
 *  - Amari : notes FICTIVES de démonstration, par code
 *    (y compris leurs parfums transférés dans le catalogue de la Parfumerie).
 *
 * Ne remplit qu'une fiche sans aucune note : une fiche saisie ou corrigée à la
 * main n'est jamais écrasée. Idempotent, sûr à relancer à chaque build.
 * Usage : npx tsx prisma/fiches-produits.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { familleOlfactive } from "../lib/calcul/olfactif";
import { chargerVanora } from "./catalogue-vanora";
import { PARFUMS_MAYA } from "./catalogue-maya";

type Fiche = { marque: string; tete: string; coeur: string; fond: string; accords?: string; description: string; famille?: string };

const MAYA = "Maison Maya";
const AMARI = "Amari";

// Maison Maya : fiches réelles du site (prisma/catalogue-maya.ts). Les autres
// pyramides des marques maison restent des données de démonstration.
const MAISON: Record<string, Fiche> = {
  ...Object.fromEntries(PARFUMS_MAYA.map((m) => [m.code, { marque: MAYA, tete: m.tete, coeur: m.coeur, fond: m.fond, accords: m.accords, famille: m.famille, description: m.description }])),
  "MM-JAS": { marque: MAYA, tete: "Mandarine, Poivre noir", coeur: "Jasmin sambac, Tubéreuse", fond: "Vanille, Benjoin", description: "Le jasmin à la nuit tombée : solaire, capiteux, enveloppé de vanille." },
  "AA-AMB": { marque: AMARI, famille: "Eau de parfum", tete: "Bergamote, Cardamome", coeur: "Ambre, Ciste", fond: "Vanille, Benjoin, Musc", description: "Un ambre chaud et résineux, pour la tombée du jour." },
  "AA-OUD": { marque: AMARI, famille: "Eau de parfum", tete: "Safran, Poivre rose", coeur: "Oud, Rose de Damas", fond: "Cuir, Bois de santal", description: "L'oud en majesté, adouci de rose et de santal." },
  "AA-FLE": { marque: AMARI, famille: "Eau de parfum", tete: "Petitgrain, Néroli", coeur: "Fleur d'oranger, Jasmin", fond: "Musc blanc, Cèdre de l'Atlas", description: "La fleur d'oranger des jardins de l'Atlas, lumineuse et propre." },
  "AA-FIG": { marque: AMARI, famille: "Eau de parfum", tete: "Feuille de figuier, Bergamote", coeur: "Figue, Lait de coco", fond: "Bois de santal, Cèdre", description: "La figue verte et son lait, sur un fond boisé crémeux." },
  "AA-LAV": { marque: AMARI, famille: "Eau de parfum", tete: "Lavande, Bergamote", coeur: "Sauge, Géranium", fond: "Fève tonka, Musc", description: "Une lavande aromatique, nette, arrondie de fève tonka." },
  "AA-AGR": { marque: AMARI, famille: "Eau de parfum", tete: "Orange douce, Pamplemousse", coeur: "Fleur de citronnier", fond: "Vétiver, Musc", description: "Un éclat d'agrumes pour l'été, tenu par le vétiver." },
};

function cle(s: string) {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Ancien import : marque et notes rangées dans la description (« Tête : … »). */
function descriptionAncienne(d: string | null) {
  return !!d && /(^|\n)(Tête|Cœur|Fond|Accords) : /.test(d);
}

export async function completerFiches() {
  const vides = await prisma.reference.findMany({ where: { notesTete: null, notesCoeur: null, notesFond: null, accords: null } });
  if (vides.length === 0) return 0;
  const vanora = new Map(chargerVanora().map((p) => [cle(p.libelle), p]));
  let n = 0;
  for (const r of vides) {
    const maison = MAISON[r.code];
    if (maison) {
      await prisma.reference.update({
        where: { id: r.id },
        data: {
          marque: r.marque ?? maison.marque,
          notesTete: maison.tete,
          notesCoeur: maison.coeur,
          notesFond: maison.fond,
          accords: maison.accords ?? null,
          famille: maison.famille ?? familleOlfactive({ tete: maison.tete, coeur: maison.coeur, fond: maison.fond }) ?? r.famille,
          description: r.description && !descriptionAncienne(r.description) ? r.description : maison.description,
        },
      });
      n++;
      continue;
    }
    if (r.activiteId !== "pm") continue;
    const p = vanora.get(cle(r.libelle));
    // La marque du fichier doit concorder quand la fiche en porte une (ancienne famille = marque).
    if (!p || (r.famille && r.marque === null && cle(r.famille) !== cle(p.marque) && r.famille !== p.famille)) continue;
    // Une fiche qui porte déjà une marque ne reçoit que les notes de la même maison (« Byron » ≈ « Byron Parfums ») :
    // un homonyme d'une autre marque (Nota « Sugar » ≠ Fazaya « Sugar ») est ignoré.
    if (r.marque && !cle(p.marque).startsWith(cle(r.marque)) && !cle(r.marque).startsWith(cle(p.marque))) continue;
    await prisma.reference.update({
      where: { id: r.id },
      data: {
        marque: r.marque ?? p.marque,
        famille: p.famille,
        notesTete: p.notesTete,
        notesCoeur: p.notesCoeur,
        notesFond: p.notesFond,
        accords: p.accords,
        // L'ancien import rangeait marque et notes dans la description : on ne garde que le texte.
        description: p.description,
      },
    });
    n++;
  }
  console.log(`Fiches produits complétées : ${n}.`);
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  completerFiches()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
