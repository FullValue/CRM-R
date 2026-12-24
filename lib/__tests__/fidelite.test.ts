import { describe, expect, it } from "vitest";
import { bandePng, bandeRoute } from "@/lib/fidelite/bande";
import { avancer, composer, heureConvenable, lireNumero, normaliserTelephone, numeroDepuisOctets, pointsEnCours, pointsPourMontant, prochainPalier, type Palier } from "@/lib/fidelite/parcours";

const P: Palier[] = [
  { id: "h", points: 100, libelle: "Huile", icone: "HUILE" },
  { id: "c", points: 250, libelle: "Cire", icone: "CIRE" },
  { id: "m", points: 500, libelle: "10 ml", icone: "FLACON" },
  { id: "x", points: 1000, libelle: "Mystère", icone: "MYSTERE" },
];
const depart = { total: 0, base: 0, tour: 1 };

describe("points", () => {
  it("1 € = 1 point, centimes non comptés", () => {
    expect(pointsPourMontant(15990, 1)).toBe(159);
    expect(pointsPourMontant(99, 1)).toBe(0);
    expect(pointsPourMontant(-500, 1)).toBe(0);
    expect(pointsPourMontant(1050, 2)).toBe(21);
  });
});

describe("parcours", () => {
  it("débloque chaque palier franchi, seuil compris", () => {
    expect(avancer(depart, 99, P).acquis).toHaveLength(0);
    expect(avancer(depart, 100, P).acquis.map((a) => a.palier.id)).toEqual(["h"]);
    expect(avancer(depart, 260, P).acquis.map((a) => a.palier.id)).toEqual(["h", "c"]);
  });
  it("au dernier palier, un nouveau tour repart avec le surplus", () => {
    const r = avancer({ total: 900, base: 0, tour: 1 }, 230, P);
    expect(r).toMatchObject({ total: 1130, base: 1000, tour: 2 });
    expect(pointsEnCours(r)).toBe(130);
    expect(r.acquis.map((a) => `${a.palier.id}${a.tour}`)).toEqual(["h1", "c1", "m1", "x1", "h2"]);
  });
  it("une vente annulée ramène au tour précédent", () => {
    const r = avancer({ total: 1130, base: 1000, tour: 2 }, -230, P);
    expect(r).toMatchObject({ total: 900, base: 0, tour: 1 });
  });
  it("jamais sous zéro, et sans palier configuré les points s'additionnent", () => {
    expect(avancer({ total: 20, base: 0, tour: 1 }, -50, P).total).toBe(0);
    expect(avancer(depart, 5000, [])).toMatchObject({ total: 5000, base: 0, tour: 1, acquis: [] });
  });
  it("prochain cadeau", () => {
    expect(prochainPalier(100, P)).toMatchObject({ palier: { id: "c" }, manquants: 150 });
    expect(prochainPalier(1000, P)).toBeNull();
  });
});

describe("saisies", () => {
  it("téléphones français et étrangers", () => {
    for (const t of ["06 12 34 56 78", "+33 (0)6 12 34 56 78", "0033612345678", "33612345678"]) expect(normaliserTelephone(t)).toBe("+33612345678");
    expect(normaliserTelephone("+32 470 12 34 56")).toBe("+32470123456");
    for (const t of ["", "12", "06 12 34", "+3361234", "abc"]) expect(normaliserTelephone(t)).toBeNull();
  });
  it("numéro de carte relu quelle que soit la saisie", () => {
    const n = numeroDepuisOctets(new Uint8Array([1, 200, 33, 74, 95, 16, 7, 255]));
    expect(n).toMatch(/^RDM-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(lireNumero(n)).toBe(n);
    expect(lireNumero(n.toLowerCase().replaceAll("-", " "))).toBe(n);
    expect(lireNumero("https://exemple.fr")).toBeNull();
  });
});

describe("messages", () => {
  it("remplace les variables et retire la phrase sans valeur", () => {
    const m = "Merci {prenom} ! Tu as {points} points. Plus que {manquants} avant : {prochain}.";
    expect(composer(m, { prenom: "Lina", points: 80, manquants: 20, prochain: "Huile" })).toBe("Merci Lina ! Tu as 80 points. Plus que 20 avant : Huile.");
    expect(composer(m, { prenom: "Lina", points: 80 })).toBe("Merci Lina ! Tu as 80 points.");
  });
  it("pas de relance la nuit", () => {
    expect(heureConvenable(new Date("2026-12-24T09:00:00Z"))).toBe(true);
    expect(heureConvenable(new Date("2026-12-24T21:00:00Z"))).toBe(false);
    expect(heureConvenable(new Date("2026-07-01T06:30:00Z"))).toBe(false);
  });
});

describe("route de la carte Wallet", () => {
  const paliers = (n: number) => Array.from({ length: n }, (_, i) => ({ points: (i + 1) * 100 }));
  const compter = (svg: string, motif: string) => svg.split(motif).length - 1;
  const [OUVERT, HALO] = ["m37 69 8 8 15-16", "rt-halo"];
  it("ouvre les cadeaux atteints et éclaire le prochain", () => {
    const svg = bandeRoute(paliers(4), 250);
    expect([compter(svg, OUVERT), compter(svg, HALO)]).toEqual([2, 1]);
    expect(compter(bandeRoute(paliers(4), 400), OUVERT)).toBe(4);
  });
  it("tient de 1 à 30 cadeaux, à zéro point comme à la fin", async () => {
    for (const n of [0, 1, 4, 5, 30]) for (const p of [0, 150, n * 100]) expect(bandeRoute(paliers(n), p)).not.toMatch(/NaN|Infinity|undefined/);
    expect(compter(bandeRoute(paliers(30), 1550), OUVERT)).toBe(1);
    const png = await bandePng(paliers(4), 250, 1125);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1125, 432]);
  });
});
