"use client";

import { useState } from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { euros } from "@/lib/argent";
import { Jauge } from "@/components/jauge";

export type LigneCommande = {
  id: string;
  format: string;
  formatId: string;
  quantite: number;
  restant: number;
  coutUnitaireCents: number;
  coutAchatCents: number | null;
  coutJusCents: number | null;
  coutFlaconnageCents: number | null;
  coutAutresCents: number | null;
  /** Frais annexes de chaque poste, en total pour la ligne. */
  fraisAchatCents: number | null;
  fraisJusCents: number | null;
  fraisFlaconnageCents: number | null;
  fraisAutresCents: number | null;
  prixVenteCents: number;
  enCours: boolean;
};

export type Commande = {
  id: string;
  numero: string;
  date: string; // déjà formatée
  type: string; // ACHAT | PRODUCTION | TRANSFERT
  fournisseur: string | null;
  fraisCents: number;
  note: string | null;
  auteurNom: string | null;
  lignes: LigneCommande[];
};

const TYPES: Record<string, string> = { ACHAT: "Achat de produits finis", PRODUCTION: "Série de production", TRANSFERT: "Transfert interne" };

function pourcent(v: number) {
  return `${(v * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

/** Écart de coût avec la commande précédente du même format. */
function Ecart({ actuel, precedent }: { actuel: number; precedent: number | undefined }) {
  if (precedent === undefined || precedent === 0) return <span className="crm-ecart" data-sens="neutre">première</span>;
  const d = (actuel - precedent) / precedent;
  if (Math.abs(d) < 0.0005) return <span className="crm-ecart" data-sens="neutre"><MinusIcon aria-hidden="true" />stable</span>;
  return (
    <span className="crm-ecart" data-sens={d > 0 ? "hausse" : "baisse"} title={`Commande précédente : ${euros(precedent)}`}>
      {d > 0 ? <ArrowUpRightIcon aria-hidden="true" /> : <ArrowDownRightIcon aria-hidden="true" />}
      {d > 0 ? "+" : ""}{pourcent(d)}
    </span>
  );
}

/**
 * Intercalaires des commandes d'un produit : un onglet par commande (lot),
 * de la plus récente à la plus ancienne, pour comparer les prix d'une
 * commande à l'autre (jus, flaconnage, habillage ou prix d'achat).
 */
export function IntercalairesCommandes({ commandes }: { commandes: Commande[] }) {
  const [actif, setActif] = useState(commandes[0]?.id ?? "");
  // Coût unitaire de la commande précédente (plus ancienne) pour chaque format.
  const precedents = new Map<string, Map<string, number>>();
  for (let i = 0; i < commandes.length; i++) {
    const m = new Map<string, number>();
    for (const l of commandes[i].lignes) {
      const avant = commandes.slice(i + 1).flatMap((c) => c.lignes).find((x) => x.formatId === l.formatId);
      if (avant) m.set(l.formatId, avant.coutUnitaireCents);
    }
    precedents.set(commandes[i].id, m);
  }

  return (
    <TabsPrimitive.Root value={commandes.some((c) => c.id === actif) ? actif : commandes[0]?.id} onValueChange={setActif} className="crm-intercalaires">
      <TabsPrimitive.List className="crm-intercalaires-onglets" aria-label="Commandes du produit">
        {commandes.map((c, i) => (
          <TabsPrimitive.Trigger key={c.id} value={c.id} className="crm-intercalaire">
            <small>{i === 0 ? "Dernière" : `Cde ${commandes.length - i}`}</small>
            <strong>{c.date}</strong>
            <span>{c.numero}</span>
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {commandes.map((c) => {
        const production = c.type !== "ACHAT";
        const unites = c.lignes.reduce((a, l) => a + l.quantite, 0);
        const restant = c.lignes.reduce((a, l) => a + l.restant, 0);
        const valeur = c.lignes.reduce((a, l) => a + l.quantite * l.coutUnitaireCents, 0);
        const prec = precedents.get(c.id)!;
        return (
          <TabsPrimitive.Content key={c.id} value={c.id} className="crm-intercalaire-page">
            <div className="crm-intercalaire-tete">
              <div>
                <p>{TYPES[c.type] ?? c.type}</p>
                <h3>Commande du {c.date}</h3>
                <small>
                  {c.fournisseur ?? "Fournisseur non précisé"}
                  {c.auteurNom ? ` · saisie par ${c.auteurNom}` : ""}
                </small>
              </div>
              <dl className="crm-intercalaire-chiffres">
                <div><dt>Unités</dt><dd>{unites}</dd></div>
                <div><dt>Restantes</dt><dd>{restant}</dd></div>
                <div><dt>Valeur</dt><dd>{euros(valeur)}</dd></div>
                <div><dt>Frais communs</dt><dd>{euros(c.fraisCents)}</dd></div>
              </dl>
            </div>
            {c.note && <p className="crm-intercalaire-note">{c.note}</p>}
            <div className="crm-intercalaire-lignes" role="list">
              {c.lignes.map((l) => {
                const postes = production
                  ? [
                      { nom: "Jus", v: l.coutJusCents, frais: l.fraisJusCents },
                      { nom: "Flaconnage", v: l.coutFlaconnageCents, frais: l.fraisFlaconnageCents },
                      { nom: "Étiquette, boîte…", v: l.coutAutresCents, frais: l.fraisAutresCents },
                    ]
                  : [{ nom: "Prix d'achat", v: l.coutAchatCents, frais: l.fraisAchatCents }];
                // Frais annexes ramenés à l'unité ; le reste est la part des frais communs.
                const parUnite = (c: number | null) => (c && l.quantite > 0 ? c / l.quantite : 0);
                const annexes = postes.reduce((a, p) => a + parUnite(p.frais), 0);
                const frais = Math.round(l.coutUnitaireCents - postes.reduce((a, p) => a + (p.v ?? 0), 0) - annexes);
                return (
                  <article key={l.id} className="crm-ligne-commande" role="listitem">
                    <header>
                      <strong>{l.format}</strong>
                      {l.enCours && <span className="crm-ligne-commande-etat">En cours d&apos;écoulement</span>}
                      <Ecart actuel={l.coutUnitaireCents} precedent={prec.get(l.formatId)} />
                    </header>
                    <dl>
                      {postes.map((p) => (
                        <div key={p.nom}><dt>{p.nom}</dt><dd>{p.v === null ? "—" : euros(p.v)}</dd></div>
                      ))}
                      {postes.filter((p) => p.frais).map((p) => (
                        <div key={`frais-${p.nom}`} title={`${euros(p.frais!)} pour ${l.quantite} unité(s)`}>
                          <dt>Frais {production ? p.nom.toLowerCase() : "sur l'achat"}</dt>
                          <dd>{euros(Math.round(parUnite(p.frais)))}</dd>
                        </div>
                      ))}
                      {frais > 0 && <div><dt>Part des frais communs</dt><dd>{euros(frais)}</dd></div>}
                      <div data-total><dt>Coût unitaire</dt><dd>{euros(l.coutUnitaireCents)}</dd></div>
                      <div><dt>Prix de vente</dt><dd>{euros(l.prixVenteCents)}</dd></div>
                      <div><dt>Coût / prix</dt><dd>{l.prixVenteCents > 0 ? pourcent(l.coutUnitaireCents / l.prixVenteCents) : "—"}</dd></div>
                    </dl>
                    <footer>
                      <Jauge couvertCents={l.quantite - l.restant} totalCents={l.quantite} libelle={`Écoulement ${l.format} de la commande ${c.numero}`} compacte unites />
                      <span>{l.restant} / {l.quantite} restantes</span>
                    </footer>
                  </article>
                );
              })}
            </div>
          </TabsPrimitive.Content>
        );
      })}
    </TabsPrimitive.Root>
  );
}
