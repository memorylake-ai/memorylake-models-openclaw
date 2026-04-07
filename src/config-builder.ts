import { BASE_URL, PROVIDER_ID } from "./constants.js";
import { buildModelDefinition, type ModelEntry } from "./models.js";

/**
 * Build the provider config block for models.providers.memorylake.
 * Shared by both the onboard wizard (auth.ts) and the CLI setup (cli.ts).
 */
export function buildProviderConfig(
  apiKey: string,
  models: readonly ModelEntry[],
) {
  return {
    baseUrl: BASE_URL,
    apiKey,
    api: "openai-completions" as const,
    models: models.map((m) => buildModelDefinition(m.id)),
  };
}

/**
 * Build the agents.defaults.models allowlist entries.
 * Each model is keyed as "memorylake/<modelId>" with an empty config object.
 */
export function buildModelAllowlist(
  models: readonly ModelEntry[],
): Record<string, Record<string, never>> {
  return Object.fromEntries(
    models.map((m) => [`${PROVIDER_ID}/${m.id}`, {}]),
  );
}
