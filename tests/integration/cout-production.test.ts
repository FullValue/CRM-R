/** Coût de production saisi directement par format (Sans marque), et son usage dans la marge des ventes. */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { coutsFormatsMaya } from "@/lib/requetes/maya";
import { coutsTesteurs } from "@/lib/requetes/couts-testeurs";
import { enregistrerVente, type SaisieVente } from "@/lib/services/ventes";
import { aujourdhui } from "@/lib/dates";
import type { UtilisateurCourant } from "@/lib/auth/acces";

const E = "sansmarque";
const auj = aujourdhui();
const hier = new Date(Date.now() - 86_400_000);
let admin: UtilisateurCourant;
let referenceId: string;
let f50: string;
let f10: string;
const vente = (formatId: string): SaisieVente => ({ cleIdempotence: `cp-${Math.random().toString(36).slice(2)}-${Date.now()}`, client: "Client coût", dateVente: auj, canal: "TERRAIN", zoneId: null, zoneProvenance: "NON_RENSEIGNEE", regleeLe: auj, lignes: [{ formatId, quantite: 2, prixUnitaireCents: null }] });
const ligneCout = async (id: string) => (await coutsFormatsMaya(E, [referenceId])).find((c) => c.formatId === id)!;

beforeAll(async () => {
  for (const id of ["pm", E]) await prisma.activite.upsert({ where: { id }, create: { id, nom: id }, update: {} });
  const a = await prisma.utilisateur.create({ data: { email: "cout-production@test", nom: "Admin CP", role: "ADMIN", motDePasseHash: "x", habilitations: { create: [{ activiteId: "pm" }, { activiteId: E }] } } });
  admin = { id: a.id, nom: a.nom, email: a.email, role: "ADMIN", gestionnaire: true, prixModifiable: true, espaces: ["pm", E] };
  const r = await prisma.reference.create({ data: { activiteId: E, code: "CP-1", libelle: "Almeria" } });
  referenceId = r.id;
  f50 = (await prisma.format.create({ data: { activiteId: E, referenceId, sku: "CP-50", libelle: "50 ml", contenanceMl: 50, prixVenteCents: 6000, quantite: 50 } })).id;
  f10 = (await prisma.format.create({ data: { activiteId: E, referenceId, sku: "CP-10", libelle: "10 ml", contenanceMl: 10, prixVenteCents: 1200, quantite: 50 } })).id;
});

describe("coût de production saisi", () => {
  it("sans saisie, le coût reste à compléter", async () => {
    expect(await ligneCout(f50)).toMatchObject({ saisi: false, coutSaisiCents: null, manquants: ["prix du liquide", "composants", "façonnage"] });
    const v = await enregistrerVente(vente(f50), admin, { espace: E });
    expect((await prisma.vente.findUniqueOrThrow({ where: { id: v.venteId } })).coutSource).toBe("A_COMPLETER");
  });

  it("une fois saisi, il donne la marge dans l'espace et dans la Parfumerie Mobile", async () => {
    await prisma.prixTouche.create({ data: { referenceId, formatId: f50, coutCents: 450, dateEffet: hier } });
    // 60 € TTC = 50 € HT, moins 4,50 €.
    expect(await ligneCout(f50)).toMatchObject({ saisi: true, completCents: 450, margeCents: 4550, manquants: [] });
    expect((await ligneCout(f10)).saisi).toBe(false);
    expect((await coutsTesteurs(E, [f50])).get(f50)).toEqual({ cents: 450, source: "coût de production saisi" });
    for (const espace of [E, "pm"] as const) {
      const v = await enregistrerVente(vente(f50), admin, { espace });
      expect(await prisma.vente.findUniqueOrThrow({ where: { id: v.venteId } })).toMatchObject({ activiteId: E, montantCents: 12000, coutCents: 900, coutSource: "LIGNES" });
    }
  });

  it("le détail complet (liquide, composants, façonnage) passe avant la saisie directe", async () => {
    const commun = { activiteId: E, contenanceMl: 50, dateEffet: hier };
    await prisma.prixLiquide.create({ data: { referenceId, prixLitreHT: "40", dateEffet: hier } });
    await prisma.composantMaya.create({ data: { ...commun, libelle: "Flacon", coutUnitHT: "1", optionnel: false } });
    expect(await ligneCout(f50)).toMatchObject({ saisi: true, completCents: 450 });
    await prisma.faconnageMaya.create({ data: { ...commun, coutFixeSerie: "100", coutVarUnitHT: "0", qteLotRef: 100 } });
    // 2 € de liquide + 1 € de flacon + 1 € de façonnage.
    expect(await ligneCout(f50)).toMatchObject({ saisi: false, completCents: 400 });
  });
});
