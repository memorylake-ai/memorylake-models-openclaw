import { describe, it, expect } from "vitest";
import { buildProviderConfig, buildModelAllowlist } from "../src/config-builder.js";
import { BASE_URL, PROVIDER_ID } from "../src/constants.js";
import type { ModelEntry } from "../src/models.js";

const makeModel = (id: string, created = 1000): ModelEntry => ({
  id,
  object: "model",
  created,
  owned_by: "memorylake",
});

describe("buildProviderConfig", () => {
  it("returns correct provider config structure", () => {
    const models = [makeModel("gpt-5.4"), makeModel("gpt-4o")];
    const result = buildProviderConfig("sk-test-key", models);

    expect(result).toEqual({
      baseUrl: BASE_URL,
      apiKey: "sk-test-key",
      api: "openai-completions",
      models: [
        expect.objectContaining({ id: "gpt-5.4", api: "openai-completions" }),
        expect.objectContaining({ id: "gpt-4o", api: "openai-completions" }),
      ],
    });
  });

  it("includes model definitions for all models", () => {
    const models = [makeModel("a"), makeModel("b"), makeModel("c")];
    const result = buildProviderConfig("sk-key", models);

    expect(result.models).toHaveLength(3);
    expect(result.models.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});

describe("buildModelAllowlist", () => {
  it("creates allowlist keyed by provider/modelId", () => {
    const models = [makeModel("gpt-5.4"), makeModel("gpt-4o")];
    const result = buildModelAllowlist(models);

    expect(result).toEqual({
      [`${PROVIDER_ID}/gpt-5.4`]: {},
      [`${PROVIDER_ID}/gpt-4o`]: {},
    });
  });

  it("returns empty object for empty models", () => {
    expect(buildModelAllowlist([])).toEqual({});
  });
});
