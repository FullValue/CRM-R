"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { fixerStock } from "@/app/actions/catalogue";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Case de stock modifiable sur place : on touche le chiffre, on tape la
 * quantité réelle, l'écart est enregistré en quittant la case (ou Entrée).
 */
export function StockEditable({ espace, formatId, valeur, libelle, emplacement = "DEPOT", alerte }: {
  espace: string;
  formatId: string;
  valeur: number;
  libelle: string;
  emplacement?: "CAMION" | "DEPOT";
  alerte?: "rupture" | "faible";
}) {
  const [saisie, setSaisie] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function enregistrer() {
    if (saisie === null) return;
    // Case vidée ou inchangée : on garde le stock actuel.
    if (saisie === "" || Number(saisie) === valeur) return setSaisie(null);
    demarrer(async () => {
      const r = await fixerStock(espace, formatId, emplacement, Number(saisie));
      if (r.ok) toast.success(`${libelle} · ${r.message}`);
      else toast.error(r.message);
      setSaisie(null);
    });
  }

  return (
    <Input
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={`Stock de ${libelle}${espace === "pm" ? (emplacement === "CAMION" ? " dans le camion" : " au dépôt") : ""}`}
      title="Tapez la quantité réelle"
      disabled={enCours}
      value={saisie ?? String(valeur)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setSaisie(e.target.value.replace(/\D/g, "").slice(0, 6))}
      onBlur={enregistrer}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setSaisie(null);
      }}
      className={cn("ml-auto h-9 w-18 text-right tabular-nums", alerte === "rupture" && "border-destructive text-destructive", alerte === "faible" && "border-amber-400 text-amber-700")}
    />
  );
}
