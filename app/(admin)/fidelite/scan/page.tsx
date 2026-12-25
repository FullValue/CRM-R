import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { ESPACE_FIDELITE } from "@/lib/fidelite/domaine";
import { EntetePage } from "@/components/entete-page";
import { PosteScan } from "@/components/fidelite/poste-scan";

export const metadata: Metadata = { title: "Scanner une carte" };

export default async function PageScan() {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  return (
    <div className="space-y-6">
      <EntetePage titre="Scanner une carte" description="Place le QR code du client dans le cadre, choisis son achat, valide." />
      <PosteScan lienVente="/pm/ventes/nouvelle" manuel />
    </div>
  );
}
