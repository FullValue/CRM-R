"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { BanknoteIcon, CheckCircle2Icon, CreditCardIcon, LandmarkIcon, LocateFixedIcon, MapPinIcon, MinusIcon, PlusIcon, RotateCwIcon, ScanLineIcon, Trash2Icon, TriangleAlertIcon, WifiOffIcon, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { declarerVente } from "@/app/actions/ventes";
import type { DonneesFormulaireVente } from "@/lib/requetes/pm";
import { centsVersSaisie, euros, saisieVersCents } from "@/lib/argent";
import { suggererZone } from "@/lib/calcul/geo";
import { adresseDepuisPosition, positionPrecise, zoneDuCodePostal, type AdresseTrouvee } from "@/lib/geo-adresse";
import { CANAUX, EMPLACEMENTS, ESPACES, MOYENS_PAIEMENT, MOYENS_PAIEMENT_PROPOSES, emplacementParDefaut, estMarqueMaison, type Emplacement, type MoyenPaiement } from "@/lib/domaine";
import { ControleSegmente } from "@/components/mobile/controle-segmente";
import type { IssueVente } from "@/lib/services/ventes";
import { SelecteurReference } from "@/components/vente/selecteur-reference";
import { SelecteurTesteur } from "@/components/vente/selecteur-testeur";
import { cn } from "@/lib/utils";
import { TesteurFini } from "@/components/vente/testeur-fini";
import { ChampClient } from "@/components/vente/champ-client";
import type { TypeVente } from "@/lib/services/ventes";
import { PLANIFICATION_LIVRAISONS } from "@/lib/mode";
import { ScanVente } from "@/components/fidelite/scan-vente";
import { pointsPourMontant } from "@/lib/fidelite/parcours";
import type { CarteScannee } from "@/lib/fidelite/cartes";

const ICONES_PAIEMENT: Record<(typeof MOYENS_PAIEMENT_PROPOSES)[number], LucideIcon> = { ESPECES: BanknoteIcon, CARTE: CreditCardIcon, VIREMENT: LandmarkIcon };
const COURTS_PAIEMENT: Record<(typeof MOYENS_PAIEMENT_PROPOSES)[number], string> = { ESPECES: "Espèces", CARTE: "Carte", VIREMENT: "Virement" };
const CLE_DEPART = "crm_dernier_depart";

function lireDernierDepart() {
  try { return localStorage.getItem(CLE_DEPART) ?? ""; } catch { return ""; }
}
const CLE_ZONE = "crm_derniere_zone";
function lireDerniereZone() {
  try { return localStorage.getItem(CLE_ZONE) ?? ""; } catch { return ""; }
}
const sansAbonnement = () => () => {};

type Ligne = { cle: string; type: TypeVente; referenceId: string; formatId: string; quantite: string; prix: string; testeurId: string; ml: string };
const LIBELLES_TYPE: Record<TypeVente, string> = { COMPLET: "Testeur", BLISTER: "Blister", DECANTE: "Décante" };
type Provenance = "PROPOSEE" | "SAISIE" | "NON_RENSEIGNEE";

function nouvelleCle() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
// Clés de lignes déterministes (identiques au rendu serveur et à l'hydratation).
let compteurLignes = 0;
const ligneVide = (cle = `ligne-${++compteurLignes}`): Ligne => ({ cle, type: "COMPLET", referenceId: "", formatId: "", quantite: "1", prix: "", testeurId: "", ml: "" });

/**
 * Formulaire de vente (PM-02, VEN-01, VEN-02, GEO-01). Partagé par le parcours
 * vendeur (téléphone) et par l'administrateur habilité (champs supplémentaires).
 */
export function FormulaireVente({
  donnees,
  aujourdhui,
  mode,
  prixModifiable,
  lienJournal,
  carteInitiale = null,
}: {
  donnees: DonneesFormulaireVente;
  aujourdhui: string;
  mode: "vendeur" | "admin";
  prixModifiable: boolean;
  lienJournal: string;
  /** Carte de fidélité déjà scannée (lien « Nouvelle vente » du poste de scan). */
  carteInitiale?: CarteScannee | null;
}) {
  const admin = mode === "admin";
  const [cle, setCle] = useState(nouvelleCle);
  const [lignes, setLignes] = useState<Ligne[]>(() => [ligneVide("ligne-0")]);
  const [client, setClient] = useState(carteInitiale?.clientNom ?? "");
  const [clientId, setClientId] = useState<string | null>(carteInitiale?.clientId ?? null);
  const [carte, setCarte] = useState<CarteScannee | null>(carteInitiale);
  const [scan, setScan] = useState(false);
  const [commentaire, setCommentaire] = useState("");
  const [dateVente, setDateVente] = useState(aujourdhui);
  // Zone proposée d'office : la seule zone, sinon la dernière utilisée sur l'appareil.
  const derniereZone = useSyncExternalStore(sansAbonnement, lireDerniereZone, () => "");
  const zoneDefaut = donnees.zones.length === 1 ? donnees.zones[0].id : donnees.zones.some((z) => z.id === derniereZone) ? derniereZone : "";
  const [zoneSaisie, setZoneId] = useState<string | null>(null);
  const zoneId = zoneSaisie ?? zoneDefaut;
  const [provenanceSaisie, setProvenance] = useState<Provenance | null>(null);
  const provenance: Provenance = provenanceSaisie ?? (zoneDefaut ? "SAISIE" : "NON_RENSEIGNEE");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [geoEtat, setGeoEtat] = useState<"inactif" | "recherche" | "refus" | "indisponible" | "imprecise" | "ok">("inactif");
  const [adresse, setAdresse] = useState<(AdresseTrouvee & { precisionM: number }) | null>(null);
  // Paiement en plusieurs moyens : un montant par moyen, le dernier laissé vide reçoit le reste.
  const [mixte, setMixte] = useState(false);
  const [montantsMixte, setMontantsMixte] = useState<Record<string, string>>({});
  const [reglee, setReglee] = useState(true);
  const [moyenPaiement, setMoyenPaiement] = useState<MoyenPaiement>("CARTE");
  // Le point de départ change rarement d'une vente à l'autre : on reprend le dernier utilisé sur l'appareil.
  const dernierDepart = useSyncExternalStore(sansAbonnement, lireDernierDepart, () => "");
  const [departSaisi, setLieuDepart] = useState<string | null>(null);
  const lieuDepart = departSaisi ?? dernierDepart;
  const [lieuArrivee, setLieuArrivee] = useState("");
  const [vendeurId, setVendeurId] = useState("");
  const [canal, setCanal] = useState("TERRAIN");
  const [coutCommande, setCoutCommande] = useState("");
  const [livraisonDate, setLivraisonDate] = useState("");
  const [livraisonCreneau, setLivraisonCreneau] = useState("");
  const [livraisonVille, setLivraisonVille] = useState("");
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [incertain, setIncertain] = useState(false);
  const [succes, setSucces] = useState<IssueVente | null>(null);
  const [enCours, demarrer] = useTransition();

  // Origine du stock : choisie par défaut selon le canal (site → dépôt,
  // vente en direct → camion), modifiable. Les quantités affichées suivent ce choix.
  const [sourceSaisie, setSource] = useState<Emplacement | null>(null);
  const source = sourceSaisie ?? emplacementParDefaut(canal);
  // Le camion et le dépôt ne concernent que les articles de la Parfumerie Mobile :
  // un parfum d'une marque maison sort toujours du stock de sa marque.
  const catalogueMobile = useMemo(() => donnees.catalogue.filter((r) => !estMarqueMaison(r.espace)), [donnees.catalogue]);
  const totalCamion = useMemo(() => catalogueMobile.reduce((a, r) => a + r.formats.reduce((b, f) => b + f.quantiteCamion, 0), 0), [catalogueMobile]);
  const totalDepot = useMemo(() => catalogueMobile.reduce((a, r) => a + r.formats.reduce((b, f) => b + Math.max(0, f.quantite - f.quantiteCamion), 0), 0), [catalogueMobile]);
  const catalogue = useMemo(
    () => donnees.catalogue.map((r) => ({ ...r, formats: r.formats.map((f) => ({ ...f, quantite: estMarqueMaison(r.espace) ? f.quantite : source === "CAMION" ? f.quantiteCamion : f.quantite - f.quantiteCamion })) })),
    [donnees.catalogue, source],
  );
  const formats = useMemo(() => new Map(catalogue.flatMap((r) => r.formats.map((f) => [f.id, { ...f, reference: r }] as const))), [catalogue]);
  const bloquer = donnees.politiqueStock === "BLOQUER";
  const peutModifierPrix = admin || prixModifiable;

  const testeurs = useMemo(() => new Map(donnees.testeurs.map((t) => [t.id, t])), [donnees.testeurs]);
  const total = lignes.reduce((acc, l) => {
    if (l.type === "DECANTE") {
      const pu = saisieVersCents(l.prix);
      return l.testeurId && pu !== null && pu >= 0 ? acc + pu : acc;
    }
    const f = formats.get(l.formatId);
    if (!f) return acc;
    const q = Number(l.quantite);
    const pu = peutModifierPrix && l.prix !== "" ? saisieVersCents(l.prix) : f.prixVenteCents;
    return Number.isInteger(q) && q > 0 && pu !== null ? acc + q * pu : acc;
  }, 0);

  // Parts du paiement en plusieurs moyens : un seul montant laissé vide reçoit le reste.
  const partsMixte = useMemo(() => {
    const saisis = MOYENS_PAIEMENT_PROPOSES.map((m) => ({ moyen: m, brut: (montantsMixte[m] ?? "").trim() }));
    const remplis = saisis.filter((x) => x.brut !== "");
    const invalide = remplis.some((x) => saisieVersCents(x.brut) === null);
    const somme = remplis.reduce((a, x) => a + (saisieVersCents(x.brut) ?? 0), 0);
    const vides = saisis.filter((x) => x.brut === "");
    const reste = total - somme;
    // Le reste va au premier moyen laissé vide : carte, puis espèces, puis virement.
    const ordre = ["CARTE", "ESPECES", "VIREMENT"] as const;
    const auto = reste > 0 && remplis.length > 0 ? (ordre.find((m) => vides.some((v) => v.moyen === m)) ?? null) : null;
    const parts = [
      ...remplis.map((x) => ({ moyen: x.moyen, montantCents: saisieVersCents(x.brut) ?? 0 })),
      ...(auto ? [{ moyen: auto, montantCents: reste }] : []),
    ].filter((x) => x.montantCents > 0);
    return { parts, invalide, reste: auto ? 0 : reste, auto };
  }, [montantsMixte, total]);

  const nbArticles = lignes.reduce((a, l) => (l.type === "DECANTE" ? (l.testeurId ? a + 1 : a) : formats.has(l.formatId) ? a + (Number(l.quantite) || 0) : a), 0);

  // Avertit avant de quitter la page avec une saisie en cours (changement d'espace, VEN-02).
  useEffect(() => {
    const sale = !succes && (client !== "" || lignes.some((l) => l.formatId || l.testeurId));
    if (!sale) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [client, lignes, succes]);

  const majLigne = (cleLigne: string, p: Partial<Ligne>) => setLignes((ls) => ls.map((l) => (l.cle === cleLigne ? { ...l, ...p } : l)));

  const localiser = async () => {
    if (!("geolocation" in navigator)) {
      setGeoEtat("indisponible");
      return;
    }
    setGeoEtat("recherche");
    let pos: GeolocationPosition;
    try {
      pos = await positionPrecise();
    } catch (err) {
      setGeoEtat((err as GeolocationPositionError)?.code === 1 ? "refus" : "indisponible");
      return;
    }
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    // Adresse et ville exactes (service de l'État) ; les coordonnées ne quittent pas le téléphone.
    let trouvee: AdresseTrouvee | null = null;
    try {
      trouvee = await adresseDepuisPosition(lat, lng, AbortSignal.timeout(6000));
    } catch {}
    if (trouvee) {
      setAdresse({ ...trouvee, precisionM: Math.round(accuracy) });
      setLieuArrivee((a) => a || trouvee.libelle);
    } else setAdresse(null);
    // Zone : d'après le code postal si possible, sinon la zone la plus proche.
    const parCodePostal = trouvee ? zoneDuCodePostal(trouvee.codePostal, donnees.zones) : null;
    const zone = parCodePostal ?? suggererZone({ lat, lng, precisionM: accuracy }, donnees.zones)?.zone ?? null;
    if (zone) {
      setSuggestion(zone.id);
      setZoneId(zone.id);
      setProvenance("PROPOSEE");
    }
    setGeoEtat(zone || trouvee ? "ok" : accuracy > 5000 ? "imprecise" : "indisponible");
  };

  const choisirZone = (v: string) => {
    if (v === "aucune") {
      setZoneId("");
      setProvenance("NON_RENSEIGNEE");
    } else {
      setZoneId(v);
      setProvenance(v === suggestion ? "PROPOSEE" : "SAISIE");
    }
  };

  const validerLocal = () => {
    const e: Record<string, string> = {};
    if (client.trim().length < 2) e.client = "Indiquez le nom ou le libellé du client.";
    if (!dateVente) e.dateVente = "Date obligatoire.";
    else if (dateVente > aujourdhui) e.dateVente = "La date de vente ne peut pas être dans le futur.";
    // Millilitres demandés par testeur, cumulés sur les lignes de la vente.
    const demandes = new Map<string, number>();
    lignes.forEach((l, i) => {
      if (l.type === "DECANTE") {
        const t = testeurs.get(l.testeurId);
        if (!t) e[`ligne-${i}-format`] = "Choisissez le testeur prélevé.";
        const ml = Number(l.ml);
        if (!Number.isInteger(ml) || ml < 1 || ml > 500) e[`ligne-${i}-quantite`] = "Quantité en ml (entier).";
        else if (t && t.resteMl !== null) {
          const cumul = (demandes.get(t.id) ?? 0) + ml;
          demandes.set(t.id, cumul);
          if (cumul > t.resteMl)
            e[`ligne-${i}-quantite`] = t.resteMl === 0 ? "Testeur vide : il faut le remplacer." : `Il reste ${Math.max(t.resteMl - cumul + ml, 0)} ml dans ce testeur.`;
        }
        const pu = saisieVersCents(l.prix);
        if (l.prix === "" || pu === null || pu < 0) e[`ligne-${i}-prix`] = "Indiquez le prix de la décante.";
        return;
      }
      const f = formats.get(l.formatId);
      if (!f) e[`ligne-${i}-format`] = "Choisissez une référence et un format.";
      const q = Number(l.quantite);
      if (!Number.isInteger(q) || q < 1) e[`ligne-${i}-quantite`] = "Quantité entière positive.";
      else if (f && bloquer && q > f.quantite) e[`ligne-${i}-quantite`] = `Stock insuffisant ${estMarqueMaison(f.reference.espace) ? `chez ${ESPACES[f.reference.espace].nom}` : source === "CAMION" ? "dans le camion" : "au dépôt"} : ${Math.max(f.quantite, 0)} disponible(s).`;
      if (peutModifierPrix && l.prix !== "" && (saisieVersCents(l.prix) === null || (saisieVersCents(l.prix) ?? 0) < 0)) e[`ligne-${i}-prix`] = "Prix invalide.";
    });
    if (donnees.zoneObligatoire && !zoneId) e.zone = "La zone de vente est obligatoire.";
    if (reglee && mixte) {
      if (partsMixte.invalide) e.moyenPaiement = "Montant mal saisi (ex. 12,50).";
      else if (partsMixte.parts.length < 2) e.moyenPaiement = "Indiquez au moins deux moyens avec leur montant.";
      else if (partsMixte.reste !== 0) e.moyenPaiement = partsMixte.reste > 0 ? `Il reste ${euros(partsMixte.reste)} à répartir.` : `Les montants dépassent le total de ${euros(-partsMixte.reste)}.`;
    }
    if (admin && coutCommande !== "" && saisieVersCents(coutCommande) === null) e.coutCommande = "Montant invalide.";
    return e;
  };

  const envoyer = () => {
    const e = validerLocal();
    setErreurs(e);
    setMessage(null);
    if (Object.keys(e).length) {
      toast.error("Certains champs sont à corriger.");
      return;
    }
    const payload = {
      cleIdempotence: cle,
      client: client.trim(),
      clientId,
      commentaire: commentaire.trim() || undefined,
      dateVente,
      canal,
      vendeurId: admin && vendeurId ? vendeurId : undefined,
      zoneId: zoneId || null,
      zoneProvenance: zoneId ? provenance : "NON_RENSEIGNEE",
      lignes: lignes.map((l) =>
        l.type === "DECANTE"
          ? { formatId: "", quantite: 1, prixUnitaireCents: saisieVersCents(l.prix), type: l.type, testeurId: l.testeurId, decanteMl: Number(l.ml) }
          : { formatId: l.formatId, quantite: Number(l.quantite), prixUnitaireCents: peutModifierPrix && l.prix !== "" ? saisieVersCents(l.prix) : null, type: l.type },
      ),
      coutCommandeCents: admin && coutCommande !== "" ? saisieVersCents(coutCommande) : null,
      regleeLe: reglee ? dateVente : null,
      // Le moyen de paiement n'a de sens qu'une fois la vente réglée.
      moyenPaiement: reglee ? (mixte ? "MIXTE" : moyenPaiement) : null,
      reglements: reglee && mixte ? partsMixte.parts : null,
      ville: adresse?.ville ?? null,
      lieuDepart: lieuDepart.trim() || null,
      lieuArrivee: lieuArrivee.trim() || null,
      sourceStock: source,
      livraison: livraisonDate ? { etat: admin ? "CONFIRMEE" : "PREFERENCE", date: livraisonDate, creneau: livraisonCreneau || null, ville: livraisonVille || null } : null,
    };
    demarrer(async () => {
      try {
        const r = await declarerVente(payload);
        setIncertain(false);
        if (r.ok && r.donnees) {
          try {
            if (lieuDepart.trim()) localStorage.setItem(CLE_DEPART, lieuDepart.trim());
            if (zoneId) localStorage.setItem(CLE_ZONE, zoneId);
          } catch {}
          setSucces(r.donnees);
        } else if (!r.ok) {
          setErreurs(r.champs ?? {});
          setMessage(r.message);
          toast.error(r.message);
        }
      } catch {
        // Réponse perdue : la vente a pu être enregistrée. On garde la clé pour relancer sans doublon.
        setIncertain(true);
      }
    });
  };

  // La carte scannée désigne le client ; la retirer libère le champ.
  const choisirCarte = (c: CarteScannee | null) => {
    if (c || carte) {
      setClient(c?.clientNom ?? "");
      setClientId(c?.clientId ?? null);
    }
    setCarte(c);
    if (c) setErreurs((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== "client")));
  };

  const recommencer = () => {
    setSucces(null);
    setCarte(null);
    setCle(nouvelleCle());
    setLignes([ligneVide()]);
    setClient("");
    setClientId(null);
    setCommentaire("");
    setCoutCommande("");
    setLivraisonDate("");
    setLivraisonCreneau("");
    setLivraisonVille("");
    setLieuArrivee("");
    setMontantsMixte({});
    setMixte(false);
    setAdresse(null);
    setErreurs({});
    setMessage(null);
    setIncertain(false);
    if (provenance === "NON_RENSEIGNEE") setZoneId("");
  };

  if (succes) {
    return (
      <Card className="mx-auto w-full max-w-xl animate-in fade-in-0 slide-in-from-bottom-3 duration-500">
        <CardHeader className="justify-items-center text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-50 animate-in zoom-in-50 duration-500"><CheckCircle2Icon className="size-10 text-emerald-600" /></span>
          <CardTitle className="text-xl">{succes.statut === "deja" ? "Vente déjà enregistrée" : "Vente enregistrée"}</CardTitle>
          <CardDescription>
            {succes.ventes.length > 1 ? "Références" : "Référence de la vente"} <span className="font-mono font-semibold text-foreground">{succes.numero}</span> · total {euros(succes.montantCents)}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-center text-sm text-muted-foreground">
          {succes.ventes.some((v) => v.espace !== "pm") && (
            <ul className="mx-auto mb-3 max-w-xs space-y-1 text-foreground" aria-label="Chiffre d'affaires par espace">
              {succes.ventes.map((v) => (
                <li key={v.venteId} className="flex justify-between gap-4"><span>CA {ESPACES[v.espace].nom}</span><span className="tabular-nums">{euros(v.montantCents)}</span></li>
              ))}
            </ul>
          )}
          {succes.fidelite && <p className="mb-3 text-lg font-semibold text-foreground">+{succes.fidelite.gagnes} points de fidélité, {succes.fidelite.points} au total</p>}
          {succes.statut === "deja" ? "La relance a retrouvé la vente existante : aucun doublon, aucun mouvement de stock supplémentaire." : "Le journal, le stock et les indicateurs sont à jour."}
        </CardContent>
        <CardFooter className="flex-col gap-2 sm:flex-row sm:justify-center">
          <Button size="lg" className="w-full sm:w-auto" onClick={recommencer}>
            <PlusIcon /> {admin ? "Nouvelle vente" : "Déclarer une nouvelle vente"}
          </Button>
          <Button size="lg" variant="outline" className="w-full sm:w-auto" asChild>
            <Link href={lienJournal}>{admin ? "Voir le journal des ventes" : "Voir mes ventes"}</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px] items-start">
      <FieldGroup>
        {incertain && (
          <Alert variant="destructive">
            <WifiOffIcon />
            <AlertTitle>Vente à vérifier</AlertTitle>
            <AlertDescription>
              La réponse du serveur n&apos;est pas parvenue : la vente n&apos;est peut-être pas enregistrée. Votre saisie est conservée. Relancez quand le réseau revient : la même tentative est réutilisée, sans risque de doublon.
              <Button size="sm" variant="outline" className="mt-2" onClick={envoyer} disabled={enCours}>
                <RotateCwIcon /> Relancer l&apos;enregistrement
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {message && !incertain && (
          <Alert variant="destructive">
            <TriangleAlertIcon />
            <AlertTitle>Vente non enregistrée</AlertTitle>
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}

        <Field>
          <FieldLabel>Stock utilisé</FieldLabel>
          <ControleSegmente
            libelle="Origine du stock"
            valeur={source}
            onChange={(v) => setSource(v as Emplacement)}
            options={[
              { valeur: "CAMION", libelle: `${EMPLACEMENTS.CAMION} · ${totalCamion}` },
              { valeur: "DEPOT", libelle: `${EMPLACEMENTS.DEPOT} · ${totalDepot}` },
            ]}
          />
          <FieldDescription>
            {source === "CAMION" ? "Vente en direct : les articles sortent du camion." : "Les articles sortent du point de stockage, comme une commande du site."}
            {" "}Les parfums Maison Maya, Amari et Sans marque sortent du stock de leur marque et comptent dans son chiffre d&apos;affaires.
          </FieldDescription>
        </Field>

        <div className="space-y-4">
          {lignes.map((l, i) => {
            const ref = catalogue.find((r) => r.id === l.referenceId);
            const f = formats.get(l.formatId);
            const q = Number(l.quantite) || 0;
            const maison = !!ref && estMarqueMaison(ref.espace);
            return (
              <Card key={l.cle} className="gap-4 py-4">
                <CardContent className="space-y-4 px-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Article {lignes.length > 1 ? i + 1 : ""}</span>
                    {lignes.length > 1 && (
                      <Button variant="ghost" size="icon" className="size-11" aria-label="Retirer l'article" onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}>
                        <Trash2Icon />
                      </Button>
                    )}
                  </div>
                  <ControleSegmente
                    libelle="Type d'article"
                    valeur={l.type}
                    onChange={(v) => majLigne(l.cle, { type: v as TypeVente, prix: v === "DECANTE" || l.type === "DECANTE" ? "" : l.prix })}
                    options={(Object.keys(LIBELLES_TYPE) as TypeVente[]).map((t) => ({ valeur: t, libelle: LIBELLES_TYPE[t] }))}
                  />
                  {l.type === "DECANTE" ? (
                    <>
                      <Field data-invalid={!!erreurs[`ligne-${i}-format`] || undefined}>
                        <FieldLabel htmlFor={`testeur-${l.cle}`}>Testeur prélevé</FieldLabel>
                        <SelecteurTesteur id={`testeur-${l.cle}`} testeurs={donnees.testeurs} valeur={l.testeurId} invalide={!!erreurs[`ligne-${i}-format`]} onChoisir={(v) => majLigne(l.cle, { testeurId: v })} />
                        <FieldDescription>Aucune sortie de stock : la recette de la décante entre dans le chiffre d&apos;affaires et amortit ce testeur.</FieldDescription>
                        {erreurs[`ligne-${i}-format`] && <FieldError>{erreurs[`ligne-${i}-format`]}</FieldError>}
                        {testeurs.get(l.testeurId) && (
                          <TesteurFini
                            key={l.testeurId}
                            testeurId={l.testeurId}
                            libelle={testeurs.get(l.testeurId)!.libelle}
                            vide={testeurs.get(l.testeurId)!.resteMl === 0}
                            onRemplace={(neufId) => majLigne(l.cle, { testeurId: neufId ?? "" })}
                          />
                        )}
                      </Field>
                      <div className="grid grid-cols-1 gap-3">
                        <Field data-invalid={!!erreurs[`ligne-${i}-quantite`] || undefined}>
                          <FieldLabel htmlFor={`ml-${l.cle}`}>Quantité (ml)</FieldLabel>
                          {/* 10 ml, 15 ml, ou une autre quantité saisie : tout tient sur une ligne. */}
                          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Quantité de la décante">
                            {["10", "15"].map((v) => (
                              <Button key={v} type="button" variant={l.ml === v ? "default" : "outline"} className="h-11 rounded-xl px-2" aria-pressed={l.ml === v} onClick={() => majLigne(l.cle, { ml: v })}>
                                {v} ml
                              </Button>
                            ))}
                            <Input
                              id={`ml-${l.cle}`}
                              inputMode="numeric"
                              aria-label="Autre quantité en ml"
                              className={cn("h-11 min-w-0 text-center text-base font-semibold tabular-nums", l.ml !== "" && l.ml !== "10" && l.ml !== "15" && "shadow-[0_0_0_1px_var(--crm-accent)]")}
                              placeholder="Autre ml"
                              value={l.ml === "10" || l.ml === "15" ? "" : l.ml}
                              onChange={(e) => majLigne(l.cle, { ml: e.target.value.replace(/[^\d]/g, "").slice(0, 3) })}
                            />
                          </div>
                          {erreurs[`ligne-${i}-quantite`] && <FieldError>{erreurs[`ligne-${i}-quantite`]}</FieldError>}
                        </Field>
                        <Field data-invalid={!!erreurs[`ligne-${i}-prix`] || undefined}>
                          <FieldLabel htmlFor={`p-${l.cle}`}>Prix de la décante</FieldLabel>
                          <Input id={`p-${l.cle}`} inputMode="decimal" className="h-11 tabular-nums" placeholder="Ex. 15" value={l.prix} onChange={(e) => majLigne(l.cle, { prix: e.target.value })} />
                          {erreurs[`ligne-${i}-prix`] && <FieldError>{erreurs[`ligne-${i}-prix`]}</FieldError>}
                        </Field>
                      </div>
                    </>
                  ) : (
                  <>
                  <Field data-invalid={!!erreurs[`ligne-${i}-format`] || undefined}>
                    <FieldLabel htmlFor={`ref-${l.cle}`}>Parfum</FieldLabel>
                    <SelecteurReference
                      id={`ref-${l.cle}`}
                      catalogue={catalogue}
                      valeur={l.referenceId}
                      bloquer={bloquer}
                      invalide={!!erreurs[`ligne-${i}-format`]}
                      onChoisir={(v) => {
                        const r = catalogue.find((x) => x.id === v);
                        const disponibles = r?.formats.filter((x) => !bloquer || x.quantite > 0) ?? [];
                        majLigne(l.cle, { referenceId: v, formatId: disponibles.length === 1 ? disponibles[0].id : "", prix: "" });
                      }}
                    />
                  </Field>
                  {ref && (
                    <Field data-invalid={!!erreurs[`ligne-${i}-format`] || undefined}>
                      <FieldLabel>Format</FieldLabel>
                      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Format">
                        {ref.formats.map((x) => {
                          const indispo = bloquer && x.quantite <= 0;
                          const choisi = l.formatId === x.id;
                          return (
                            <button
                              key={x.id}
                              type="button"
                              role="radio"
                              aria-checked={choisi}
                              aria-label={`${x.libelle}, ${euros(x.prixVenteCents)}, ${x.quantite > 0 ? `${x.quantite} ${maison ? "en stock" : source === "CAMION" ? "dans le camion" : "au dépôt"}` : "rupture"}`}
                              disabled={indispo}
                              onClick={() => majLigne(l.cle, { formatId: x.id, prix: "" })}
                              className={`crm-choix min-h-16 rounded-2xl p-2.5 text-left text-sm disabled:opacity-40 ${choisi ? "bg-primary text-primary-foreground" : "bg-[var(--crm-fill)] hover:bg-[var(--crm-fill-fort)]"}`}
                            >
                              <div className="font-medium">{x.libelle}</div>
                              <div className="tabular-nums">{euros(x.prixVenteCents)}</div>
                              <div className={`text-xs ${choisi ? "opacity-80" : "text-muted-foreground"}`}>{x.quantite > 0 ? `${x.quantite} ${maison ? "en stock" : source === "CAMION" ? "à bord" : "au dépôt"}` : source === "CAMION" && !maison ? "Pas à bord" : "Rupture"}</div>
                            </button>
                          );
                        })}
                      </div>
                      {erreurs[`ligne-${i}-format`] && <FieldError>{erreurs[`ligne-${i}-format`]}</FieldError>}
                    </Field>
                  )}
                  <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
                    <Field data-invalid={!!erreurs[`ligne-${i}-quantite`] || undefined}>
                      <FieldLabel htmlFor={`q-${l.cle}`}>Quantité</FieldLabel>
                      <div className="flex items-center gap-1">
                        <Button type="button" variant="outline" size="icon-lg" className="size-11 shrink-0 rounded-xl" aria-label="Diminuer" onClick={() => majLigne(l.cle, { quantite: String(Math.max(1, q - 1)) })}>
                          <MinusIcon />
                        </Button>
                        <Input id={`q-${l.cle}`} inputMode="numeric" className="h-11 min-w-0 text-center text-base font-semibold tabular-nums" value={l.quantite} onChange={(e) => majLigne(l.cle, { quantite: e.target.value.replace(/[^\d]/g, "") })} />
                        <Button type="button" variant="outline" size="icon-lg" className="size-11 shrink-0 rounded-xl" aria-label="Augmenter" onClick={() => majLigne(l.cle, { quantite: String(q + 1) })}>
                          <PlusIcon />
                        </Button>
                      </div>
                      {erreurs[`ligne-${i}-quantite`] && <FieldError>{erreurs[`ligne-${i}-quantite`]}</FieldError>}
                    </Field>
                    <Field data-invalid={!!erreurs[`ligne-${i}-prix`] || undefined}>
                      <FieldLabel htmlFor={`p-${l.cle}`}>Prix unitaire</FieldLabel>
                      {peutModifierPrix ? (
                        <Input id={`p-${l.cle}`} inputMode="decimal" className="h-11 tabular-nums" placeholder={f ? centsVersSaisie(f.prixVenteCents) : "—"} value={l.prix} onChange={(e) => majLigne(l.cle, { prix: e.target.value })} disabled={!f} />
                      ) : (
                        <div className="flex h-11 items-center rounded-xl bg-[var(--crm-fill)] px-3 tabular-nums text-sm font-medium">{f ? euros(f.prixVenteCents) : "—"}</div>
                      )}
                      {erreurs[`ligne-${i}-prix`] && <FieldError>{erreurs[`ligne-${i}-prix`]}</FieldError>}
                    </Field>
                  </div>
                  </>
                  )}
                </CardContent>
              </Card>
            );
          })}
          {erreurs.lignes && <p className="text-sm text-destructive">{erreurs.lignes}</p>}
          <Button type="button" variant="outline" onClick={() => setLignes((ls) => [...ls, ligneVide()])} disabled={lignes.length >= 10}>
            <PlusIcon /> Ajouter un article
          </Button>
        </div>

        <FieldSeparator />

        <Field data-invalid={!!erreurs.client || undefined}>
          <FieldLabel htmlFor="client">Client</FieldLabel>
          <ChampClient espace="pm" id="client" nom={client} clientId={clientId} invalide={!!erreurs.client} placeholder="Nom ou téléphone (ou « client de passage »)" onChange={(n, idc) => { setClient(n); setClientId(idc); if (carte && idc !== carte.clientId) setCarte(null); }} />
          {erreurs.client && <FieldError>{erreurs.client}</FieldError>}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={!!erreurs.dateVente || undefined}>
            <FieldLabel htmlFor="dateVente">Date de vente</FieldLabel>
            <Input id="dateVente" type="date" className="h-11" value={dateVente} max={aujourdhui} onChange={(e) => setDateVente(e.target.value)} />
            <FieldDescription>Distincte de l&apos;heure de saisie, enregistrée automatiquement.</FieldDescription>
            {erreurs.dateVente && <FieldError>{erreurs.dateVente}</FieldError>}
          </Field>
          <Field data-invalid={!!erreurs.zone || undefined}>
            <FieldLabel htmlFor="vente-zone">Zone de vente</FieldLabel>
            <div className="flex gap-2">
              <Select value={zoneId || (donnees.zoneObligatoire ? "" : "aucune")} onValueChange={choisirZone}>
                <SelectTrigger id="vente-zone" className="min-w-0 flex-1 h-11">
                  <SelectValue placeholder="Choisir une zone" />
                </SelectTrigger>
                <SelectContent>
                  {!donnees.zoneObligatoire && <SelectItem value="aucune">Zone non renseignée</SelectItem>}
                  {donnees.zones.map((z) => (
                    <SelectItem key={z.id} value={z.id}>
                      {z.libelle}
                      {z.id === suggestion ? " (proposée)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" size="icon-lg" className="size-11" onClick={localiser} aria-label="Me localiser : zone et adresse actuelles" disabled={geoEtat === "recherche"}>
                {geoEtat === "recherche" ? <Spinner /> : <LocateFixedIcon />}
              </Button>
            </div>
            <FieldDescription>
              {geoEtat === "ok" && !adresse && "Zone proposée d'après votre position. Vous pouvez la remplacer."}
              {geoEtat === "refus" && "Localisation refusée : choisissez la zone dans la liste."}
              {geoEtat === "indisponible" && "Position introuvable : activez la localisation précise du téléphone ou choisissez dans la liste."}
              {geoEtat === "imprecise" && "Position trop imprécise : choisissez dans la liste."}
              {geoEtat === "inactif" && "Le bouton trouve votre adresse et votre ville ; les coordonnées GPS ne sont pas conservées."}
              {geoEtat === "recherche" && "Recherche de la position précise…"}
            </FieldDescription>
            {adresse && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--crm-fill)] px-3 py-2 text-sm">
                <MapPinIcon className="mt-0.5 size-4 shrink-0 text-[var(--crm-accent)]" aria-hidden="true" />
                <span className="min-w-0">
                  <strong className="block">{adresse.ville}</strong>
                  <span className="text-muted-foreground">{adresse.libelle} · précision ±{adresse.precisionM} m</span>
                </span>
              </div>
            )}
            {zoneId && (
              <Badge variant="outline" className="w-fit">
                {provenance === "PROPOSEE" ? "Provenance : proposée" : "Provenance : choisie"}
              </Badge>
            )}
            {erreurs.zone && <FieldError>{erreurs.zone}</FieldError>}
          </Field>
        </div>
        <Field data-invalid={!!erreurs.moyenPaiement || undefined}>
          <FieldLabel>Moyen de paiement</FieldLabel>
          {!mixte && <div className="crm-paiements" role="radiogroup" aria-label="Moyen de paiement">
            {MOYENS_PAIEMENT_PROPOSES.map((m) => {
              const Icone = ICONES_PAIEMENT[m];
              return (
                <button key={m} type="button" role="radio" aria-checked={moyenPaiement === m} aria-label={MOYENS_PAIEMENT[m]} className="crm-paiement" onClick={() => setMoyenPaiement(m)}>
                  <span><Icone aria-hidden="true" /></span>
                  {COURTS_PAIEMENT[m]}
                </button>
              );
            })}
          </div>}
          {mixte && (
            <div className="space-y-2">
              {MOYENS_PAIEMENT_PROPOSES.map((m) => {
                const Icone = ICONES_PAIEMENT[m];
                const auto = partsMixte.auto === m;
                return (
                  <label key={m} className="flex min-h-12 items-center gap-3 rounded-2xl bg-[var(--crm-fill)] px-3 py-2">
                    <Icone className="size-5 shrink-0" aria-hidden="true" />
                    <span className="flex-1 text-sm font-medium">{COURTS_PAIEMENT[m]}</span>
                    <span className="relative w-32">
                      <Input
                        inputMode="decimal"
                        aria-label={`Montant en ${COURTS_PAIEMENT[m].toLowerCase()}`}
                        className="h-10 pr-7 text-right tabular-nums"
                        placeholder={auto ? centsVersSaisie(partsMixte.parts.find((x) => x.moyen === m)?.montantCents ?? 0) : "0"}
                        value={montantsMixte[m] ?? ""}
                        onChange={(e) => setMontantsMixte((v) => ({ ...v, [m]: e.target.value }))}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">€</span>
                    </span>
                  </label>
                );
              })}
              <p className={cn("text-sm", partsMixte.reste !== 0 || partsMixte.invalide ? "text-destructive" : "text-muted-foreground")}>
                {partsMixte.invalide
                  ? "Montant mal saisi (ex. 12,50)."
                  : partsMixte.reste === 0
                    ? `Réparti : ${partsMixte.parts.map((x) => `${COURTS_PAIEMENT[x.moyen]} ${euros(x.montantCents)}`).join(" + ")}`
                    : partsMixte.reste > 0
                      ? `Reste ${euros(partsMixte.reste)} à répartir sur ${euros(total)}.`
                      : `Dépasse le total de ${euros(-partsMixte.reste)}.`}
                {partsMixte.auto && " (le reste est mis automatiquement)"}
              </p>
            </div>
          )}
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setMixte((v) => !v)}>
            {mixte ? "Un seul moyen de paiement" : "Payer avec plusieurs moyens (ex. carte + espèces)"}
          </Button>
          {erreurs.moyenPaiement && <FieldError>{erreurs.moyenPaiement}</FieldError>}
        </Field>
        <Field orientation="horizontal" className="min-h-12 rounded-2xl bg-[var(--crm-fill)] px-3 py-2">
          <Checkbox id="reglee" className="size-5" checked={reglee} onCheckedChange={(v) => setReglee(v === true)} />
          <FieldLabel htmlFor="reglee" className="flex-1 py-1 font-normal">
            Paiement reçu à la date de vente
          </FieldLabel>
        </Field>

        <Field>
          <FieldLabel>Trajet</FieldLabel>
          <div className="crm-trajet">
            <label className="crm-trajet-etape" data-type="depart">
              <i aria-hidden="true" />
              <span>
                <small>Départ</small>
                <input value={lieuDepart} onChange={(e) => setLieuDepart(e.target.value)} placeholder="Dépôt, marché, adresse…" list="crm-lieux" maxLength={160} autoComplete="off" />
              </span>
            </label>
            <label className="crm-trajet-etape" data-type="arrivee">
              <MapPinIcon aria-hidden="true" />
              <span>
                <small>Arrivée</small>
                <input value={lieuArrivee} onChange={(e) => setLieuArrivee(e.target.value)} placeholder="Adresse ou lieu de remise au client" list="crm-lieux" maxLength={160} autoComplete="off" />
              </span>
            </label>
            <datalist id="crm-lieux">
              {donnees.zones.map((z) => <option key={z.id} value={z.libelle} />)}
            </datalist>
          </div>
          <FieldDescription>Facultatif. Le départ est retenu sur ce téléphone pour la vente suivante.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="commentaire">Commentaire (facultatif)</FieldLabel>
          <Textarea id="commentaire" rows={2} maxLength={500} value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder="Informations utiles uniquement" />
        </Field>

        {PLANIFICATION_LIVRAISONS && <details className="rounded-2xl bg-[var(--crm-carte)] p-4 text-sm shadow-[var(--crm-ombre)]">
          <summary className="cursor-pointer font-medium">Livraison {admin ? "" : "souhaitée"} (facultatif)</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="livDate">Date</FieldLabel>
              <Input id="livDate" type="date" value={livraisonDate} min={dateVente} onChange={(e) => setLivraisonDate(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="livCreneau">Créneau</FieldLabel>
              <Input id="livCreneau" value={livraisonCreneau} onChange={(e) => setLivraisonCreneau(e.target.value)} placeholder="15:00-17:00" />
            </Field>
            <Field>
              <FieldLabel htmlFor="livVille">Ville</FieldLabel>
              <Input id="livVille" value={livraisonVille} onChange={(e) => setLivraisonVille(e.target.value)} />
            </Field>
          </div>
          <p className="mt-2 text-muted-foreground">{admin ? "Saisie par l'administration : enregistrée comme livraison confirmée." : "Enregistrée comme préférence du client ; l'équipe confirme le créneau."}</p>
        </details>}

        {admin && (
          <div className="grid gap-4 sm:grid-cols-3 rounded-2xl bg-[var(--crm-carte)] p-4 shadow-[var(--crm-ombre)]">
            <Field>
              <FieldLabel>Vendeur</FieldLabel>
              <Select value={vendeurId || "moi"} onValueChange={(v) => setVendeurId(v === "moi" ? "" : v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="moi">Moi-même</SelectItem>
                  {donnees.vendeurs.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.nom}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Canal</FieldLabel>
              <Select value={canal} onValueChange={setCanal}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CANAUX).filter(([v]) => v !== "SHOPIFY").map(([v, lib]) => (
                    <SelectItem key={v} value={v}>
                      {lib}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field data-invalid={!!erreurs.coutCommande || undefined}>
              <FieldLabel htmlFor="coutCommande">Prix de touche commande</FieldLabel>
              <Input id="coutCommande" inputMode="decimal" value={coutCommande} onChange={(e) => setCoutCommande(e.target.value)} placeholder="Facultatif" />
              <FieldDescription>Prioritaire sur les coûts unitaires.</FieldDescription>
              {erreurs.coutCommande && <FieldError>{erreurs.coutCommande}</FieldError>}
            </Field>
          </div>
        )}
        <ScanVente carte={carte} totalCents={total} ouvert={scan} onOuvert={setScan} onChange={choisirCarte} />

        <div className="crm-barre-action lg:hidden">
          <div>
            <small>{carte ? `Carte de ${carte.prenom}, +${pointsPourMontant(total, carte.pointsParEuro)} pts` : nbArticles > 0 ? `${nbArticles} article${nbArticles > 1 ? "s" : ""} · ${donnees.base}` : "Aucun article choisi"}</small>
            <strong key={total} data-anime>{euros(total)}</strong>
          </div>
          {!carte && (
            <Button size="lg" variant="outline" className="ml-auto h-12 w-12 rounded-xl px-0" aria-label="Scanner la carte de fidélité" onClick={() => setScan(true)} disabled={enCours}>
              <ScanLineIcon className="size-5" />
            </Button>
          )}
          <Button size="lg" className="h-12 rounded-xl px-5 text-base" onClick={envoyer} disabled={enCours}>
            {enCours ? <Spinner /> : <CheckCircle2Icon />}
            Confirmer
          </Button>
        </div>
      </FieldGroup>

      <Card className="lg:sticky lg:top-24">
        <CardHeader>
          <CardTitle>Récapitulatif</CardTitle>
          <CardDescription>Vérifiez avant de confirmer · montants {donnees.base}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {lignes.map((l) => {
            if (l.type === "DECANTE") {
              const t = testeurs.get(l.testeurId);
              if (!t) return null;
              return (
                <div key={l.cle} className="flex justify-between gap-2">
                  <span>Décante {l.ml || "?"} ml · {t.libelle}</span>
                  <span className="tabular-nums">{euros(saisieVersCents(l.prix) ?? 0)}</span>
                </div>
              );
            }
            const f = formats.get(l.formatId);
            if (!f) return null;
            const pu = peutModifierPrix && l.prix !== "" ? saisieVersCents(l.prix) : f.prixVenteCents;
            return (
              <div key={l.cle} className="flex justify-between gap-2">
                <span>
                  {Number(l.quantite) || 0} × {f.reference.libelle} {f.libelle}{l.type === "BLISTER" ? " · blister" : " · testeur"}
                </span>
                <span className="tabular-nums">{euros((Number(l.quantite) || 0) * (pu ?? 0))}</span>
              </div>
            );
          })}
          <div className="flex justify-between border-t pt-2 text-base font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{euros(total)}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Paiement</span>
            <span className="text-right">
              {mixte && partsMixte.parts.length ? partsMixte.parts.map((x) => `${COURTS_PAIEMENT[x.moyen]} ${euros(x.montantCents)}`).join(" + ") : MOYENS_PAIEMENT[mixte ? "MIXTE" : moyenPaiement]}
              {reglee ? "" : " · à encaisser"}
            </span>
          </div>
          {(lieuDepart || lieuArrivee) && (
            <div className="flex justify-between gap-2 text-muted-foreground">
              <span>Trajet</span>
              <span className="text-right">{lieuDepart || "—"} → {lieuArrivee || "—"}</span>
            </div>
          )}
          <div className="text-muted-foreground">
            {dateVente ? `Vente du ${dateVente.split("-").reverse().join("/")}` : ""} · {zoneId ? donnees.zones.find((z) => z.id === zoneId)?.libelle : "Zone non renseignée"}
          </div>
        </CardContent>
        <CardFooter>
          <Button size="lg" className="w-full h-12 text-base" onClick={envoyer} disabled={enCours}>
            {enCours && <Spinner />}
            Confirmer la vente
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
