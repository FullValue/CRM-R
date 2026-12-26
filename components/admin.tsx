"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { LinkIcon, PencilIcon, PlusIcon, PowerIcon, RefreshCwIcon, PlugZapIcon, SendIcon, CheckIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { DialogueFormulaire } from "@/components/dialogue-formulaire";
import { ChampCase, ChampSelect, ChampTexte } from "@/components/champs";
import { BoutonEnvoi, ErreurChamp, Formulaire } from "@/components/formulaire";
import { ESPACES, LISTE_ESPACES } from "@/lib/domaine";
import { BoutonAction as BoutonConfirme } from "@/components/fidelite/gestes";
import { actionShopify, basculerActivation, enregistrerBoutique, enregistrerReglages, enregistrerUtilisateur, lierFormat, resoudreOperation, supprimerUtilisateur } from "@/app/actions/admin";
import type { Resultat } from "@/lib/services/resultat";
import { PLANIFICATION_LIVRAISONS } from "@/lib/mode";
import { enregistrerPin } from "@/app/actions/pin";

type U = { id: string; nom: string; email: string; role: string; gestionnaire: boolean; prixModifiable: boolean; espaces: string[] };

export function EditerUtilisateur({ u, variante = "default" }: { u?: U; variante?: "default" | "outline" }) {
  return (
    <DialogueFormulaire
      declencheur={
        u ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Modifier ${u.nom}`}>
            <PencilIcon />
          </Button>
        ) : (
          <Button variant={variante}>
            <PlusIcon /> Nouveau collaborateur
          </Button>
        )
      }
      titre={u ? `Modifier ${u.nom}` : "Nouveau collaborateur"}
      description="Le collaborateur se connecte avec son adresse e-mail et ce mot de passe. Un vendeur n'accède qu'au formulaire de vente et à ses saisies ; un administrateur, aux espaces cochés. Toute modification ferme les sessions ouvertes du compte."
      action={(fd) => enregistrerUtilisateur(u?.id ?? null, fd)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ChampTexte nom="nom" libelle="Nom" defaultValue={u?.nom} required />
        <ChampTexte nom="email" libelle="Adresse e-mail" type="email" defaultValue={u?.email} required />
        <ChampSelect
          nom="role"
          libelle="Rôle"
          defaut={u?.role ?? "VENDEUR"}
          options={[
            { valeur: "VENDEUR", libelle: "Vendeur" },
            { valeur: "ADMIN", libelle: "Administrateur habilité" },
          ]}
        />
        <ChampTexte nom="motDePasse" libelle={u ? "Nouveau mot de passe (facultatif)" : "Mot de passe initial"} type="password" autoComplete="new-password" aide="10 caractères minimum." />
      </div>
      <FieldSet>
        <FieldLegend variant="label">Espaces attribués</FieldLegend>
        <div className="flex flex-wrap gap-4">
          {LISTE_ESPACES.map((e) => (
            <Field key={e} orientation="horizontal" className="w-auto">
              <Checkbox id={`espace-${e}`} name={`espace-${e}`} defaultChecked={u ? u.espaces.includes(e) : e === "pm"} />
              <FieldLabel htmlFor={`espace-${e}`} className="font-normal">
                {ESPACES[e].nom}
              </FieldLabel>
            </Field>
          ))}
        </div>
        <FieldDescription>Le vendeur est affecté à la Parfumerie Mobile par défaut (D05).</FieldDescription>
        <ErreurChamp nom="espaces" />
      </FieldSet>
      <ChampCase nom="gestionnaire" libelle="Administrateur désigné (comptes, réglages, liaisons Shopify)" defaut={u?.gestionnaire} />
      <ChampCase nom="prixModifiable" libelle="Peut modifier le prix unitaire à la saisie" defaut={u?.prixModifiable} />
    </DialogueFormulaire>
  );
}

function BoutonAction({ libelle, icone, executer, variante = "outline" }: { libelle: string; icone: React.ReactNode; executer: () => Promise<Resultat>; variante?: React.ComponentProps<typeof Button>["variant"] }) {
  const [enCours, demarrer] = useTransition();
  return (
    <Button
      variant={variante}
      size="sm"
      disabled={enCours}
      onClick={() =>
        demarrer(async () => {
          const r = await executer();
          if (r.ok) toast.success(r.message ?? "Fait.");
          else toast.error(r.message);
        })
      }
    >
      {enCours ? <Spinner /> : icone}
      {libelle}
    </Button>
  );
}

export function ActivationUtilisateur({ id, actif }: { id: string; actif: boolean }) {
  return <BoutonAction libelle={actif ? "Désactiver" : "Réactiver"} icone={<PowerIcon />} variante={actif ? "ghost" : "outline"} executer={() => basculerActivation(id)} />;
}

export function SupprimerUtilisateur({ id, nom }: { id: string; nom: string }) {
  return (
    <BoutonConfirme variant="ghost" size="icon-sm" className="text-destructive" aria-label={`Supprimer le compte ${nom}`} title="Supprimer" action={() => supprimerUtilisateur(id)} confirmer={{ titre: `Supprimer le compte de ${nom} ?`, texte: "Possible seulement si aucune vente ne porte son nom. Sinon, désactivez-le : l'accès est coupé aussitôt.", bouton: "Supprimer le compte" }}>
      <Trash2Icon />
    </BoutonConfirme>
  );
}

export function FormulaireReglages({ valeurs }: { valeurs: Record<string, string> }) {
  return (
    <Formulaire action={enregistrerReglages} className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <ChampSelect
          nom="stock.politique"
          libelle="Stock insuffisant (D03)"
          defaut={valeurs["stock.politique"]}
          options={[
            { valeur: "BLOQUER", libelle: "Bloquer la sortie (proposé)" },
            { valeur: "AUTORISER", libelle: "Autoriser un stock négatif" },
          ]}
          aide="Les ventes concurrentes sur le dernier article sont départagées côté serveur."
        />
        <ChampSelect
          nom="vente.base_montants"
          libelle="Base des montants (D06)"
          defaut={valeurs["vente.base_montants"]}
          options={[
            { valeur: "TTC", libelle: "TTC" },
            { valeur: "HT", libelle: "HT" },
          ]}
          aide="Même convention pour prix, prix de touche et marges ; affichée sur chaque vue."
        />
        <ChampSelect
          nom="vente.zone_obligatoire"
          libelle="Zone de vente (D09)"
          defaut={valeurs["vente.zone_obligatoire"]}
          options={[
            { valeur: "NON", libelle: "« Zone non renseignée » autorisée" },
            { valeur: "OUI", libelle: "Zone obligatoire" },
          ]}
        />
        <ChampTexte nom="whatsapp.numero" libelle="Numéro WhatsApp (D10)" defaultValue={valeurs["whatsapp.numero"]} placeholder="+33 6 12 34 56 78" />
        {PLANIFICATION_LIVRAISONS && <>
        <ChampTexte nom="whatsapp.delai_jours" libelle="Délai minimal avant livraison (jours)" inputMode="numeric" defaultValue={valeurs["whatsapp.delai_jours"]} />
        <ChampTexte nom="whatsapp.horizon_jours" libelle="Horizon des créneaux proposés (jours)" inputMode="numeric" defaultValue={valeurs["whatsapp.horizon_jours"]} />
        </>}
      </div>
      <BoutonEnvoi>Enregistrer les réglages</BoutonEnvoi>
    </Formulaire>
  );
}

export function ConfigurerBoutique({ b }: { b: { id: string; nom: string; domaine: string | null; emplacementId: string | null; droitEcriture: boolean; clientId: string | null; aSecret: boolean; aJetonPermanent: boolean } }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button variant="outline" size="sm">
          <PlugZapIcon /> Configurer
        </Button>
      }
      titre={`Connexion · ${b.nom}`}
      description="App créée dans le Dev Dashboard de la même organisation Shopify que la boutique, installée sur la boutique, droits read_products, read_inventory et read_locations. Le CRM obtient lui-même un jeton de 24 h et le renouvelle. Le secret est chiffré côté serveur et jamais réaffiché."
      action={(fd) => enregistrerBoutique(b.id, fd)}
    >
      <ChampTexte nom="domaine" libelle="Domaine" defaultValue={b.domaine ?? ""} placeholder="boutique.myshopify.com" />
      <ChampTexte nom="clientId" libelle="Client ID de l'app" defaultValue={b.clientId ?? ""} autoComplete="off" />
      <ChampTexte nom="clientSecret" libelle="Secret client" type="password" autoComplete="off" placeholder={b.aSecret ? "•••••••• (inchangé si vide)" : "Secret de l'app"} />
      <ChampTexte nom="emplacementId" libelle="Emplacement suivi" defaultValue={b.emplacementId ?? ""} placeholder="gid://shopify/Location/123456789" />
      <ChampTexte
        nom="jeton"
        libelle="Ou jeton permanent d'une ancienne app personnalisée"
        type="password"
        autoComplete="off"
        placeholder={b.aJetonPermanent ? "•••••••• (inchangé si vide)" : "shpat_… (facultatif)"}
        aide="Uniquement pour une app créée dans l'admin Shopify avant leur fin. Ne collez pas un jeton de 24 h : il cesserait de fonctionner le lendemain."
      />
      <ChampCase nom="droitEcriture" libelle="Envoyer les ajustements de stock terrain à Shopify" defaut={b.droitEcriture} aide="Sans ce droit, les sorties restent « stock à synchroniser » et se rapprochent manuellement." />
    </DialogueFormulaire>
  );
}

export function ActionsBoutique({ id }: { id: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <BoutonAction libelle="Tester" icone={<PlugZapIcon />} executer={() => actionShopify(id, "tester")} />
      <BoutonAction libelle="Rapprocher par SKU" icone={<RefreshCwIcon />} executer={() => actionShopify(id, "rapprocher")} />
      <BoutonAction libelle="Envoyer la file" icone={<SendIcon />} executer={() => actionShopify(id, "file")} />
    </div>
  );
}

export function LierFormat({ f }: { f: { id: string; sku: string; shopifyVariantId: string | null; shopifyInventoryItemId: string | null } }) {
  return (
    <DialogueFormulaire
      declencheur={
        <Button variant="ghost" size="icon-sm" aria-label={`Lier ${f.sku}`}>
          <LinkIcon />
        </Button>
      }
      titre={`Liaison Shopify · ${f.sku}`}
      description="Choix manuel pour un SKU ambigu ou absent. Videz les deux champs pour dissocier : ventes et mouvements passés sont conservés."
      action={(fd) => lierFormat(f.id, fd)}
    >
      <ChampTexte nom="variantId" libelle="Variante" defaultValue={f.shopifyVariantId ?? ""} placeholder="gid://shopify/ProductVariant/…" />
      <ChampTexte nom="inventoryItemId" libelle="Article de stock" defaultValue={f.shopifyInventoryItemId ?? ""} placeholder="gid://shopify/InventoryItem/…" />
    </DialogueFormulaire>
  );
}

export function ResoudreOperation({ id }: { id: string }) {
  return (
    <div className="flex gap-1">
      <BoutonAction libelle="Appliquée" icone={<CheckIcon />} executer={() => resoudreOperation(id, "appliquee")} variante="ghost" />
      <BoutonAction libelle="Rejouer" icone={<RotateCcwIcon />} executer={() => resoudreOperation(id, "rejouer")} variante="ghost" />
    </div>
  );
}

/** Code PIN d'une partie (direction ou espace) : définir, changer ou retirer. */
export function CodePin({ zone, nom, defini }: { zone: string; nom: string; defini: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <div className="font-medium">{nom}</div>
        <div className={defini ? "text-xs text-muted-foreground" : "text-xs font-medium text-amber-700"}>
          {defini ? "Protégée par un code PIN" : "Aucun code : ouverte à tout administrateur autorisé"}
        </div>
      </div>
      <div className="flex gap-2">
        <DialogueFormulaire
          declencheur={<Button variant={defini ? "outline" : "default"} size="sm">{defini ? "Changer le code" : "Définir un code"}</Button>}
          titre={`Code PIN · ${nom}`}
          description="De 4 à 8 chiffres. Il est demandé à chaque arrivée dans cette partie depuis une autre. Transmettez-le de vive voix : il n'est jamais réaffiché."
          action={(fd) => enregistrerPin(zone, fd)}
        >
          <ChampTexte nom="pin" libelle="Nouveau code" type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} required />
          <ChampTexte nom="confirmation" libelle="Confirmer le code" type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} required />
        </DialogueFormulaire>
        {defini && (
          <DialogueFormulaire
            declencheur={<Button variant="ghost" size="sm">Retirer</Button>}
            titre={`Retirer le code · ${nom}`}
            description="La partie ne sera plus protégée par un code : seuls les comptes autorisés y accéderont, sans code."
            action={(fd) => { fd.set("retirer", "1"); return enregistrerPin(zone, fd); }}
            libelleEnvoi="Retirer le code"
            varianteEnvoi="destructive"
          >
            <span />
          </DialogueFormulaire>
        )}
      </div>
    </div>
  );
}
