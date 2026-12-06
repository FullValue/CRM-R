/**
 * Zone de chalandise : Île-de-France et Oise. Appliqué UNE fois (repère
 * « zones.idf-oise ») :
 * - crée la zone « Oise » (centrée sur Creil, 45 km : Beauvais, Compiègne,
 *   Senlis, Chantilly) à côté de l'Île-de-France, avec les mêmes créneaux ;
 * - déplace les ventes de DÉMONSTRATION encore rattachées aux anciennes zones
 *   lyonnaises (désactivées) et remplace leurs adresses, points de départ et
 *   villes de livraison lyonnais par des lieux d'Île-de-France ou de l'Oise.
 * Seules les valeurs du jeu de démonstration sont touchées : une vente saisie
 * avec une autre adresse ou une autre zone reste telle quelle. Le journal
 * d'audit n'est pas réécrit. Usage : npx tsx prisma/zones-idf-oise.ts
 */
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/db";

const REPERE = "zones.idf-oise";
const IDF = "Île-de-France";
const OISE = "Oise";

/** Ancienne zone lyonnaise → nouvelle zone. */
const ZONES: Record<string, string> = {
  "Lyon Presqu'île": IDF,
  "Lyon Part-Dieu": IDF,
  "Villeurbanne Gratte-Ciel": IDF,
  "Caluire-et-Cuire": IDF,
  "Vénissieux Centre": OISE,
  Bron: OISE,
  Oullins: OISE,
};

/** Adresse de démonstration lyonnaise → adresse, ville et zone. */
const ADRESSES: Record<string, [string, string, string]> = {
  "12 rue de la République, Lyon 2e": ["12 rue de Rivoli, Paris 4e", "Paris", IDF],
  "48 cours Vitton, Lyon 6e": ["48 avenue Victor Hugo, Paris 16e", "Paris", IDF],
  "5 place Sathonay, Lyon 1er": ["5 rue des Abbesses, Paris 18e", "Paris", IDF],
  "103 avenue Félix Faure, Lyon 3e": ["103 avenue de Saint-Ouen, Paris 17e", "Paris", IDF],
  "27 rue Paul Bert, Lyon 3e": ["27 rue de Paris, Montreuil", "Montreuil", IDF],
  "9 avenue Henri Barbusse, Villeurbanne": ["9 rue Carnot, Beauvais", "Beauvais", OISE],
  "61 grande rue de la Croix-Rousse, Lyon 4e": ["61 rue Solférino, Compiègne", "Compiègne", OISE],
  "14 rue Victor Hugo, Oullins": ["14 rue de la République, Creil", "Creil", OISE],
  "2 place Jules Ferry, Lyon 6e": ["2 avenue Charles de Gaulle, Neuilly-sur-Seine", "Neuilly-sur-Seine", IDF],
  "33 rue Marietton, Lyon 9e": ["33 rue Jean Jaurès, Saint-Denis", "Saint-Denis", IDF],
  "18 avenue de Saxe, Lyon 6e": ["18 rue Gambetta, Senlis", "Senlis", OISE],
  "7 rue des Charmettes, Villeurbanne": ["7 rue de la Gare, Chantilly", "Chantilly", OISE],
};

const DEPARTS: Record<string, string> = {
  "Dépôt Lyon 7e": "Dépôt Saint-Denis",
  "Marché de la Croix-Rousse": "Marché d'Aligre",
  "Camion · Place Bellecour": "Camion · Place de la République",
  "Marché Saint-Antoine": "Marché de Beauvais",
};

const VILLES_LIVRAISON: Record<string, string> = { Lyon: "Paris", Villeurbanne: "Montreuil", "Caluire-et-Cuire": "Saint-Denis", Oullins: "Creil" };

export async function passerEnIdfOise() {
  if (await prisma.reglage.findUnique({ where: { cle: REPERE } })) return;
  const idf = await prisma.zone.findFirst({ where: { activiteId: "pm", libelle: IDF }, include: { creneaux: true } });
  if (!idf) {
    console.log("Zone Île-de-France absente : passage IDF / Oise reporté.");
    return;
  }
  await prisma.$transaction(async (tx) => {
    let oise = await tx.zone.findFirst({ where: { activiteId: "pm", libelle: OISE } });
    if (!oise) {
      oise = await tx.zone.create({ data: { activiteId: "pm", libelle: OISE, ville: "Creil", lat: 49.2597, lng: 2.4747, rayonKm: 45, livraison: true, active: true } });
      if (idf.creneaux.length) {
        await tx.creneau.createMany({ data: idf.creneaux.map((c) => ({ zoneId: oise!.id, jour: c.jour, heureDebut: c.heureDebut, heureFin: c.heureFin, actif: c.actif })) });
      }
    }
    const cible: Record<string, { id: string }> = { [IDF]: idf, [OISE]: oise };

    const anciennes = await tx.zone.findMany({ where: { activiteId: "pm", active: false, libelle: { in: Object.keys(ZONES) } }, select: { id: true } });
    const idsAnciennes = new Set(anciennes.map((z) => z.id));
    const ventes = await tx.vente.findMany({
      where: { activiteId: "pm", OR: [{ zoneId: { in: [...idsAnciennes] } }, { lieuArrivee: { in: Object.keys(ADRESSES) } }, { lieuDepart: { in: Object.keys(DEPARTS) } }, { livraisonVille: { in: Object.keys(VILLES_LIVRAISON) } }, { lieuArrivee: { in: Object.keys(ZONES) } }] },
      select: { id: true, zoneId: true, zoneLibelle: true, lieuArrivee: true, lieuDepart: true, livraisonVille: true },
    });
    let n = 0;
    for (const v of ventes) {
      const data: { zoneId?: string; zoneLibelle?: string; lieuArrivee?: string; lieuDepart?: string; livraisonVille?: string } = {};
      const adresse = v.lieuArrivee ? ADRESSES[v.lieuArrivee] : undefined;
      // La zone suit l'adresse de remise quand elle est connue, sinon l'ancienne zone.
      const nouvelleZone = adresse?.[2] ?? (v.zoneLibelle ? ZONES[v.zoneLibelle] : undefined);
      if (v.zoneId && idsAnciennes.has(v.zoneId) && nouvelleZone) {
        data.zoneId = cible[nouvelleZone].id;
        data.zoneLibelle = nouvelleZone;
      }
      if (adresse) data.lieuArrivee = adresse[0];
      else if (v.lieuArrivee && ZONES[v.lieuArrivee]) data.lieuArrivee = data.zoneLibelle ?? ZONES[v.lieuArrivee];
      if (v.lieuDepart && DEPARTS[v.lieuDepart]) data.lieuDepart = DEPARTS[v.lieuDepart];
      if (v.livraisonVille && VILLES_LIVRAISON[v.livraisonVille]) data.livraisonVille = adresse?.[1] ?? VILLES_LIVRAISON[v.livraisonVille];
      if (Object.keys(data).length) {
        await tx.vente.update({ where: { id: v.id }, data });
        n++;
      }
    }
    await tx.reglage.create({ data: { cle: REPERE, valeur: new Date().toISOString() } });
    console.log(`Zone de chalandise Île-de-France et Oise : ${n} vente(s) de démonstration déplacée(s).`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  passerEnIdfOise()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
