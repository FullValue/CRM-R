/**
 * Coûts de production réels de Maison Maya (récapitulatif RDM Fragrances du
 * 06/12/2026), posés UNE fois (repère « couts.maya.rdm-2026-12 ») dans le
 * registre de coûts de Maison Maya, à la place des valeurs de démonstration.
 *
 * Correspondance avec le moteur de coût (lib/calcul/coutMaya.ts) :
 * - taux de perte = réserve de fabrication, 5 % (appliquée au seul jus) ;
 * - prix du liquide au litre = 25 % de concentré (densité 1 kg/L) + 75 %
 *   d'alcool à 4 €/L. Noyau Blanc : 0,25 × 150 + 3 = 40,50 €/L ; Place
 *   Vendôme : 0,25 × 158 + 3 = 42,50 €/L. Les quatre autres concentrés sont
 *   « à venir » : pas de prix, le coût affiche « prix du liquide » manquant ;
 * - composants par contenance : bouteille, packaging, étiquettes (50 ml) et
 *   livraison du packaging, répartie au prorata de la valeur des bouteilles,
 *   packagings et sacs (2 706,93 € ÷ 7 740 € = 34,974 %). Le sac est optionnel ;
 * - façonnage = conditionnement à l'unité (0,77 / 0,56 / 0,28 €), sans frais
 *   fixes de série (frais de réglage à confirmer), série de 3 000 par format.
 * Résultat : 50 ml 5,52 € (Noyau Blanc) et 5,63 € (Place Vendôme), 10 ml
 * 1,46 / 1,48 €, 2 ml 0,69 €, comme le récapitulatif.
 *
 * Seules les lignes de démonstration intactes (valeurs du jeu de démo au
 * 01/01/2026) sont retirées : une valeur saisie depuis l'écran Coûts de
 * revient n'est jamais touchée. Usage : npx tsx prisma/couts-maya-rdm.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";

const REPERE = "couts.maya.rdm-2026-12";
const D0 = new Date("2026-01-01T00:00:00.000Z");
const M = "maya";

const PRIX_DEMO: Record<string, string> = { "Réveil en Lusitanie": "110.00", "Noyau Blanc": "80.00", Mandoria: "80.00", "Royal Safran": "70.00", Suave: "60.00", "Place Vendôme": "60.00" };
const PRIX_REELS: Record<string, string> = { "Noyau Blanc": "40.50", "Place Vendôme": "42.50" };

const COMPOSANTS_DEMO = [
  { libelle: "Flacon + boîte", contenanceMl: 50, coutUnitHT: "1.0600" },
  { libelle: "Étiquette", contenanceMl: 50, coutUnitHT: "0.5000" },
  { libelle: "Blistage", contenanceMl: 50, coutUnitHT: "1.1800" },
  { libelle: "Sac", contenanceMl: 50, coutUnitHT: "0.8200" },
  { libelle: "Flacon + boîte", contenanceMl: 10, coutUnitHT: "0.8700" },
  { libelle: "Sac", contenanceMl: 10, coutUnitHT: "0.8200" },
];

const COMPOSANTS = [
  { libelle: "Bouteille", contenanceMl: 50, coutUnitHT: "0.6000" },
  { libelle: "Packaging", contenanceMl: 50, coutUnitHT: "1.1300" },
  { libelle: "Étiquette dessous", contenanceMl: 50, coutUnitHT: "0.0100" },
  { libelle: "Étiquette principale", contenanceMl: 50, coutUnitHT: "0.2800" },
  { libelle: "Livraison packaging", contenanceMl: 50, coutUnitHT: "0.6051" },
  { libelle: "Sac (livraison incluse)", contenanceMl: 50, coutUnitHT: "0.3509", optionnel: true },
  { libelle: "Bouteille", contenanceMl: 10, coutUnitHT: "0.2500" },
  { libelle: "Packaging", contenanceMl: 10, coutUnitHT: "0.1000" },
  { libelle: "Livraison packaging", contenanceMl: 10, coutUnitHT: "0.1224" },
  { libelle: "Sac (livraison incluse)", contenanceMl: 10, coutUnitHT: "0.3509", optionnel: true },
  { libelle: "Bouteille", contenanceMl: 2, coutUnitHT: "0.1400" },
  { libelle: "Packaging", contenanceMl: 2, coutUnitHT: "0.1000" },
  { libelle: "Livraison packaging", contenanceMl: 2, coutUnitHT: "0.0839" },
];

const FACONNAGES = [
  { contenanceMl: 50, coutVarUnitHT: "0.7700" },
  { contenanceMl: 10, coutVarUnitHT: "0.5600" },
  { contenanceMl: 2, coutVarUnitHT: "0.2800" },
];

export async function poserCoutsMayaRdm() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  await prisma.$transaction(async (tx) => {
    // Réserve de fabrication.
    await tx.parametreMaya.deleteMany({ where: { activiteId: M, cle: "taux_perte", valeur: "0.111", dateEffet: D0 } });
    if (!(await tx.parametreMaya.findFirst({ where: { activiteId: M, cle: "taux_perte" } }))) {
      await tx.parametreMaya.create({ data: { activiteId: M, cle: "taux_perte", valeur: "0.05", dateEffet: D0 } });
    }

    // Prix du liquide par parfum.
    const refs = await tx.reference.findMany({ where: { activiteId: M }, include: { prixLiquides: true } });
    for (const r of refs) {
      const demo = PRIX_DEMO[r.libelle];
      if (demo) await tx.prixLiquide.deleteMany({ where: { referenceId: r.id, prixLitreHT: demo, dateEffet: D0 } });
      const reel = PRIX_REELS[r.libelle];
      const restants = r.prixLiquides.filter((p) => !(demo && p.prixLitreHT === demo && p.dateEffet.getTime() === D0.getTime()));
      if (reel && restants.length === 0) await tx.prixLiquide.create({ data: { referenceId: r.id, prixLitreHT: reel, dateEffet: D0 } });
    }

    // Composants de conditionnement.
    for (const c of COMPOSANTS_DEMO) await tx.composantMaya.deleteMany({ where: { activiteId: M, ...c, dateEffet: D0 } });
    if ((await tx.composantMaya.count({ where: { activiteId: M } })) === 0) {
      await tx.composantMaya.createMany({ data: COMPOSANTS.map((c) => ({ activiteId: M, optionnel: false, ...c, dateEffet: D0 })) });
    }

    // Façonnage (conditionnement à l'unité).
    await tx.faconnageMaya.deleteMany({ where: { activiteId: M, coutFixeSerie: "420.00", coutVarUnitHT: "0.0000", qteLotRef: 140, dateEffet: D0 } });
    if ((await tx.faconnageMaya.count({ where: { activiteId: M } })) === 0) {
      await tx.faconnageMaya.createMany({ data: FACONNAGES.map((f) => ({ activiteId: M, coutFixeSerie: "0.00", qteLotRef: 3000, ...f, dateEffet: D0 })) });
    }

    await tx.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
  });
  console.log("Coûts de production Maison Maya (RDM Fragrances) posés.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  poserCoutsMayaRdm()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
