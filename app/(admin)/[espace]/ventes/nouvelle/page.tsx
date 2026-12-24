import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { donneesFormulaireVente } from "@/lib/requetes/pm";
import { carteDepuisLien } from "@/lib/fidelite/cartes";
import { aujourdhui } from "@/lib/dates";
import { ESPACES } from "@/lib/domaine";
import { EntetePage } from "@/components/entete-page";
import { FormulaireVente } from "@/components/vente/formulaire-vente";
import { FormulaireVenteMarque } from "@/components/vente/formulaire-vente-marque";

export const metadata: Metadata = { title: "Nouvelle vente" };

export default async function NouvelleVente({ params, searchParams }: { params: Promise<{ espace: string }>; searchParams: Promise<{ carte?: string }> }) {
  const { espace } = await params;
  const u = await exigerEspaceAdmin(espace);
  if (u.espace !== "pm") {
    const formats = await prisma.format.findMany({
      where: { activiteId: u.espace, etat: "ACTIF", reference: { etat: "ACTIF" } },
      include: { reference: true },
      orderBy: [{ reference: { libelle: "asc" } }, { contenanceMl: "asc" }],
    });
    return (
      <div className="space-y-6">
        <EntetePage titre={`Nouvelle vente ${ESPACES[u.espace].nom}`} description="Vente en boutique, sur un salon, à un revendeur ou par message. Les commandes Shopify payées n'ont pas à être saisies : elles sont importées automatiquement." />
        <FormulaireVenteMarque
          espace={u.espace}
          aujourdhui={aujourdhui()}
          options={formats.map((f) => ({ id: f.id, reference: f.reference.libelle, code: f.reference.code, format: f.libelle, detail: `stock ${f.quantite}`, prixCents: f.prixVenteCents }))}
        />
      </div>
    );
  }
  const [donnees, carte] = await Promise.all([donneesFormulaireVente(), carteDepuisLien((await searchParams).carte)]);
  return (
    <div className="space-y-6">
      <EntetePage titre="Nouvelle vente" description="Saisie par un administrateur habilité : vendeur, canal, prix et prix de touche de commande modifiables. Les ventes WhatsApp conclues hors Shopify s'enregistrent ici." />
      <FormulaireVente donnees={donnees} aujourdhui={aujourdhui()} mode="admin" prixModifiable={u.prixModifiable} lienJournal="/pm/ventes" carteInitiale={carte} />
    </div>
  );
}
