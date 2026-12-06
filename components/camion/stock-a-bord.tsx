"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { ChevronRightIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ControleSegmente } from "@/components/mobile/controle-segmente";
import { euros, nombre } from "@/lib/argent";
import { notes } from "@/lib/calcul/olfactif";

export type ProduitABord = {
  id: string;
  code: string;
  libelle: string;
  marque: string | null;
  famille: string | null;
  tete: string | null;
  coeur: string | null;
  fond: string | null;
  accords: string | null;
  description: string | null;
  formats: { id: string; libelle: string; prixCents: number; camion: number; depot: number }[];
};

const PAR_PAGE = 30;
const sansAccent = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Stock du camion en mode livraison : recherche par nom, marque ou note, et
 * fiche complète du parfum au toucher (rien à charger, tout est déjà là).
 */
export function StockABord({ produits }: { produits: ProduitABord[] }) {
  const [vue, setVue] = useState<"bord" | "tout">("bord");
  const [saisie, setSaisie] = useState("");
  const [limite, setLimite] = useState(PAR_PAGE);
  const [ouvert, setOuvert] = useState<ProduitABord | null>(null);
  const recherche = useDeferredValue(sansAccent(saisie.trim()));

  const indexes = useMemo(
    () => produits.map((p) => ({
      p,
      aBord: p.formats.reduce((a, f) => a + f.camion, 0),
      auDepot: p.formats.reduce((a, f) => a + f.depot, 0),
      texte: sansAccent([p.libelle, p.marque, p.code, p.famille, p.tete, p.coeur, p.fond, p.accords].filter(Boolean).join(" ")),
    })),
    [produits],
  );
  const nbABord = useMemo(() => indexes.filter((x) => x.aBord > 0).length, [indexes]);
  const resultats = useMemo(
    () => indexes.filter((x) => (vue === "tout" || x.aBord > 0) && (!recherche || x.texte.includes(recherche))),
    [indexes, vue, recherche],
  );
  const unites = resultats.reduce((a, x) => a + (vue === "bord" ? x.aBord : x.aBord + x.auDepot), 0);

  return (
    <section className="crm-a-bord" aria-label="Stock du camion">
      <ControleSegmente
        libelle="Emplacement"
        valeur={vue}
        onChange={(v) => { setVue(v as "bord" | "tout"); setLimite(PAR_PAGE); }}
        options={[{ valeur: "bord", libelle: `À bord · ${nbABord}` }, { valeur: "tout", libelle: `Camion + dépôt · ${indexes.length}` }]}
      />
      <label className="crm-recherche-app">
        <SearchIcon aria-hidden="true" />
        <input
          type="search"
          value={saisie}
          onChange={(e) => { setSaisie(e.target.value); setLimite(PAR_PAGE); }}
          placeholder="Parfum, marque ou note (vanille, oud…)"
          aria-label="Rechercher un parfum"
          enterKeyHint="search"
          autoComplete="off"
        />
        {saisie && <button type="button" onClick={() => setSaisie("")} aria-label="Effacer la recherche"><XIcon /></button>}
      </label>

      {resultats.length === 0 ? (
        <div className="crm-vide-app crm-vide-compact">
          <strong>{saisie ? "Aucun résultat" : "Le camion est vide"}</strong>
          <p>{saisie ? `Rien ne correspond à « ${saisie} »${vue === "bord" ? " à bord : essayez « Camion + dépôt »." : "."}` : "Chargez-le depuis « Camion et dépôt », hors mode livraison."}</p>
        </div>
      ) : (
        <>
          <p className="crm-a-bord-compte">{resultats.length} parfum{resultats.length > 1 ? "s" : ""} · {nombre(unites)} unité{unites > 1 ? "s" : ""}</p>
          <ul className="crm-liste-stock">
            {resultats.slice(0, limite).map(({ p, aBord, auDepot }) => (
              <li key={p.id}>
                <button type="button" className="crm-produit crm-a-bord-ligne" aria-haspopup="dialog" onClick={() => setOuvert(p)}>
                  <span className="crm-produit-pastille" data-niveau={aBord > 0 ? "ok" : "rupture"} aria-hidden="true" />
                  <span className="crm-produit-nom">
                    <strong>{p.libelle}</strong>
                    <small>{[p.marque, p.famille].filter(Boolean).join(" · ") || p.code}</small>
                  </span>
                  <span className="crm-produit-total"><b>{nombre(aBord)}</b><small>{aBord > 0 ? "à bord" : `${nombre(auDepot)} au dépôt`}</small></span>
                  <ChevronRightIcon className="crm-produit-chevron" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {resultats.length > limite && (
            <button type="button" className="crm-plus-app" onClick={() => setLimite((l) => l + PAR_PAGE)}>
              Afficher {Math.min(resultats.length - limite, PAR_PAGE)} parfum(s) de plus
            </button>
          )}
        </>
      )}

      <Sheet open={ouvert !== null} onOpenChange={(o) => { if (!o) setOuvert(null); }}>
        <SheetContent side="bottom" className="crm-mobile-sheet crm-fiche-bord">
          {ouvert && <FicheABord p={ouvert} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}

function FicheABord({ p }: { p: ProduitABord }) {
  const etages = [
    ["Tête", notes(p.tete)],
    ["Cœur", notes(p.coeur)],
    ["Fond", notes(p.fond)],
    ["Accords", notes(p.accords)],
  ] as const;
  return (
    <>
      <span className="crm-feuille-poignee" aria-hidden="true" />
      <header>
        <p>{[p.marque, p.famille].filter(Boolean).join(" · ") || p.code}</p>
        <SheetTitle>{p.libelle}</SheetTitle>
      </header>
      <table className="crm-fiche-bord-formats">
        <thead>
          <tr><th>Format</th><th>Prix</th><th>À bord</th><th>Dépôt</th></tr>
        </thead>
        <tbody>
          {p.formats.map((f) => (
            <tr key={f.id} data-vide={f.camion <= 0 || undefined}>
              <td>{f.libelle}</td>
              <td>{euros(f.prixCents)}</td>
              <td><b>{f.camion}</b></td>
              <td>{f.depot}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {etages.some(([, n]) => n.length) ? (
        <dl className="crm-fiche-bord-notes">
          {etages.map(([titre, n]) => n.length ? (
            <div key={titre}>
              <dt>{titre}</dt>
              <dd>{n.map((note) => <span key={note}>{note}</span>)}</dd>
            </div>
          ) : null)}
        </dl>
      ) : (
        <p className="crm-fiche-vide">Pyramide olfactive non renseignée.</p>
      )}
      {p.description ? <SheetDescription className="crm-fiche-bord-texte">{p.description}</SheetDescription> : <SheetDescription className="sr-only">Fiche du parfum {p.libelle}</SheetDescription>}
      <Link href="/pm/ventes/nouvelle" className="crm-action-app"><PlusIcon aria-hidden="true" /> Nouvelle vente</Link>
    </>
  );
}
