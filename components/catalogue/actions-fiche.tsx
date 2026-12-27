"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { ArchiveIcon, ArchiveRestoreIcon, PencilIcon, PlusIcon, ArrowDownUpIcon, TagIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { BoutonAction } from "@/components/fidelite/gestes";
import { ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { centsVersSaisie, euros } from "@/lib/argent";
import {
  ajouterFormat,
  ajouterPrixTouche,
  basculerArchivageReference,
  modifierFormat,
  modifierPrixTouche,
  modifierReference,
  mouvementStockManuel,
  supprimerFormatAction,
  supprimerPrixTouche,
  supprimerReferenceAction,
} from "@/app/actions/catalogue";

export function ModifierReference({
  espace,
  reference,
}: {
  espace: string;
  reference: { id: string; code: string; libelle: string; marque: string | null; famille: string | null; notesTete: string | null; notesCoeur: string | null; notesFond: string | null; accords: string | null; description: string | null };
}) {
  return (
    <DialogueFormulaire
      large
      declencheur={
        <Button variant="outline">
          <PencilIcon /> Modifier la fiche
        </Button>
      }
      titre="Modifier la fiche produit"
      description="Séparez les notes par des virgules. Laissez la famille vide pour la déduire des notes."
      action={(fd) => modifierReference(espace, reference.id, fd)}
    >
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <ChampTexte nom="libelle" libelle="Nom" defaultValue={reference.libelle} required />
        <ChampTexte nom="code" libelle="Code de référence" defaultValue={reference.code} required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="marque" libelle="Marque" defaultValue={reference.marque ?? ""} placeholder="Ex. Xerjoff" />
        <ChampTexte nom="famille" libelle="Famille olfactive" defaultValue={reference.famille ?? ""} placeholder="Boisé, floral… (auto si vide)" />
      </div>
      <ChampTexte nom="notesTete" libelle="Notes de tête" defaultValue={reference.notesTete ?? ""} placeholder="Bergamote, Poivre rose" />
      <ChampTexte nom="notesCoeur" libelle="Notes de cœur" defaultValue={reference.notesCoeur ?? ""} placeholder="Rose, Jasmin" />
      <ChampTexte nom="notesFond" libelle="Notes de fond" defaultValue={reference.notesFond ?? ""} placeholder="Ambre, Oud, Musc" />
      <ChampTexte nom="accords" libelle="Accords (facultatif)" defaultValue={reference.accords ?? ""} />
      <ChampZoneTexte nom="description" libelle="Description" defaultValue={reference.description ?? ""} rows={4} />
    </DialogueFormulaire>
  );
}

export function ArchiverReference({ espace, id, etat, nbVentes }: { espace: string; id: string; etat: string; nbVentes: number }) {
  const [enCours, demarrer] = useTransition();
  const archiver = etat === "ACTIF";
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={enCours}>
          {archiver ? <ArchiveIcon /> : <ArchiveRestoreIcon />}
          {archiver ? "Archiver" : "Réactiver"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{archiver ? "Archiver cette référence ?" : "Réactiver cette référence ?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {archiver
              ? `Elle ne sera plus proposée à la saisie. Son historique (${nbVentes} ligne(s) de vente, mouvements de stock) reste consultable et compté dans les classements de sa période.`
              : "Elle sera de nouveau proposée à la saisie."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            onClick={() =>
              demarrer(async () => {
                const r = await basculerArchivageReference(espace, id);
                if (r.ok) toast.success(r.message);
                else toast.error(r.message);
              })
            }
          >
            Confirmer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SupprimerReference({ espace, id, libelle }: { espace: string; id: string; libelle: string }) {
  return (
    <BoutonAction
      variant="outline"
      className="text-destructive"
      action={() => supprimerReferenceAction(espace, id)}
      redirection={`/${espace}/catalogue`}
      confirmer={{ titre: `Supprimer « ${libelle} » ?`, texte: "Le produit, ses formats et son stock disparaissent définitivement. Possible seulement s'il n'a jamais été vendu, commandé ni mis en testeur : sinon, archivez-le.", bouton: "Supprimer définitivement" }}
    >
      <Trash2Icon /> Supprimer
    </BoutonAction>
  );
}

export function SupprimerFormat({ espace, format }: { espace: string; format: { id: string; libelle: string } }) {
  return (
    <BoutonAction
      variant="ghost"
      size="icon-sm"
      className="text-destructive"
      aria-label={`Supprimer le format ${format.libelle}`}
      title="Supprimer ce format"
      action={() => supprimerFormatAction(espace, format.id)}
      confirmer={{ titre: `Supprimer le format ${format.libelle} ?`, texte: "Le format et son stock disparaissent définitivement. S'il a déjà été vendu ou commandé, archivez-le plutôt depuis « Modifier ».", bouton: "Supprimer définitivement" }}
    >
      <Trash2Icon />
    </BoutonAction>
  );
}

/** Quantités présentes à la création d'un produit ou d'un format. */
export function ChampsStockDepart({ espace }: { espace: string }) {
  if (espace !== "pm") return <ChampTexte nom="stockDepart" libelle="Stock de départ" inputMode="numeric" placeholder="0" aide="Unités déjà en stock." />;
  return (
    <>
      <ChampTexte nom="stockDepart" libelle="Stock au dépôt" inputMode="numeric" placeholder="0" />
      <ChampTexte nom="stockCamion" libelle="Stock dans le camion" inputMode="numeric" placeholder="0" />
    </>
  );
}

function ChampsFormat({ f }: { f?: { libelle: string; sku: string; prixVenteCents: number; contenanceMl: number | null } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ChampTexte nom="libelleFormat" libelle="Format" defaultValue={f?.libelle} placeholder="50 ml" required />
      <ChampTexte nom="sku" libelle="Code de format (SKU)" defaultValue={f?.sku} required />
      <ChampTexte nom="prix" libelle="Prix de vente (€)" inputMode="decimal" defaultValue={centsVersSaisie(f?.prixVenteCents)} required />
      <ChampTexte nom="contenanceMl" libelle="Contenance (ml)" inputMode="numeric" defaultValue={f?.contenanceMl ?? ""} />
    </div>
  );
}

export function AjouterFormat({ espace, referenceId }: { espace: string; referenceId: string }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button size="sm" variant="outline">
          <PlusIcon /> Ajouter un format
        </Button>
      }
      titre="Nouveau format"
      action={(fd) => ajouterFormat(espace, referenceId, fd)}
    >
      <ChampsFormat />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampsStockDepart espace={espace} />
      </div>
    </DialogueFormulaire>
  );
}

export function ModifierFormat({ espace, format }: { espace: string; format: { id: string; libelle: string; sku: string; prixVenteCents: number; contenanceMl: number | null; etat: string; lienStatut: string } }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button size="icon-sm" variant="ghost" aria-label={`Modifier le format ${format.libelle}`} title="Modifier le nom, le prix, le SKU…">
          <PencilIcon />
        </Button>
      }
      titre={`Modifier le format ${format.libelle}`}
      description={format.lienStatut === "LIE" ? "Format lié à Shopify : le libellé et le prix publiés proviennent de Shopify et seront réalignés au prochain échange." : "Le nouveau prix s'applique aux prochaines ventes ; les ventes passées conservent leur prix."}
      action={(fd) => modifierFormat(espace, format.id, fd)}
    >
      <ChampsFormat f={format} />
      <ChampSelect
        nom="etat"
        libelle="État"
        defaut={format.etat}
        options={[
          { valeur: "ACTIF", libelle: "Actif" },
          { valeur: "ARCHIVE", libelle: "Archivé (retiré de la saisie)" },
        ]}
      />
    </DialogueFormulaire>
  );
}

export function MouvementStock({
  espace,
  format,
  emplacement = "DEPOT",
  declencheur,
}: {
  espace: string;
  format: { id: string; libelle: string; quantite: number; quantiteCamion?: number };
  /** Parfumerie Mobile : emplacement proposé par défaut. */
  emplacement?: "CAMION" | "DEPOT";
  declencheur?: React.ReactNode;
}) {
  const camion = espace === "pm" ? (format.quantiteCamion ?? 0) : null;
  return (
    <DialogueFormulaire
      declencheur={
        declencheur ?? (
          <Button size="icon-sm" variant="ghost" aria-label={`Ajouter ou retirer du stock ${format.libelle}`} title="Ajouter ou retirer du stock">
            <ArrowDownUpIcon />
          </Button>
        )
      }
      titre={`Modifier le stock · ${format.libelle}`}
      description={
        camion === null
          ? `Stock actuel : ${format.quantite}. Chaque mouvement est tracé avec son auteur.`
          : `Dépôt : ${format.quantite - camion} · camion : ${camion}. Ajoutez, retirez ou corrigez le stock de l'un ou de l'autre ; chaque mouvement est tracé.`
      }
      action={(fd) => mouvementStockManuel(espace, format.id, fd)}
    >
      {camion !== null && (
        <ChampSelect nom="emplacement" libelle="Où ?" defaut={emplacement} options={[{ valeur: "CAMION", libelle: `Camion (${camion} à bord)` }, { valeur: "DEPOT", libelle: `Dépôt (${format.quantite - camion} en stock)` }]} />
      )}
      <ChampSelect
        nom="mode"
        libelle="Que faire ?"
        defaut="ENTREE"
        options={[
          { valeur: "ENTREE", libelle: "Ajouter des unités (réception)" },
          { valeur: "RETRAIT", libelle: "Retirer des unités (casse, perte…)" },
          { valeur: "INVENTAIRE", libelle: "Corriger : indiquer le stock réel compté" },
        ]}
      />
      <ChampTexte nom="quantite" libelle="Quantité" inputMode="numeric" required placeholder="0" aide="Pour une correction, indiquez le nombre d'unités réellement présentes : le CRM calcule l'écart." />
      <ChampTexte nom="motif" libelle="Motif (facultatif)" placeholder="Réception fournisseur, casse, inventaire…" />
    </DialogueFormulaire>
  );
}

/** Coût unitaire : « prix de touche » (achat) à la Parfumerie Mobile, « coût de production » chez une marque maison. */
const nomCout = (production?: boolean) => (production ? "coût de production" : "prix de touche");

export function NouveauPrixTouche({ espace, referenceId, formats, production }: { production?: boolean; espace: string; referenceId: string; formats: { id: string; libelle: string }[] }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button size="sm" variant="outline">
          <TagIcon /> Nouveau {nomCout(production)}
        </Button>
      }
      titre={`Nouveau ${nomCout(production)}`}
      description={`${production ? "Coût d'un flacon fini, HT" : "Coût d'achat unitaire"}. Il s'applique aux ventes validées à partir de maintenant ; les ventes passées gardent le coût figé à leur validation. 0 € est une valeur connue.`}
      action={(fd) => ajouterPrixTouche(espace, referenceId, fd)}
    >
      <ChampSelect
        nom="formatId"
        libelle="Niveau"
        defaut="REFERENCE"
        options={[{ valeur: "REFERENCE", libelle: "Toute la référence (tous formats)" }, ...formats.map((f) => ({ valeur: f.id, libelle: `Format ${f.libelle} (prioritaire)` }))]}
      />
      <ChampTexte nom="cout" libelle="Coût unitaire (€)" inputMode="decimal" required placeholder="13,00" />
    </DialogueFormulaire>
  );
}

export function ModifierPrixTouche({ espace, prix, production }: { production?: boolean; espace: string; prix: { id: string; coutCents: number } }) {
  return (
    <DialogueFormulaire
      declencheur={<Button size="icon-sm" variant="ghost" aria-label={`Corriger le ${nomCout(production)} ${euros(prix.coutCents)}`}><PencilIcon /></Button>}
      titre={`Corriger le ${nomCout(production)}`}
      description={`Pour une erreur de saisie : la date ne change pas et les ventes déjà faites gardent leur coût. Si le coût a changé, ajoutez plutôt un nouveau ${nomCout(production)}.`}
      action={(fd) => modifierPrixTouche(espace, prix.id, fd)}
    >
      <ChampTexte nom="cout" libelle="Coût unitaire (€)" inputMode="decimal" defaultValue={centsVersSaisie(prix.coutCents)} required />
    </DialogueFormulaire>
  );
}

export function SupprimerPrixTouche({ espace, prix, production }: { production?: boolean; espace: string; prix: { id: string; coutCents: number } }) {
  return (
    <BoutonAction
      variant="ghost"
      size="icon-sm"
      className="text-destructive"
      aria-label={`Supprimer le ${nomCout(production)} ${euros(prix.coutCents)}`}
      action={() => supprimerPrixTouche(espace, prix.id)}
      confirmer={{ titre: `Supprimer ce ${nomCout(production)} ?`, texte: "Le précédent, s'il existe, s'appliquera aux prochaines ventes. Les ventes déjà faites gardent leur coût.", bouton: "Supprimer" }}
    >
      <Trash2Icon />
    </BoutonAction>
  );
}
