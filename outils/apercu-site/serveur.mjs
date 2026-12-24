/**
 * Aperçu local du site RDM : rend le vrai thème Shopify (en-tête, accueil, pied
 * de page, carte de fidélité) avec des produits d'exemple tirés des packshots,
 * et le relie au CRM local. Outil de développement : rien n'est envoyé à
 * Shopify, aucune commande réelle.
 *   THEME_RDM   dossier du thème        CRM_LOCAL   adresse du CRM
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Liquid, Tag } from "liquidjs";

const THEME = process.env.THEME_RDM ?? "/Users/m/Desktop/R- RDM FRAGRANCES/rdm-theme";
const PHOTOS = process.env.PHOTOS_RDM ?? path.join(THEME, "../Packshots RDM");
const CRM = process.env.CRM_LOCAL ?? "http://localhost:3100";
const PORT = Number(process.env.PORT ?? 3200);
const attendre = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const derniers = new Map();
/** iCloud rend parfois un fichier vide pendant une synchronisation : on relit, puis on garde la dernière bonne version. */
function lire(f) {
  for (let essai = 0; essai < 4; essai++) {
    const texte = fs.readFileSync(path.join(THEME, f), "utf8");
    if (texte) { derniers.set(f, texte); return texte; }
    attendre(150);
  }
  return derniers.get(f) ?? "";
}
const json = (f) => JSON.parse(lire(f).replace(/^\s*\/\*[\s\S]*?\*\//, ""));
const TYPES = { ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json" };

const produits = fs.readdirSync(PHOTOS).filter((f) => f.endsWith(".jpg")).map((f, i) => {
  const handle = f.replace(".jpg", "");
  const titre = handle.split("-").map((m) => m[0].toUpperCase() + m.slice(1)).join(" ");
  const image = { src: `/photos/${f}`, alt: titre, width: 1000, height: 1000, toString: () => `/photos/${f}` };
  const variantes = [["50 ml", 8500 + i * 500], ["10 ml", 2900]].map(([title, price], k) => ({ id: 1000 + i * 10 + k, title, option1: title, price, available: true, options: [title] }));
  return { id: i + 1, handle, title: titre, vendor: titre.split(" ")[0], type: "", url: `/products/${handle}`, available: true, price: variantes[1].price, price_min: 2900, price_varies: true, compare_at_price: null, featured_media: image, featured_image: image, media: [image], images: [image], variants: variantes, options: ["Format"], options_with_values: [{ name: "Format", values: ["50 ml", "10 ml"] }], tags: [], metafields: { custom: {}, reviews: {} }, description: "", selected_or_first_available_variant: variantes[0], has_only_default_variant: false };
});
const collection = (title, liste) => ({ title, handle: title, url: "/collections/all", products: liste, products_count: liste.length, all_products_count: liste.length, image: null, metafields: { custom: {} } });
const collections = { all: collection("Tous", produits), nouveautes: collection("Nouveautés", produits.slice(0, 9)), "best-sellers": collection("Best-sellers", [...produits].reverse()) };

/** Images de la médiathèque Shopify : remplacées par le packshot le plus proche. */
function imageBoutique(ref) {
  const nom = String(ref).split("/").pop();
  const mots = nom.toLowerCase().split(/[^a-z0-9]+/).filter((m) => m.length > 3);
  const note = (p) => mots.filter((m) => p.handle.includes(m)).length;
  const p = [...produits].sort((a, b) => note(b) - note(a))[0];
  return p.featured_media;
}
/** Vidéos de la médiathèque, lues sur le site en ligne. */
const VIDEOS = { "saimetti-fading-sun-teaser.mp4": { url: "https://rdm-parfumerie.com/cdn/shop/videos/c/vp/3ad6f690e58f4b8cb7c2086135034da4/3ad6f690e58f4b8cb7c2086135034da4.HD-1080p-2.5Mbps-105172733.mp4?v=0", image: "https://rdm-parfumerie.com/cdn/shop/files/preview_images/3ad6f690e58f4b8cb7c2086135034da4.thumbnail.0000000000_1200x.jpg" } };
const resoudre = (v) => {
  const film = typeof v === "string" && VIDEOS[v.replace("shopify://files/videos/", "")];
  if (film) return { sources: [{ mime_type: "video/mp4", url: film.url, height: 1080, width: 606 }], preview_image: { src: film.image } };
  // La bannière garde sa vraie photo : son cadrage compte sous l'en-tête transparent.
  if (v === "shopify://shop_images/saimetti-hero-fading-sun.jpg") return { src: "https://rdm-parfumerie.com/cdn/shop/files/saimetti-hero-fading-sun.jpg?width=2800", alt: "Fading Sun" };
  if (typeof v === "string" && v.startsWith("shopify://shop_images/")) return imageBoutique(v);
  if (typeof v === "string" && v.startsWith("shopify://")) return "";
  return v;
};
const lireSchema = (texte) => { const m = texte.match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema/); return m ? JSON.parse(m[1].replace(/,(\s*[\]}])/g, "$1")) : {}; };
const defauts = (champs = []) => Object.fromEntries(champs.filter((c) => c.id).map((c) => [c.id, c.default ?? ""]));

const panier = { articles: [], attributs: {}, codes: [] };
/** Codes promo d'exemple : part retirée du panier. */
const CODES = { TEST10: 0.1, NOEL2026: 0.2 };
const vuePanier = () => {
  const items = panier.articles.map((a) => {
    const p = produits.find((x) => x.variants.some((v) => v.id === a.id)) ?? produits[0];
    const v = p.variants.find((x) => x.id === a.id) ?? p.variants[0];
    return { key: `${a.id}:x`, id: a.id, quantity: a.quantity, title: p.title, product_title: p.title, variant_title: v.title, product: p, variant: v, image: p.featured_media, url: p.url, price: v.price, final_price: v.price, original_price: v.price, final_line_price: v.price * a.quantity, original_line_price: v.price * a.quantity, line_price: v.price * a.quantity, properties: {}, options_with_values: [] };
  });
  const brut = items.reduce((n, i) => n + i.final_line_price, 0);
  const discount_codes = panier.codes.map((code) => ({ code, applicable: code.toUpperCase() in CODES }));
  const discount_applications = discount_codes.filter((d) => d.applicable).map((d) => ({ type: "discount_code", title: d.code, total_allocated_amount: Math.round(brut * CODES[d.code.toUpperCase()]) }));
  return { items, discount_codes, discount_applications, item_count: items.reduce((n, i) => n + i.quantity, 0), total_price: brut - discount_applications.reduce((n, d) => n + d.total_allocated_amount, 0), attributes: panier.attributs, note: "" };
};

const moteur = new Liquid({ root: [path.join(THEME, "snippets")], partials: [path.join(THEME, "snippets")], extname: ".liquid", strictFilters: false, strictVariables: false, jsTruthy: false, cache: false });
let styles = new Set(), scripts = new Set();
const bloc = (fin, faire) => class extends Tag {
  constructor(jeton, reste, liquid) {
    super(jeton, reste, liquid);
    this.corps = "";
    while (reste.length) {
      const t = reste.shift();
      if (t.name === fin) return;
      this.corps += t.getText();
    }
  }
  *render(ctx, emetteur) { yield faire(this.corps, ctx, emetteur, this.liquid); }
};
moteur.registerTag("schema", bloc("endschema", () => {}));
moteur.registerTag("doc", bloc("enddoc", () => {}));
moteur.registerTag("stylesheet", bloc("endstylesheet", (c) => void styles.add(c)));
moteur.registerTag("javascript", bloc("endjavascript", (c) => void scripts.add(c)));
class Enveloppe extends Tag {
  constructor(jeton, reste, liquid) {
    super(jeton, reste, liquid);
    this.args = jeton.args;
    this.modeles = [];
    const flux = liquid.parser.parseStream(reste).on(`tag:end${jeton.name}`, () => flux.stop()).on("template", (m) => this.modeles.push(m));
    flux.start();
  }
  *render(ctx, e) {
    const n = this.token.name;
    e.write(n === "style" ? "<style>" : n === "form" ? `<form method="post" action="#" ${/'product'/.test(this.args) ? "data-product-form" : ""}>` : "");
    ctx.push(n === "form" ? { form: { errors: null } } : n === "paginate" ? { paginate: { pages: 1 } } : {});
    yield this.liquid.renderer.renderTemplates(this.modeles, ctx, e);
    ctx.pop();
    e.write(n === "style" ? "</style>" : n === "form" ? "</form>" : "");
  }
}
for (const n of ["style", "form", "paginate"]) moteur.registerTag(n, Enveloppe);
moteur.registerTag("sections", class extends Tag { constructor(j, r, l) { super(j, r, l); this.nom = j.args.replace(/['"\s]/g, ""); } *render(_, e) { e.write(yield groupe(this.nom)); } });
moteur.registerTag("section", class extends Tag { constructor(j, r, l) { super(j, r, l); this.nom = j.args.replace(/['"\s]/g, ""); } *render(_, e) { e.write(yield section(this.nom, this.nom, {})); } });
moteur.registerTag("content_for", class extends Tag { *render() {} });

const options = (a) => Object.fromEntries(a.filter(Array.isArray));
const url = (x) => (x && typeof x === "object" ? (x.src ?? x.featured_media?.src ?? "") : (x ?? ""));
const echapper = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const filtres = {
  asset_url: (f) => `/assets/${f}`,
  stylesheet_tag: (u) => `<link rel="stylesheet" href="${u}">`,
  image_url: url, img_url: url, file_img_url: (f) => imageBoutique(f).src, file_url: (f) => imageBoutique(f).src,
  image_tag: (u, ...a) => { const o = options(a); return `<img src="${echapper(url(u))}" alt="${echapper(o.alt)}" class="${o.class ?? ""}" loading="${o.loading ?? "lazy"}">`; },
  video_tag: () => "", placeholder_svg_tag: (_, c) => `<svg class="${c ?? ""}" viewBox="0 0 10 10"></svg>`,
  money: (c) => `${(Number(c || 0) / 100).toFixed(2).replace(".", ",")} €`, money_without_trailing_zeros: (c) => `${Number(c || 0) / 100} €`,
  handleize: (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-"),
  color_modify: (c, _, a) => { const n = parseInt(String(c).slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; },
  font_face: () => "", font_modify: (f) => f, t: (s) => s, url_for_vendor: () => "/collections/all", link_to: (t, u) => `<a href="${u}">${t}</a>`,
  payment_type_svg_tag: () => "", payment_button: () => "", default_errors: () => "", default_pagination: () => "", structured_data: () => "{}",
};
for (const [n, f] of Object.entries(filtres)) moteur.registerFilter(n, f);

function communs() {
  const reglages = { ...Object.fromEntries(json("config/settings_schema.json").flatMap((g) => Object.entries(defauts(g.settings)))), ...json("config/settings_data.json").current, fidelite_active: true, fidelite_crm_url: CRM };
  reglages.type_fallback_font = { family: "Inter" };
  return {
    settings: reglages, collections, products: produits, all_products: Object.fromEntries(produits.map((p) => [p.handle, p])), linklists: {}, pages: {}, blogs: {}, articles: {}, images: {},
    shop: { name: "RDM Parfumerie", url: "", enabled_payment_types: [], policies: [], privacy_policy: { url: "/policies/privacy-policy" }, metafields: {} },
    routes: { root_url: "/", cart_url: "/cart", search_url: "/search", account_url: "/account", account_login_url: "/account/login", all_products_collection_url: "/collections/all", collections_url: "/collections", cart_add_url: "/cart/add", cart_change_url: "/cart/change", predictive_search_url: "/search/suggest" },
    request: { locale: { iso_code: "fr" }, design_mode: false, page_type: "index", path: "/" }, template: { name: "index" }, localization: { country: { iso_code: "FR", currency: { symbol: "€" } } },
    cart: vuePanier(), customer: null, page_title: "RDM Parfumerie", canonical_url: "/",
  };
}
async function section(id, type, contenu) {
  try {
    const texte = lire(`sections/${type}.liquid`);
    const schema = lireSchema(texte);
    const r = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, resoudre(v)]));
    const reglages = r({ ...defauts(schema.settings), ...contenu.settings });
    for (const c of schema.settings ?? []) {
      if (c.type === "collection") reglages[c.id] = collections[reglages[c.id]] ?? "";
      if (c.type === "product") reglages[c.id] = produits.find((p) => p.handle === reglages[c.id]) ?? "";
    }
    const blocs = (contenu.block_order ?? Object.keys(contenu.blocks ?? {})).map((b) => {
      const d = contenu.blocks[b];
      return { id: b, type: d.type, shopify_attributes: "", settings: r({ ...defauts(schema.blocks?.find((x) => x.type === d.type)?.settings), ...d.settings }) };
    });
    const html = await moteur.parseAndRender(texte, { section: { id, settings: reglages, blocks: blocs, index: 1 } }, { globals: communs() });
    return `<${schema.tag ?? "div"} id="shopify-section-${id}" class="shopify-section ${schema.class ?? ""}">${html}</${schema.tag ?? "div"}>`;
  } catch (e) {
    console.warn(`[apercu] section ${type} ignorée : ${e.message.split("\n")[0]}`);
    return "";
  }
}
async function groupe(nom) {
  const g = json(`sections/${nom}.json`);
  return (await Promise.all(g.order.map((id) => section(id, g.sections[id].type, g.sections[id])))).join("");
}
async function page(panierSeul = false) {
  styles = new Set(); scripts = new Set();
  const t = json("templates/index.json");
  const contenu = panierSeul ? [await section("cart", "cart", {})] : await Promise.all(t.order.filter((id) => !t.sections[id].disabled).map((id) => section(id, t.sections[id].type, t.sections[id])));
  const html = await moteur.parseAndRender(lire("layout/theme.liquid"), { content_for_header: '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><!--STYLES-->', content_for_layout: contenu.join("") }, { globals: communs() });
  return html.replace("<!--STYLES-->", () => `<style>${[...styles].join("\n")}</style>`).replace("</body>", () => `${[...scripts].map((s) => `<script>${s}</script>`).join("")}</body>`);
}

const corps = (req) => new Promise((ok) => { const m = []; req.on("data", (d) => m.push(d)); req.on("end", () => ok(Buffer.concat(m).toString())); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const envoyer = (texte, type = "application/json", statut = 200) => { res.writeHead(statut, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }); res.end(texte); };
  try {
    for (const [prefixe, dossier] of [["/assets/", path.join(THEME, "assets")], ["/photos/", PHOTOS]]) {
      if (!u.pathname.startsWith(prefixe)) continue;
      const f = path.join(dossier, path.basename(decodeURIComponent(u.pathname)));
      if (!fs.existsSync(f)) return envoyer("", "text/plain", 404);
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
      return fs.createReadStream(f).pipe(res);
    }
    if (u.pathname.startsWith("/cart/") || u.pathname === "/cart.js") {
      const texte = await corps(req);
      let c = {};
      try { c = JSON.parse(texte); } catch { const m = texte.match(/name="id"\s+(\d+)/); c = { items: [{ id: Number(m?.[1] ?? produits[0].variants[0].id), quantity: 1 }] }; }
      if (u.pathname.startsWith("/cart/add")) for (const i of c.items ?? [c]) { const a = panier.articles.find((x) => x.id === Number(i.id)); if (a) a.quantity += i.quantity ?? 1; else panier.articles.push({ id: Number(i.id), quantity: i.quantity ?? 1 }); }
      if (u.pathname.startsWith("/cart/change")) { panier.articles = panier.articles.map((a) => (`${a.id}:x` === c.id ? { ...a, quantity: c.quantity } : a)).filter((a) => a.quantity > 0); }
      if (u.pathname.startsWith("/cart/update")) { Object.assign(panier.attributs, c.attributes); if (typeof c.discount === "string") panier.codes = c.discount.split(",").filter(Boolean); }
      const v = vuePanier();
      return envoyer(JSON.stringify({ item_count: v.item_count, total_price: v.total_price, attributes: v.attributes, discount_codes: v.discount_codes, items: panier.articles }));
    }
    if (u.searchParams.get("sections")) return envoyer(JSON.stringify(Object.fromEntries(await Promise.all(u.searchParams.get("sections").split(",").map(async (s) => [s, await section(s, s, {})])))));
    if (u.pathname === "/cart") return envoyer(await page(true), "text/html");
    if (u.pathname !== "/") { res.writeHead(302, { Location: "/" }); return res.end(); }
    envoyer(await page(), "text/html");
  } catch (e) {
    console.error("[apercu] error", e);
    envoyer(`<pre>${echapper(e.stack)}</pre>`, "text/html", 500);
  }
}).listen(PORT, () => console.log(`Aperçu du site RDM : http://localhost:${PORT} (CRM : ${CRM})`));
