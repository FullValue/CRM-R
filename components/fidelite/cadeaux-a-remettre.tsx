"use client";

import { useState, useTransition } from "react";
import { CheckIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { remettreCadeauAction } from "@/app/actions/fidelite";
import { IconeCadeau } from "./icones";

/** Cadeaux gagnés et pas encore donnés. Deux touches pour remettre : pas d'erreur de doigt. */
export function CadeauxARemettre({ cadeaux, onRemis }: { cadeaux: { id: string; libelle: string; icone: string }[]; onRemis?: (id: string) => void }) {
  const [aConfirmer, setAConfirmer] = useState<string | null>(null);
  const [remis, setRemis] = useState<string[]>([]);
  const [enCours, demarrer] = useTransition();
  const visibles = cadeaux.filter((c) => !remis.includes(c.id));
  if (!visibles.length) return null;
  return (
    <ul className="space-y-2">
      {visibles.map((c) => (
        <li key={c.id} className="fid-cadeau">
          <span className="crm-table-icon"><IconeCadeau icone={c.icone} /></span>
          <span className="min-w-0 flex-1 text-sm font-medium">{c.libelle}</span>
          <Button
            type="button"
            size="sm"
            variant={aConfirmer === c.id ? "default" : "outline"}
            disabled={enCours}
            onClick={() => {
              if (aConfirmer !== c.id) return setAConfirmer(c.id);
              demarrer(async () => {
                const r = await remettreCadeauAction(c.id);
                if (!r.ok) return void toast.error(r.message);
                toast.success(r.message);
                setRemis((v) => [...v, c.id]);
                onRemis?.(c.id);
              });
            }}
          >
            {enCours && aConfirmer === c.id ? <Spinner /> : aConfirmer === c.id && <CheckIcon />}
            {aConfirmer === c.id ? "Confirmer" : "Remettre"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
