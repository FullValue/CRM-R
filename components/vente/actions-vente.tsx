"use client";

import { BanIcon, CalendarCheckIcon, PencilIcon, Trash2Icon, WalletIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte, ChampZoneTexte } from "@/components/champs";
import { FieldSeparator } from "@/components/ui/field";
import { ErreurChamp } from "@/components/formulaire";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { centsVersSaisie, euros } from "@/lib/argent";
import { CANAUX, MOYENS_PAIEMENT, MOYENS_PAIEMENT_PROPOSES } from "@/lib/domaine";
import { annulerVenteAction, corrigerVenteAction, livraisonAction, modifierReglementAction, reglerVenteAction, supprimerVenteAction } from "@/app/actions/ventes";

type LigneV = { id: string; referenceLibelle: string; formatLibelle: string; quantite: number; prixUnitaireCents: number; coutUnitaireCents: number | null; typeVente?: string | null };

export function CorrigerVente({
  vente,
  zones,
  aujourdhui,
  espace = "pm",
  compact,
}: {
  espace?: string;
  compact?: boolean;
  vente: { id: string; canal: string; client: string; commentaire: string | null; dateVente: string; zoneId: string | null; coutCommandeCents: number | null; lignes: LigneV[] };
  zones: { id: string; libelle: string }[];
  aujourdhui: string;
}) {
  return (
    <DialogueFormulaire
      large
      declencheur={
        compact ? (
          <Button variant="ghost" size="icon" aria-label="Modifier la vente" title="Modifier">
            <PencilIcon />
          </Button>
        ) : (
          <Button variant="outline">
            <PencilIcon /> Modifier
          </Button>
        )
      }
      titre="Modifier la vente"
      description="Le journal, les totaux, le fonds de roulement et le stock suivent la modification."
      action={(fd) => corrigerVenteAction(vente.id, fd, espace)}
      libelleEnvoi="Enregistrer"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="client" libelle="Client" defaultValue={vente.client} required />
        <ChampTexte nom="dateVente" libelle="Date de vente" type="date" max={aujourdhui} defaultValue={vente.dateVente} required />
        {vente.canal === "SHOPIFY" ? (
          <ChampTexte nom="canalAffiche" libelle="Canal" defaultValue={CANAUX.SHOPIFY} readOnly aide="Commande du site : le canal ne se change pas." />
        ) : (
          <ChampSelect nom="canal" libelle="Canal" defaut={vente.canal} options={Object.entries(CANAUX).filter(([v]) => v !== "SHOPIFY").map(([valeur, libelle]) => ({ valeur, libelle }))} />
        )}
        {espace === "pm" && <ChampSelect nom="zoneId" libelle="Zone" defaut={vente.zoneId ?? "aucune"} options={[{ valeur: "aucune", libelle: "Zone non renseignée" }, ...zones.map((z) => ({ valeur: z.id, libelle: z.libelle }))]} />}
        <ChampTexte nom="coutCommande" libelle="Prix de touche de commande (€)" inputMode="decimal" defaultValue={centsVersSaisie(vente.coutCommandeCents)} aide="Vide = coûts unitaires des lignes." />
      </div>
      <FieldSeparator className="my-0">Lignes</FieldSeparator>
      {vente.lignes.length > 1 && <p className="text-sm text-muted-foreground">Mettez la quantité à 0 pour retirer un article de la vente.</p>}
      <div className="space-y-3">
        {vente.lignes.map((l) => (
          <div key={l.id} className="grid grid-cols-3 items-end gap-2 text-sm sm:grid-cols-[1fr_70px_90px_90px]">
            <input type="hidden" name="ligneId" value={l.id} />
            <div className="col-span-3 sm:col-span-1 sm:pb-2">
              {l.referenceLibelle} <span className="text-muted-foreground">{l.formatLibelle}</span>
            </div>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Qté</span>
              {/* Une décante se corrige en prix ; à 0, elle sort de la vente. */}
              <Input name={`quantite-${l.id}`} inputMode="numeric" defaultValue={l.quantite} />
              <ErreurChamp nom={`quantite-${l.id}`} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Prix unit.</span>
              <Input name={`prix-${l.id}`} inputMode="decimal" defaultValue={centsVersSaisie(l.prixUnitaireCents)} />
              <ErreurChamp nom={`prix-${l.id}`} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Coût unit.</span>
              <Input name={`cout-${l.id}`} inputMode="decimal" defaultValue={centsVersSaisie(l.coutUnitaireCents)} placeholder="Absent" />
              <ErreurChamp nom={`cout-${l.id}`} />
            </label>
          </div>
        ))}
      </div>
      <ChampCase nom="repercuterStock" libelle="Répercuter les écarts de quantité sur le stock" aide="Décochez si l'écart ne correspond à aucun mouvement physique (erreur de saisie sans sortie réelle)." defaut />
      <ChampZoneTexte nom="commentaire" libelle="Commentaire" defaultValue={vente.commentaire ?? ""} rows={2} />
      <ChampTexte nom="motif" libelle="Motif de la modification" required placeholder="Ex. remise accordée, erreur de quantité" />
    </DialogueFormulaire>
  );
}

export function AnnulerVente({ venteId, reglee, montantCents, espace = "pm", compact }: { venteId: string; reglee: boolean; montantCents: number; espace?: string; compact?: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={
        compact ? (
          <Button variant="ghost" size="icon" aria-label="Annuler la vente" title="Annuler">
            <BanIcon />
          </Button>
        ) : (
          <Button variant="outline">
            <BanIcon /> Annuler la vente
          </Button>
        )
      }
      titre="Annuler la vente"
      description="La vente reste identifiable dans le journal et sort des totaux. Le stock n'est remis à jour que si l'article est restitué ou n'est jamais sorti."
      action={(fd) => annulerVenteAction(venteId, fd, espace)}
      libelleEnvoi="Confirmer l'annulation"
      varianteEnvoi="destructive"
    >
      <ChampTexte nom="motif" libelle="Motif" required placeholder="Ex. article restitué, erreur de saisie" />
      <ChampCase nom="retourStock" libelle="Remettre les articles en stock" aide="Cochez seulement en cas de restitution physique ou si l'article n'est jamais sorti." />
      {reglee && (
        <>
          <Alert>
            <AlertDescription>
              Cette vente était réglée : l&apos;annuler la rembourse ({euros(montantCents)}). Le remboursement entre dans le fonds de roulement à la date d&apos;aujourd&apos;hui ; l&apos;encaissement d&apos;origine reste à sa date.
            </AlertDescription>
          </Alert>
        </>
      )}
    </DialogueFormulaire>
  );
}

/** Suppression définitive : pour une erreur de saisie. Une vente réelle remboursée s'annule. */
export function SupprimerVente({ vente, espace = "pm", compact }: { vente: { id: string; numero: string; client: string; statut: string; canal: string; montantCents: number; regleeLe: string | null }; espace?: string; compact?: boolean }) {
  const site = vente.canal === "SHOPIFY";
  return (
    <DialogueFormulaire
      declencheur={
        compact ? (
          <Button variant="ghost" size="icon" className="text-destructive" aria-label="Supprimer la vente" title="Supprimer">
            <Trash2Icon />
          </Button>
        ) : (
          <Button variant="destructive">
            <Trash2Icon /> Supprimer
          </Button>
        )
      }
      titre={`Supprimer la vente ${vente.numero} ?`}
      description={`${vente.client} · ${euros(vente.montantCents)}. Elle disparaît du journal et des totaux${vente.regleeLe ? ", et son encaissement est retiré du fonds de roulement" : ""}. C'est définitif. Pour un client remboursé, passez plutôt par « Annuler la vente » sur la fiche : le remboursement reste tracé.`}
      action={(fd) => supprimerVenteAction(vente.id, fd, espace, !compact)}
      libelleEnvoi="Supprimer"
      varianteEnvoi="destructive"
    >
      {vente.statut === "ANNULEE" ? (
        <p className="text-sm text-muted-foreground">Vente déjà annulée : le stock ne bouge pas.</p>
      ) : (
        <ChampCase
          nom="retourStock"
          libelle="Remettre les articles en stock"
          aide={site ? "Commande du site : cochez seulement si l'article n'est pas parti." : "Décochez si les articles sont vraiment partis."}
          defaut={!site}
        />
      )}
    </DialogueFormulaire>
  );
}

/** Boutons d'une ligne du journal, identiques dans tous les espaces. Sur téléphone : modifier et supprimer, le reste est sur la fiche. */
export function ActionsJournal({ vente, zones = [], aujourdhui, espace }: {
  vente: React.ComponentProps<typeof CorrigerVente>["vente"] & React.ComponentProps<typeof SupprimerVente>["vente"] & { moyenPaiement: string | null };
  zones?: { id: string; libelle: string }[];
  aujourdhui: string;
  espace: string;
}) {
  return (
    <div className="flex justify-end">
      {vente.statut === "CONFIRMEE" && (
        <>
          <CorrigerVente vente={vente} zones={zones} aujourdhui={aujourdhui} espace={espace} compact />
          <span className="flex max-sm:hidden">
            {vente.regleeLe
              ? <ModifierReglement venteId={vente.id} dateVente={vente.dateVente} regleeLe={vente.regleeLe} moyen={vente.moyenPaiement} aujourdhui={aujourdhui} espace={espace} compact />
              : <ReglerVente venteId={vente.id} dateVente={vente.dateVente} aujourdhui={aujourdhui} espace={espace} compact />}
            <AnnulerVente venteId={vente.id} reglee={!!vente.regleeLe} montantCents={vente.montantCents} espace={espace} compact />
          </span>
        </>
      )}
      <SupprimerVente vente={vente} espace={espace} compact />
    </div>
  );
}

export function ReglerVente({ venteId, dateVente, aujourdhui, espace = "pm", compact }: { venteId: string; dateVente: string; aujourdhui: string; espace?: string; compact?: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={
        compact ? (
          <Button variant="ghost" size="icon" aria-label="Enregistrer le règlement" title="Enregistrer le règlement">
            <WalletIcon />
          </Button>
        ) : (
          <Button variant="outline">
            <WalletIcon /> Enregistrer le règlement
          </Button>
        )
      }
      titre="Règlement de la vente"
      description="L'encaissement entre dans le fonds de roulement à sa date de règlement."
      action={(fd) => reglerVenteAction(venteId, fd, espace)}
    >
      <ChampTexte nom="date" libelle="Date de règlement" type="date" defaultValue={aujourdhui} min={dateVente} max={aujourdhui} required />
      <ChampSelect nom="moyen" libelle="Moyen de paiement" defaut="aucun" options={optionsMoyen(null)} />
    </DialogueFormulaire>
  );
}

/** Moyens proposés ; celui déjà enregistré reste au choix même s'il n'est plus accepté. */
function optionsMoyen(actuel: string | null) {
  const cles: string[] = [...MOYENS_PAIEMENT_PROPOSES];
  if (actuel && !cles.includes(actuel)) cles.push(actuel);
  return [{ valeur: "aucun", libelle: "Non précisé" }, ...cles.map((c) => ({ valeur: c, libelle: MOYENS_PAIEMENT[c as keyof typeof MOYENS_PAIEMENT] ?? c }))];
}

/** Correction d'un règlement déjà enregistré : date, moyen, ou retour à « non réglée ». */
export function ModifierReglement({ venteId, dateVente, regleeLe, moyen, aujourdhui, espace = "pm", compact }: { venteId: string; dateVente: string; regleeLe: string; moyen: string | null; aujourdhui: string; espace?: string; compact?: boolean }) {
  return (
    <DialogueFormulaire
      declencheur={
        compact ? (
          <Button variant="ghost" size="icon" aria-label="Modifier le règlement" title="Modifier le règlement">
            <WalletIcon />
          </Button>
        ) : (
          <Button variant="outline">
            <WalletIcon /> Modifier le règlement
          </Button>
        )
      }
      titre="Modifier le règlement"
      action={(fd) => modifierReglementAction(venteId, fd, espace)}
    >
      <ChampTexte nom="date" libelle="Date de règlement" type="date" defaultValue={regleeLe} min={dateVente} max={aujourdhui} required />
      <ChampSelect nom="moyen" libelle="Moyen de paiement" defaut={moyen ?? "aucun"} options={optionsMoyen(moyen)} />
      <ChampCase nom="nonReglee" libelle="Cette vente n'a pas été réglée" aide="L'encaissement est retiré ; vous pourrez l'enregistrer plus tard." />
    </DialogueFormulaire>
  );
}

export function LivraisonVente({
  vente,
}: {
  vente: { id: string; livraisonEtat: string; livraisonDate: string | null; livraisonCreneau: string | null; livraisonVille: string | null; livraisonEffective: string | null };
}) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button variant="outline">
          <CalendarCheckIcon /> Livraison
        </Button>
      }
      titre="Livraison associée"
      description="La date de livraison est distincte de la date de vente : les classements journaliers restent sur la date de vente."
      action={(fd) => livraisonAction(vente.id, fd)}
    >
      <ChampSelect
        nom="etat"
        libelle="État"
        defaut={vente.livraisonEtat}
        options={[
          { valeur: "AUCUNE", libelle: "Aucune livraison" },
          { valeur: "PREFERENCE", libelle: "Préférence du client (non confirmée)" },
          { valeur: "CONFIRMEE", libelle: "Créneau confirmé" },
          { valeur: "LIVREE", libelle: "Livrée" },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="date" libelle="Date planifiée" type="date" defaultValue={vente.livraisonDate ?? ""} />
        <ChampTexte nom="creneau" libelle="Créneau" defaultValue={vente.livraisonCreneau ?? ""} placeholder="15:00-17:00" />
        <ChampTexte nom="ville" libelle="Ville de livraison" defaultValue={vente.livraisonVille ?? ""} />
        <ChampTexte nom="effective" libelle="Date effective (si livrée)" type="date" defaultValue={vente.livraisonEffective ?? ""} />
      </div>
    </DialogueFormulaire>
  );
}
