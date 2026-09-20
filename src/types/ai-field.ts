export type FieldDefinitionType = "short_text" | "long_text" | "list";

export type FieldDefinition = {
  id: string;
  name: string;
  prompt: string;
  type: FieldDefinitionType;
  enabled: boolean;
  order: number;
  created_at: string;
  updated_at: string;
};

export type FieldDefinitionInput = {
  name: string;
  prompt: string;
  type: FieldDefinitionType;
  enabled?: boolean;
  order?: number;
};
