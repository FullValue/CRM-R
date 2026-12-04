"use client";

import { useState } from "react";
import { ChevronsUpDownIcon, SearchIcon } from "lucide-react";
import { Command as CommandPrimitive } from "cmdk";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { euros } from "@/lib/argent";
import { dateCourte } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { DonneesFormulaireVente } from "@/lib/requetes/pm";

type Testeur = DonneesFormulaireVente["testeurs"][number];

/**
 * Choix du testeur sur lequel la décante est prélevée : feuille plein écran
 * avec recherche (nom, code ou marque), comme le choix du parfum.
 */
export function SelecteurTesteur({ id, testeurs, valeur, onChoisir, invalide }: {
  id: string;
  testeurs: Testeur[];
  valeur: string;
  onChoisir: (id: string) => void;
  invalide?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const choisi = testeurs.find((t) => t.id === valeur);

  return (
    <Sheet open={ouvert} onOpenChange={setOuvert}>
      <SheetTrigger asChild>
        <button
          id={id}
          type="button"
          data-invalide={invalide || undefined}
          className={cn(
            "crm-choix flex min-h-12 w-full items-center gap-3 rounded-xl bg-[var(--crm-fill)] px-3 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/40 data-[invalide=true]:shadow-[0_0_0_1px_var(--destructive)]",
            choisi && "bg-white shadow-[0_0_0_1px_var(--crm-accent)]",
          )}
        >
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {choisi ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{choisi.libelle}</span>
              <span className="block truncate text-xs text-muted-foreground">
                Testeur {choisi.format}
                {choisi.resteMl !== null ? ` · reste ${choisi.resteMl} ml` : ""}
                {choisi.emplacement ? ` · ${choisi.emplacement}` : ""}
              </span>
            </span>
          ) : (
            <span className="flex-1 text-muted-foreground">{testeurs.length ? "Rechercher un testeur…" : "Aucun testeur en place"}</span>
          )}
          <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </SheetTrigger>
      <SheetContent side="bottom" className="mx-auto flex max-h-[88svh] w-full max-w-xl flex-col gap-0 rounded-t-3xl p-0 sm:bottom-6 sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <SheetHeader className="px-5 pt-3 pb-2">
          <SheetTitle className="text-lg">Choisir le testeur</SheetTitle>
          <SheetDescription>La décante est prélevée sur ce testeur : sa recette part dans son amortissement.</SheetDescription>
        </SheetHeader>
        <CommandPrimitive className="flex min-h-0 flex-1 flex-col" loop>
          <div className="px-4 pb-2">
            <div className="flex h-12 items-center gap-2 rounded-xl bg-[var(--crm-fill)] px-3 focus-within:bg-white focus-within:shadow-[0_0_0_1px_var(--crm-accent)]">
              <SearchIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              <CommandPrimitive.Input autoFocus placeholder="Nom, code ou marque" className="h-full w-full bg-transparent text-base outline-none placeholder:text-muted-foreground" />
            </div>
          </div>
          <CommandPrimitive.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <CommandPrimitive.Empty className="py-10 text-center text-sm text-muted-foreground">
              {testeurs.length ? "Aucun testeur ne correspond." : "Aucun testeur en place. Ajoutez-en depuis la page Testeurs."}
            </CommandPrimitive.Empty>
            {testeurs.map((t) => (
              <CommandPrimitive.Item
                key={t.id}
                value={`${t.libelle} ${t.code} ${t.marque ?? ""} ${t.id}`}
                // Un testeur vide (toutes ses décantes vendues) attend d'être remplacé.
                disabled={t.resteMl === 0}
                onSelect={() => { onChoisir(t.id); setOuvert(false); }}
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 data-[selected=true]:bg-accent data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-55"
              >
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl text-xs font-bold", t.id === valeur ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground")}>
                  {t.libelle.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{t.libelle}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {t.format} · en place depuis le {dateCourte(t.dateMiseEnPlace)}{t.emplacement ? ` · ${t.emplacement}` : ""}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  {t.resteMl === null ? euros(t.coutCents) : t.resteMl === 0 ? "Vide" : `${t.resteMl} ml`}
                </span>
              </CommandPrimitive.Item>
            ))}
          </CommandPrimitive.List>
        </CommandPrimitive>
      </SheetContent>
    </Sheet>
  );
}
