"use client";

import { useState, useTransition } from "react";
import { CheckIcon, ScanLineIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { lireCarteAction } from "@/app/actions/fidelite";
import type { CarteScannee } from "@/lib/fidelite/cartes";
import { dansPhrase, avancer, pointsPourMontant } from "@/lib/fidelite/parcours";
import { euros } from "@/lib/argent";
import { CadeauxARemettre } from "./cadeaux-a-remettre";
import { LecteurCarte } from "./lecteur-carte";

const gains = (carte: CarteScannee, totalCents: number) => {
  const gagnes = pointsPourMontant(totalCents, carte.pointsParEuro);
  const deja = new Set(carte.paliers.filter((p) => p.points <= carte.points).map((p) => `1:${p.id}`));
  const apres = avancer({ total: carte.points, base: 0, tour: 1 }, gagnes, carte.paliers);
  return { gagnes, apres: apres.total - apres.base, cadeaux: apres.acquis.filter((a) => !deja.has(`${a.tour}:${a.palier.id}`)).map((a) => a.palier.libelle) };
};

/**
 * Carte de fidélité dans une vente : scanner juste avant de confirmer, vérifier
 * le client et ses points, valider. Les points partent avec la vente, calculés
 * sur son montant final.
 */
export function ScanVente({ carte, totalCents, ouvert, onOuvert, onChange }: {
  carte: CarteScannee | null;
  totalCents: number;
  ouvert: boolean;
  onOuvert: (v: boolean) => void;
  onChange: (c: CarteScannee | null) => void;
}) {
  const [lue, setLue] = useState<CarteScannee | null>(null);
  const [enCours, demarrer] = useTransition();
  const lire = (numero: string) =>
    demarrer(async () => {
      try {
        const r = await lireCarteAction(numero);
        if (!r.ok || !r.donnees) return void toast.error(r.message ?? "Carte illisible.");
        setLue(r.donnees);
      } catch {
        toast.error("Pas de réseau : la carte n'a pas pu être lue.");
      }
    });
  const g = lue && gains(lue, totalCents);
  const actuel = carte && gains(carte, totalCents);

  return (
    <>
      {carte && actuel ? (
        <div className="fid-vente" data-lue>
          <span className="fid-vente-icone"><CheckIcon aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <strong className="block truncate">{carte.prenom} {carte.nom}</strong>
            <small>{totalCents > 0 ? `+${actuel.gagnes} points à la confirmation` : "Ajoute des articles pour compter les points"}</small>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Retirer la carte de fidélité" onClick={() => onChange(null)}><XIcon /></Button>
          {carte.recompenses.length > 0 && (
            <div className="basis-full space-y-2">
              <p className="text-sm font-medium">Cadeau à remettre</p>
              <CadeauxARemettre cadeaux={carte.recompenses} onRemis={(id) => onChange({ ...carte, recompenses: carte.recompenses.filter((r) => r.id !== id) })} />
            </div>
          )}
        </div>
      ) : (
        <button type="button" className="fid-vente" onClick={() => { setLue(null); onOuvert(true); }}>
          <span className="fid-vente-icone"><ScanLineIcon aria-hidden="true" /></span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block">Scanner la carte de fidélité</strong>
            <small>Les points de cette vente s&apos;ajoutent tout seuls.</small>
          </span>
        </button>
      )}
      <Dialog open={ouvert} onOpenChange={(v) => { onOuvert(v); if (!v) setLue(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{lue ? "C'est bien cette carte ?" : "Carte de fidélité"}</DialogTitle>
            <DialogDescription>{lue ? `Vente de ${euros(totalCents)}` : "Place le QR code du client dans le cadre."}</DialogDescription>
          </DialogHeader>
          {ouvert && !lue && <LecteurCarte onLu={lire} enCours={enCours} />}
          {lue && g && (
            <div className="space-y-4">
              <div className="fid-client">
                <p className="text-xl font-semibold tracking-tight">{lue.prenom} {lue.nom}</p>
                <p className="mt-4 flex items-baseline gap-2"><strong className="text-5xl font-semibold tracking-tighter tabular-nums">+{g.gagnes}</strong><span className="opacity-70">points</span></p>
                <p className="mt-2 text-sm opacity-80">{totalCents > 0 ? `De ${lue.points} à ${g.apres} points après la vente` : "Aucun article pour l'instant : les points suivront le total."}</p>
                {g.cadeaux.length > 0 && <p className="mt-2 text-sm font-medium text-[#dccfb9]">Débloque : {g.cadeaux.map(dansPhrase).join(", ")}</p>}
              </div>
              <Button type="button" size="lg" className="h-14 w-full text-base" onClick={() => { onChange(lue); onOuvert(false); navigator.vibrate?.(20); }}><CheckIcon /> Valider la carte</Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setLue(null)}>Scanner une autre carte</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
