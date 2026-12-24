import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { ESPACE_FIDELITE } from "@/lib/fidelite/domaine";

/** Espace « Carte de fidélité » : ouvert avec l'accès à la Parfumerie Mobile. */
export default async function LayoutFidelite({ children }: { children: React.ReactNode }) {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  return children;
}
