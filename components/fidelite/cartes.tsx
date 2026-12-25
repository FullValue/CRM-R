"use client";

import { useState } from "react";
import { MinusIcon, PencilIcon, PlusIcon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { ajusterPointsAction, creerCarteAction, envoyerMessageAction, modifierCarteAction, palierAction } from "@/app/actions/fidelite";
import { nombre } from "@/lib/argent";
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

const MONTANTS_RAPIDES = [10, 20, 50, 100];

function SaisiePoints({ solde }: { solde: number }) {
  const [sens, setSens] = useState<"ajouter" | "retirer">("ajouter");
  const [points, setPoints] = useState("");
  return (
    <>
      <input type="hidden" name="sens" value={sens} />
      <div role="radiogroup" aria-label="Ajouter ou retirer" className="grid grid-cols-2 gap-2">
        {(["ajouter", "retirer"] as const).map((x) => (
          <Button key={x} type="button" role="radio" aria-checked={sens === x} variant={sens === x ? "default" : "outline"} onClick={() => setSens(x)}>
            {x === "ajouter" ? <PlusIcon /> : <MinusIcon />} {x === "ajouter" ? "Ajouter" : "Retirer"}
          </Button>
        ))}
      </div>
      <ChampTexte
        nom="points"
        libelle={sens === "ajouter" ? "Points à ajouter" : "Points à retirer"}
        aide={`Solde actuel : ${nombre(solde)} point${solde > 1 ? "s" : ""}`}
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        maxLength={5}
        value={points}
        onChange={(e) => setPoints(e.target.value.replace(/\D/g, ""))}
        placeholder="50"
        className="[&_input]:h-14 [&_input]:text-2xl [&_input]:font-semibold [&_input]:tabular-nums"
      />
      <div className="grid grid-cols-4 gap-2">
        {MONTANTS_RAPIDES.map((n) => <Button key={n} type="button" variant="outline" aria-pressed={points === String(n)} onClick={() => setPoints(String(n))}>{n}</Button>)}
      </div>
      <ChampTexte nom="motif" libelle="Raison (facultatif)" maxLength={120} placeholder={sens === "ajouter" ? "Points offerts" : "Points retirés"} aide="Le client la voit dans l'historique de sa carte." />
    </>
  );
}

/** Points ajoutés ou retirés à la main. `compact` : petit bouton rond de la liste. `surFait` : après l'écran de scan. */
export function AjouterPoints({ id, nom, solde, compact, disabled, surFait, ...bouton }: { id: string; nom: string; solde: number; compact?: boolean; surFait?: () => Promise<void> } & Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "className" | "disabled">) {
  return (
    <DialogueFormulaire
      declencheur={compact
        ? <Button variant="outline" size="icon-sm" disabled={disabled} aria-label={`Ajouter des points à ${nom}`} title="Ajouter des points"><PlusIcon /></Button>
        : <Button disabled={disabled} {...bouton}><PlusIcon /> Ajouter des points</Button>}
      titre={`Points de ${nom}`}
      action={async (fd) => {
        const r = await ajusterPointsAction(id, fd);
        if (r.ok) await surFait?.();
        return r;
      }}
      libelleEnvoi="Valider"
    >
      <SaisiePoints solde={solde} />
    </DialogueFormulaire>
  );
}

export function EnvoyerMessage({ id, prenom, accord }: { id: string; prenom: string; accord: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="outline" disabled={!accord} title={accord ? undefined : "Ce client n'a pas accepté les messages"}><SendIcon /> Envoyer un message</Button>}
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
