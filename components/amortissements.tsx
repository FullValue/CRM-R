import Link from "next/link";
import { ArrowUpRightIcon, CheckCircle2Icon, WrenchIcon } from "lucide-react";
import { euros } from "@/lib/argent";
import { ESPACE_AMORTISSEMENTS } from "@/lib/domaine";
import { dateCourte } from "@/lib/dates";
import type { CouvertureEspace } from "@/lib/requetes/couverture";
import { Jauge } from "@/components/jauge";
import { AnnulerAmortissement, ModifierAmortissement } from "@/components/lots/formulaires";

type Amort = CouvertureEspace["amortissements"][number];

export function CarteAmortissement({ a, espace, gestion, postes = [] }: { a: Amort; espace: string; gestion?: boolean; postes?: { id: string; libelle: string }[] }) {
  // Le poste actuel reste proposé même s'il a été désactivé depuis.
  const choix = a.poste && !postes.some((p) => p.id === a.poste!.id) ? [...postes, a.poste] : postes;
  return (
    <article className="crm-amortissement">
      <header>
        <div className="min-w-0">
          <h3>{a.libelle}</h3>
          <p>
            Depuis le {dateCourte(a.dateDebut)}
            {a.poste && <> · {a.poste.libelle}</>}
            {a.couverture.amortiLe && <> · amorti le {dateCourte(a.couverture.amortiLe)}</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          {a.couverture.amortiLe && <CheckCircle2Icon className="size-5 shrink-0 text-[oklch(0.62_0.15_150)]" aria-label="Amorti" />}
          {gestion && <ModifierAmortissement espace={espace} a={{ id: a.id, libelle: a.libelle, montantCents: a.montantCents, dateDebut: a.dateDebut, posteId: a.posteId, note: a.note }} postes={choix.map((p) => ({ id: p.id, libelle: p.libelle }))} />}
          {gestion && <AnnulerAmortissement espace={espace} id={a.id} libelle={a.libelle} />}
        </div>
      </header>
      <Jauge couvertCents={a.couverture.couvertCents} totalCents={a.montantCents} libelle={`Amortissement ${a.libelle}`} />
      {a.note && gestion && <p className="text-xs text-muted-foreground">{a.note}</p>}
    </article>
  );
}

/** Widget du tableau de bord : jauge globale et amortissements en cours / amortis. */
export function WidgetAmortissements({ c, espace, lien = `/${espace}/amortissements`, marque }: { c: CouvertureEspace; espace: string; lien?: string; marque?: string }) {
  return (
    <section className="crm-widget space-y-4" aria-labelledby="titre-amortissements">
      <header className="crm-widget-tete">
        <span className="crm-widget-icone"><WrenchIcon aria-hidden="true" /></span>
        <div>
          <h2 id="titre-amortissements">{espace === ESPACE_AMORTISSEMENTS || espace === "pm" ? "Investissements de la Parfumerie Mobile" : "Investissements à amortir"}</h2>
          <p>{c.amortissements.length === 0 ? "Aucun investissement à amortir (camion, aménagement, CRM…)" : `${euros(c.couvertCents)} amortis sur ${euros(c.totalCents)} par la marge des ventes${marque ? ` ${marque}` : ""}`}</p>
        </div>
        <Link href={lien} className="crm-widget-lien" aria-label="Ouvrir les amortissements">
          <ArrowUpRightIcon />
        </Link>
      </header>
      {c.amortissements.length > 0 && (
        <>
          <Jauge couvertCents={c.couvertCents} totalCents={c.totalCents} libelle="Investissements, tous confondus" />
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">En cours · {c.enCours.length}</h3>
            {c.enCours.length === 0 ? <p className="text-sm text-muted-foreground">Tout est amorti.</p> : (
              <div className="crm-amortissements">{c.enCours.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} />)}</div>
            )}
          </div>
          {c.amortis.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Amortis · {c.amortis.length}</h3>
              <div className="crm-amortissements">{c.amortis.map((a) => <CarteAmortissement key={a.id} a={a} espace={espace} />)}</div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
