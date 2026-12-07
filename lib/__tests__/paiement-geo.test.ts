import { describe, expect, it } from "vitest";
import { erreurReglements, libellePaiement, lireReglements } from "@/lib/paiement";
import { zoneDuCodePostal } from "@/lib/geo-adresse";

describe("paiement en plusieurs moyens", () => {
  it("accepte des parts qui font le total", () => {
    expect(erreurReglements([{ moyen: "CARTE", montantCents: 2000 }, { moyen: "ESPECES", montantCents: 1200 }], 3200)).toBeNull();
  });
  it("refuse une somme différente du total", () => {
    expect(erreurReglements([{ moyen: "CARTE", montantCents: 2000 }, { moyen: "ESPECES", montantCents: 1000 }], 3200)).toMatch(/au lieu de/);
  });
  it("refuse un seul moyen, un doublon, un montant nul ou un moyen non accepté", () => {
    expect(erreurReglements([{ moyen: "CARTE", montantCents: 3200 }], 3200)).not.toBeNull();
    expect(erreurReglements([{ moyen: "CARTE", montantCents: 1600 }, { moyen: "CARTE", montantCents: 1600 }], 3200)).not.toBeNull();
    expect(erreurReglements([{ moyen: "CARTE", montantCents: 3200 }, { moyen: "ESPECES", montantCents: 0 }], 3200)).not.toBeNull();
    expect(erreurReglements([{ moyen: "CHEQUE", montantCents: 1600 }, { moyen: "ESPECES", montantCents: 1600 }], 3200)).not.toBeNull();
  });
  it("affiche le détail, ou le moyen seul", () => {
    const json = JSON.stringify([{ moyen: "ESPECES", montantCents: 1200 }, { moyen: "CARTE", montantCents: 2000 }]);
    expect(libellePaiement("MIXTE", json)).toMatch(/^Espèces 12,00\s€ \+ Carte bancaire 20,00\s€$/);
    expect(libellePaiement("CARTE", null)).toBe("Carte bancaire");
    expect(libellePaiement(null, null)).toBeNull();
    expect(lireReglements("pas du json")).toEqual([]);
  });
});

describe("zone d'après le code postal", () => {
  const zones = [{ id: "idf", libelle: "Île-de-France" }, { id: "oise", libelle: "Oise" }];
  it("range l'Île-de-France et l'Oise", () => {
    expect(zoneDuCodePostal("75011", zones)?.id).toBe("idf");
    expect(zoneDuCodePostal("93200", zones)?.id).toBe("idf");
    expect(zoneDuCodePostal("60100", zones)?.id).toBe("oise");
    expect(zoneDuCodePostal("69001", zones)).toBeNull();
  });
});
