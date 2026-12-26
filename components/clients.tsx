"use client";

import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampTexte, ChampZoneTexte } from "@/components/champs";
import { BoutonAction } from "@/components/fidelite/gestes";
import { creerClientAction, modifierClientAction, supprimerClientAction } from "@/app/actions/clients";

type C = { id: string; nom: string; telephone: string | null; email: string | null; note: string | null };

function ChampsClient({ c }: { c?: C }) {
  return (
    <>
      <ChampTexte nom="nom" libelle="Nom" defaultValue={c?.nom} required />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="telephone" libelle="Téléphone" type="tel" inputMode="tel" defaultValue={c?.telephone ?? ""} />
        <ChampTexte nom="email" libelle="E-mail" type="email" defaultValue={c?.email ?? ""} />
      </div>
      <ChampZoneTexte nom="note" libelle="Note" defaultValue={c?.note ?? ""} rows={3} placeholder="Préférences, adresse de livraison habituelle…" />
    </>
  );
}

export function NouveauClient({ espace }: { espace: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button><PlusIcon /> Nouveau client</Button>}
      titre="Nouveau client"
      action={(fd) => creerClientAction(espace, fd)}
      redirection={(r) => (r.ok && r.donnees ? `/${espace}/clients/${r.donnees.id}` : null)}
      libelleEnvoi="Ajouter le client"
    >
      <ChampsClient />
    </DialogueFormulaire>
  );
}

export function ModifierClient({ espace, c }: { espace: string; c: C }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="outline"><PencilIcon /> Modifier la fiche</Button>}
      titre={`Fiche de ${c.nom}`}
      description="Coordonnées et note internes. Les ventes passées gardent le nom saisi à l'époque."
      action={(fd) => modifierClientAction(espace, c.id, fd)}
    >
      <ChampsClient c={c} />
    </DialogueFormulaire>
  );
}

export function SupprimerClient({ espace, id, nom, achats }: { espace: string; id: string; nom: string; achats: number }) {
  return (
    <BoutonAction
      variant="outline"
      className="text-destructive"
      action={() => supprimerClientAction(espace, id)}
      redirection={`/${espace}/clients`}
      confirmer={{ titre: `Supprimer la fiche de ${nom} ?`, texte: `Ses coordonnées et sa note disparaissent définitivement.${achats ? ` Ses ${achats} vente(s) restent au journal, sans fiche rattachée.` : ""}`, bouton: "Supprimer la fiche" }}
    >
      <Trash2Icon /> Supprimer
    </BoutonAction>
  );
}
