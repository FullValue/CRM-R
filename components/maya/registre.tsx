"use client";

import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte } from "@/components/champs";
import { BoutonAction } from "@/components/fidelite/gestes";
import { ajouterValeurMaya, modifierValeurMaya, supprimerValeurMaya } from "@/app/actions/maya";
import type { MarqueId } from "@/lib/domaine";

export type Genre = "taux_perte" | "composant" | "faconnage" | "prix_liquide";

const TITRES: Record<Genre, string> = {
  taux_perte: "Nouveau taux de perte",
  composant: "Nouveau coût de composant",
  faconnage: "Nouveau façonnage",
  prix_liquide: "Nouveau prix du liquide",
};

/** Valeurs déjà enregistrées, prêtes pour les champs de saisie. */
export type ValeurEditable = { id: string; dateEffet: string; valeur: string; libelle?: string; contenanceMl?: string; optionnel?: boolean; coutFixeSerie?: string; qteLotRef?: string; referenceId?: string };

/** Saisie d'une valeur du registre de coûts d'une marque maison ; avec `v`, correction d'une valeur existante. */
export function NouvelleValeur({ espace, genre, aujourdhui, parfums = [], v }: { espace: MarqueId; genre: Genre; aujourdhui: string; parfums?: { id: string; libelle: string }[]; v?: ValeurEditable }) {
  return (
    <DialogueFormulaire
      declencheur={v ? (
        <Button variant="ghost" size="icon-sm" aria-label="Corriger cette valeur" title="Corriger"><PencilIcon /></Button>
      ) : (
        <Button variant="outline" size="sm">
          <PlusIcon /> {genre === "prix_liquide" ? "Prix du liquide" : genre === "composant" ? "Composant" : genre === "faconnage" ? "Façonnage" : "Taux de perte"}
        </Button>
      )}
      titre={v ? "Corriger la valeur" : TITRES[genre]}
      description={v ? "Pour une erreur de saisie : la valeur est remplacée. Si le prix a changé, ajoutez plutôt une nouvelle valeur avec sa date d'effet. Montants HT." : "Valeur historisée : la précédente reste appliquée avant la date d'effet. Montants HT."}
      action={v ? (fd) => modifierValeurMaya(v.id, fd) : ajouterValeurMaya}
    >
      <input type="hidden" name="espace" value={espace} />
      <input type="hidden" name="genre" value={genre} />
      <ChampTexte nom="dateEffet" libelle="Date d'effet" type="date" defaultValue={v?.dateEffet ?? aujourdhui} required />
      {genre === "taux_perte" && <ChampTexte nom="valeur" libelle="Taux de perte (décimal)" inputMode="decimal" placeholder="0,111" defaultValue={v?.valeur} required />}
      {genre === "prix_liquide" && (
        <>
          <ChampSelect nom="referenceId" libelle="Parfum" defaut={v?.referenceId} options={parfums.map((p) => ({ valeur: p.id, libelle: p.libelle }))} />
          <ChampTexte nom="valeur" libelle="Prix HT par litre (€)" inputMode="decimal" defaultValue={v?.valeur} required />
        </>
      )}
      {genre === "composant" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <ChampTexte nom="libelle" libelle="Composant" placeholder="Flacon + boîte" defaultValue={v?.libelle} required />
            <ChampTexte nom="contenanceMl" libelle="Contenance (ml)" inputMode="numeric" defaultValue={v?.contenanceMl} required />
          </div>
          <ChampTexte nom="valeur" libelle="Coût unitaire HT (€)" inputMode="decimal" defaultValue={v?.valeur} required />
          <ChampCase nom="optionnel" libelle="Optionnel (non compté dans le coût de base, ex. sac)" defaut={v?.optionnel} />
        </>
      )}
      {genre === "faconnage" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <ChampTexte nom="contenanceMl" libelle="Contenance (ml)" inputMode="numeric" defaultValue={v?.contenanceMl} required />
          <ChampTexte nom="coutFixeSerie" libelle="Coût fixe de série (€)" inputMode="decimal" defaultValue={v?.coutFixeSerie} required />
          <ChampTexte nom="valeur" libelle="Coût variable par flacon (€)" inputMode="decimal" defaultValue={v?.valeur ?? "0"} />
          <ChampTexte nom="qteLotRef" libelle="Quantité de lot de référence" inputMode="numeric" defaultValue={v?.qteLotRef ?? "140"} required />
        </div>
      )}
    </DialogueFormulaire>
  );
}

export function SupprimerValeur({ espace, genre, id, libelle }: { espace: MarqueId; genre: Genre; id: string; libelle: string }) {
  return (
    <BoutonAction
      variant="ghost"
      size="icon-sm"
      className="text-destructive"
      aria-label={`Supprimer ${libelle}`}
      title="Supprimer"
      action={() => supprimerValeurMaya(espace, genre, id)}
      confirmer={{ titre: "Supprimer cette valeur ?", texte: `« ${libelle} » sort du registre. La valeur précédente, si elle existe, s'applique de nouveau ; sinon le coût de revient sera marqué incomplet.`, bouton: "Supprimer" }}
    >
      <Trash2Icon />
    </BoutonAction>
  );
}
