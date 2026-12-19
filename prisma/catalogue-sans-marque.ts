/**
 * Catalogue « Sans marque » du 19/12/2026, appliqué UNE fois (repère
 * « catalogue-sansmarque.fiches ») : dix parfums avaient été saisis comme
 * formats 50 ml de la fiche « Rouge Désir » (RD-SM). Chacun retrouve sa
 * propre fiche (créée si elle n'existe pas, sinon complétée), les 50 ml
 * reçoivent leur contenance, et chaque parfum gagne un format 10 ml, sans
 * prix pour l'instant (à saisir dans la fiche). Usage : npx tsx prisma/catalogue-sans-marque.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";

const REPERE = "catalogue-sansmarque.fiches";
const E = "sansmarque";

/** SKU saisi sur Rouge Désir → nom du parfum. */
const PARFUMS: Record<string, string> = {
  "ROUGE-DESIR": "Rouge Désir",
  LATIFOLIA: "Latifolia",
  ALMERIA: "Almeria",
  "NUIT-DOUCE": "Nuit Douce",
  LAHORE: "Lahore",
  CARAMIEL: "Caramiel",
  "FEUILLE-DOR": "Feuille d'Or",
  "SOUFFLE-DU-DESERT": "Souffle du Désert",
  FAUVE: "Fauve",
  "LA-HAVANE": "La Havane",
  SAMARKAND: "Samarkand",
};

const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const est50 = (f: { libelle: string; contenanceMl: number | null }) => f.contenanceMl === 50 || normal(f.libelle) === "50ml";
const est10 = (f: { libelle: string; contenanceMl: number | null }) => f.contenanceMl === 10 || normal(f.libelle) === "10ml";

export async function rangerCatalogueSansMarque() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  await prisma.$transaction(
    async (tx) => {
      const rouge = await tx.reference.findFirst({ where: { activiteId: E, code: "RD-SM" }, include: { formats: true } });
      if (!rouge) {
        console.log("Fiche Rouge Désir (RD-SM) absente : catalogue Sans marque inchangé.");
      } else {
        let deplaces = 0;
        let crees = 0;
        const fiches = new Set<string>([rouge.id]);
        for (const f of rouge.formats) {
          const nom = PARFUMS[f.sku];
          if (!nom || f.sku === "ROUGE-DESIR") continue;
          const refs = await tx.reference.findMany({ where: { activiteId: E }, include: { formats: true } });
          let cible = refs.find((r) => r.id !== rouge.id && (normal(r.libelle) === normal(nom) || r.code === f.sku));
          if (!cible) {
            cible = { ...(await tx.reference.create({ data: { activiteId: E, code: f.sku, libelle: nom, marque: rouge.marque, famille: rouge.famille } })), formats: [] };
            crees++;
          }
          fiches.add(cible.id);
          const utilise = (await tx.ligneVente.count({ where: { formatId: f.id } })) + (await tx.ligneLot.count({ where: { formatId: f.id } })) + (await tx.testeur.count({ where: { formatId: f.id } })) + (await tx.mouvementStock.count({ where: { formatId: f.id } }));
          // La fiche du parfum a déjà son 50 ml : le doublon vide est retiré.
          if (cible.formats.some(est50) && utilise === 0 && f.quantite === 0) {
            await tx.format.delete({ where: { id: f.id } });
          } else {
            await tx.format.update({ where: { id: f.id }, data: { referenceId: cible.id } });
            await tx.prixTouche.updateMany({ where: { formatId: f.id }, data: { referenceId: cible.id } });
            await tx.ligneVente.updateMany({ where: { formatId: f.id }, data: { referenceId: cible.id, referenceCode: cible.code, referenceLibelle: cible.libelle } });
            await tx.testeur.updateMany({ where: { formatId: f.id }, data: { referenceId: cible.id } });
          }
          deplaces++;
        }
        // Les fiches des parfums de la liste, même celles saisies à part.
        for (const r of await tx.reference.findMany({ where: { activiteId: E } })) {
          if (Object.values(PARFUMS).some((n) => normal(n) === normal(r.libelle))) fiches.add(r.id);
        }
        let ajouts10 = 0;
        for (const id of fiches) {
          const r = await tx.reference.findUniqueOrThrow({ where: { id }, include: { formats: true } });
          for (const f of r.formats.filter(est50)) {
            await tx.format.update({ where: { id: f.id }, data: { libelle: "50 ml", contenanceMl: 50 } });
          }
          if (!r.formats.some(est10)) {
            const base = (r.formats.find(est50)?.sku ?? r.code).replace(/-50(ML)?$/i, "");
            let sku = `${base}-10ML`;
            for (let i = 2; await tx.format.findFirst({ where: { activiteId: E, sku } }); i++) sku = `${base}-10ML-${i}`;
            await tx.format.create({ data: { activiteId: E, referenceId: r.id, sku, libelle: "10 ml", contenanceMl: 10, prixVenteCents: 0 } });
            ajouts10++;
          } else {
            for (const f of r.formats.filter(est10)) await tx.format.update({ where: { id: f.id }, data: { libelle: "10 ml", contenanceMl: 10 } });
          }
        }
        console.log(`Catalogue Sans marque : ${deplaces} parfum(s) sortis de Rouge Désir, ${crees} fiche(s) créée(s), ${ajouts10} format(s) 10 ml ajouté(s).`);
      }
      await tx.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  rangerCatalogueSansMarque()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
