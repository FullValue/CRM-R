import { describe, expect, it } from "vitest";
import { affecterFifo, coutMoyen, coutsUnitaires } from "../calcul/lots";
import { couvrir } from "../calcul/amortissements";
import { coutDecanteCents, resteDecantableMl, volumeTesteurMl } from "../calcul/decantes";
import { familleOlfactive, notes } from "../calcul/olfactif";

describe("Lots", () => {
  it("répartit les frais du lot au prorata de la valeur des lignes", () => {
    // 10 × 70 € et 5 × 20 € = 800 € ; 80 € de transport → 70 € et 10 €.
    expect(coutsUnitaires([{ quantite: 10, coutAchatCents: 7000 }, { quantite: 5, coutAchatCents: 2000 }], 8000)).toEqual([7700, 2200]);
  });

  it("additionne jus, flaconnage et autres pour une série de production", () => {
    expect(coutsUnitaires([{ quantite: 100, coutJusCents: 610, coutFlaconnageCents: 106, coutAutresCents: 168 }], 42000)).toEqual([1304]);
  });

  it("ajoute les frais annexes de chaque poste, ramenés à l'unité", () => {
    // 100 unités : 30 € de port sur le jus et 12 € sur les flacons → +0,42 €/u.
    expect(coutsUnitaires([{ quantite: 100, coutJusCents: 610, coutFlaconnageCents: 106, coutAutresCents: 168, fraisJusCents: 3000, fraisFlaconnageCents: 1200 }], 0)).toEqual([926]);
    // Achat : 10 × 70 € + 25 € de douane sur la ligne, et 80 € de frais communs (seule ligne).
    expect(coutsUnitaires([{ quantite: 10, coutAchatCents: 7000, fraisAchatCents: 2500 }], 8000)).toEqual([8050]);
  });

  it("puise dans le lot le plus ancien, puis le suivant", () => {
    const r = affecterFifo(
      [
        { ligneLotId: "L1", restant: 2, coutUnitaireCents: 7000 },
        { ligneLotId: "L2", restant: 10, coutUnitaireCents: 7400 },
      ],
      3,
    );
    expect(r).toEqual({ affectations: [{ ligneLotId: "L1", quantite: 2, coutUnitaireCents: 7000 }, { ligneLotId: "L2", quantite: 1, coutUnitaireCents: 7400 }], manque: 0 });
    expect(coutMoyen(r.affectations, r.manque, null)).toBe(7133);
  });

  it("couvre la part hors lot au prix de touche, ou laisse le coût inconnu", () => {
    const r = affecterFifo([{ ligneLotId: "L1", restant: 1, coutUnitaireCents: 7000 }], 2);
    expect(r.manque).toBe(1);
    expect(coutMoyen(r.affectations, r.manque, 6000)).toBe(6500);
    expect(coutMoyen(r.affectations, r.manque, null)).toBeNull();
  });
});

describe("Couverture par la marge", () => {
  it("rembourse le testeur de la référence avant les amortissements", () => {
    const r = couvrir(
      [
        { date: "2026-11-02", referenceId: "R1", margeCents: 5000 },
        { date: "2026-11-03", referenceId: "R2", margeCents: 3000 },
      ],
      [{ id: "T1", referenceId: "R1", date: "2026-11-01", coutCents: 7000 }],
      [{ id: "A1", date: "2026-10-01", montantCents: 480000 }],
    );
    expect(r.testeurs.get("T1")).toMatchObject({ couvertCents: 5000, amortiLe: null });
    // La vente de R2 ne rembourse pas le testeur de R1.
    expect(r.amortissements.get("A1")!.couvertCents).toBe(3000);
  });

  it("une décante rembourse d'abord le testeur prélevé, même s'il n'est pas le plus ancien", () => {
    const r = couvrir(
      [{ date: "2026-12-03", referenceId: "R1", margeCents: 1500, testeurId: "T2" }],
      [
        { id: "T1", referenceId: "R1", date: "2026-11-01", coutCents: 7000 },
        { id: "T2", referenceId: "R1", date: "2026-11-20", coutCents: 1000 },
      ],
      [],
    );
    expect(r.testeurs.get("T2")).toMatchObject({ couvertCents: 1000, amortiLe: "2026-12-03" });
    // Le surplus suit la règle habituelle : testeurs de la référence, puis amortissements.
    expect(r.testeurs.get("T1")!.couvertCents).toBe(500);
  });

  it("classe un amortissement couvert avec sa date et déverse le surplus", () => {
    const r = couvrir(
      [
        { date: "2026-11-02", referenceId: "R1", margeCents: 6000 },
        { date: "2026-11-05", referenceId: "R1", margeCents: 6000 },
      ],
      [],
      [
        { id: "A1", date: "2026-10-01", montantCents: 10000 },
        { id: "A2", date: "2026-11-04", montantCents: 50000 },
      ],
    );
    expect(r.amortissements.get("A1")).toMatchObject({ couvertCents: 10000, taux: 1, amortiLe: "2026-11-05" });
    expect(r.amortissements.get("A2")!.couvertCents).toBe(2000);
    expect(r.margeLibreCents).toBe(0);
  });

  it("ignore les marges inconnues ou négatives et les éléments pas encore commencés", () => {
    const r = couvrir(
      [
        { date: "2026-11-01", referenceId: "R1", margeCents: null },
        { date: "2026-11-01", referenceId: "R1", margeCents: -500 },
        { date: "2026-11-01", referenceId: "R1", margeCents: 1000 },
      ],
      [{ id: "T1", referenceId: "R1", date: "2026-11-10", coutCents: 5000 }],
      [{ id: "A1", date: "2026-12-01", montantCents: 5000 }],
    );
    expect(r.testeurs.get("T1")!.couvertCents).toBe(0);
    expect(r.amortissements.get("A1")!.couvertCents).toBe(0);
    expect(r.margeLibreCents).toBe(1000);
    expect(r.margeIgnoreeLignes).toBe(1);
  });
});


describe("Pyramide olfactive", () => {
  it("découpe les notes sans doublon ni vide", () => {
    expect(notes(" Rose de Damas, Oud ,, rose de damas ; Ambre")).toEqual(["Rose de Damas", "Oud", "Ambre"]);
    expect(notes(null)).toEqual([]);
  });

  it("donne la famille dominante, le fond pesant un peu plus", () => {
    expect(familleOlfactive({ tete: "Poivre rose, Romarin, Pomme", coeur: "Rose de Damas, Rose bulgare", fond: "Ambre, Ciste, Patchouli, Oud" })).toBe("Oriental");
    expect(familleOlfactive({ tete: "Citron, Clémentine, Bergamote d'Italie, Menthe", coeur: "Rhubarbe, Fleur d'oranger", fond: "Bois ambrés, Encens, Vétiver de Haïti" })).toBe("Hespéridé");
    expect(familleOlfactive({ tete: "Bergamote", coeur: "Rose", fond: "Santal, Cèdre, Vétiver" })).toBe("Boisé");
    expect(familleOlfactive({ tete: "Bergamote, Citron, Mandarine" })).toBe("Hespéridé");
    expect(familleOlfactive({})).toBeNull();
  });
});

describe("Décantes : volume et coût du testeur", () => {
  it("volume du testeur : contenance, sinon lue dans le libellé", () => {
    expect(volumeTesteurMl({ contenanceMl: 100, libelle: "Flacon" })).toBe(100);
    expect(volumeTesteurMl({ contenanceMl: null, libelle: "Testeur 75 ml" })).toBe(75);
    expect(volumeTesteurMl({ contenanceMl: null, libelle: "Coffret" })).toBeNull();
  });
  it("coût d'une décante : part du testeur au prorata des ml", () => {
    expect(coutDecanteCents(7500, 10, 100)).toBe(750);
    expect(coutDecanteCents(7500, 2, 30)).toBe(500);
    expect(coutDecanteCents(7500, 10, null)).toBeNull();
  });
  it("reste décantable jamais négatif", () => {
    expect(resteDecantableMl(100, 30)).toBe(70);
    expect(resteDecantableMl(100, 120)).toBe(0);
    expect(resteDecantableMl(null, 30)).toBeNull();
  });
});
