/**
 * Amari est une marque de parfum, comme Maison Maya. La première démonstration
 * la présentait comme un atelier (bougies, savons, diffuseurs) : ce script
 * convertit UNE seule fois (repère « catalogue-amari.parfums ») ces produits
 * FICTIFS en parfums, sur place — identifiants, stocks, ventes, séries et
 * testeurs conservés. Seules les fiches de démonstration intactes (même code
 * et même libellé qu'à l'installation) sont converties : une référence créée
 * ou renommée depuis l'admin n'est jamais touchée.
 *
 * Il renomme aussi les trois amortissements de démonstration en
 * investissements de la Parfumerie Mobile, et pose un registre de coûts de
 * démonstration si Amari n'en a aucun. Usage : npx tsx prisma/catalogue-amari.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";

const REPERE = "catalogue-amari.parfums";
const MARQUE = "Amari";

type Conversion = {
  ancien: { code: string; libelles: string[] };
  code: string;
  libelle: string;
  prixLitreHT: string;
  tete: string;
  coeur: string;
  fond: string;
  description: string;
  /** Ancien libellé de format → contenance et prix public du parfum. */
  formats: Record<string, { ml: number; prixVenteCents: number }>;
};

const CONVERSIONS: Conversion[] = [
  { ancien: { code: "AA-BOU", libelles: ["Bougie Atelier", "Bougie Amari"] }, code: "AA-AMB", libelle: "Ambre du Soir", prixLitreHT: "95.00", tete: "Bergamote, Cardamome", coeur: "Ambre, Ciste", fond: "Vanille, Benjoin, Musc", description: "Un ambre chaud et résineux, pour la tombée du jour.", formats: { "180 g": { ml: 50, prixVenteCents: 8900 } } },
  { ancien: { code: "AA-DIF", libelles: ["Diffuseur Cèdre"] }, code: "AA-OUD", libelle: "Oud Céleste", prixLitreHT: "120.00", tete: "Safran, Poivre rose", coeur: "Oud, Rose de Damas", fond: "Cuir, Bois de santal", description: "L'oud en majesté, adouci de rose et de santal.", formats: { "100 ml": { ml: 10, prixVenteCents: 2290 }, "250 ml": { ml: 50, prixVenteCents: 9900 } } },
  { ancien: { code: "AA-SAV", libelles: ["Savon Fleur d'oranger"] }, code: "AA-FLE", libelle: "Fleur d'Atlas", prixLitreHT: "75.00", tete: "Petitgrain, Néroli", coeur: "Fleur d'oranger, Jasmin", fond: "Musc blanc, Cèdre de l'Atlas", description: "La fleur d'oranger des jardins de l'Atlas, lumineuse et propre.", formats: { "120 g": { ml: 50, prixVenteCents: 7900 } } },
  { ancien: { code: "AA-FIG", libelles: ["Bougie Figuier"] }, code: "AA-FIG", libelle: "Figue Noire", prixLitreHT: "90.00", tete: "Feuille de figuier, Bergamote", coeur: "Figue, Lait de coco", fond: "Bois de santal, Cèdre", description: "La figue verte et son lait, sur un fond boisé crémeux.", formats: { "180 g": { ml: 10, prixVenteCents: 1890 }, "300 g": { ml: 50, prixVenteCents: 8400 } } },
  { ancien: { code: "AA-BRU", libelles: ["Brume d'oreiller Lavande"] }, code: "AA-LAV", libelle: "Lavande Royale", prixLitreHT: "70.00", tete: "Lavande, Bergamote", coeur: "Sauge, Géranium", fond: "Fève tonka, Musc", description: "Une lavande aromatique, nette, arrondie de fève tonka.", formats: { "100 ml": { ml: 50, prixVenteCents: 7400 } } },
  { ancien: { code: "AA-POT", libelles: ["Pot-pourri Agrumes"] }, code: "AA-AGR", libelle: "Agrumes d'Été", prixLitreHT: "65.00", tete: "Orange douce, Pamplemousse", coeur: "Fleur de citronnier", fond: "Vétiver, Musc", description: "Un éclat d'agrumes pour l'été, tenu par le vétiver.", formats: { "250 g": { ml: 50, prixVenteCents: 6900 } } },
];

/** Amortissements de démonstration (libellé et montant exacts) → investissements de la Parfumerie Mobile. */
const AMORTISSEMENTS = [
  { ancien: "Machine à couler la cire", montantCents: 30000, libelle: "Création du CRM", note: "Outil de gestion des trois activités" },
  { ancien: "Rénovation du camion", montantCents: 480000, libelle: "Achat du camion", note: "Camion de la Parfumerie Mobile, acheté d'occasion" },
  { ancien: "Présentoir de salon", montantCents: 65000, libelle: "Aménagement du camion", note: "Étagères, éclairage et présentoirs" },
];

export async function convertirCatalogueAmari({ forcer = false } = {}) {
  if (!forcer && (await prisma.reglage.findUnique({ where: { cle: REPERE } }))) return 0;
  if (!(await prisma.activite.findUnique({ where: { id: "amari" } }))) return 0;
  const D0 = new Date("2026-01-01T00:00:00.000Z");
  let n = 0;
  await prisma.$transaction(async (tx) => {
    for (const c of CONVERSIONS) {
      // La même fiche existe côté Parfumerie Mobile quand le produit y a été transféré.
      const refs = await tx.reference.findMany({ where: { activiteId: { in: ["amari", "pm"] }, code: c.ancien.code, libelle: { in: c.ancien.libelles } }, include: { formats: true } });
      for (const ref of refs) {
        if (c.code !== ref.code && (await tx.reference.findUnique({ where: { activiteId_code: { activiteId: ref.activiteId, code: c.code } } }))) continue;
        await tx.reference.update({
          where: { id: ref.id },
          data: { code: c.code, libelle: c.libelle, marque: MARQUE, famille: "Eau de parfum", notesTete: c.tete, notesCoeur: c.coeur, notesFond: c.fond, accords: null, description: c.description },
        });
        await tx.ligneVente.updateMany({ where: { referenceId: ref.id }, data: { referenceLibelle: c.libelle } });
        for (const f of ref.formats) {
          const cible = c.formats[f.libelle];
          if (!cible) continue;
          const libelle = `${cible.ml} ml`;
          const sku = `${c.code}-${cible.ml}`;
          const pris = await tx.format.findFirst({ where: { activiteId: f.activiteId, sku, NOT: { id: f.id } } });
          await tx.format.update({ where: { id: f.id }, data: { libelle, contenanceMl: cible.ml, prixVenteCents: cible.prixVenteCents, ...(pris ? {} : { sku }) } });
          await tx.ligneVente.updateMany({ where: { formatId: f.id }, data: { formatLibelle: libelle } });
        }
        if (ref.activiteId === "amari" && !(await tx.prixLiquide.findFirst({ where: { referenceId: ref.id } }))) {
          await tx.prixLiquide.create({ data: { referenceId: ref.id, prixLitreHT: c.prixLitreHT, dateEffet: D0 } });
        }
        n++;
      }
    }
    for (const a of AMORTISSEMENTS) {
      await tx.amortissement.updateMany({ where: { activiteId: "amari", libelle: a.ancien, montantCents: a.montantCents }, data: { libelle: a.libelle, note: a.note } });
    }
    // Registre de coûts de démonstration, seulement si Amari n'en a aucun.
    const vide = (await tx.parametreMaya.count({ where: { activiteId: "amari" } })) + (await tx.composantMaya.count({ where: { activiteId: "amari" } })) + (await tx.faconnageMaya.count({ where: { activiteId: "amari" } })) === 0;
    if (vide && n > 0) {
      await tx.parametreMaya.create({ data: { activiteId: "amari", cle: "taux_perte", valeur: "0.08", dateEffet: D0 } });
      await tx.composantMaya.createMany({
        data: [
          { activiteId: "amari", libelle: "Flacon + boîte", contenanceMl: 50, coutUnitHT: "1.3500", optionnel: false, dateEffet: D0 },
          { activiteId: "amari", libelle: "Étiquette", contenanceMl: 50, coutUnitHT: "0.4500", optionnel: false, dateEffet: D0 },
          { activiteId: "amari", libelle: "Flacon + boîte", contenanceMl: 10, coutUnitHT: "0.9000", optionnel: false, dateEffet: D0 },
        ],
      });
      await tx.faconnageMaya.createMany({
        data: [
          { activiteId: "amari", contenanceMl: 50, coutFixeSerie: "300.00", coutVarUnitHT: "0.0000", qteLotRef: 100, dateEffet: D0 },
          { activiteId: "amari", contenanceMl: 10, coutFixeSerie: "300.00", coutVarUnitHT: "0.0000", qteLotRef: 100, dateEffet: D0 },
        ],
      });
    }
    await tx.reglage.upsert({ where: { cle: REPERE }, create: { cle: REPERE, valeur: new Date().toISOString() }, update: { valeur: new Date().toISOString() } });
  }, { timeout: 60000 });
  console.log(`Catalogue de démonstration Amari converti en parfums : ${n} fiche(s).`);
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  convertirCatalogueAmari({ forcer: process.argv.includes("--forcer") })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
