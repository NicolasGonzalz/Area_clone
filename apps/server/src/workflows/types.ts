// Forme d'un workflow dans l'API : la même que WorkflowInput et Workflow dans openapi.yaml.
// Le contrat valide déjà cette forme avant nos routes ; ces types la décrivent pour TypeScript.

export type NodeConfig = Record<string, unknown>;
export type TriggerInput = { service: string; type: string; config: NodeConfig };
export type ReactionInput = { key: string; service: string; type: string; config: NodeConfig };
export type ConditionOperator = "equals" | "contains" | "greater_than" | "exists";

export type ConditionInput = {
  key: string;
  ref: string; // `key.champ`, sans accolades
  operator: ConditionOperator;
  value?: string;
  then: ReactionInput[];
  else: ReactionInput[];
};

export type WorkflowInput = {
  name: string;
  trigger: TriggerInput;
  steps: ReactionInput[];
  condition?: ConditionInput;
};