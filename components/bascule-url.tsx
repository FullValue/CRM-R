"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** Bascule à choix unique synchronisée avec un paramètre d'URL. */
export function BasculeUrl({ nom, options, defaut, libelle }: { nom: string; options: { valeur: string; libelle: string }[]; defaut: string; libelle: string }) {
  const router = useRouter();
  const chemin = usePathname();
  const sp = useSearchParams();
  // Le choix s'affiche tout de suite, sans attendre la réponse du serveur.
  const [valeur, setValeur] = useOptimistic(sp.get(nom) ?? defaut);
  const [, demarrer] = useTransition();
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={valeur}
      aria-label={libelle}
      onValueChange={(v) => {
        if (!v) return;
        const p = new URLSearchParams(sp.toString());
        if (v === defaut) p.delete(nom);
        else p.set(nom, v);
        demarrer(() => {
          setValeur(v);
          router.replace(`${chemin}${p.toString() ? `?${p}` : ""}`, { scroll: false });
        });
      }}
    >
      {options.map((o) => (
        <ToggleGroupItem key={o.valeur} value={o.valeur} className="px-3">
          {o.libelle}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
