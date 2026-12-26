import { NomMarque } from "@/components/mot-marque";
import Link from "next/link";
import type { Metadata } from "next";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { prisma } from "@/lib/db";
import { nombre } from "@/lib/argent";
import { EntetePage } from "@/components/entete-page";
import { BarreFiltres } from "@/components/filtres";
import { NouvelleReference } from "@/components/catalogue/nouvelle-reference";
import { CarteFiche } from "@/components/catalogue/carte-fiche";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export const metadata: Metadata = { title: "Catalogue" };

const PREFIXES: Record<string, string> = { maya: "MM", amari: "AA", sansmarque: "SM", pm: "PM" };

function normaliser(s: string | null | undefined) {
  return (s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

type SP = { q?: string; etat?: string; dispo?: string; marque?: string; famille?: string; tri?: string };

/**
 * Catalogue en fiches : une carte par produit avec sa marque, sa pyramide
 * olfactive résumée, ses formats, prix et stock. Recherche sur le nom, la
 * marque, le code, le SKU et les notes ; regroupement par marque ou famille.
 */
export default async function PageCatalogue({ params, searchParams }: { params: Promise<{ espace: string }>; searchParams: Promise<SP> }) {
  const { espace } = await params;
  await exigerEspaceAdmin(espace);
  const sp = await searchParams;
  const etat = sp.etat === "tous" || sp.etat === "ARCHIVE" ? sp.etat : "ACTIF";
  const dispo = sp.dispo === "rupture" || sp.dispo === "disponible" ? sp.dispo : undefined;
  const tri = sp.tri === "nom" || sp.tri === "famille" || sp.tri === "stock" ? sp.tri : "marque";
  const q = normaliser(typeof sp.q === "string" ? sp.q.trim() : "");

  const refs = await prisma.reference.findMany({
    where: { activiteId: espace, ...(etat !== "tous" ? { etat } : {}) },
    include: { formats: { orderBy: [{ contenanceMl: "asc" }, { libelle: "asc" }] } },
    orderBy: { libelle: "asc" },
  });
  const marques = [...new Set(refs.map((r) => r.marque).filter((m): m is string => !!m))].sort((a, b) => a.localeCompare(b, "fr"));
  const familles = [...new Set(refs.map((r) => r.famille).filter((m): m is string => !!m))].sort((a, b) => a.localeCompare(b, "fr"));

  const filtrees = refs
    .filter((r) => !sp.marque || sp.marque === "tous" || r.marque === sp.marque)
    .filter((r) => !sp.famille || sp.famille === "tous" || r.famille === sp.famille)
    .filter((r) => {
      if (!q) return true;
      const texte = normaliser([r.libelle, r.code, r.marque, r.famille, r.notesTete, r.notesCoeur, r.notesFond, r.accords, ...r.formats.map((f) => f.sku)].join(" "));
      return q.split(/\s+/).every((mot) => texte.includes(mot));
    })
    .map((r) => ({
      ...r,
      formats: r.formats.filter((f) => (dispo === "rupture" ? f.quantite <= 0 : dispo === "disponible" ? f.quantite > 0 : true) && (etat === "tous" || f.etat === etat || r.etat === "ARCHIVE")),
    }))
    .filter((r) => !dispo || r.formats.length > 0);

  const stock = (r: (typeof filtrees)[number]) => r.formats.reduce((a, f) => a + Math.max(0, f.quantite), 0);
  const groupes = new Map<string, typeof filtrees>();
  if (tri === "marque" || tri === "famille") {
    for (const r of filtrees) {
      const cle = (tri === "marque" ? r.marque : r.famille) ?? (tri === "marque" ? "Sans marque" : "Famille à préciser");
      groupes.set(cle, [...(groupes.get(cle) ?? []), r]);
    }
  } else {
    groupes.set("", tri === "stock" ? [...filtrees].sort((a, b) => stock(a) - stock(b)) : filtrees);
  }
  const ordre = [...groupes.keys()].sort((a, b) => a.localeCompare(b, "fr"));
  const ancre = (s: string) => `g-${normaliser(s).replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <div className="space-y-6">
      <EntetePage
        titre="Catalogue"
        description={`${nombre(filtrees.length)} fiche(s) produit sur ${nombre(refs.length)}. Ouvrez une fiche pour voir sa pyramide olfactive, ses formats, son stock par lot, ses testeurs et ses ventes. Cherchez par nom, marque, code, SKU ou note (« vanille », « oud »…).`}
        actions={<NouvelleReference espace={espace} prefixe={PREFIXES[espace] ?? "REF"} />}
      />
      <BarreFiltres
        recherche={{ placeholder: "Nom, marque, note, code ou SKU" }}
        selects={[
          ...(marques.length > 1 ? [{ nom: "marque", libelle: "Marque", options: [{ valeur: "tous", libelle: "Toutes les marques" }, ...marques.map((m) => ({ valeur: m, libelle: m }))] }] : []),
          ...(familles.length > 1 ? [{ nom: "famille", libelle: "Famille", options: [{ valeur: "tous", libelle: "Toutes les familles" }, ...familles.map((m) => ({ valeur: m, libelle: m }))] }] : []),
          { nom: "tri", libelle: "Classer", defaut: "marque", options: [{ valeur: "marque", libelle: "Par marque" }, { valeur: "famille", libelle: "Par famille" }, { valeur: "nom", libelle: "Par nom (A → Z)" }, { valeur: "stock", libelle: "Stock le plus bas" }] },
          { nom: "dispo", libelle: "Disponibilité", options: [{ valeur: "tous", libelle: "Toute disponibilité" }, { valeur: "disponible", libelle: "En stock" }, { valeur: "rupture", libelle: "En rupture" }] },
          { nom: "etat", libelle: "État", defaut: "ACTIF", options: [{ valeur: "ACTIF", libelle: "Actifs" }, { valeur: "ARCHIVE", libelle: "Archivés" }, { valeur: "tous", libelle: "Tous les états" }] },
        ]}
      />
      {filtrees.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Aucune fiche</EmptyTitle>
            <EmptyDescription>Aucun produit ne correspond à ces filtres.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {ordre.length > 1 && (
            <nav className="crm-index-groupes" aria-label={tri === "marque" ? "Aller à une marque" : "Aller à une famille"}>
              {ordre.map((g) => (
                <Link key={g} href={`#${ancre(g)}`}>
                  <NomMarque nom={g} /> <span>{groupes.get(g)!.length}</span>
                </Link>
              ))}
            </nav>
          )}
          <div className="space-y-8">
            {ordre.map((g) => (
              <section key={g || "tous"} id={g ? ancre(g) : undefined} className="scroll-mt-24 space-y-3" aria-label={g || undefined}>
                {g && (
                  <h2 className="crm-groupe-titre">
                    <NomMarque nom={g} /> <span>{groupes.get(g)!.length}</span>
                  </h2>
                )}
                <div className="crm-fiches">
                  {groupes.get(g)!.map((r) => <CarteFiche key={r.id} espace={espace} f={r} recherche={q || undefined} />)}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
