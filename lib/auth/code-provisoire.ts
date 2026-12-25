import { timingSafeEqual } from "node:crypto";

/**
 * Accès provisoire par code : tant que la date de fin n'est pas passée, un code
 * court ouvre le compte de direction à la place de l'e-mail et du mot de passe.
 * Le code et sa date vivent dans l'environnement (CRM_CODE_PROVISOIRE,
 * CRM_CODE_PROVISOIRE_FIN), jamais dans le dépôt. Date absente ou illisible :
 * pas d'accès par code. Après la date, le mot de passe est redemandé et les
 * sessions ouvertes par code se ferment.
 */
export function codeProvisoire(maintenant = new Date()): { code: string; fin: Date } | null {
  const code = process.env.CRM_CODE_PROVISOIRE?.trim() ?? "";
  const fin = new Date(process.env.CRM_CODE_PROVISOIRE_FIN?.trim() || NaN);
  if (!/^\d{4,8}$/.test(code) || Number.isNaN(fin.getTime()) || maintenant >= fin) return null;
  return { code, fin };
}

export function codeJuste(saisi: string, attendu: string): boolean {
  const a = Buffer.from(saisi), b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}
