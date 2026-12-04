"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { testeurFiniAction } from "@/app/actions/ventes";

/**
 * Sous le testeur choisi pour une décante : le vendeur déclare le testeur fini
 * (vidé par les décantes et les essais des clients) et en met un neuf du même
 * parfum, sans quitter la vente. Un testeur vide propose d'emblée le choix.
 */
export function TesteurFini({ testeurId, libelle, vide, onRemplace }: {
  testeurId: string;
  libelle: string;
  vide: boolean;
  onRemplace: (neufId: string | null) => void;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, demarrer] = useTransition();
  const visible = vide || ouvert;

  const valider = (remettre: boolean) =>
    demarrer(async () => {
      const r = await testeurFiniAction(testeurId, remettre);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      toast.success(r.message ?? "Testeur mis à jour.");
      setOuvert(false);
      onRemplace(r.donnees?.neufId ?? null);
      router.refresh();
    });

  if (!visible)
    return (
      <Button type="button" variant="link" className="h-auto self-start p-0 text-xs text-muted-foreground" onClick={() => setOuvert(true)}>
        Testeur vide ? Le remplacer
      </Button>
    );

  return (
    <div role="group" aria-label={`Testeur ${libelle} fini`} className="space-y-2 rounded-xl bg-[var(--crm-fill)] p-3 text-sm">
      <p>{vide ? <><strong>Ce testeur est vide.</strong> Déclarez-le fini pour continuer.</> : <>Le testeur {libelle} est fini ?</>}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={enCours} onClick={() => valider(true)}>
          <RefreshCwIcon className={enCours ? "animate-spin" : undefined} /> En mettre un neuf
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => valider(false)}>
          Juste le retirer
        </Button>
        {!vide && (
          <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => setOuvert(false)}>
            Annuler
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Le neuf sort du stock du camion s&apos;il y en a à bord, sinon du dépôt.</p>
    </div>
  );
}
