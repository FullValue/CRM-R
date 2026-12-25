"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckIcon, GiftIcon, PlusIcon, ScanLineIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ajouterPointsMontantAction, ajouterPointsVenteAction, lireCarteAction, type GainPoints } from "@/app/actions/fidelite";
import type { CarteScannee } from "@/lib/fidelite/cartes";
import { dansPhrase, pointsPourMontant, prochainPalier } from "@/lib/fidelite/parcours";
import { euros, saisieVersCents } from "@/lib/argent";
import { AjouterPoints } from "./cartes";
import { CadeauxARemettre } from "./cadeaux-a-remettre";
import { JaugePaliers } from "./icones";
import { LecteurCarte } from "./lecteur-carte";

const heure = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const pluriel = (n: number) => `${n.toLocaleString("fr-FR")} point${Math.abs(n) > 1 ? "s" : ""}`;

/**
 * Poste de scan : lire la carte, choisir l'achat qui vient d'être fait, valider.
 * Sert dans l'espace fidélité, en mode livraison et sur le téléphone du vendeur.
 * `manuel` : points offerts à la main, réservés à la direction.
 */
export function PosteScan({ lienVente, manuel }: { lienVente: string; manuel?: boolean }) {
  const [carte, setCarte] = useState<CarteScannee | null>(null);
  const [choix, setChoix] = useState<string>("montant");
  const [montant, setMontant] = useState("");
  const [cle, setCle] = useState("");
  const [gain, setGain] = useState<GainPoints | null>(null);
  const [enCours, demarrer] = useTransition();

  const lire = (numero: string) =>
    demarrer(async () => {
      const r = await lireCarteAction(numero);
      if (!r.ok || !r.donnees) return void toast.error(r.message ?? "Carte illisible.");
      setCarte(r.donnees);
      setChoix(r.donnees.ventes[0]?.id ?? "montant");
      setMontant("");
      setCle(crypto.randomUUID());
      setGain(null);
    });
  const fermer = () => { setCarte(null); setGain(null); };

  if (!carte)
    return (
      <div className="mx-auto w-full max-w-md">
        <LecteurCarte onLu={lire} enCours={enCours} />
      </div>
    );

  const vente = carte.ventes.find((v) => v.id === choix);
  const cents = vente ? vente.montantCents : saisieVersCents(montant);
  const points = cents === null ? 0 : pointsPourMontant(cents, carte.pointsParEuro);
  const suivant = prochainPalier(gain?.points ?? carte.points, carte.paliers);

  const relire = async () => {
    const lu = await lireCarteAction(carte.numero);
    if (lu.ok && lu.donnees) setCarte(lu.donnees);
  };
  const valider = () =>
    demarrer(async () => {
      const r = vente ? await ajouterPointsVenteAction(carte.id, vente.id) : await ajouterPointsMontantAction(carte.id, montant, cle);
      if (!r.ok || !r.donnees) return void toast.error(r.message ?? "Points non ajoutés.");
      navigator.vibrate?.([20, 40, 20]);
      setGain(r.donnees);
      await relire();
    });

  return (
    <div className="mx-auto w-full max-w-md space-y-5 animate-in fade-in-0 slide-in-from-bottom-3 duration-300">
      <section className="fid-client">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-semibold tracking-tight">{carte.prenom} {carte.nom}</p>
            <p className="font-mono text-xs opacity-60">{carte.numero}</p>
          </div>
          <button type="button" onClick={fermer} aria-label="Fermer la carte" className="fid-fermer"><XIcon aria-hidden="true" /></button>
        </div>
        <p className="mt-5 flex items-baseline gap-2"><strong className="text-5xl font-semibold tracking-tighter tabular-nums">{carte.points}</strong><span className="opacity-70">points</span></p>
        <JaugePaliers points={carte.points} paliers={carte.paliers} className="mt-4" />
        {suivant && <p className="mt-3 text-sm opacity-80">Encore {pluriel(suivant.manquants)} : {dansPhrase(suivant.palier.libelle)}</p>}
      </section>

      {gain ? (
        <section className="space-y-4 text-center" aria-live="polite">
          <p className="flex items-center justify-center gap-2 text-2xl font-semibold tracking-tight"><CheckIcon className="size-7 text-emerald-600" aria-hidden="true" />+{pluriel(gain.gagnes)}</p>
          {gain.nouveaux.length > 0 && <p className="flex items-center justify-center gap-2 font-medium"><GiftIcon className="size-5 text-primary" aria-hidden="true" />Cadeau débloqué : {gain.nouveaux.map(dansPhrase).join(", ")}</p>}
        </section>
      ) : (
        <section className="space-y-3">
          <h2 className="crm-section-title">Quel achat ?</h2>
          <div role="radiogroup" aria-label="Achat à compter" className="space-y-2">
            {carte.ventes.map((v) => (
              <button key={v.id} type="button" role="radio" aria-checked={choix === v.id} className="crm-choix fid-achat" onClick={() => setChoix(v.id)}>
                <span className="min-w-0 flex-1 text-left">
                  <strong className="block truncate text-sm">{v.articles}</strong>
                  <small className="block truncate text-muted-foreground">{heure(v.saisieLe)}, {v.client}</small>
                </span>
                <span className="text-right text-sm font-semibold tabular-nums">{euros(v.montantCents)}</span>
              </button>
            ))}
            <button type="button" role="radio" aria-checked={choix === "montant"} className="crm-choix fid-achat" onClick={() => setChoix("montant")}>
              <span className="flex-1 text-left text-sm font-semibold">{carte.ventes.length ? "Un autre montant" : "Montant de l'achat"}</span>
              {choix !== "montant" && <PlusIcon className="size-4" aria-hidden="true" />}
            </button>
          </div>
          {choix === "montant" && (
            <div className="relative">
              <Input autoFocus inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="45,90" aria-label="Montant de l'achat en euros" className="h-14 pr-10 text-2xl font-semibold tabular-nums" />
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">€</span>
            </div>
          )}
          <Button size="lg" className="h-14 w-full text-base" disabled={enCours || points <= 0} onClick={valider}>
            {enCours ? <Spinner /> : <CheckIcon />}
            {points > 0 ? `Valider +${pluriel(points)}` : "Valider"}
          </Button>
          {manuel && <AjouterPoints id={carte.id} nom={carte.prenom} solde={carte.points} surFait={relire} variant="ghost" className="w-full" />}
        </section>
      )}

      {carte.recompenses.length > 0 && (
        <section className="space-y-3">
          <h2 className="crm-section-title">Cadeaux à remettre</h2>
          <CadeauxARemettre cadeaux={carte.recompenses} />
        </section>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant={gain ? "default" : "outline"} size="lg" onClick={fermer}><ScanLineIcon /> Scanner une autre carte</Button>
        <Button asChild variant="outline" size="lg"><Link href={`${lienVente}?carte=${carte.numero}`}><PlusIcon /> Nouvelle vente</Link></Button>
      </div>
    </div>
  );
}
