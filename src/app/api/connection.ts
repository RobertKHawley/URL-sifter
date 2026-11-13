import { JevClient } from "../../api/jev";
import type { ModelInfo } from "../../shared/jev";
import { getApiKey } from "../storage/apiKey";

export interface ConnectionTestResult {
  models: ModelInfo[];
  modelFound: boolean;
}

export async function testTypeSafeConnection(input: {
  apiKey?: string;
  baseUrl: string;
  model: string;
}): Promise<ConnectionTestResult> {
  const apiKey = input.apiKey?.trim() || (await getApiKey());
  if (!apiKey) throw new Error("Enter or save a TypeSafe API key first.");
  const client = new JevClient({
    apiKey,
    baseUrl: input.baseUrl,
    model: input.model,
  });
  const models = await client.listModels();
  return {
    models,
    modelFound: models.some((model) => model.name === input.model),
  };
}
