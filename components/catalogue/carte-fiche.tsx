import { NomMarque } from "@/components/mot-marque";
import { SEUIL_STOCK_FAIBLE } from "@/lib/domaine";
import { LienRapide } from "@/components/lien-rapide";
import { ChevronRightIcon } from "lucide-react";
import { euros } from "@/lib/argent";
import { BarresStock } from "@/components/barres-stock";
import { notes } from "@/lib/calcul/olfactif";

export type FicheCatalogue = {
  id: string;
  code: string;
  libelle: string;
  marque: string | null;
  famille: string | null;
  etat: string;
  notesTete: string | null;
  notesCoeur: string | null;
  notesFond: string | null;
  formats: { id: string; libelle: string; prixVenteCents: number; quantite: number; etat: string }[];
};

/** Carte d'une fiche produit : identité, pyramide résumée, formats, prix et stock. */
export function CarteFiche({ espace, f, recherche }: { espace: string; f: FicheCatalogue; recherche?: string }) {
  const stock = f.formats.reduce((a, x) => a + Math.max(0, x.quantite), 0);
  const rupture = f.formats.length > 0 && f.formats.every((x) => x.quantite <= 0);
  const faible = !rupture && f.formats.some((x) => x.quantite > 0 && x.quantite <= SEUIL_STOCK_FAIBLE);
  const prix = f.formats.map((x) => x.prixVenteCents);
  const etages = [
    ["Tête", notes(f.notesTete)],
    ["Cœur", notes(f.notesCoeur)],
    ["Fond", notes(f.notesFond)],
  ] as const;
  const q = recherche?.toLowerCase();
  return (
    <LienRapide href={`/${espace}/catalogue/${f.id}`} className="crm-fiche" data-archive={f.etat === "ARCHIVE" || undefined}>
      <div className="crm-fiche-tete">
        <div className="min-w-0">
          <p className="crm-fiche-marque"><NomMarque nom={f.marque ?? f.code} /></p>
          <h3>{f.libelle}</h3>
        </div>
        {f.formats.length > 1 ? (
          <BarresStock formats={f.formats} />
        ) : (
          <span className="crm-fiche-stock" data-niveau={rupture ? "rupture" : faible ? "faible" : "ok"}>
            {rupture ? "Rupture" : `${stock} en stock`}
          </span>
        )}
      </div>
      {etages.some(([, n]) => n.length) ? (
        <dl className="crm-fiche-notes">
          {etages.map(([titre, n]) =>
            n.length ? (
              <div key={titre}>
                <dt>{titre}</dt>
                <dd>
                  {n.slice(0, 4).map((note) => (
                    <span key={note} data-trouve={q && note.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().includes(q) ? true : undefined}>{note}</span>
                  ))}
                  {n.length > 4 && <span className="crm-fiche-plus">+{n.length - 4}</span>}
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      ) : (
        <p className="crm-fiche-vide">Pyramide olfactive à compléter</p>
      )}
      <div className="crm-fiche-pied">
        <div className="crm-fiche-formats">
          {f.formats.map((x) => (
            <span key={x.id} data-rupture={x.quantite <= 0 || undefined}>
              {x.libelle} · <b>{euros(x.prixVenteCents)}</b>
            </span>
          ))}
        </div>
        <span className="crm-fiche-meta">
          {f.famille && <em>{f.famille}</em>}
          {prix.length > 1 && <> dès {euros(Math.min(...prix))}</>}
          <ChevronRightIcon aria-hidden="true" />
        </span>
      </div>
    </LienRapide>
  );
}
