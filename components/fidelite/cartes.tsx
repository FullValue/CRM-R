"use client";

import { PencilIcon, PlusIcon, SendIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { ajusterPointsAction, creerCarteAction, envoyerMessageAction, modifierCarteAction, palierAction } from "@/app/actions/fidelite";
import { ICONES_PALIER } from "@/lib/fidelite/domaine";

type Personne = { prenom: string; nom: string; telephone: string; email: string };
function Coordonnees({ c }: { c?: Personne }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="prenom" libelle="Prénom" defaultValue={c?.prenom} maxLength={60} required />
        <ChampTexte nom="nom" libelle="Nom" defaultValue={c?.nom} maxLength={60} required />
      </div>
      <ChampTexte nom="telephone" libelle="Téléphone" type="tel" inputMode="tel" defaultValue={c?.telephone} required />
      <ChampTexte nom="email" libelle="E-mail" type="email" defaultValue={c?.email} required />
    </>
  );
}

export function CreerCarte() {
  return (
    <DialogueFormulaire
      declencheur={<Button><PlusIcon /> Créer une carte</Button>}
      titre="Créer une carte"
      description="Pour un client devant toi. Il pourra ouvrir sa carte avec le lien ou le QR code de sa fiche."
      action={creerCarteAction}
      libelleEnvoi="Créer la carte"
      redirection={(r) => (r.ok && r.donnees ? `/fidelite/cartes/${r.donnees.id}` : null)}
    >
      <Coordonnees />
      <ChampCase nom="accord" libelle="Le client accepte de recevoir offres et nouveautés" />
    </DialogueFormulaire>
  );
}

export function ModifierCarte({ id, c }: { id: string; c: Personne }) {
  return (
    <DialogueFormulaire declencheur={<Button variant="outline"><PencilIcon /> Modifier</Button>} titre="Coordonnées de la carte" action={(fd) => modifierCarteAction(id, fd)}>
      <Coordonnees c={c} />
    </DialogueFormulaire>
  );
}

export function AjusterPoints({ id }: { id: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="outline"><SlidersHorizontalIcon /> Corriger les points</Button>}
      titre="Corriger les points"
      description="Un nombre positif ajoute, un nombre négatif retire. Le motif apparaît dans l'historique du client."
      action={(fd) => ajusterPointsAction(id, fd)}
    >
      <ChampTexte nom="points" libelle="Points" inputMode="numeric" placeholder="50 ou -20" />
      <ChampTexte nom="motif" libelle="Motif" maxLength={120} placeholder="Geste commercial" />
    </DialogueFormulaire>
  );
}

export function EnvoyerMessage({ id, prenom, accord }: { id: string; prenom: string; accord: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={<Button disabled={!accord} title={accord ? undefined : "Ce client n'a pas accepté les messages"}><SendIcon /> Envoyer un message</Button>}
      titre={`Message à ${prenom}`}
      action={(fd) => envoyerMessageAction(id, fd)}
      libelleEnvoi="Envoyer"
    >
      <ChampTexte nom="titre" libelle="Titre" maxLength={60} />
      <ChampZoneTexte nom="message" libelle="Message" maxLength={240} rows={3} />
    </DialogueFormulaire>
  );
}

export function EditerPalier({ p }: { p?: { id: string; points: number; libelle: string; description: string | null; icone: string } }) {
  return (
    <DialogueFormulaire
      declencheur={p ? <Button variant="ghost" size="sm"><PencilIcon /> Modifier</Button> : <Button variant="outline"><PlusIcon /> Ajouter un palier</Button>}
      titre={p ? "Modifier le palier" : "Nouveau palier"}
      description={p ? "Les cadeaux déjà gagnés gardent leur ancien nom." : undefined}
      action={(fd) => palierAction(p?.id ?? null, fd)}
    >
      <ChampTexte nom="libelle" libelle="Cadeau" defaultValue={p?.libelle} maxLength={60} placeholder="Une huile parfumée offerte" />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="points" libelle="Points à atteindre" inputMode="numeric" defaultValue={p?.points} />
        <ChampSelect nom="icone" libelle="Image" defaut={p?.icone ?? "CADEAU"} options={Object.entries(ICONES_PALIER).map(([valeur, libelle]) => ({ valeur, libelle }))} />
      </div>
      <ChampZoneTexte nom="description" libelle="Précision pour le client" defaultValue={p?.description ?? ""} maxLength={140} rows={2} />
    </DialogueFormulaire>
  );
}
