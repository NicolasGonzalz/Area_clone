// Validation du sens d'un workflow (#32, #33) : fonction pure, testée sans base ni HTTP.
// Catalogue : le service de test (déclencheur `manual` qui produit text et number ; réactions echo, values, slow…).
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createDiscordService } from "../src/services/discord.js";
import { services as registered } from "../src/services/registry.js";
import type { WorkflowInput } from "../src/workflows/types.js";
import { validateWorkflow } from "../src/workflows/validate.js";
import { createTestService } from "./helpers/test-service.js";

const services = [createTestService().service];
const trigger = { service: "test", type: "manual", config: {} };
const echo = (key: string, text: string) => ({ key, service: "test", type: "echo", config: { text } });

function issuesOf(input: Partial<WorkflowInput>) {
  return validateWorkflow({ name: "w", trigger, steps: [], ...input }, services);
}
const paths = (input: Partial<WorkflowInput>) => issuesOf(input).map((issue) => issue.path);

describe("workflow valide", () => {
  it("accepte une chaîne, une condition et deux branches qui lisent ce qui les précède", () => {
    expect(issuesOf({
      steps: [echo("node_1", "{{ trigger.text }}"), echo("node_2", "suite de {{ node_1.text }}")],
      condition: {
        key: "check", ref: "trigger.number", operator: "greater_than", value: "10",
        then: [echo("node_3", "{{ node_2.text }}"), echo("node_4", "{{ node_3.text }}")],
        else: [],
      },
    })).toEqual([]);
  });
});

describe("services et config", () => {
  it("refuse un service inconnu, un type inconnu, et une réaction utilisée comme déclencheur", () => {
    expect(paths({ trigger: { service: "nope", type: "manual", config: {} }, steps: [echo("a", "x")] })).toEqual(["trigger.service"]);
    expect(paths({ steps: [{ key: "a", service: "test", type: "nope", config: {} }] })).toEqual(["steps[0].type"]);
    expect(paths({ trigger: { service: "test", type: "echo", config: {} }, steps: [echo("a", "x")] })).toEqual(["trigger.type"]);
  });

  it("refuse une config qui ne respecte pas les paramètres du nœud, avec le chemin du champ", () => {
    expect(paths({ steps: [{ key: "a", service: "test", type: "echo", config: {} }] })).toEqual(["steps[0].config.text"]);
    expect(paths({ steps: [{ key: "a", service: "test", type: "slow", config: { ms: "lent" } }] })).toEqual(["steps[0].config.ms"]);
  });

  it("ne contrôle pas à l'enregistrement un champ rempli par une référence (sa valeur n'existe qu'à l'exécution)", () => {
    expect(paths({ steps: [{ key: "a", service: "test", type: "slow", config: { ms: "{{ trigger.number }}" } }] })).toEqual([]);
  });
});

describe("références {{ key.champ }}", () => {
  it("refuse une étape inconnue ou exécutée plus tard, et un champ que l'étape ne produit pas", () => {
    expect(paths({ steps: [echo("a", "{{ b.text }}"), echo("b", "x")] })).toEqual(["steps[0].config.text"]);
    expect(paths({ steps: [echo("a", "{{ inconnu.text }}")] })).toEqual(["steps[0].config.text"]);
    expect(paths({ steps: [echo("a", "{{ trigger.absent }}")] })).toEqual(["steps[0].config.text"]);
  });

  it("refuse une référence mal écrite", () => {
    for (const text of ["{{ trigger }}", "{{ trigger.text", "trigger.text }}", "{{ Trigger.text }}"]) {
      expect(paths({ steps: [echo("a", text)] })).toEqual(["steps[0].config.text"]);
    }
  });

  it("le déclencheur ne peut rien référencer", () => {
    const withReference = { ...trigger, config: { note: "{{ trigger.text }}" } };
    expect(paths({ trigger: withReference, steps: [echo("a", "x")] })).toContain("trigger.config.note");
  });

  it("une branche ne lit jamais l'autre branche", () => {
    expect(paths({
      condition: { key: "c", ref: "trigger.text", operator: "exists", then: [echo("yes", "x")], else: [echo("no", "{{ yes.text }}")] },
    })).toEqual(["condition.else[0].config.text"]);
  });
});

describe("condition", () => {
  const condition = { key: "c", then: [echo("a", "x")], else: [] };

  it("refuse une ref qui ne pointe pas vers un champ déjà produit", () => {
    expect(paths({ condition: { ...condition, ref: "a.text", operator: "exists" } })).toEqual(["condition.ref"]);
  });

  it("exige une valeur, sauf pour exists", () => {
    expect(paths({ condition: { ...condition, ref: "trigger.text", operator: "equals" } })).toEqual(["condition.value"]);
    expect(paths({ condition: { ...condition, ref: "trigger.text", operator: "exists" } })).toEqual([]);
  });

  it("greater_than compare un champ numérique à un nombre", () => {
    expect(paths({ condition: { ...condition, ref: "trigger.text", operator: "greater_than", value: "3" } })).toEqual(["condition.ref"]);
    expect(paths({ condition: { ...condition, ref: "trigger.number", operator: "greater_than", value: "trois" } })).toEqual(["condition.value"]);
    expect(paths({ condition: { ...condition, ref: "trigger.number", operator: "greater_than", value: "-2.5" } })).toEqual([]);
  });
});

describe("structure", () => {
  it("exige au moins une réaction, même avec une condition aux branches vides", () => {
    expect(paths({})).toEqual(["steps"]);
    expect(paths({ condition: { key: "c", ref: "trigger.text", operator: "exists", then: [], else: [] } })).toEqual(["steps"]);
  });

  it("refuse une clé utilisée deux fois et la clé réservée trigger", () => {
    expect(paths({ steps: [echo("a", "x")], condition: { key: "a", ref: "trigger.text", operator: "exists", then: [], else: [] } }))
      .toEqual(["condition.key"]);
    expect(paths({ steps: [echo("trigger", "x")] })).toEqual(["steps[0].key"]);
  });

  it("renvoie toutes les erreurs d'un coup", () => {
    expect(issuesOf({ steps: [echo("a", "{{ b.text }}"), { key: "b", service: "test", type: "nope", config: {} }] })).toHaveLength(2);
  });
});

// #128 : le bot Discord est sur les serveurs de tous les utilisateurs. Le salon est vérifié à l'enregistrement,
// donc il doit y être connu : une référence ne serait résolue qu'à l'exécution et contournerait la vérification.
describe("paramètres à écrire en dur (literalParams)", () => {
  const withDiscord = [...services, createDiscordService()];
  const CHANNEL = "123456789012345678";
  const send = (channel_id: string) => ({ key: "post", service: "discord", type: "send_message", config: { channel_id, content: "{{ trigger.text }}" } });
  const issuesWith = (input: Partial<WorkflowInput>) => validateWorkflow({ name: "w", trigger, steps: [], ...input }, withDiscord);

  it("refuse une référence dans le salon d'une réaction, avec une seule erreur sur le champ", () => {
    const issues = issuesWith({ steps: [send("{{ trigger.text }}")] });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: "steps[0].config.channel_id", message: expect.stringContaining("en dur") });
  });

  it("refuse une référence dans le salon du déclencheur, et même une référence mal écrite", () => {
    const listen = (channel_id: string) => ({ service: "discord", type: "new_message", config: { channel_id } });
    for (const channel of ["{{ trigger.text }}", "{{ trigger"]) {
      expect(issuesWith({ trigger: listen(channel), steps: [echo("a", "x")] })).toEqual([
        { path: "trigger.config.channel_id", message: expect.stringContaining("en dur") },
      ]);
    }
  });

  it("accepte un salon écrit en dur, même si un autre champ du nœud contient une référence", () => {
    expect(issuesWith({ steps: [send(CHANNEL)] })).toEqual([]);
  });

  it("ne déclare que des paramètres qui existent (une faute de frappe désactiverait la protection en silence)", () => {
    for (const service of registered) {
      for (const node of [...service.actions, ...service.reactions]) {
        if (!node.literalParams) continue;
        expect(node.params, `${service.id}/${node.type}`).toBeInstanceOf(z.ZodObject);
        const shape = Object.keys((node.params as z.ZodObject).shape);
        expect(shape, `${service.id}/${node.type}`).toEqual(expect.arrayContaining(node.literalParams));
      }
    }
  });
});
