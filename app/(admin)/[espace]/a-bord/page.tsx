import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { StockABord, type ProduitABord } from "@/components/camion/stock-a-bord";

export const metadata: Metadata = { title: "Stock du camion" };

/**
 * Écran d'accueil du mode livraison : ce qu'il y a dans le camion, à consulter
 * d'une main. Toucher un parfum ouvre sa fiche complète (notes, description,
 * prix, quantités à bord et au dépôt). Le chargement du camion, lui, se fait
 * dans « Camion et dépôt », hors mode livraison.
 */
export default async function PageABord({ params }: { params: Promise<{ espace: string }> }) {
  const { espace } = await params;
  if (espace !== "pm") notFound();
  const [, references] = await Promise.all([
    exigerEspaceAdmin(espace),
    prisma.reference.findMany({
      where: { activiteId: "pm", etat: "ACTIF", formats: { some: { etat: "ACTIF", quantite: { gt: 0 } } } },
      select: {
        id: true, code: true, libelle: true, marque: true, famille: true,
        notesTete: true, notesCoeur: true, notesFond: true, accords: true, description: true,
        formats: {
          where: { etat: "ACTIF" },
          orderBy: [{ contenanceMl: "desc" }, { libelle: "asc" }],
          select: { id: true, libelle: true, prixVenteCents: true, quantite: true, quantiteCamion: true },
        },
      },
      orderBy: { libelle: "asc" },
    }),
  ]);
  const produits: ProduitABord[] = references.map((r) => ({
    id: r.id,
    code: r.code,
    libelle: r.libelle,
    marque: r.marque,
    famille: r.famille,
    tete: r.notesTete,
    coeur: r.notesCoeur,
    fond: r.notesFond,
    accords: r.accords,
    description: r.description,
    formats: r.formats.map((f) => ({
      id: f.id,
      libelle: f.libelle,
      prixCents: f.prixVenteCents,
      camion: Math.max(f.quantiteCamion, 0),
      depot: Math.max(f.quantite - f.quantiteCamion, 0),
    })),
  }));

  return (
    <div className="space-y-4">
      <div className="crm-hero-app" data-titre-court="Stock du camion">
        <p>Mode livraison</p>
        <h1>Stock du camion</h1>
        <span className="crm-hero-sous">Touchez un parfum pour voir sa fiche : notes, prix et quantités à bord.</span>
      </div>
      <StockABord produits={produits} />
    </div>
  );
}
