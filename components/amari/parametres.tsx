"use client";

import { useState } from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { ErreurChamp } from "@/components/formulaire";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { bpVersPourcent, centsVersSaisie, saisieVersBp } from "@/lib/argent";
import { BoutonAction } from "@/components/fidelite/gestes";
import { enregistrerCoutFixe, enregistrerDetailPoste, enregistrerParticipant, enregistrerPoste, supprimerParametre, type GenreParametre } from "@/app/actions/amari";

/**
 * Bouton d'ouverture d'un dialogue. Il reçoit le clic du dialogue (asChild) :
 * ses props doivent être transmises au bouton, sinon il ne réagit pas.
 */
function Declencheur({ edition, libelle, ...props }: { edition: boolean; libelle: string } & React.ComponentProps<typeof Button>) {
  return edition ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${libelle}`} {...props}>
      <PencilIcon />
    </Button>
  ) : (
    <Button variant="outline" size="sm" {...props}>
      <PlusIcon /> {libelle}
    </Button>
  );
}

const TEXTES_SUPPRESSION: Record<GenreParametre, string> = {
  poste: "Possible seulement si aucune dépense, aucun coût fixe et aucun détail ne s'y rattache. Sinon, désactivez-le.",
  detail: "Possible seulement si aucune dépense ne s'y rattache. Sinon, désactivez-le.",
  participant: "Possible seulement s'il n'a aucune part dans une dépense ou un détail de poste. Sinon, désactivez-le.",
  coutFixe: "Le modèle disparaît de la saisie. Les dépenses déjà enregistrées restent.",
};

export function SupprimerParametre({ espace, genre, id, libelle }: { espace: string; genre: GenreParametre; id: string; libelle: string }) {
  return (
    <BoutonAction variant="ghost" size="icon-sm" className="text-destructive" aria-label={`Supprimer ${libelle}`} title="Supprimer" action={() => supprimerParametre(espace, genre, id)} confirmer={{ titre: `Supprimer « ${libelle} » ?`, texte: TEXTES_SUPPRESSION[genre], bouton: "Supprimer" }}>
      <Trash2Icon />
    </BoutonAction>
  );
}

export function EditerPoste({ espace, poste }: { espace: string; poste?: { id: string; libelle: string; actif: boolean } }) {
  return (
    <DialogueFormulaire declencheur={<Declencheur edition={!!poste} libelle={poste?.libelle ?? "Poste"} />} titre={poste ? "Modifier le poste" : "Nouveau poste"} action={(fd) => enregistrerPoste(espace, poste?.id ?? null, fd)}>
      <ChampTexte nom="libelle" libelle="Libellé" defaultValue={poste?.libelle} required />
      {poste && <ChampCase nom="actif" libelle="Actif pour les nouvelles saisies" defaut={poste.actif} aide="Un poste désactivé reste visible sur les dépenses existantes." />}
    </DialogueFormulaire>
  );
}

export function EditerParticipant({ espace, participant }: { espace: string; participant?: { id: string; nom: string; partDefautBp: number | null; actif: boolean } }) {
  return (
    <DialogueFormulaire
      declencheur={<Declencheur edition={!!participant} libelle={participant?.nom ?? "Participant"} />}
      titre={participant ? "Modifier le participant" : "Nouveau participant"}
      description="La part par défaut pré-remplit la répartition ; la clé réellement appliquée reste figée sur chaque dépense."
      action={(fd) => enregistrerParticipant(espace, participant?.id ?? null, fd)}
    >
      <ChampTexte nom="nom" libelle="Nom" defaultValue={participant?.nom} required />
      <ChampTexte nom="partDefaut" libelle="Part par défaut (%)" inputMode="decimal" defaultValue={participant?.partDefautBp != null ? String(participant.partDefautBp / 100).replace(".", ",") : ""} />
      {participant && <ChampCase nom="actif" libelle="Actif" defaut={participant.actif} />}
    </DialogueFormulaire>
  );
}

export function EditerCoutFixe({ espace, cout, postes }: { espace: string; cout?: { id: string; libelle: string; posteId: string; montantCents: number; periodicite: string; actif: boolean }; postes: { id: string; libelle: string }[] }) {
  return (
    <DialogueFormulaire
      declencheur={<Declencheur edition={!!cout} libelle={cout?.libelle ?? "Coût fixe"} />}
      titre={cout ? "Modifier le coût fixe" : "Nouveau coût fixe"}
      description="Modèle de référence : il sert de base à la saisie d'une dépense et n'est jamais compté tel quel."
      action={(fd) => enregistrerCoutFixe(espace, cout?.id ?? null, fd)}
    >
      <ChampTexte nom="libelle" libelle="Libellé" defaultValue={cout?.libelle} required />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampSelect nom="posteId" libelle="Poste" defaut={cout?.posteId} options={postes.map((p) => ({ valeur: p.id, libelle: p.libelle }))} />
        <ChampTexte nom="montant" libelle="Montant (€)" inputMode="decimal" defaultValue={centsVersSaisie(cout?.montantCents)} required />
        <ChampSelect
          nom="periodicite"
          libelle="Périodicité"
          defaut={cout?.periodicite ?? "MENSUELLE"}
          options={[
            { valeur: "MENSUELLE", libelle: "Mensuelle" },
            { valeur: "TRIMESTRIELLE", libelle: "Trimestrielle" },
            { valeur: "ANNUELLE", libelle: "Annuelle" },
          ]}
        />
      </div>
      {cout && <ChampCase nom="actif" libelle="Actif" defaut={cout.actif} />}
    </DialogueFormulaire>
  );
}

type ParticipantRef = { id: string; nom: string; partDefautBp: number | null; actif: boolean };
export type DetailEditable = { id: string; posteId: string; libelle: string; note: string | null; actif: boolean; parts: { participantId: string; pourcentageBp: number }[] };

const enSaisie = (bp: number) => String(bp / 100).replace(".", ",");

/** Parts en % d'un détail, avec le total affiché en direct. */
function PartsDetail({ participants, detail }: { participants: ParticipantRef[]; detail?: DetailEditable }) {
  const visibles = participants.filter((p) => p.actif || detail?.parts.some((x) => x.participantId === p.id));
  const [valeurs, setValeurs] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      visibles.map((p) => {
        const part = detail ? detail.parts.find((x) => x.participantId === p.id)?.pourcentageBp : p.partDefautBp;
        return [p.id, part != null ? enSaisie(part) : ""];
      }),
    ),
  );
  const saisies = Object.values(valeurs).filter((v) => v.trim());
  const total = saisies.reduce((a, v) => a + (saisieVersBp(v) ?? 0), 0);
  const invalide = saisies.some((v) => saisieVersBp(v) === null);
  return (
    <div className="space-y-2">
      {visibles.map((p) => (
        <div key={p.id} className="grid grid-cols-[1fr_110px] items-center gap-3">
          <input type="hidden" name="partParticipant" value={p.id} />
          <label htmlFor={`part-${p.id}`} className="text-sm font-medium">{p.nom}</label>
          <div className="relative">
            <Input id={`part-${p.id}`} name="partValeur" inputMode="decimal" placeholder="0" className="pr-7 text-right tabular-nums" value={valeurs[p.id] ?? ""} onChange={(e) => setValeurs((v) => ({ ...v, [p.id]: e.target.value }))} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
          </div>
        </div>
      ))}
      {visibles.length === 0 && <p className="text-sm text-muted-foreground">Ajoutez d&apos;abord des participants.</p>}
      {saisies.length > 0 && (
        <p className={invalide || total !== 10000 ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>
          Total : {invalide ? "part mal saisie" : bpVersPourcent(total)}{!invalide && total !== 10000 && " (doit faire 100 %)"}
        </p>
      )}
      <ErreurChamp nom="parts" />
    </div>
  );
}

/** Ajout ou modification d'un détail de poste (ex. Logiciels → Shopify). */
export function EditerDetail({ espace, posteId, postes, participants, detail }: { espace: string; posteId: string; postes: { id: string; libelle: string }[]; participants: ParticipantRef[]; detail?: DetailEditable }) {
  const libelleBouton = detail ? detail.libelle : "Détail";
  return (
    <DialogueFormulaire
      declencheur={<Declencheur edition={!!detail} libelle={libelleBouton} />}
      titre={detail ? "Modifier le détail" : "Nouveau détail"}
      description="Le nom précis (ex. le logiciel) et qui en paie quelle part. Cette clé pré-remplit la répartition des dépenses rattachées à ce détail."
      action={(fd) => enregistrerDetailPoste(espace, detail?.id ?? null, fd)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="libelle" libelle="Nom" placeholder="ex. Shopify, Canva…" defaultValue={detail?.libelle} required />
        <ChampSelect nom="posteId" libelle="Poste" defaut={detail?.posteId ?? posteId} options={postes.map((p) => ({ valeur: p.id, libelle: p.libelle }))} />
      </div>
      <ChampZoneTexte nom="note" libelle="Note (facultatif)" placeholder="ex. abonnement annuel, compte partagé…" defaultValue={detail?.note ?? ""} rows={2} />
      <FieldSeparator>Répartition entre participants</FieldSeparator>
      <PartsDetail participants={participants} detail={detail} />
      <Field>
        <FieldLabel className="sr-only">Information</FieldLabel>
        <FieldDescription>Laissez tout vide si ce détail n&apos;est pas partagé. Les dépenses déjà saisies gardent leur répartition.</FieldDescription>
      </Field>
      {detail && <ChampCase nom="actif" libelle="Actif pour les nouvelles saisies" defaut={detail.actif} />}
    </DialogueFormulaire>
  );
}
