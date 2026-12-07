/**
 * Adresse et ville à partir d'une position, par le service de géocodage de
 * l'État (Géoplateforme IGN, adresses de la Base Adresse Nationale). Appelé
 * depuis le navigateur : seules l'adresse et la ville sont ensuite
 * enregistrées avec la vente, jamais les coordonnées.
 */
export type AdresseTrouvee = {
  /** Adresse complète (ex. « 8 Place de l'Hôtel de Ville 75004 Paris »). */
  libelle: string;
  /** Commune, ou arrondissement pour Paris, Lyon et Marseille. */
  ville: string;
  codePostal: string;
  /** Écart entre la position et l'adresse trouvée, en mètres. */
  distanceM: number | null;
};

export async function adresseDepuisPosition(lat: number, lng: number, signal?: AbortSignal): Promise<AdresseTrouvee | null> {
  const url = `https://data.geopf.fr/geocodage/reverse?lon=${lng.toFixed(6)}&lat=${lat.toFixed(6)}&index=address&limit=1`;
  const rep = await fetch(url, { signal });
  if (!rep.ok) return null;
  const donnees = (await rep.json()) as { features?: { properties?: Record<string, unknown> }[] };
  const p = donnees.features?.[0]?.properties;
  if (!p || typeof p.city !== "string") return null;
  return {
    libelle: typeof p.label === "string" ? p.label : p.city,
    ville: typeof p.district === "string" && p.district ? p.district : p.city,
    codePostal: typeof p.postcode === "string" ? p.postcode : "",
    distanceM: typeof p.distance === "number" ? p.distance : null,
  };
}

const IDF = ["75", "77", "78", "91", "92", "93", "94", "95"];

/** Zone de chalandise d'après le département du code postal (Île-de-France, Oise). */
export function zoneDuCodePostal<Z extends { id: string; libelle: string }>(codePostal: string, zones: readonly Z[]): Z | null {
  const dep = codePostal.slice(0, 2);
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const cible = IDF.includes(dep) ? "ile-de-france" : dep === "60" ? "oise" : null;
  if (!cible) return null;
  return zones.find((z) => norm(z.libelle).includes(cible)) ?? null;
}

/**
 * Position la plus précise obtenue en quelques secondes : le GPS s'affine
 * après le premier relevé. S'arrête dès ±30 m, sinon au bout de `dureeMs`.
 */
export function positionPrecise(dureeMs = 9000): Promise<GeolocationPosition> {
  return new Promise((resoudre, rejeter) => {
    let meilleure: GeolocationPosition | null = null;
    const finir = () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(minuteur);
      if (meilleure) resoudre(meilleure);
      else rejeter(new Error("indisponible"));
    };
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        if (!meilleure || pos.coords.accuracy < meilleure.coords.accuracy) meilleure = pos;
        if (pos.coords.accuracy <= 30) finir();
      },
      (err) => {
        navigator.geolocation.clearWatch(id);
        clearTimeout(minuteur);
        if (meilleure) resoudre(meilleure);
        else rejeter(err);
      },
      { enableHighAccuracy: true, timeout: dureeMs, maximumAge: 0 },
    );
    const minuteur = setTimeout(finir, dureeMs);
  });
}
