"use client";

import { useEffect, useState, useTransition } from "react";
import { BellIcon, PencilIcon, PlusIcon, SendIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { activerScenarioAction, compterSegmentAction, enregistrerScenarioAction, lancerCampagneAction, supprimerScenarioAction } from "@/app/actions/fidelite";
import { DECLENCHEURS, estDeclencheur, libelleDelai, SEGMENTS, VARIABLES, type Declencheur, type Segment } from "@/lib/fidelite/domaine";
import { composer } from "@/lib/fidelite/parcours";
import { ApercuNotif, BoutonAction } from "./gestes";

const EXEMPLE = { prenom: "Lina", points: 145, gagnes: 45, cadeau: "une huile parfumée offerte", prochain: "une cire parfumée offerte", manquants: 105 };
const heureMaintenant = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

function Variables({ onChoisir }: { onChoisir: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Insérer une information">
      {VARIABLES.map((v) => (
        <button key={v.cle} type="button" title={v.aide} onClick={() => onChoisir(v.cle)} className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs hover:bg-[var(--crm-wash)]">{v.cle}</button>
      ))}
    </div>
  );
}

/** Notification immédiate à un groupe de clients. */
export function Campagne({ joignables }: { joignables: number }) {
  const [segment, setSegment] = useState<Segment>("TOUS");
  const [titre, setTitre] = useState("");
  const [message, setMessage] = useState("");
  const [n, setN] = useState<number | null>(joignables);
  const [aConfirmer, setAConfirmer] = useState(false);
  const [heure, setHeure] = useState("");
  const [enCours, demarrer] = useTransition();
  useEffect(() => {
    let actuel = true;
    void compterSegmentAction(segment).then((x) => actuel && setN(x)).catch(() => actuel && setN(null));
    return () => { actuel = false; };
  }, [segment, joignables]);
  useEffect(() => {
    const maj = () => setHeure(heureMaintenant());
    const t = window.setTimeout(maj, 0);
    const i = window.setInterval(maj, 20_000);
    return () => { window.clearTimeout(t); window.clearInterval(i); };
  }, []);

  const envoyer = () => {
    if (!aConfirmer) return setAConfirmer(true);
    demarrer(async () => {
      const r = await lancerCampagneAction({ segment, titre, message });
      setAConfirmer(false);
      if (!r.ok) return void toast.error(r.message);
      toast.success(r.message);
      setTitre("");
      setMessage("");
    });
  };
  return (
    <Card className="grid gap-6 p-5 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <Field>
          <FieldLabel htmlFor="segment">À qui ?</FieldLabel>
          <Select value={segment} onValueChange={(v) => { setSegment(v as Segment); setN(null); setAConfirmer(false); }}>
            <SelectTrigger id="segment" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SEGMENTS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
          <FieldDescription>{n === null ? "Calcul…" : `${n} client${n > 1 ? "s" : ""} ${n > 1 ? "ont" : "a"} accepté les messages dans ce groupe.`}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="c-titre">Titre</FieldLabel>
          <Input id="c-titre" value={titre} maxLength={60} onChange={(e) => { setTitre(e.target.value); setAConfirmer(false); }} placeholder="Nouveaux parfums ce samedi" />
        </Field>
        <Field>
          <FieldLabel htmlFor="c-message">Message</FieldLabel>
          <Textarea id="c-message" value={message} maxLength={240} rows={3} onChange={(e) => { setMessage(e.target.value); setAConfirmer(false); }} placeholder="{prenom}, le fourgon passe à Cergy de 14 h à 18 h." />
          <Variables onChoisir={(v) => setMessage((m) => `${m}${m && !m.endsWith(" ") ? " " : ""}${v}`.slice(0, 240))} />
        </Field>
        <Button size="lg" onClick={envoyer} disabled={enCours || !titre.trim() || !message.trim() || !n}>
          {enCours ? <Spinner /> : <SendIcon />}
          {aConfirmer ? `Confirmer l'envoi à ${n} client${(n ?? 0) > 1 ? "s" : ""}` : "Envoyer la notification"}
        </Button>
      </div>
      <div className="fid-ecran" aria-label="Aperçu sur le téléphone">
        <p>{heure || "\u00a0"}</p>
        <ApercuNotif titre={composer(titre, EXEMPLE)} message={composer(message, EXEMPLE)} />
      </div>
    </Card>
  );
}

type Etape = { cle: string; valeur: string; unite: "min" | "h" | "j"; titre: string; message: string };
type Scenario = { id: string; nom: string; declencheur: string; seuil: number | null; actif: boolean; envoyes: number; etapes: { id: string; delaiMinutes: number; titre: string; message: string }[] };
const MULTIPLES = { min: 1, h: 60, j: 1440 };
let compteur = 0;
const etapeVide = (): Etape => ({ cle: `n${++compteur}`, valeur: "0", unite: "j", titre: "", message: "" });
const versEtape = (e: Scenario["etapes"][number]): Etape => {
  const unite = e.delaiMinutes === 0 || e.delaiMinutes % 1440 === 0 ? "j" : e.delaiMinutes % 60 === 0 ? "h" : "min";
  return { cle: e.id, valeur: String(e.delaiMinutes / MULTIPLES[unite]), unite, titre: e.titre, message: e.message };
};

function EditeurScenario({ s, fermer }: { s?: Scenario; fermer: () => void }) {
  const [nom, setNom] = useState(s?.nom ?? "");
  const [declencheur, setDeclencheur] = useState<Declencheur>(s && estDeclencheur(s.declencheur) ? s.declencheur : "ACHAT");
  const [seuil, setSeuil] = useState(String(s?.seuil ?? DECLENCHEURS[declencheur].seuil?.defaut ?? ""));
  const [etapes, setEtapes] = useState<Etape[]>(() => (s ? s.etapes.map(versEtape) : [etapeVide()]));
  const [enCours, demarrer] = useTransition();
  const maj = (cle: string, p: Partial<Etape>) => setEtapes((v) => v.map((e) => (e.cle === cle ? { ...e, ...p } : e)));
  const d = DECLENCHEURS[declencheur];

  const enregistrer = () =>
    demarrer(async () => {
      const r = await enregistrerScenarioAction(s?.id ?? null, {
        nom, declencheur, seuil: d.seuil ? Number(seuil) || null : null,
        etapes: etapes.map((e) => ({ delaiMinutes: Math.max(0, Math.round((Number(e.valeur.replace(",", ".")) || 0) * MULTIPLES[e.unite])), titre: e.titre, message: e.message })),
      });
      if (!r.ok) return void toast.error(r.message);
      toast.success(r.message);
      fermer();
    });

  return (
    <div className="space-y-5">
      <div className="max-h-[62vh] space-y-5 overflow-y-auto px-0.5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="s-nom">Nom</FieldLabel><Input id="s-nom" value={nom} maxLength={60} onChange={(e) => setNom(e.target.value)} /></Field>
          <Field>
            <FieldLabel htmlFor="s-decl">Se lance quand</FieldLabel>
            <Select value={declencheur} onValueChange={(v) => { setDeclencheur(v as Declencheur); setSeuil(String(DECLENCHEURS[v as Declencheur].seuil?.defaut ?? "")); }}>
              <SelectTrigger id="s-decl" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(DECLENCHEURS).map(([v, x]) => <SelectItem key={v} value={v}>{x.libelle}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        </div>
        {d.seuil && <Field className="sm:max-w-60"><FieldLabel htmlFor="s-seuil">{d.seuil.libelle}</FieldLabel><Input id="s-seuil" inputMode="numeric" value={seuil} onChange={(e) => setSeuil(e.target.value)} /></Field>}
        {d.marketing && <p className="text-sm text-muted-foreground">Message de relance : envoyé entre 9 h et 20 h, seulement aux clients qui l&apos;ont accepté.</p>}
        <ol className="space-y-4">
          {etapes.map((e, i) => (
            <li key={e.cle} className="space-y-3 rounded-2xl bg-muted/60 p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <strong className="mr-auto">Message {i + 1}</strong>
                <Input aria-label={`Délai du message ${i + 1}`} inputMode="decimal" className="w-16 bg-background text-right" value={e.valeur} onChange={(x) => maj(e.cle, { valeur: x.target.value })} />
                <Select value={e.unite} onValueChange={(v) => maj(e.cle, { unite: v as Etape["unite"] })}>
                  <SelectTrigger className="bg-background" aria-label="Unité du délai"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="min">min après</SelectItem><SelectItem value="h">h après</SelectItem><SelectItem value="j">jours après</SelectItem></SelectContent>
                </Select>
                {etapes.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label={`Retirer le message ${i + 1}`} onClick={() => setEtapes((v) => v.filter((x) => x.cle !== e.cle))}><Trash2Icon /></Button>}
              </div>
              <Input aria-label={`Titre du message ${i + 1}`} className="bg-background" maxLength={60} placeholder="Titre" value={e.titre} onChange={(x) => maj(e.cle, { titre: x.target.value })} />
              <Textarea aria-label={`Texte du message ${i + 1}`} className="bg-background" maxLength={240} rows={2} placeholder="Texte" value={e.message} onChange={(x) => maj(e.cle, { message: x.target.value })} />
              <Variables onChoisir={(v) => maj(e.cle, { message: `${e.message}${e.message && !e.message.endsWith(" ") ? " " : ""}${v}`.slice(0, 240) })} />
              <ApercuNotif titre={composer(e.titre, EXEMPLE)} message={composer(e.message, EXEMPLE)} />
            </li>
          ))}
        </ol>
        {etapes.length < 8 && <Button type="button" variant="outline" onClick={() => setEtapes((v) => [...v, { ...etapeVide(), valeur: "3" }])}><PlusIcon /> Ajouter un message</Button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {s && <BoutonAction variant="ghost" className="mr-auto text-destructive" action={() => supprimerScenarioAction(s.id)} confirmer={{ titre: `Supprimer « ${s.nom} » ?`, texte: "Ses messages en attente ne partiront pas. Pour l'arrêter un temps, mets-le plutôt en pause.", bouton: "Supprimer" }}>Supprimer</BoutonAction>}
        <Button type="button" className="ml-auto" onClick={enregistrer} disabled={enCours}>{enCours && <Spinner />}Enregistrer</Button>
      </div>
    </div>
  );
}

export function DialogueScenario({ s }: { s?: Scenario }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>{s ? <Button variant="ghost" size="sm"><PencilIcon /> Modifier</Button> : <Button variant="outline"><PlusIcon /> Nouveau scénario</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{s ? s.nom : "Nouveau scénario"}</DialogTitle>
          <DialogDescription>Une suite de messages qui part toute seule après un événement.</DialogDescription>
        </DialogHeader>
        {ouvert && <EditeurScenario s={s} fermer={() => setOuvert(false)} />}
      </DialogContent>
    </Dialog>
  );
}

export function CarteScenario({ s }: { s: Scenario }) {
  const [actif, setActif] = useState(s.actif);
  const [enCours, demarrer] = useTransition();
  const d = estDeclencheur(s.declencheur) ? DECLENCHEURS[s.declencheur] : null;
  return (
    <Card className="gap-4 p-5" data-actif={actif || undefined}>
      <div className="flex items-start gap-3">
        <span className="crm-table-icon"><BellIcon aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{s.nom}</h3>
          <p className="text-sm text-muted-foreground">{d?.libelle}{s.seuil && d?.seuil ? `, ${d.seuil.libelle.toLowerCase()} : ${s.seuil}` : ""}</p>
        </div>
        <Switch
          checked={actif}
          disabled={enCours}
          aria-label={`Scénario ${s.nom}`}
          onCheckedChange={(v) => {
            setActif(v);
            demarrer(async () => {
              const r = await activerScenarioAction(s.id, v);
              if (r.ok) toast.success(r.message);
              else { setActif(!v); toast.error(r.message); }
            });
          }}
        />
      </div>
      <ol className={actif ? "space-y-3" : "space-y-3 opacity-50"}>
        {s.etapes.map((e) => (
          <li key={e.id} className="text-sm">
            <span className="text-xs font-medium text-primary">{libelleDelai(e.delaiMinutes)}</span>
            <p className="font-medium">{e.titre}</p>
            <p className="text-muted-foreground">{e.message}</p>
          </li>
        ))}
      </ol>
      <div className="mt-auto flex items-center justify-between text-sm text-muted-foreground">
        <span>{s.envoyes} envoyé{s.envoyes > 1 ? "s" : ""}</span>
        <DialogueScenario key={JSON.stringify(s.etapes)} s={s} />
      </div>
    </Card>
  );
}
