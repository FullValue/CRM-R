import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { EntetePage } from "@/components/entete-page";
import { PosteScan } from "@/components/fidelite/poste-scan";

export const metadata: Metadata = { title: "Carte de fidélité" };

/** Scan depuis la Parfumerie Mobile, y compris en mode livraison. */
export default async function PageCarte({ params }: { params: Promise<{ espace: string }> }) {
  const u = await exigerEspaceAdmin((await params).espace);
  if (u.espace !== "pm") notFound();
  return (
    <div className="space-y-6">
      <EntetePage titre="Carte de fidélité" description="Scanne la carte du client pour ajouter les points de son achat ou lui remettre un cadeau." />
      <PosteScan lienVente="/pm/ventes/nouvelle" manuel />
    </div>
  );
}
