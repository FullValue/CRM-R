import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

/** Page introuvable à l'intérieur du CRM : le menu reste affiché. */
export default function Introuvable() {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyTitle>Page introuvable</EmptyTitle>
        <EmptyDescription>Le lien est incorrect, l&apos;élément n&apos;existe plus ou cette page n&apos;existe pas dans cet espace.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link href="/tableau-de-bord">Revenir à la vue d&apos;ensemble</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
