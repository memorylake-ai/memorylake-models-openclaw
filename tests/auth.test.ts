import { describe, it, expect, vi, beforeEach } from "vitest";
import { runAuthWizard, type Prompter, type ProviderAuthContext } from "../src/auth.js";
import * as modelsModule from "../src/models.js";

const mockModels: modelsModule.ModelEntry[] = [
  { id: "gpt-4o", object: "model", created: 1700000000, owned_by: "memorylake" },
  { id: "gpt-5.4", object: "model", created: 1710000000, owned_by: "memorylake" },
];

function createMockPrompter(overrides: Partial<Prompter> = {}): Prompter {
  return {
    text: vi.fn().mockResolvedValue("sk-test-key-123"),
    select: vi.fn().mockResolvedValue("gpt-5.4"),
    confirm: vi.fn().mockResolvedValue(true),
    note: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function createCtx(overrides: Partial<Prompter> = {}): ProviderAuthContext {
  return { prompter: createMockPrompter(overrides) };
}

describe("runAuthWizard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("returns auth result with configPatch for existing user", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);

    const ctx = createCtx({ confirm: vi.fn().mockResolvedValue(true) });
    const result = await runAuthWizard(ctx);

    expect(result.profiles).toHaveLength(1);
    expect(result.profiles[0].credential.token).toBe("sk-test-key-123");
    expect(result.profiles[0].credential.type).toBe("token");
    expect(result.defaultModel).toBe("memorylake/gpt-5.4");
    expect(result.configPatch.models.providers).toHaveProperty("memorylake");
  });

  it("shows signup note for new users", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);

    const ctx = createCtx({
      confirm: vi.fn().mockResolvedValue(false),
    });
    await runAuthWizard(ctx);

    expect(ctx.prompter.note).toHaveBeenCalledWith(
      expect.stringContaining("memorylakeai@gmail.com"),
      "Sign up for Memorylake.ai",
    );
    expect(ctx.prompter.note).toHaveBeenCalledWith(
      expect.stringContaining("invitation code"),
      expect.any(String),
    );
  });

  it("skips signup note for existing users", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);

    const ctx = createCtx({
      confirm: vi.fn().mockResolvedValue(true),
    });
    await runAuthWizard(ctx);

    // note should not be called for signup
    expect(ctx.prompter.note).not.toHaveBeenCalledWith(
      expect.any(String),
      "Sign up for Memorylake.ai",
    );
  });

  it("throws when fetchModels returns empty list", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue([]);
    const ctx = createCtx();
    await expect(runAuthWizard(ctx)).rejects.toThrow("No models available");
  });

  it("does not call select prompt — model is auto-picked by wizard", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    const ctx = createCtx();
    await runAuthWizard(ctx);

    expect(ctx.prompter.select).not.toHaveBeenCalled();
  });

  it("auto-picks newest model as defaultModel", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    const ctx = createCtx();
    const result = await runAuthWizard(ctx);
    // pickDefaultModel returns the newest by created timestamp — gpt-5.4
    expect(result.defaultModel).toBe("memorylake/gpt-5.4");
  });

  it("falls back to newest model as suggested default when gpt-5.4 is absent", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue([mockModels[0]]);
    const ctx = createCtx({ select: vi.fn().mockResolvedValue("gpt-4o") });
    const result = await runAuthWizard(ctx);
    expect(result.defaultModel).toBe("memorylake/gpt-4o");
  });

  it("includes all models in configPatch allowlist", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    const ctx = createCtx();
    const result = await runAuthWizard(ctx);

    const allowlist = result.configPatch.agents.defaults.models;
    expect(allowlist).toHaveProperty("memorylake/gpt-4o");
    expect(allowlist).toHaveProperty("memorylake/gpt-5.4");
  });

  it("includes notes about invitation code", async () => {
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    const ctx = createCtx();
    const result = await runAuthWizard(ctx);
    expect(result.notes?.some((n) => n.toLowerCase().includes("invitation code"))).toBe(true);
  });
});
