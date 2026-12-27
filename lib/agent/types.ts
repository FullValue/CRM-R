import type { z } from "zod";
import type { ContexteAgent } from "./cles";

/** Suites d'une écriture qui sortent de la base (messages, cartes Wallet) : lancées après l'enregistrement. */
export type Suite = { venteId?: string; carteId?: string; campagne?: boolean };

export type OutilLecture<S extends z.ZodType = z.ZodType> = { genre: "lecture"; nom: string; description: string; schema: S; lire: (args: z.infer<S>, ctx: ContexteAgent) => Promise<unknown> };

export type Preparation = {
  titre: string;
  /** Lignes du récapitulatif, lues telles quelles à la personne. */
  lignes: string[];
  /** Valeurs inhabituelles : à corriger ou à confirmer clairement avant tout récapitulatif. */
  alertes?: string[];
  /** Écrit pour de vrai. `constats` : ce que l'essai apprend de plus (répartition, points…), ajouté au récapitulatif. Appelée une première fois en essai (tout est annulé), puis à la confirmation. */
  executer: (cleUnique: string) => Promise<{ message: string; constats?: string[]; suites?: Suite[] }>;
};
export type OutilEcriture<S extends z.ZodType = z.ZodType> = { genre: "ecriture"; nom: string; description: string; schema: S; campagnes?: boolean; preparer: (args: z.infer<S>, ctx: ContexteAgent) => Promise<Preparation> };

export const lecture = <S extends z.ZodType>(o: Omit<OutilLecture<S>, "genre">): OutilLecture => ({ genre: "lecture", ...o }) as unknown as OutilLecture;
export const ecriture = <S extends z.ZodType>(o: Omit<OutilEcriture<S>, "genre">): OutilEcriture => ({ genre: "ecriture", ...o }) as unknown as OutilEcriture;
