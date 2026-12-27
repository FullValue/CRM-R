import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, ExternalLinkIcon, MailIcon, PhoneIcon } from "lucide-react";
import { bloquerCarteAction, supprimerCarteAction } from "@/app/actions/fidelite";
import { exigerEspaceAdmin } from "@/lib/auth/acces";
import { detailCarte } from "@/lib/requetes/fidelite";
import { CANAUX_MESSAGE, ESPACE_FIDELITE, STATUTS_ENVOI, TYPES_POINTS } from "@/lib/fidelite/domaine";
import { lienCarte } from "@/lib/fidelite/config";
import { afficherTelephone, dansPhrase } from "@/lib/fidelite/parcours";
import { qrSvg } from "@/lib/fidelite/public";
import { nombre } from "@/lib/argent";
import { dateCourte, dateParis, horodatage } from "@/lib/dates";
import { EntetePage, Section } from "@/components/entete-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { AjouterPoints, EnvoyerMessage, ModifierCarte } from "@/components/fidelite/cartes";
import { CadeauxARemettre } from "@/components/fidelite/cadeaux-a-remettre";
import { BoutonAction, CopierLien } from "@/components/fidelite/gestes";
import { JaugePaliers } from "@/components/fidelite/icones";

export const metadata: Metadata = { title: "Carte client" };

export default async function PageCarteClient({ params }: { params: Promise<{ id: string }> }) {
  await exigerEspaceAdmin(ESPACE_FIDELITE);
  const c = await detailCarte((await params).id);
  if (!c) notFound();
  const lien = lienCarte(c.jeton);
  const qr = await qrSvg(c.numero);
  const bloquee = c.statut !== "ACTIVE";
  const cadeaux = c.recompenses.filter((r) => r.statut === "DISPONIBLE");
  const remis = c.recompenses.filter((r) => r.statut === "REMISE");
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/fidelite"><ArrowLeftIcon /> Cartes</Link></Button>
      <EntetePage
        titre={`${c.prenom} ${c.nom}`}
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a href={`tel:${c.telephoneNormalise}`} className="inline-flex items-center gap-1 hover:underline"><PhoneIcon className="size-3.5" aria-hidden="true" />{afficherTelephone(c.telephoneNormalise)}</a>
            <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:underline"><MailIcon className="size-3.5" aria-hidden="true" />{c.email}</a>
            {bloquee && <Badge variant="destructive">Carte bloquée</Badge>}
          </span>
        }
        actions={<><AjouterPoints id={c.id} nom={c.prenom} solde={c.points} disabled={bloquee} /><ModifierCarte id={c.id} c={{ prenom: c.prenom, nom: c.nom, telephone: afficherTelephone(c.telephoneNormalise), email: c.email }} /><EnvoyerMessage id={c.id} prenom={c.prenom} accord={c.accordMessages} /></>}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <section className="fid-client">
            <p className="flex items-baseline gap-2"><strong className="text-6xl font-semibold tracking-tighter tabular-nums">{nombre(c.points)}</strong><span className="opacity-70">points{c.tour > 1 ? `, tour ${c.tour}` : ""}</span></p>
            <JaugePaliers points={c.points} paliers={c.paliers} className="mt-6" />
            {c.prochain && <p className="mt-4 text-sm opacity-80">Encore {nombre(c.prochain.manquants)} points : {dansPhrase(c.prochain.palier.libelle)}</p>}
          </section>
          {cadeaux.length > 0 && <Section titre="Cadeaux à remettre"><CadeauxARemettre cadeaux={cadeaux} /></Section>}
        </div>
        <Card className="items-center gap-4 p-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR code généré à la volée, rien à optimiser */}
          <img src={qr} alt={`QR code de la carte ${c.numero}`} className="size-40" />
          <p className="font-mono text-sm">{c.numero}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild variant="outline"><a href={lien} target="_blank" rel="noreferrer"><ExternalLinkIcon /> Ouvrir la carte</a></Button>
            <CopierLien lien={lien} />
          </div>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section titre="Points">
          <Card className="overflow-hidden p-0">
            <Table><TableBody>
              {c.mouvements.length === 0 && <TableRow><TableCell className="text-muted-foreground">Aucun point pour l&apos;instant.</TableCell></TableRow>}
              {c.mouvements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    {m.venteId ? <Link href={`/${m.vente?.activiteId ?? "pm"}/ventes/${m.venteId}`} className="font-medium hover:underline">{m.libelle}</Link> : <span className="font-medium">{m.libelle}</span>}
                    <div className="text-xs text-muted-foreground">{TYPES_POINTS[m.type] ?? m.type}, {horodatage(m.createdAt)}{m.auteurNom ? `, ${m.auteurNom}` : ""}</div>
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{m.points > 0 ? "+" : ""}{nombre(m.points)}</TableCell>
                </TableRow>
              ))}
            </TableBody></Table>
          </Card>
        </Section>
        <Section titre="Messages">
          <Card className="overflow-hidden p-0">
            <Table><TableBody>
              {c.envois.length === 0 && <TableRow><TableCell className="text-muted-foreground">Aucun message.</TableCell></TableRow>}
              {c.envois.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-normal">
                    <span className="font-medium">{e.titre}</span>
                    <p className="text-sm text-muted-foreground">{e.message}</p>
                    <div className="mt-1 text-xs text-muted-foreground">{STATUTS_ENVOI[e.statut]}, {horodatage(e.envoyeLe ?? e.prevuLe)}{e.canaux ? `, ${e.canaux.split(",").map((x) => CANAUX_MESSAGE[x] ?? x).join(" et ")}` : ""}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody></Table>
          </Card>
        </Section>
      </div>
      <Card className="gap-4 p-5 text-sm">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-muted-foreground">Inscription</dt><dd>{dateCourte(dateParis(c.createdAt))}, {c.source === "SITE" ? "sur le site" : "dans le CRM"}</dd></div>
          <div><dt className="text-muted-foreground">Offres et nouveautés</dt><dd>{c.accordMessages ? (c.accordMessagesLe ? `Acceptées par le client le ${dateCourte(dateParis(c.accordMessagesLe))}` : "Activées à l'inscription") : "Arrêtées"}</dd></div>
          <div><dt className="text-muted-foreground">Wallet</dt><dd>{c._count.appareils ? `Apple, ${c._count.appareils} appareil${c._count.appareils > 1 ? "s" : ""}` : c.googleAjouteeLe ? "Google" : "Pas encore ajoutée"}</dd></div>
          <div><dt className="text-muted-foreground">Cadeaux déjà remis</dt><dd>{remis.length ? remis.map((r) => r.libelle).join(", ") : "Aucun"}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href={`/pm/clients/${c.clientId}`}>Fiche client et achats</Link></Button>
          <BoutonAction variant="outline" action={bloquerCarteAction.bind(null, c.id, !bloquee)}>{bloquee ? "Réactiver la carte" : "Bloquer la carte"}</BoutonAction>
          <BoutonAction variant="ghost" className="text-destructive" action={supprimerCarteAction.bind(null, c.id)} redirection="/fidelite" confirmer={{ titre: "Supprimer cette carte ?", texte: "Ses points, ses cadeaux et ses messages disparaissent pour toujours. La fiche client et ses ventes restent.", bouton: "Supprimer la carte" }}>Supprimer la carte</BoutonAction>
        </div>
      </Card>
    </div>
  );
}
