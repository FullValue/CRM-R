"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { fixerCoutProduction } from "@/app/actions/catalogue";
import { centsVersSaisie } from "@/lib/argent";
import { Input } from "@/components/ui/input";

/**
 * Coût de production d'un format, saisi sur place : on touche la case, on tape
 * le coût d'un flacon fini, il est enregistré en quittant la case (ou Entrée).
 */
export function CoutProduction({ espace, formatId, libelle, valeurCents }: { espace: string; formatId: string; libelle: string; valeurCents: number | null }) {
  const [saisie, setSaisie] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const actuelle = centsVersSaisie(valeurCents);

  function enregistrer() {
    if (saisie === null) return;
    // Case vidée ou inchangée : on garde le coût actuel.
    if (saisie.trim() === "" || saisie.trim() === actuelle) return setSaisie(null);
    demarrer(async () => {
      const r = await fixerCoutProduction(espace, formatId, saisie);
      if (r.ok) {
        toast.success(`${libelle} · ${r.message}`);
        setSaisie(null);
      } else toast.error(r.message);
    });
  }

  return (
    <span className="flex items-center justify-end gap-1.5">
      <Input
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        placeholder="Ex. 4,50"
        aria-label={`Coût de production de ${libelle}, en euros`}
        disabled={enCours}
        value={saisie ?? actuelle}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setSaisie(e.target.value)}
        onBlur={enregistrer}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setSaisie(null);
        }}
        className="h-11 w-24 text-right tabular-nums"
      />
      <span className="text-sm text-muted-foreground">€</span>
    </span>
  );
}
