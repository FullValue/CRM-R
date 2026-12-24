/**
 * Accès durable Shopify : jeton client_credentials obtenu côté serveur,
 * réutilisé jusqu'à son échéance, renouvelé automatiquement ; test en lecture
 * seule. Données fictives, aucun appel réseau.
 */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { chiffrer, dechiffrer } from "../chiffrement";
import { jetonValide, type BoutiqueAcces, type DependancesAcces } from "../shopify/acces";
import { REQ_TEST, requeteShopify } from "../shopify/client";
import { analyserTest, type ResultatTestShopify } from "../shopify/sync";

const SECRET = "secret-fictif-ne-doit-jamais-fuiter";
const DOMAINE = "boutique-fictive.myshopify.com";
const EMPLACEMENT = "gid://shopify/Location/1";

beforeAll(() => {
  process.env.CHIFFREMENT_CLE ??= randomBytes(32).toString("base64");
});

function boutique(extra: Partial<BoutiqueAcces> = {}): BoutiqueAcces {
  return { id: "b1", domaine: DOMAINE, clientId: "client-fictif-123", secretChiffre: chiffrer(SECRET), jetonChiffre: null, jetonExpireLe: null, ...extra };
}

function json(status: number, corps: unknown) {
  return new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });
}

/** Faux Shopify : chaque jeton émis est numéroté ; GraphQL n'accepte que les jetons listés comme valides. */
function fauxShopify(opts: { erreurOauth?: { status: number; corps: unknown }; refuserGraphql?: (jeton: string) => boolean } = {}) {
  let emis = 0;
  let instant = new Date("2026-12-19T10:00:00Z");
  const enregistres: { jetonChiffre: string | null; jetonExpireLe: Date | null }[] = [];
  const appels: { url: string; init: RequestInit }[] = [];
  const fetchFaux = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    appels.push({ url: u, init: init! });
    if (u.endsWith("/admin/oauth/access_token")) {
      if (opts.erreurOauth) return json(opts.erreurOauth.status, opts.erreurOauth.corps);
      emis++;
      return json(200, { access_token: `jeton-${emis}`, scope: "read_products,read_inventory,read_locations", expires_in: 86399 });
    }
    const jeton = (init!.headers as Record<string, string>)["X-Shopify-Access-Token"];
    if (opts.refuserGraphql?.(jeton)) return json(401, { errors: "Invalid API key or access token" });
    return json(200, { data: { jeton } });
  });
  const d: DependancesAcces = {
    fetch: fetchFaux as unknown as typeof fetch,
    maintenant: () => instant,
    enregistrer: async (_id, data) => {
      enregistres.push(data);
    },
  };
  return {
    d,
    appels,
    enregistres,
    oauth: () => appels.filter((a) => a.url.endsWith("/admin/oauth/access_token")).length,
    avancer: (ms: number) => (instant = new Date(instant.getTime() + ms)),
  };
}

describe("client_credentials : obtention, réutilisation, renouvellement", () => {
  it("obtient un jeton côté serveur avec une requête conforme, et le stocke chiffré avec son échéance", async () => {
    const s = fauxShopify();
    const b = boutique();
    expect(await jetonValide(b, s.d)).toBe("jeton-1");
    const { url, init } = s.appels[0];
    expect(url).toBe(`https://${DOMAINE}/admin/oauth/access_token`);
    expect(init.method).toBe("POST");
    const corps = new URLSearchParams(String(init.body));
    expect(corps.get("grant_type")).toBe("client_credentials");
    expect(corps.get("client_id")).toBe("client-fictif-123");
    expect(corps.get("client_secret")).toBe(SECRET);
    expect(s.enregistres).toHaveLength(1);
    expect(s.enregistres[0].jetonChiffre).not.toContain("jeton-1");
    expect(dechiffrer(s.enregistres[0].jetonChiffre!)).toBe("jeton-1");
    expect(s.enregistres[0].jetonExpireLe!.toISOString()).toBe("2026-12-20T09:59:59.000Z");
  });

  it("réutilise le jeton jusqu'à 5 min avant l'échéance, puis le renouvelle", async () => {
    const s = fauxShopify();
    const b = boutique();
    await jetonValide(b, s.d);
    s.avancer(23 * 3600 * 1000);
    expect(await jetonValide(b, s.d)).toBe("jeton-1");
    expect(s.oauth()).toBe(1);
    s.avancer(56 * 60 * 1000); // à 4 min de l'échéance
    expect(await jetonValide(b, s.d)).toBe("jeton-2");
    expect(s.oauth()).toBe(2);
  });

  it("reprend le jeton mémorisé en base sans redemander", async () => {
    const s = fauxShopify();
    const b = boutique({ jetonChiffre: chiffrer("jeton-en-base"), jetonExpireLe: new Date("2026-12-19T20:00:00Z") });
    expect(await jetonValide(b, s.d)).toBe("jeton-en-base");
    expect(s.oauth()).toBe(0);
  });

  it("sur un 401 GraphQL, renouvelle une seule fois et rejoue la lecture", async () => {
    const s = fauxShopify({ refuserGraphql: (j) => j === "jeton-revoque" });
    const b = boutique({ jetonChiffre: chiffrer("jeton-revoque"), jetonExpireLe: new Date("2026-12-19T20:00:00Z") });
    const r = await requeteShopify<{ jeton: string }>(b, REQ_TEST, {}, s.d);
    expect(r.jeton).toBe("jeton-1");
    expect(s.oauth()).toBe(1);
  });

  it("un 401 persistant après renouvellement donne une erreur d'accès, sans boucle", async () => {
    const s = fauxShopify({ refuserGraphql: () => true });
    await expect(requeteShopify(boutique(), REQ_TEST, {}, s.d)).rejects.toThrow(/Autorisation refusée/);
    expect(s.oauth()).toBe(2);
  });

  it("un jeton permanent (ancienne app) est utilisé tel quel, sans flux OAuth", async () => {
    const s = fauxShopify();
    const b = boutique({ clientId: null, secretChiffre: null, jetonChiffre: chiffrer("shpat_fictif") });
    expect(await jetonValide(b, s.d)).toBe("shpat_fictif");
    expect(s.oauth()).toBe(0);
  });

  it("un jeton expirant sans identifiants n'est pas traité comme permanent", async () => {
    const s = fauxShopify();
    const b = boutique({ clientId: null, secretChiffre: null, jetonChiffre: chiffrer("jeton-24h"), jetonExpireLe: new Date("2026-12-19T09:00:00Z") });
    await expect(jetonValide(b, s.d)).rejects.toThrow(/non configurée/);
  });
});

describe("client_credentials : erreurs d'accès", () => {
  const cas: [string, number, unknown, RegExp][] = [
    ["app non installée", 400, { error: "app_not_installed", error_description: "The application is not installed on this shop." }, /pas installée/],
    ["autre organisation", 400, { error: "shop_not_permitted", error_description: "Client credentials cannot be performed on this shop." }, /même organisation/],
    ["client inconnu", 400, { error: "application_cannot_be_found" }, /Client ID inconnu/],
    ["secret refusé", 401, { error: "invalid_client" }, /Identifiants client refusés/],
  ];
  for (const [nom, status, corps, attendu] of cas) {
    it(nom, async () => {
      const s = fauxShopify({ erreurOauth: { status, corps } });
      const e = await requeteShopify(boutique(), REQ_TEST, {}, s.d).catch((x: Error) => x);
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toMatch(attendu);
      expect((e as Error).message).not.toContain(SECRET);
      expect(s.enregistres).toHaveLength(0);
    });
  }

  it("réseau coupé : erreur marquée incertaine, rien d'enregistré", async () => {
    const s = fauxShopify();
    s.d.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const e = (await jetonValide(boutique(), s.d).catch((x) => x)) as Error & { incertain: boolean };
    expect(e.message).toMatch(/ne répond pas/);
    expect(e.incertain).toBe(true);
    expect(s.enregistres).toHaveLength(0);
  });

  it("secret illisible (clé de chiffrement changée) : message clair", async () => {
    const s = fauxShopify();
    await expect(jetonValide(boutique({ secretChiffre: "aaa:bbb:ccc" }), s.d)).rejects.toThrow(/CHIFFREMENT_CLE/);
  });
});

describe("Test en lecture seule", () => {
  const ok: ResultatTestShopify = {
    shop: { name: "RDM Fragrance", myshopifyDomain: DOMAINE },
    currentAppInstallation: { accessScopes: [{ handle: "read_products" }, { handle: "read_inventory" }, { handle: "read_locations" }] },
    productVariants: { nodes: [{ id: "gid://shopify/ProductVariant/1", sku: "SKU-1", inventoryItem: { id: "gid://shopify/InventoryItem/1" } }] },
    location: { id: EMPLACEMENT, name: "Emplacement de la boutique", isActive: true },
  };
  const attendu = { domaine: DOMAINE, emplacementId: EMPLACEMENT };

  it("boutique, variante et emplacement conformes", () => {
    const r = analyserTest(ok, attendu);
    expect(r.ok).toBe(true);
    expect(r.resume).toContain("Emplacement de la boutique");
  });

  it("autre boutique que le domaine enregistré", () => {
    expect(analyserTest({ ...ok, shop: { ...ok.shop, myshopifyDomain: "autre.myshopify.com" } }, attendu).problemes[0]).toMatch(/autre\.myshopify\.com/);
  });

  it("droit read_locations manquant", () => {
    const r = analyserTest({ ...ok, currentAppInstallation: { accessScopes: [{ handle: "read_products" }, { handle: "read_inventory" }] } }, attendu);
    expect(r.problemes.join(" ")).toMatch(/manquants : read_locations/);
  });

  it("lecture des commandes admise (points de fidélité), droits d'écriture et clients refusés", () => {
    expect(analyserTest({ ...ok, currentAppInstallation: { accessScopes: [...ok.currentAppInstallation!.accessScopes, { handle: "read_orders" }] } }, attendu).ok).toBe(true);
    const r = analyserTest({ ...ok, currentAppInstallation: { accessScopes: [...ok.currentAppInstallation!.accessScopes, { handle: "write_inventory" }, { handle: "write_orders" }, { handle: "read_customers" }] } }, attendu);
    expect(r.ok).toBe(false);
    expect(r.problemes.join(" ")).toMatch(/write_inventory, write_orders, read_customers/);
  });

  it("emplacement introuvable ou désactivé", () => {
    expect(analyserTest({ ...ok, location: null }, attendu).problemes[0]).toMatch(/introuvable/);
    expect(analyserTest({ ...ok, location: { ...ok.location!, isActive: false } }, attendu).problemes[0]).toMatch(/désactivé/);
  });

  it("aucune variante lisible", () => {
    expect(analyserTest({ ...ok, productVariants: { nodes: [] } }, attendu).problemes[0]).toMatch(/Aucune variante/);
  });

  it("la requête de test ne contient aucune mutation", () => {
    expect(REQ_TEST).not.toMatch(/mutation/i);
  });
});
