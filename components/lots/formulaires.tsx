"use client";

import { useState } from "react";
import { ArrowRightLeftIcon, BanIcon, FlaskConicalIcon, PackagePlusIcon, PlusIcon, TrashIcon, UndoIcon, WrenchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { euros } from "@/lib/argent";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { ErreurChamp, useFormulaire } from "@/components/formulaire";
import { ChoixFormat, type OptionFormat } from "@/components/lots/choix-format";
import {
  amortissementAction,
  annulerAmortissementAction,
  annulerLotAction,
  creerLotAction,
  retirerTesteurAction,
  testeurAction,
  transfererAction,
} from "@/app/actions/lots";

type Ligne = { cle: number; formatId: string; frais: boolean };

/**
 * Frais annexes facultatifs des postes d'une ligne (port, douane…), en
 * montant total pour la ligne. Toujours rendus (masqués tant qu'ils ne sont
 * pas ouverts) pour garder l'alignement des champs entre les lignes.
 */
function FraisAnnexesLigne({ production, ouvert, invalide }: { production: boolean; ouvert: boolean; invalide: boolean }) {
  const postes = production
    ? [
        { nom: "ligneFraisJus", libelle: "Frais sur le jus", aide: "Port, analyse…" },
        { nom: "ligneFraisFlaconnage", libelle: "Frais sur le flaconnage", aide: "Port, casse…" },
        { nom: "ligneFraisAutres", libelle: "Frais étiquette, boîte…", aide: "Port, impression…" },
      ]
    : [{ nom: "ligneFraisAchat", libelle: "Frais sur l'achat", aide: "Port, douane, frais de paiement…" }];
  return (
    <div hidden={!ouvert} className="space-y-2 rounded-lg bg-muted/50 p-2">
      <p className="text-xs text-muted-foreground">Montant total pour cette ligne : il est réparti sur la quantité et ajouté au coût unitaire.</p>
      <div className={production ? "grid grid-cols-1 gap-2 sm:grid-cols-3" : "grid grid-cols-1 gap-2 sm:grid-cols-2"}>
        {postes.map((p) => (
          <label key={p.nom} className="space-y-1 text-xs text-muted-foreground">
            {p.libelle}
            <Input name={p.nom} inputMode="decimal" placeholder="0,00" aria-invalid={invalide || undefined} />
            <span className="block text-[11px]">{p.aide}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function LignesLot({ options, production }: { options: OptionFormat[]; production: boolean }) {
  const [lignes, setLignes] = useState<Ligne[]>([{ cle: 0, formatId: "", frais: false }]);
  const { champs } = useFormulaire();
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Lignes du lot</Label>
        <ErreurChamp nom="lignes" />
      </div>
      {lignes.map((l, i) => (
        <div key={l.cle} className="space-y-2 rounded-xl border p-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <ChoixFormat
                nom="ligneFormat"
                options={options}
                valeur={l.formatId}
                onChange={(id) => setLignes((ls) => ls.map((x) => (x.cle === l.cle ? { ...x, formatId: id } : x)))}
                invalide={!!champs[`ligne-${i}-format`]}
              />
            </div>
            {lignes.length > 1 && (
              <Button type="button" variant="ghost" size="icon" aria-label="Retirer la ligne" onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}>
                <TrashIcon />
              </Button>
            )}
          </div>
          <div className={production ? "grid grid-cols-2 gap-2 sm:grid-cols-4" : "grid grid-cols-2 gap-2"}>
            <label className="space-y-1 text-xs text-muted-foreground">
              Quantité
              <Input name="ligneQuantite" inputMode="numeric" placeholder="20" aria-invalid={!!champs[`ligne-${i}-quantite`] || undefined} />
            </label>
            {production ? (
              <>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Jus / unité
                  <Input name="ligneJus" inputMode="decimal" placeholder="6,10" aria-invalid={!!champs[`ligne-${i}-cout`] || undefined} />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Flaconnage / unité
                  <Input name="ligneFlaconnage" inputMode="decimal" placeholder="1,06" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Étiquette, boîte… / unité
                  <Input name="ligneAutres" inputMode="decimal" placeholder="1,68" />
                </label>
              </>
            ) : (
              <label className="space-y-1 text-xs text-muted-foreground">
                Prix d&apos;achat unitaire
                <Input name="ligneAchat" inputMode="decimal" placeholder="74,00" aria-invalid={!!champs[`ligne-${i}-cout`] || undefined} />
              </label>
            )}
          </div>
          {!l.frais && !champs[`ligne-${i}-frais`] && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setLignes((ls) => ls.map((x) => (x.cle === l.cle ? { ...x, frais: true } : x)))}>
              <PlusIcon /> Frais annexes
            </Button>
          )}
          <FraisAnnexesLigne production={production} ouvert={l.frais || !!champs[`ligne-${i}-frais`]} invalide={!!champs[`ligne-${i}-frais`]} />
          <ErreurChamp nom={`ligne-${i}-format`} />
          <ErreurChamp nom={`ligne-${i}-quantite`} />
          <ErreurChamp nom={`ligne-${i}-cout`} />
          <ErreurChamp nom={`ligne-${i}-frais`} />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => setLignes((ls) => [...ls, { cle: Date.now(), formatId: "", frais: false }])}>
        <PlusIcon /> Ajouter une ligne
      </Button>
    </div>
  );
}

export function NouveauLot({ espace, options, aujourdhui }: { espace: string; options: OptionFormat[]; aujourdhui: string }) {
  const production = espace !== "pm";
  return (
    <DialogueFormulaire
      large
      declencheur={<Button><PackagePlusIcon /> {production ? "Nouvelle série" : "Nouvelle commande"}</Button>}
      titre={production ? "Nouvelle série de production" : "Nouvelle commande de produits finis"}
      description={
        production
          ? "Coûts unitaires de la série : jus, flaconnage, étiquettes et boîtes, avec si besoin les frais annexes de chaque poste. Les frais communs (façonnage de série, transport) sont répartis sur les lignes au prorata de leur valeur."
          : "Produits finis achetés : prix d'achat unitaire par format, avec si besoin ses frais annexes. Les frais communs (transport, douane) sont répartis sur les lignes au prorata de leur valeur."
      }
      action={(fd) => creerLotAction(espace, fd)}
      libelleEnvoi="Réceptionner le lot"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <ChampTexte nom="dateLot" libelle="Date de réception" type="date" defaultValue={aujourdhui} max={aujourdhui} required aide="Fixe l'ordre d'écoulement (le plus ancien d'abord)." />
        <ChampTexte nom="fournisseur" libelle={production ? "Atelier / fournisseur du jus" : "Fournisseur"} placeholder={production ? "Ex. Atelier de Grasse" : "Ex. Distributeur Oman Luxury"} />
        <ChampTexte nom="frais" libelle="Frais communs du lot" inputMode="decimal" placeholder="0,00" aide={production ? "Façonnage de série, transport…" : "Transport, douane…"} />
      </div>
      <LignesLot options={options} production={production} />
      <ChampZoneTexte nom="note" libelle="Note" rows={2} placeholder="Référence de commande, remarque…" />
    </DialogueFormulaire>
  );
}

export function AnnulerLot({ espace, lotId, numero }: { espace: string; lotId: string; numero: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="ghost" size="icon" aria-label={`Annuler le lot ${numero}`}><BanIcon /></Button>}
      titre={`Annuler le lot ${numero}`}
      description="Possible seulement si aucune unité n'a été vendue ou utilisée. Les unités du lot sortent du stock."
      action={(fd) => annulerLotAction(espace, lotId, fd)}
      libelleEnvoi="Confirmer l'annulation"
      varianteEnvoi="destructive"
    >
      <ChampTexte nom="motif" libelle="Motif" required placeholder="Ex. saisie en double" />
    </DialogueFormulaire>
  );
}

export function TransfertMarque({ options, aujourdhui }: { options: OptionFormat[]; aujourdhui: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="outline"><ArrowRightLeftIcon /> Transfert Maya / Amari</Button>}
      titre="Transfert depuis une marque maison"
      description="Les unités sortent du stock de Maison Maya ou d'Amari et entrent dans celui de la Parfumerie Mobile au coût de revient de leur série (le plus ancien d'abord). Le parfum est ajouté au catalogue au premier transfert."
      action={transfererAction}
      libelleEnvoi="Transférer"
    >
      <div className="space-y-2">
        <Label>Parfum</Label>
        <ChoixFormat nom="formatSourceId" options={options} />
        <ErreurChamp nom="formatSourceId" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChampTexte nom="quantite" libelle="Quantité" inputMode="numeric" required placeholder="12" />
        <ChampTexte nom="dateLot" libelle="Date du transfert" type="date" defaultValue={aujourdhui} max={aujourdhui} required />
      </div>
      <ChampZoneTexte nom="note" libelle="Note" rows={2} />
    </DialogueFormulaire>
  );
}

export type OptionTesteur = OptionFormat & { coutCents: number | null; coutSource: string };

export function NouveauTesteur({ espace, options, aujourdhui }: { espace: string; options: OptionTesteur[]; aujourdhui: string }) {
  const [formatId, setFormatId] = useState("");
  const choisi = options.find((o) => o.id === formatId);
  return (
    <DialogueFormulaire
      declencheur={<Button><FlaskConicalIcon /> Mettre un testeur</Button>}
      titre="Mettre en place un testeur"
      description={
        espace === "pm"
          ? "Une unité sort du stock. Son coût à amortir est son prix d'achat : celui du lot dont elle sort, sinon le prix de touche de la référence."
          : "Une unité sort du stock. Son coût à amortir est le coût de production du produit fini : celui de sa série (jus, flaconnage, façonnage…), sinon le coût de revient calculé."
      }
      action={(fd) => testeurAction(espace, fd)}
    >
      <div className="space-y-2">
        <Label>Parfum et format</Label>
        <ChoixFormat nom="formatId" options={options} valeur={formatId} onChange={setFormatId} />
        <ErreurChamp nom="formatId" />
      </div>
      <div className="crm-cout-testeur" data-inconnu={(choisi && choisi.coutCents === null) || undefined} aria-live="polite">
        <span>Coût à amortir</span>
        {choisi ? (
          <>
            <strong>{choisi.coutCents === null ? "Inconnu" : euros(choisi.coutCents)}</strong>
            <small>{choisi.coutSource}</small>
          </>
        ) : (
          <small>Choisissez un parfum : le coût est calculé automatiquement.</small>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChampTexte nom="date" libelle="Mise en place le" type="date" defaultValue={aujourdhui} max={aujourdhui} required />
        <ChampTexte nom="emplacement" libelle="Emplacement" placeholder="Ex. Camion, présentoir boutique" />
      </div>
      <ChampZoneTexte nom="note" libelle="Note" rows={2} />
    </DialogueFormulaire>
  );
}

export function RetirerTesteur({ espace, id, libelle, aujourdhui, depuis, vide }: { espace: string; id: string; libelle: string; aujourdhui: string; depuis: string; vide?: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button variant={vide ? "default" : "outline"} size="sm" aria-label={`Testeur ${libelle} fini`}>
          <UndoIcon /> Fini
        </Button>
      }
      titre={`Testeur ${libelle} fini`}
      description="Le testeur est vide (décantes et essais des clients) ou abîmé. Son coût reste à couvrir par les ventes de la référence s'il n'est pas encore amorti."
      action={(fd) => retirerTesteurAction(espace, id, fd)}
      libelleEnvoi="Valider"
    >
      <ChampTexte nom="date" libelle="Fini le" type="date" defaultValue={aujourdhui} min={depuis} max={aujourdhui} required />
      <ChampCase nom="remettre" libelle="En mettre un neuf du même parfum" aide="Une unité sort du stock et devient le nouveau testeur, au même emplacement." defaut />
    </DialogueFormulaire>
  );
}

export function NouvelAmortissement({ espace, postes, aujourdhui }: { espace: string; postes: { id: string; libelle: string }[]; aujourdhui: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button><WrenchIcon /> Nouvel amortissement</Button>}
      titre="Nouvel amortissement"
      description="Investissement de la Parfumerie Mobile à rembourser par la marge des ventes Amari (prix − coût des séries). Les amortissements se remplissent dans l'ordre de leur date de début, après les testeurs de la référence vendue."
      action={(fd) => amortissementAction(espace, fd)}
    >
      <ChampTexte nom="libelle" libelle="Libellé" required placeholder="Ex. Achat du camion, aménagement, création du CRM" />
      <div className="grid gap-3 sm:grid-cols-2">
        <ChampTexte nom="montant" libelle="Montant à amortir" inputMode="decimal" required placeholder="4 800,00" />
        <ChampTexte nom="dateDebut" libelle="Début" type="date" defaultValue={aujourdhui} required aide="Seules les ventes à partir de cette date le remboursent." />
      </div>
      {postes.length > 0 && (
        <ChampSelect nom="posteId" libelle="Poste" defaut="aucun" options={[{ valeur: "aucun", libelle: "Sans poste" }, ...postes.map((p) => ({ valeur: p.id, libelle: p.libelle }))]} />
      )}
      <ChampZoneTexte nom="note" libelle="Note" rows={2} placeholder="Facture, prestataire, détail des travaux…" />
    </DialogueFormulaire>
  );
}

export function AnnulerAmortissement({ espace, id, libelle }: { espace: string; id: string; libelle: string }) {
  return (
    <DialogueFormulaire
      declencheur={<Button variant="ghost" size="icon" aria-label={`Annuler ${libelle}`}><BanIcon /></Button>}
      titre={`Annuler « ${libelle} »`}
      description="L'amortissement sort du suivi ; la marge qu'il recevait passe aux suivants."
      action={(fd) => annulerAmortissementAction(espace, id, fd)}
      libelleEnvoi="Confirmer l'annulation"
      varianteEnvoi="destructive"
    >
      <ChampTexte nom="motif" libelle="Motif" required placeholder="Ex. saisie en double" />
    </DialogueFormulaire>
  );
}
