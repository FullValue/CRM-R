/**
 * Investissement « CRM et site » : 2 400 € (2 000 € en espèces + 400 € réglés
 * en parfums), amorti par Amari. Appliqué UNE fois (repère
 * « amortissement.crm-site ») : la ligne de démonstration « Création du CRM »
 * à 300 € est corrigée sur place ; s'il n'existe aucune ligne CRM, elle est
 * créée. Une ligne CRM saisie avec un autre montant n'est pas touchée.
 * Usage : npx tsx prisma/amortissement-crm.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";
import { aujourdhui } from "../lib/dates";

const REPERE = "amortissement.crm-site";
const DONNEES = { libelle: "Création du CRM et du site", montantCents: 240000, note: "2 000 € en espèces + 400 € réglés en parfums" };

export async function corrigerAmortissementCrm() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  await prisma.$transaction(async (tx) => {
    const demo = await tx.amortissement.findFirst({ where: { activiteId: "amari", libelle: "Création du CRM", montantCents: 30000, statut: "ACTIF" } });
    if (demo) {
      await tx.amortissement.update({ where: { id: demo.id }, data: DONNEES });
      console.log("Amortissement CRM corrigé : 2 400 €.");
    } else if (!(await tx.amortissement.findFirst({ where: { activiteId: "amari", libelle: { contains: "CRM" }, statut: "ACTIF" } }))) {
      await tx.amortissement.create({ data: { activiteId: "amari", ...DONNEES, dateDebut: aujourdhui(), auteurNom: "Reprise" } });
      console.log("Amortissement CRM créé : 2 400 €.");
    }
    await tx.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  corrigerAmortissementCrm()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
