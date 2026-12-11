// Règles pures du moteur : résolution des {{ }} (#105) et évaluation de la condition (#34). Sans base.
import { describe, expect, it } from "vitest";
import { evaluateCondition } from "../src/engine/condition.js";
import { parseReferences, resolveConfig, resolveText, type RunValues } from "../src/workflows/references.js";
import type { NodeOutput } from "../src/services/types.js";
import { JobError } from "../src/worker/errors.js";

const values: RunValues = new Map<string, NodeOutput>([
  ["trigger", { title: "Bug urgent", number: 12, flag: true, empty: "", decimal: 7.9 }],
  ["node_1", { text: "bonjour" }],
]);

describe("références {{ }}", () => {
  it("trouve les références, avec ou sans espaces", () => {
    expect(parseReferences("{{ trigger.title }} et {{node_1.text}}")).toEqual([
      { key: "trigger", field: "title" }, { key: "node_1", field: "text" },
    ]);
  });

  it("remplace par la valeur, nombres et booléens écrits tels quels", () => {
    expect(resolveText("#{{ trigger.number }} {{ trigger.title }} ({{ trigger.flag }}, {{ trigger.decimal }})", values))
      .toBe("#12 Bug urgent (true, 7.9)");
  });

  it("laisse tel quel un texte sans référence ou mal formé", () => {
    expect(resolveText("aucune référence", values)).toBe("aucune référence");
    expect(resolveText("{{ trigger.title", values)).toBe("{{ trigger.title");
    expect(resolveText("{{ Trigger.title }}", values)).toBe("{{ Trigger.title }}"); // clé invalide : pas une référence
  });

  it("une valeur absente fait échouer avec missing_value", () => {
    expect(() => resolveText("{{ trigger.absent }}", values)).toThrow(new JobError("missing_value"));
    expect(() => resolveText("{{ node_9.text }}", values)).toThrow(new JobError("missing_value"));
  });

  it("ne lit jamais le prototype d'un objet", () => {
    for (const field of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(() => resolveText(`{{ trigger.${field} }}`, values)).toThrow(new JobError("missing_value"));
    }
  });

  it("n'évalue jamais la valeur insérée : un texte reçu qui contient {{ }} reste du texte", () => {
    const tricky: RunValues = new Map<string, NodeOutput>([["trigger", { text: "{{ trigger.secret }} ${process.env.X}", secret: "NE PAS AFFICHER" }]]);
    expect(resolveText("{{ trigger.text }}", tricky)).toBe("{{ trigger.secret }} ${process.env.X}");
  });

  it("résout les textes à toute profondeur et recopie le reste", () => {
    expect(resolveConfig({ a: "{{ node_1.text }}", n: 3, list: ["{{ trigger.number }}", true], nested: { b: "x {{ trigger.title }}" }, none: null }, values))
      .toEqual({ a: "bonjour", n: 3, list: ["12", true], nested: { b: "x Bug urgent" }, none: null });
  });
});

describe("condition", () => {
  const check = (ref: string, operator: string, value?: string) => evaluateCondition({ ref, operator, value }, values);

  it("exists : valeur présente et non vide", () => {
    expect(check("trigger.title", "exists").branch).toBe("then");
    expect(check("trigger.empty", "exists").branch).toBe("else");
    expect(check("trigger.absent", "exists")).toEqual({ branch: "else", actual: null });
  });

  it("equals : texte exact, ou égalité numérique quand la valeur lue est un nombre", () => {
    expect(check("trigger.title", "equals", "Bug urgent").branch).toBe("then");
    expect(check("trigger.title", "equals", "bug urgent").branch).toBe("else"); // exact
    expect(check("trigger.number", "equals", "12.0").branch).toBe("then");
    expect(check("trigger.flag", "equals", "true").branch).toBe("then");
  });

  it("contains : sans tenir compte des majuscules ni des accents", () => {
    expect(check("trigger.title", "contains", "URGENT").branch).toBe("then");
    const accents: RunValues = new Map<string, NodeOutput>([["trigger", { text: "Quelle météo à Noël ?", plain: "meteo" }]]);
    expect(evaluateCondition({ ref: "trigger.text", operator: "contains", value: "meteo" }, accents).branch).toBe("then");
    expect(evaluateCondition({ ref: "trigger.text", operator: "contains", value: "NOEL" }, accents).branch).toBe("then");
    expect(evaluateCondition({ ref: "trigger.plain", operator: "contains", value: "Météo" }, accents).branch).toBe("then");
    expect(check("trigger.title", "contains", "mineur").branch).toBe("else");
  });

  it("greater_than : comparaison numérique stricte", () => {
    expect(check("trigger.number", "greater_than", "10")).toEqual({ branch: "then", actual: 12 });
    expect(check("trigger.number", "greater_than", "12").branch).toBe("else");
    expect(check("trigger.decimal", "greater_than", "-2.5").branch).toBe("then");
    expect(() => check("trigger.title", "greater_than", "3")).toThrow(new JobError("condition_not_a_number"));
    expect(() => check("trigger.number", "greater_than", "dix")).toThrow(new JobError("condition_not_a_number"));
    expect(() => check("trigger.number", "greater_than", " ")).toThrow(new JobError("condition_not_a_number"));
    expect(() => check("trigger.flag", "greater_than", "0")).toThrow(new JobError("condition_not_a_number"));
  });

  it("lit les nombres avec la même règle que la validation à l'enregistrement", () => {
    // Toute valeur acceptée par src/workflows/validate.ts doit être comparable à l'exécution.
    for (const accepted of [" 10 ", "1e1", "+10", "10.", ".5e2"]) {
      expect(() => check("trigger.number", "greater_than", accepted), accepted).not.toThrow();
    }
    expect(check("trigger.number", "greater_than", "1e1").branch).toBe("then"); // 12 > 10
  });

  it("une valeur absente fait échouer (sauf exists), une condition mal formée aussi", () => {
    expect(() => check("trigger.absent", "equals", "x")).toThrow(new JobError("missing_value"));
    expect(() => check("trigger.title", "equals")).toThrow(new JobError("invalid_condition"));
    expect(() => check("pas un chemin", "exists")).toThrow(new JobError("invalid_condition"));
    expect(() => check("trigger.title", "starts_with", "B")).toThrow(new JobError("invalid_condition"));
  });
});

describe("limites (relecture)", () => {
  it("contains ne retire que les accents : « ^ » ou « ` » ne se trouvent pas partout", () => {
    const words: RunValues = new Map<string, NodeOutput>([["trigger", { text: "hello" }]]);
    for (const value of ["^", "`", "¨", "́"]) {
      expect(evaluateCondition({ ref: "trigger.text", operator: "contains", value }, words).branch, value).toBe(value === "́" ? "then" : "else");
    }
  });

  it("refuse un texte résolu de plus de 64 Ko (value_too_large) avant de le construire en entier", () => {
    const big: RunValues = new Map<string, NodeOutput>([["trigger", { content: "x".repeat(4000) }]]);
    expect(resolveText("{{ trigger.content }}".repeat(16), big)).toHaveLength(64_000);
    expect(() => resolveText("{{ trigger.content }}".repeat(17), big)).toThrow(new JobError("value_too_large"));
  });
});
