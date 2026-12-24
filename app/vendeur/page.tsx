import type { Metadata } from "next";
import { exigerUtilisateur } from "@/lib/auth/acces";
import { donneesFormulaireVente } from "@/lib/requetes/pm";
import { carteDepuisLien } from "@/lib/fidelite/cartes";
import { aujourdhui } from "@/lib/dates";
import { EntetePage } from "@/components/entete-page";
import { FormulaireVente } from "@/components/vente/formulaire-vente";

export const metadata: Metadata = { title: "Nouvelle vente" };

export default async function DeclarerVente({ searchParams }: { searchParams: Promise<{ carte?: string }> }) {
  const u = await exigerUtilisateur();
  const [donnees, carte] = await Promise.all([donneesFormulaireVente(), carteDepuisLien((await searchParams).carte)]);
  return (
    <div className="space-y-4">
      <div className="crm-hero-app" data-titre-court="Nouvelle vente">
        <p>Bonjour {u.nom.split(" ")[0]}</p>
        <h1>Nouvelle vente</h1>
        <span className="crm-hero-sous">Choisissez les articles, le paiement et le trajet, puis vérifiez le total avant de confirmer.</span>
      </div>
      <EntetePage className="crm-entete-bureau" titre="Déclarer une vente" description="Ajoutez les articles et les coordonnées du client, puis vérifiez le total avant de confirmer." />
      <FormulaireVente donnees={donnees} aujourdhui={aujourdhui()} mode="vendeur" prixModifiable={u.prixModifiable} lienJournal="/vendeur/ventes" carteInitiale={carte} />
    </div>
  );
}
