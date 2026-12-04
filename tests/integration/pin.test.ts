/** Codes PIN par partie : définition hachée, vérification, blocage après 5 erreurs. */
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { definirPin, estDeverrouille, pinInvalide, verifierPin } from "@/lib/auth/pin";

describe("Codes PIN", () => {
  it("stocke une empreinte, accepte le bon code et bloque après 5 erreurs", async () => {
    expect(pinInvalide("12a4")).toBeTruthy();
    expect(pinInvalide("123")).toBeTruthy();
    expect(pinInvalide("2468")).toBeNull();

    await definirPin("maya", "2468");
    const r = await prisma.reglage.findUniqueOrThrow({ where: { cle: "pin.maya" } });
    expect(r.valeur).not.toContain("2468");

    expect(await verifierPin("maya", "2468", "u-pin")).toEqual({ ok: true });
    for (let i = 0; i < 5; i++) expect((await verifierPin("maya", "0000", "u-pin")).ok).toBe(false);
    // Bloqué, même avec le bon code ; un autre utilisateur ne l'est pas.
    expect(await verifierPin("maya", "2468", "u-pin")).toMatchObject({ ok: false, message: expect.stringMatching(/15 minutes/) });
    expect(await verifierPin("maya", "2468", "u-autre")).toEqual({ ok: true });

    // Le compte de direction passe sans code (l'employé, lui, est vérifié par cookie, hors test).
    expect(await estDeverrouille("maya", { id: "u-pin", gestionnaire: true })).toBe(true);

    // Sans code défini, la partie est ouverte.
    await definirPin("maya", null);
    expect(await verifierPin("maya", "", "u-pin")).toEqual({ ok: true });
  });
});
