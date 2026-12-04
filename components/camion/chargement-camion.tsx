"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDownToLineIcon, ArrowUpFromLineIcon, BellRingIcon, MinusIcon, PlusIcon, SearchIcon, SparklesIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { chargerCamion, fixerStockLieu, majSeuilCamion } from "@/app/actions/camion";
import type { ArticleCamion } from "@/lib/requetes/camion";

type Filtre = "tous" | "alerte" | "bord";

function sansCle(o: Record<string, string>, cle: string) {
  const copie = { ...o };
  delete copie[cle];
  return copie;
}

function normaliser(s: string) {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** Quantité proposée pour recharger un article : jusqu'à deux fois son seuil (4 au minimum). */
export function reassort(a: ArticleCamion) {
  const cible = Math.max(a.seuil * 2, 4);
  return Math.max(0, Math.min(a.depot, cible - a.camion));
}

/**
 * Chargement du camion : pour chaque article, on indique combien d'unités
 * passent du dépôt au camion (+) ou reviennent au dépôt (−), puis on valide
 * tout d'un coup. Le stock du dépôt, celui du camion et le seuil d'alerte se
 * modifient directement sur la ligne : on touche le chiffre, on tape.
 */
export function ChargementCamion({ articles }: { articles: ArticleCamion[] }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const [seuils, setSeuils] = useState<Record<string, string>>({});
  // Saisies en cours sur les cases Dépôt / Camion, par clé `${id}:${lieu}`.
  const [stocks, setStocks] = useState<Record<string, string>>({});
  const [saisie, setSaisie] = useState("");
  const [filtre, setFiltre] = useState<Filtre>(articles.some((a) => a.aRecharger) ? "alerte" : "tous");
  const recherche = normaliser(useDeferredValue(saisie).trim());

  const visibles = useMemo(
    () =>
      articles.filter(
        (a) =>
          (filtre === "tous" || (filtre === "alerte" ? a.aRecharger : a.camion > 0)) &&
          (!recherche || normaliser(`${a.reference} ${a.code} ${a.format} ${a.sku}`).includes(recherche)),
      ),
    [articles, filtre, recherche],
  );
  const lignes = Object.entries(deltas).filter(([, q]) => q !== 0);
  const aCharger = lignes.reduce((a, [, q]) => a + Math.max(q, 0), 0);
  const aRendre = lignes.reduce((a, [, q]) => a + Math.max(-q, 0), 0);
  const nbAlertes = articles.filter((a) => a.aRecharger).length;

  function ajuster(a: ArticleCamion, pas: number) {
    setDeltas((d) => {
      const v = Math.min(a.depot, Math.max(-a.camion, (d[a.id] ?? 0) + pas));
      return { ...d, [a.id]: v };
    });
  }

  function preparerReassort() {
    const d: Record<string, number> = { ...deltas };
    let n = 0;
    for (const a of articles) {
      if (!a.aRecharger) continue;
      const q = reassort(a);
      if (q > 0) { d[a.id] = q; n++; }
    }
    setDeltas(d);
    setFiltre("alerte");
    toast.message(n ? `${n} article(s) préparés pour le réassort. Vérifiez puis validez.` : "Rien à recharger depuis le dépôt.");
  }

  function valider() {
    demarrer(async () => {
      const r = await chargerCamion({ lignes: lignes.map(([formatId, quantite]) => ({ formatId, quantite })) });
      if (r.ok) {
        toast.success(r.message ?? "Chargement enregistré.");
        setDeltas({});
        router.refresh();
      } else toast.error(r.message);
    });
  }

  function enregistrerSeuil(a: ArticleCamion) {
    const brut = seuils[a.id];
    if (brut === undefined) return;
    const v = Number(brut);
    if (!Number.isInteger(v) || v < 0 || v === a.seuil) {
      setSeuils((s) => sansCle(s, a.id));
      return;
    }
    demarrer(async () => {
      const r = await majSeuilCamion(a.id, v);
      if (r.ok) {
        toast.success(`${a.reference} ${a.format} : ${r.message}`);
        router.refresh();
      } else toast.error(r.message);
      setSeuils((s) => sansCle(s, a.id));
    });
  }

  function enregistrerStock(a: ArticleCamion, lieu: "DEPOT" | "CAMION") {
    const cle = `${a.id}:${lieu}`;
    const brut = stocks[cle];
    if (brut === undefined) return;
    const v = Number(brut);
    const actuel = lieu === "CAMION" ? a.camion : a.depot;
    if (brut === "" || !Number.isInteger(v) || v < 0 || v === actuel) {
      setStocks((s) => sansCle(s, cle));
      return;
    }
    demarrer(async () => {
      const r = await fixerStockLieu(a.id, lieu, v);
      if (r.ok) {
        toast.success(`${a.reference} ${a.format} · ${r.message}`);
        router.refresh();
      } else toast.error(r.message);
      setStocks((s) => sansCle(s, cle));
    });
  }

  /** Case de stock modifiable sur place (dépôt ou camion). */
  function caseStock(a: ArticleCamion, lieu: "DEPOT" | "CAMION") {
    const cle = `${a.id}:${lieu}`;
    const actuel = lieu === "CAMION" ? a.camion : a.depot;
    return (
      <>
        <input
          id={`stock-${cle}`}
          className="crm-camion-stock"
          inputMode="numeric"
          enterKeyHint="done"
          value={stocks[cle] ?? String(actuel)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setStocks((s) => ({ ...s, [cle]: e.target.value.replace(/[^\d]/g, "").slice(0, 5) }))}
          onBlur={() => enregistrerStock(a, lieu)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
            if (e.key === "Escape") { setStocks((s) => sansCle(s, cle)); (e.currentTarget as HTMLInputElement).blur(); }
          }}
          aria-describedby={`aide-stock-${cle}`}
        />
        <span id={`aide-stock-${cle}`} className="sr-only">
          Nombre d&apos;unités {lieu === "CAMION" ? "dans le camion" : "au dépôt"} : tapez la quantité réelle pour ajouter ou retirer du stock
        </span>
      </>
    );
  }

  return (
    <div className="crm-camion">
      <div className="crm-camion-outils">
        <div className="crm-filtres-stock" role="radiogroup" aria-label="Articles affichés">
          {([
            ["alerte", "À recharger", nbAlertes],
            ["bord", "À bord", articles.filter((a) => a.camion > 0).length],
            ["tous", "Tous", articles.length],
          ] as const).map(([v, l, n]) => (
            <button key={v} type="button" role="radio" aria-checked={filtre === v} data-niveau={v === "alerte" ? "faible" : v} onClick={() => setFiltre(v)}>
              {l} <span>{n}</span>
            </button>
          ))}
        </div>
        {nbAlertes > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={preparerReassort}>
            <SparklesIcon /> Préparer le réassort
          </Button>
        )}
      </div>

      <label className="crm-recherche-app">
        <SearchIcon aria-hidden="true" />
        <input type="search" value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="Parfum, code, SKU…" aria-label="Rechercher un article" autoComplete="off" enterKeyHint="search" />
        {saisie && <button type="button" onClick={() => setSaisie("")} aria-label="Effacer la recherche"><XIcon /></button>}
      </label>

      {visibles.length === 0 ? (
        <div className="crm-vide-app crm-vide-compact">
          <strong>{filtre === "alerte" ? "Aucune alerte" : "Aucun article"}</strong>
          <p>{filtre === "alerte" ? "Rien n'est bientôt en rupture dans le camion." : saisie ? `Rien ne correspond à « ${saisie} ».` : "Aucun article dans cette vue."}</p>
        </div>
      ) : (
        <ul className="crm-camion-liste">
          {visibles.map((a) => {
            const d = deltas[a.id] ?? 0;
            const apresCamion = a.camion + d;
            const apresDepot = a.depot - d;
            return (
              <li key={a.id} data-niveau={a.aRecharger ? a.niveau : undefined} data-modifie={d !== 0 || undefined}>
                <div className="crm-camion-article">
                  <strong>{a.reference}</strong>
                  <small>{a.format} · {a.sku}</small>
                  {a.aRecharger && (
                    <span className="crm-camion-alerte"><BellRingIcon aria-hidden="true" />{a.camion === 0 ? "Plus à bord" : "Bientôt en rupture"}</span>
                  )}
                </div>
                <dl className="crm-camion-stocks">
                  {/* Pendant un chargement en préparation, les cases montrent l'avant / après. */}
                  <div>
                    <dt><label htmlFor={`stock-${a.id}:DEPOT`}>Dépôt</label></dt>
                    <dd>{d !== 0 ? <><s>{a.depot}</s> {apresDepot}</> : caseStock(a, "DEPOT")}</dd>
                  </div>
                  <div data-niveau={a.suivi ? a.niveau : undefined}>
                    <dt><label htmlFor={`stock-${a.id}:CAMION`}>Camion</label></dt>
                    <dd>{d !== 0 ? <><s>{a.camion}</s> {apresCamion}</> : caseStock(a, "CAMION")}</dd>
                  </div>
                  <div>
                    <dt><label htmlFor={`seuil-${a.id}`}>Alerte à</label></dt>
                    <dd>
                      <input
                        id={`seuil-${a.id}`}
                        className="crm-camion-seuil"
                        inputMode="numeric"
                        value={seuils[a.id] ?? String(a.seuil)}
                        onChange={(e) => setSeuils((s) => ({ ...s, [a.id]: e.target.value.replace(/[^\d]/g, "").slice(0, 3) }))}
                        onBlur={() => enregistrerSeuil(a)}
                        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                        aria-describedby={`aide-seuil-${a.id}`}
                      />
                      <span id={`aide-seuil-${a.id}`} className="sr-only">Alerte quand il reste ce nombre d&apos;unités ou moins dans le camion</span>
                    </dd>
                  </div>
                </dl>
                <div className="crm-camion-pas" role="group" aria-label={`Charger ou rendre ${a.reference} ${a.format}`}>
                  <button type="button" onClick={() => ajuster(a, -1)} disabled={apresCamion <= 0} aria-label="Rendre une unité au dépôt"><MinusIcon /></button>
                  <output aria-live="polite" data-sens={d > 0 ? "charge" : d < 0 ? "rend" : undefined}>{d > 0 ? `+${d}` : d}</output>
                  <button type="button" onClick={() => ajuster(a, 1)} disabled={apresDepot <= 0} aria-label="Charger une unité dans le camion"><PlusIcon /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {lignes.length > 0 && (
        <div className="crm-camion-barre" role="region" aria-label="Chargement en préparation">
          <p>
            {aCharger > 0 && <span><ArrowUpFromLineIcon aria-hidden="true" /> {aCharger} à charger</span>}
            {aRendre > 0 && <span><ArrowDownToLineIcon aria-hidden="true" /> {aRendre} à rendre</span>}
          </p>
          <Button type="button" variant="ghost" onClick={() => setDeltas({})} disabled={enCours}>Annuler</Button>
          <Button type="button" onClick={valider} disabled={enCours}>
            {enCours && <Spinner />} Valider<span className="crm-camion-barre-detail"> ({lignes.length} article{lignes.length > 1 ? "s" : ""})</span>
          </Button>
        </div>
      )}
    </div>
  );
}
