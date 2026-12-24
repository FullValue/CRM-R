"use client";

import { Card } from "@/components/ui/card";
import { BoutonEnvoi, Formulaire } from "@/components/formulaire";
import { ChampCase, ChampTexte } from "@/components/champs";
import { reglagesProgrammeAction } from "@/app/actions/fidelite";

type P = { nom: string; actif: boolean; pointsParEuro: number; bonusBienvenue: number; lienWhatsapp: string | null; siteUrl: string | null; banniereTitre: string; banniereTexte: string };

export function ReglagesProgramme({ p }: { p: P }) {
  return (
    <Card className="p-5">
      <Formulaire action={reglagesProgrammeAction} className="space-y-6">
        <ChampCase nom="actif" libelle="Programme ouvert" aide="Décoché : la barre disparaît du site et plus aucun point n'est donné. Les cartes existantes restent." defaut={p.actif} />
        <div className="grid gap-4 md:grid-cols-3">
          <ChampTexte nom="nom" libelle="Nom de la carte" defaultValue={p.nom} maxLength={40} />
          <ChampTexte nom="pointsParEuro" libelle="Points par euro dépensé" inputMode="numeric" defaultValue={p.pointsParEuro} />
          <ChampTexte nom="bonusBienvenue" libelle="Points offerts à l'inscription" inputMode="numeric" defaultValue={p.bonusBienvenue} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <ChampTexte nom="banniereTitre" libelle="Titre de la barre du site" defaultValue={p.banniereTitre} maxLength={40} />
          <ChampTexte nom="banniereTexte" libelle="Texte de la barre du site" defaultValue={p.banniereTexte} maxLength={80} />
          <ChampTexte nom="lienWhatsapp" libelle="Lien de la chaîne WhatsApp" type="url" placeholder="https://whatsapp.com/channel/…" defaultValue={p.lienWhatsapp ?? ""} aide="Vide : le bouton WhatsApp n'apparaît pas." />
          <ChampTexte nom="siteUrl" libelle="Adresse du site RDM" type="url" placeholder="https://…" defaultValue={p.siteUrl ?? ""} />
        </div>
        <BoutonEnvoi>Enregistrer</BoutonEnvoi>
      </Formulaire>
    </Card>
  );
}
