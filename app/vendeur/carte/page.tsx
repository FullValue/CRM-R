import type { Metadata } from "next";
import { exigerUtilisateur } from "@/lib/auth/acces";
import { EntetePage } from "@/components/entete-page";
import { PosteScan } from "@/components/fidelite/poste-scan";

export const metadata: Metadata = { title: "Carte de fidélité" };

export default async function CarteVendeur() {
  await exigerUtilisateur();
  return (
    <div className="space-y-6">
      <EntetePage titre="Carte de fidélité" description="Scanne la carte du client pour ajouter les points de son achat ou lui remettre un cadeau." />
      <PosteScan lienVente="/vendeur" />
    </div>
  );
}
