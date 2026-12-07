"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PlusIcon, TrashIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { ChoixFormat, type OptionFormat } from "@/components/lots/choix-format";
import { declarerVenteMarque } from "@/app/actions/ventes";
import { euros, saisieVersCents } from "@/lib/argent";
import { CANAUX, MOYENS_PAIEMENT, MOYENS_PAIEMENT_PROPOSES } from "@/lib/domaine";
import { ChampClient } from "@/components/vente/champ-client";

type OptionPrix = OptionFormat & { prixCents: number };
type Ligne = { cle: number; formatId: string; quantite: string; prix: string };

const CANAUX_MARQUE = ["BOUTIQUE", "SALON", "B2B", "WHATSAPP", "AUTRE"] as const;

/** Vente Maison Maya / Amari : client, canal, articles et règlement. */
export function FormulaireVenteMarque({ espace, options, aujourdhui }: { espace: string; options: OptionPrix[]; aujourdhui: string }) {
  const router = useRouter();
  const [cle] = useState(() => crypto.randomUUID());
  const [client, setClient] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [date, setDate] = useState(aujourdhui);
  const [canal, setCanal] = useState<string>("BOUTIQUE");
  const [lignes, setLignes] = useState<Ligne[]>([{ cle: 0, formatId: "", quantite: "1", prix: "" }]);
  const [reglee, setReglee] = useState(true);
  const [moyen, setMoyen] = useState("CARTE");
  const [champs, setChamps] = useState<Record<string, string>>({});
  const [enCours, demarrer] = useTransition();

  const total = lignes.reduce((a, l) => {
    const o = options.find((x) => x.id === l.formatId);
    const pu = l.prix.trim() ? saisieVersCents(l.prix) : (o?.prixCents ?? 0);
    return a + (pu ?? 0) * (Number(l.quantite) || 0);
  }, 0);
  const maj = (c: number, p: Partial<Ligne>) => setLignes((ls) => ls.map((l) => (l.cle === c ? { ...l, ...p } : l)));

  /** Contrôle sur place : un prix ou une quantité mal saisis ne doivent jamais être remplacés en silence. */
  function verifier(): Record<string, string> {
    const e: Record<string, string> = {};
    lignes.forEach((l, i) => {
      if (!l.formatId) e[`ligne-${i}-format`] = "Choisissez un parfum ou retirez la ligne.";
      const q = Number(l.quantite);
      if (!l.quantite.trim() || !Number.isInteger(q) || q <= 0) e[`ligne-${i}-quantite`] = "Quantité entière positive.";
      if (l.prix.trim() && saisieVersCents(l.prix) === null) e[`ligne-${i}-prix`] = "Prix invalide (ex. 12,50).";
    });
    if (!date) e.dateVente = "Date obligatoire.";
    return e;
  }

  function envoyer() {
    const erreurs = verifier();
    if (Object.keys(erreurs).length) {
      setChamps(erreurs);
      toast.error("Certains champs sont à corriger.");
      return;
    }
    setChamps({});
    demarrer(async () => {
      const r = await declarerVenteMarque(espace, {
        cleIdempotence: cle,
        client: client.trim(),
        clientId,
        dateVente: date,
        canal,
        zoneId: null,
        zoneProvenance: "NON_RENSEIGNEE",
        lignes: lignes.map((l) => ({ formatId: l.formatId, quantite: Number(l.quantite), prixUnitaireCents: l.prix.trim() ? saisieVersCents(l.prix) : null })),
        regleeLe: reglee ? date : null,
        moyenPaiement: reglee ? moyen : null,
      });
      if (r.ok) {
        toast.success(r.message);
        router.push(`/${espace}/ventes`);
      } else {
        setChamps(r.champs ?? {});
        toast.error(r.message);
      }
    });
  }

  return (
    <Card>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2 sm:col-span-1">
            <Label htmlFor="vm-client">Client</Label>
            <ChampClient espace={espace} id="vm-client" nom={client} clientId={clientId} invalide={!!champs.client} placeholder="Nom, boutique, revendeur…" onChange={(n, idc) => { setClient(n); setClientId(idc); }} />
            {champs.client && <p className="text-sm text-destructive">{champs.client}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="vm-date">Date de vente</Label>
            <Input id="vm-date" type="date" value={date} max={aujourdhui} onChange={(e) => setDate(e.target.value)} aria-invalid={!!champs.dateVente || undefined} />
            {champs.dateVente && <p className="text-sm text-destructive">{champs.dateVente}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="vm-canal">Canal</Label>
            <select id="vm-canal" className="h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={canal} onChange={(e) => setCanal(e.target.value)}>
              {CANAUX_MARQUE.map((c) => <option key={c} value={c}>{CANAUX[c]}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-3">
          <Label>Articles</Label>
          {champs.lignes && <p className="text-sm text-destructive">{champs.lignes}</p>}
          {lignes.map((l, i) => {
            const o = options.find((x) => x.id === l.formatId);
            return (
              <div key={l.cle} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_90px_120px_auto] sm:items-end">
                <div className="space-y-1">
                  <ChoixFormat nom={`format-${l.cle}`} options={options} valeur={l.formatId} onChange={(id) => maj(l.cle, { formatId: id })} invalide={!!champs[`ligne-${i}-format`]} />
                  {champs[`ligne-${i}-format`] && <p className="text-xs text-destructive">{champs[`ligne-${i}-format`]}</p>}
                </div>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Quantité
                  <Input inputMode="numeric" value={l.quantite} aria-invalid={!!champs[`ligne-${i}-quantite`] || undefined} onChange={(e) => maj(l.cle, { quantite: e.target.value })} />
                  {champs[`ligne-${i}-quantite`] && <span className="block text-destructive">{champs[`ligne-${i}-quantite`]}</span>}
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Prix unitaire
                  <Input inputMode="decimal" value={l.prix} onChange={(e) => maj(l.cle, { prix: e.target.value })} placeholder={o ? euros(o.prixCents) : "catalogue"} aria-invalid={!!champs[`ligne-${i}-prix`] || undefined} />
                  {champs[`ligne-${i}-prix`] && <span className="block text-destructive">{champs[`ligne-${i}-prix`]}</span>}
                </label>
                {lignes.length > 1 ? (
                  <Button type="button" variant="ghost" size="icon" aria-label="Retirer l'article" onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}><TrashIcon /></Button>
                ) : <span />}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" onClick={() => setLignes((ls) => [...ls, { cle: Date.now(), formatId: "", quantite: "1", prix: "" }])}>
            <PlusIcon /> Ajouter un article
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={reglee} onCheckedChange={(v) => setReglee(v === true)} /> Réglée le jour de la vente
          </label>
          {reglee && (
            <select aria-label="Moyen de paiement" className="h-9 rounded-md border bg-transparent px-3 text-sm" value={moyen} onChange={(e) => setMoyen(e.target.value)}>
              {MOYENS_PAIEMENT_PROPOSES.map((v) => <option key={v} value={v}>{MOYENS_PAIEMENT[v]}</option>)}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-sm text-muted-foreground">Total <strong className="text-lg text-foreground tabular-nums">{euros(total)}</strong></p>
          <Button type="button" onClick={envoyer} disabled={enCours}>{enCours && <Spinner />} Enregistrer la vente</Button>
        </div>
        <p className="text-xs text-muted-foreground">Le coût de chaque article vient de la série de production la plus ancienne encore disponible (FIFO). Les commandes Shopify payées sont importées automatiquement.</p>
      </CardContent>
    </Card>
  );
}
