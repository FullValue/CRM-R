/**
 * Complète les fiches produits : marque, pyramide olfactive (tête, cœur,
 * fond, accords), famille olfactive et description.
 *  - Parfumerie Mobile : rapprochement par nom avec le fichier fournisseur
 *    prisma/donnees/vanora-parfums.csv (notes réelles du fichier) ;
 *  - Maison Maya et Atelier Amari : notes FICTIVES de démonstration, par code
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

type Fiche = { marque: string; tete: string; coeur: string; fond: string; accords?: string; description: string; famille?: string };

const MAYA = "Maison Maya";
const AMARI = "Atelier Amari";

// Données de démonstration : pyramides inventées pour les marques maison.
const MAISON: Record<string, Fiche> = {
  "MM-REV": { marque: MAYA, tete: "Bergamote, Orange amère, Poivre rose", coeur: "Fleur d'oranger, Néroli, Jasmin", fond: "Cèdre de l'Atlas, Musc blanc", description: "Un matin lumineux sur la côte portugaise : agrumes vifs et fleur d'oranger posés sur un fond boisé et propre." },
  "MM-NBL": { marque: MAYA, tete: "Amande amère, Poire", coeur: "Héliotrope, Iris", fond: "Fève tonka, Vanille, Bois de santal", description: "Un gourmand poudré autour du noyau d'amande, adouci par l'iris et la tonka." },
  "MM-MAN": { marque: MAYA, tete: "Mandarine verte, Citron", coeur: "Feuille de violette, Thé blanc", fond: "Musc, Ambrette", description: "Mandarine croquante et thé blanc pour une fraîcheur nette, presque savonneuse." },
  "MM-ROY": { marque: MAYA, tete: "Safran, Cardamome", coeur: "Rose de Taïf, Oud", fond: "Ambre, Cuir, Patchouli", description: "Le safran et l'oud dans une rose profonde : la signature orientale de la maison." },
  "MM-SUA": { marque: MAYA, tete: "Poire, Lait de figue", coeur: "Pivoine, Muguet", fond: "Musc blanc, Cachemire", description: "Une peau douce et lumineuse, entre fruit laiteux et musc cachemire." },
  "MM-PLA": { marque: MAYA, tete: "Aldéhydes, Bergamote", coeur: "Rose de mai, Jasmin, Iris", fond: "Vétiver, Santal, Ambre", description: "Un floral aldéhydé d'inspiration classique, élégant et poudré." },
  "MM-JAS": { marque: MAYA, tete: "Mandarine, Poivre noir", coeur: "Jasmin sambac, Tubéreuse", fond: "Vanille, Benjoin", description: "Le jasmin à la nuit tombée : solaire, capiteux, enveloppé de vanille." },
  "AA-BOU": { marque: AMARI, famille: "Bougie", tete: "Bergamote", coeur: "Thé noir, Cuir", fond: "Bois de cèdre, Fumée", description: "La bougie de l'atelier : cire de soja, mèche coton, notes de thé fumé et de cèdre." },
  "AA-DIF": { marque: AMARI, famille: "Diffuseur", tete: "Pin, Eucalyptus", coeur: "Cyprès", fond: "Cèdre de l'Atlas, Vétiver", description: "Diffuseur à bâtonnets : une forêt de cèdre pour la pièce à vivre." },
  "AA-SAV": { marque: AMARI, famille: "Soin", tete: "Petitgrain", coeur: "Fleur d'oranger, Néroli", fond: "Musc blanc", description: "Savon saponifié à froid, huile d'olive et beurre de karité, parfumé à la fleur d'oranger." },
  "AA-FIG": { marque: AMARI, famille: "Bougie", tete: "Feuille de figuier, Bergamote", coeur: "Figue, Lait de coco", fond: "Bois de santal, Cèdre", description: "La figue verte et son lait, sur un fond boisé crémeux." },
  "AA-BRU": { marque: AMARI, famille: "Brume", tete: "Lavande, Bergamote", coeur: "Camomille", fond: "Musc, Fève tonka", description: "Brume d'oreiller apaisante à vaporiser avant le coucher." },
  "AA-POT": { marque: AMARI, famille: "Maison", tete: "Orange douce, Pamplemousse", coeur: "Cannelle, Clou de girofle", fond: "Bois de santal", description: "Écorces d'agrumes séchées et épices douces, à raviver de quelques gouttes d'huile." },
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
    await prisma.reference.update({
      where: { id: r.id },
      data: {
        marque: p.marque,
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
