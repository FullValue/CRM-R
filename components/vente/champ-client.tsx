"use client";

import { useEffect, useId, useRef, useState } from "react";
import { UserRoundCheckIcon, UserRoundPlusIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { chercherClients } from "@/app/actions/clients";
import { euros } from "@/lib/argent";
import { dateCourte } from "@/lib/dates";
import { estClientDePassage } from "@/lib/calcul/clients";
import type { ClientTrouve } from "@/lib/requetes/clients";
import { cn } from "@/lib/utils";

/**
 * Champ « Client » des ventes : en tapant, les fiches existantes sont
 * proposées (nom ou téléphone) avec leurs achats. Choisir une fiche rattache la
 * vente à son historique ; un nom nouveau crée la fiche à l'enregistrement.
 */
export function ChampClient({ espace, id, nom, clientId, onChange, invalide, placeholder, className }: {
  espace: string;
  id: string;
  nom: string;
  clientId: string | null;
  onChange: (nom: string, clientId: string | null) => void;
  invalide?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const liste = useId();
  const [resultats, setResultats] = useState<ClientTrouve[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const [choisi, setChoisi] = useState<ClientTrouve | null>(null);
  const requete = useRef(0);

  // Recherche différée pendant la frappe ; la dernière réponse seule compte.
  useEffect(() => {
    const q = nom.trim();
    if (clientId || q.length < 2) return;
    const n = ++requete.current;
    const minuterie = window.setTimeout(async () => {
      try {
        const r = await chercherClients(espace, q);
        if (n === requete.current) { setResultats(r); setActif(-1); }
      } catch {
        if (n === requete.current) setResultats([]);
      }
    }, 180);
    return () => window.clearTimeout(minuterie);
  }, [nom, clientId, espace]);

  const visibles = nom.trim().length >= 2 && !clientId ? resultats : [];
  // Détail de la fiche choisie, tant qu'elle est encore celle de la vente.
  const fiche = choisi && choisi.id === clientId ? choisi : null;
  const exact = visibles.some((c) => c.nom.toLowerCase() === nom.trim().toLowerCase());
  const choisir = (c: ClientTrouve) => {
    setChoisi(c);
    setOuvert(false);
    onChange(c.nom, c.id);
  };

  return (
    <div className={className}>
      {/* La liste s'ouvre juste sous le champ, par-dessus la suite du formulaire. */}
      <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={ouvert && visibles.length > 0}
        aria-controls={liste}
        aria-autocomplete="list"
        aria-activedescendant={actif >= 0 ? `${liste}-${actif}` : undefined}
        aria-invalid={invalide || undefined}
        className="h-11"
        value={nom}
        placeholder={placeholder ?? "Nom ou téléphone du client"}
        maxLength={120}
        autoComplete="off"
        onFocus={() => setOuvert(true)}
        onBlur={() => window.setTimeout(() => setOuvert(false), 150)}
        onChange={(e) => { setOuvert(true); setChoisi(null); onChange(e.target.value, null); }}
        onKeyDown={(e) => {
          if (!visibles.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(a + 1, visibles.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && ouvert && actif >= 0) { e.preventDefault(); choisir(visibles[actif]); }
          else if (e.key === "Escape") setOuvert(false);
        }}
      />
      {ouvert && visibles.length > 0 && (
        <ul id={liste} role="listbox" aria-label="Clients existants" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-[var(--crm-carte,var(--background))] p-1 shadow-lg">
          {visibles.map((c, i) => (
            <li
              key={c.id}
              id={`${liste}-${i}`}
              role="option"
              aria-selected={i === actif}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm aria-selected:bg-accent hover:bg-accent"
              onMouseDown={(e) => { e.preventDefault(); choisir(c); }}
            >
              <UserRoundCheckIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.nom}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {c.achats ? `${c.achats} achat${c.achats > 1 ? "s" : ""} · ${euros(c.totalCents)} · dernier le ${dateCourte(c.dernierAchat)}` : "Aucun achat"}
                  {c.telephone ? ` · ${c.telephone}` : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      </div>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
        {clientId ? (
          <><UserRoundCheckIcon className="size-3.5" aria-hidden="true" /> Fiche client{fiche?.achats ? ` · ${fiche.achats} achat${fiche.achats > 1 ? "s" : ""}, dernier le ${dateCourte(fiche.dernierAchat)}` : ""}</>
        ) : nom.trim().length >= 2 && !estClientDePassage(nom) && !exact && !(ouvert && visibles.length > 0) ? (
          <><UserRoundPlusIcon className="size-3.5" aria-hidden="true" /> Nouveau client : sa fiche sera créée</>
        ) : null}
      </p>
    </div>
  );
}
