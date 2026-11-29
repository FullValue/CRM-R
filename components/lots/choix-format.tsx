"use client";

import { useState } from "react";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function normaliser(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export type OptionFormat = { id: string; reference: string; code: string; format: string; groupe?: string; detail?: string };

/** Choix d'un format parmi un grand catalogue : recherche par nom, code ou format. */
export function ChoixFormat({
  nom,
  options,
  valeur,
  onChange,
  invalide,
  placeholder = "Choisir un parfum…",
}: {
  nom: string;
  options: OptionFormat[];
  valeur?: string;
  onChange?: (id: string) => void;
  invalide?: boolean;
  placeholder?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [interne, setInterne] = useState("");
  const choisi = valeur ?? interne;
  const option = options.find((o) => o.id === choisi);
  const groupes = [...new Set(options.map((o) => o.groupe ?? ""))];

  return (
    <>
      <input type="hidden" name={nom} value={choisi} />
      <Popover open={ouvert} onOpenChange={setOuvert}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={ouvert} aria-invalid={invalide || undefined} className="w-full justify-between font-normal">
            <span className={cn("truncate", !option && "text-muted-foreground")}>{option ? `${option.reference} · ${option.format}` : placeholder}</span>
            <ChevronsUpDownIcon className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(28rem,calc(100vw-2rem))] p-0" align="start">
          <Command filter={(v, recherche) => {
            // Chaque mot tapé doit apparaître (nom, code ou format), sans tenir compte des accents.
            const texte = normaliser(v);
            return normaliser(recherche).split(/\s+/).filter(Boolean).every((mot) => texte.includes(mot)) ? 1 : 0;
          }}>
            <CommandInput placeholder="Nom, code ou format…" />
            <CommandList>
              <CommandEmpty>Aucun parfum trouvé.</CommandEmpty>
              {groupes.map((g) => (
                <CommandGroup key={g || "tous"} heading={g || undefined}>
                  {options
                    .filter((o) => (o.groupe ?? "") === g)
                    .map((o) => (
                      <CommandItem
                        key={o.id}
                        value={`${o.reference} ${o.code} ${o.format} ${o.id}`}
                        onSelect={() => {
                          setInterne(o.id);
                          onChange?.(o.id);
                          setOuvert(false);
                        }}
                      >
                        <CheckIcon className={cn(o.id === choisi ? "opacity-100" : "opacity-0")} />
                        <span className="min-w-0 flex-1 truncate">
                          {o.reference} <span className="text-muted-foreground">· {o.format}</span>
                        </span>
                        {o.detail && <span className="text-xs text-muted-foreground tabular-nums">{o.detail}</span>}
                      </CommandItem>
                    ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}
