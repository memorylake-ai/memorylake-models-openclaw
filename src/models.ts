import { BASE_URL, DEFAULT_MODEL_ID } from "./constants.js";

/** Shape of a single model entry from the OpenAI-compatible /v1/models endpoint */
export interface ModelEntry {
  readonly id: string;
  readonly object: string;
  readonly created: number;
  readonly owned_by: string;
}

/** Response shape from GET /v1/models */
interface ModelsListResponse {
  readonly object: "list";
  readonly data: readonly ModelEntry[];
}

/** Catalog entry suitable for OpenClaw provider registration */
export interface CatalogModel {
  readonly id: string;
  readonly name: string;
}

/**
 * Fetch the full list of available models from Memorylake API.
 * Validates the API key in the process — throws on auth failure.
 */
export async function fetchModels(apiKey: string): Promise<readonly ModelEntry[]> {
  const response = await fetch(`${BASE_URL}/models`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error("Invalid API key. Please check your Memorylake API key and try again.");
    }
    throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
  }

  const body = (await response.json()) as ModelsListResponse;
  return body.data;
}

/**
 * Sort models by `created` descending (newest first).
 */
export function sortByNewest(models: readonly ModelEntry[]): readonly ModelEntry[] {
  return [...models].sort((a, b) => b.created - a.created);
}

/**
 * Pick the default model:
 *  1. Prefer DEFAULT_MODEL_ID (gpt-5.4) if present
 *  2. Otherwise pick the model with the highest `created` timestamp
 */
export function pickDefaultModel(models: readonly ModelEntry[]): ModelEntry | undefined {
  const preferred = models.find((m) => m.id === DEFAULT_MODEL_ID);
  if (preferred) return preferred;

  const sorted = sortByNewest(models);
  return sorted[0];
}

/**
 * Convert raw model entries into OpenClaw catalog format.
 */
export function toCatalog(models: readonly ModelEntry[]): readonly CatalogModel[] {
  return sortByNewest(models).map((m) => ({
    id: m.id,
    name: m.id,
  }));
}

/** Model definition for OpenClaw's models.providers config */
export interface ModelDefinition {
  readonly id: string;
  readonly name: string;
  readonly api: "openai-completions";
  readonly reasoning: boolean;
  readonly input: readonly ("text" | "image")[];
  readonly contextWindow: number;
  readonly maxTokens: number;
}

const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_TOKENS = 16_384;

/**
 * Build a model definition for OpenClaw's configPatch.
 */
export function buildModelDefinition(modelId: string): ModelDefinition {
  return {
    id: modelId,
    name: modelId,
    api: "openai-completions",
    reasoning: false,
    input: ["text", "image"],
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: DEFAULT_MAX_TOKENS,
  };
}

/**
 * Format the model list for display in the wizard.
 */
export function formatModelList(
  models: readonly ModelEntry[],
  defaultModelId: string,
): string {
  const sorted = sortByNewest(models);
  const lines = sorted.map((m) => {
    const isDefault = m.id === defaultModelId;
    const tag = isDefault ? "  (default)" : "";
    return `  - ${m.id}${tag}`;
  });
  return lines.join("\n");
}
