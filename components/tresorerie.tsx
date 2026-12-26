"use client";

import { PencilIcon, PlusIcon, XIcon } from "lucide-react";
import { centsVersSaisie } from "@/lib/argent";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampSelect, ChampTexte } from "@/components/champs";
import { ajouterMouvementTresorerie, annulerMouvementTresorerie, modifierMouvementTresorerie } from "@/app/actions/tresorerie";
import { ReglerVente } from "@/components/vente/actions-vente";

type MouvementEditable = { id: string; type: string; dateReglement: string; montantCents: number; libelle: string; motif: string | null };

/** Saisie d'un mouvement manuel ; avec `m`, correction d'un mouvement existant. */
export function NouveauMouvement({ aujourdhui, m }: { aujourdhui: string; m?: MouvementEditable }) {
  return (
    <DialogueFormulaire
      declencheur={m ? (
        <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${m.libelle}`}><PencilIcon /></Button>
      ) : (
        <Button>
          <PlusIcon /> Nouveau mouvement
        </Button>
      )}
      titre={m ? "Modifier le mouvement" : "Mouvement de trésorerie"}
      description="Les flux sont comptés à leur date de règlement. Un encaissement de vente se crée automatiquement quand la vente est réglée : ne le saisissez pas ici."
      action={m ? (fd) => modifierMouvementTresorerie(m.id, fd) : ajouterMouvementTresorerie}
    >
      <ChampSelect
        nom="type"
        libelle="Type"
        defaut={m?.type ?? "DECAISSEMENT"}
        options={[
          { valeur: "DECAISSEMENT", libelle: "Décaissement (carburant, emplacement, achat…)" },
          { valeur: "ENCAISSEMENT", libelle: "Encaissement hors vente" },
          { valeur: "AJUSTEMENT", libelle: "Ajustement justifié (+/−)" },
          { valeur: "OUVERTURE", libelle: "Solde d'ouverture daté" },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="date" libelle="Date de règlement" type="date" defaultValue={m?.dateReglement ?? aujourdhui} required />
        <ChampTexte nom="montant" libelle="Montant (€)" inputMode="decimal" defaultValue={centsVersSaisie(m?.montantCents)} required aide="Ajustement : valeur signée." />
      </div>
      <ChampTexte nom="libelle" libelle="Libellé" defaultValue={m?.libelle} required />
      <ChampTexte nom="motif" libelle="Justification" defaultValue={m?.motif ?? ""} aide="Obligatoire pour un ajustement." />
    </DialogueFormulaire>
  );
}

export function AnnulerMouvement({ id, libelle }: { id: string; libelle: string }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button variant="ghost" size="icon-sm" aria-label={`Annuler ${libelle}`}>
          <XIcon />
        </Button>
      }
      titre="Annuler le mouvement"
      description={`« ${libelle} » restera visible mais sortira du calcul.`}
      action={(fd) => annulerMouvementTresorerie(id, fd)}
      varianteEnvoi="destructive"
      libelleEnvoi="Annuler le mouvement"
    >
      <ChampTexte nom="motif" libelle="Motif" required />
    </DialogueFormulaire>
  );
}

export { ReglerVente };
