"use client";

import { AlertTriangleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

/**
 * Erreur de rendu d'une page. « Réessayer » relance le rendu côté serveur
 * (retry) : reset() se contentait de réafficher la page sans recharger les
 * données, et l'erreur revenait aussitôt.
 */
export function ErreurPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <AlertTriangleIcon />
        </EmptyMedia>
        <EmptyTitle>Cette page n&apos;a pas pu être chargée</EmptyTitle>
        <EmptyDescription>Les données n&apos;ont pas été modifiées. Réessayez ; si le problème persiste, prévenez l&apos;administrateur.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => retry()}>Réessayer</Button>
      </EmptyContent>
    </Empty>
  );
}
