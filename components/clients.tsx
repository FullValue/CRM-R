"use client";

import { PencilIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampTexte, ChampZoneTexte } from "@/components/champs";
import { modifierClientAction } from "@/app/actions/clients";

export function ModifierClient({ espace, c }: { espace: string; c: { id: string; nom: string; telephone: string | null; email: string | null; note: string | null } }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="outline"><PencilIcon /> Modifier la fiche</Button>}
      titre={`Fiche de ${c.nom}`}
      description="Coordonnées et note internes. Les ventes passées gardent le nom saisi à l'époque."
      action={(fd) => modifierClientAction(espace, c.id, fd)}
    >
      <ChampTexte nom="nom" libelle="Nom" defaultValue={c.nom} required />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="telephone" libelle="Téléphone" type="tel" inputMode="tel" defaultValue={c.telephone ?? ""} />
        <ChampTexte nom="email" libelle="E-mail" type="email" defaultValue={c.email ?? ""} />
      </div>
      <ChampZoneTexte nom="note" libelle="Note" defaultValue={c.note ?? ""} rows={3} placeholder="Préférences, adresse de livraison habituelle…" />
    </DialogueFormulaire>
  );
}
