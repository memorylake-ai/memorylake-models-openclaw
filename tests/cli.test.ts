import { describe, it, expect, vi, beforeEach } from "vitest";
import * as clack from "@clack/prompts";
import * as modelsModule from "../src/models.js";
import type { ModelEntry } from "../src/models.js";
import type { OpenClawRuntime } from "../src/index.js";

// Mock node:fs/promises so we can verify auth-profiles.json writes
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn().mockRejectedValue({ code: "ENOENT" }),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readdir: vi.fn().mockResolvedValue([
    { name: "main", isDirectory: () => true },
  ]),
}));
import * as fsMock from "node:fs/promises";

// Mock @clack/prompts
vi.mock("@clack/prompts", () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  confirm: vi.fn(),
  text: vi.fn(),
  select: vi.fn().mockResolvedValue("gpt-5.4"),
  note: vi.fn(),
  spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
  log: { info: vi.fn(), error: vi.fn() },
  isCancel: vi.fn(() => false),
}));

// Mock process.exit to prevent test runner from exiting
const mockExit = vi.spyOn(process, "exit").mockImplementation((() => {
  throw new Error("process.exit called");
}) as never);

const makeModel = (id: string, created = 1000): ModelEntry => ({
  id,
  object: "model",
  created,
  owned_by: "memorylake",
});

const mockModels = [
  makeModel("gpt-5.4", 2000),
  makeModel("gpt-4o", 1500),
  makeModel("claude-sonnet-4-5", 1000),
];

function createMockRuntime(overrides?: Partial<OpenClawRuntime>): OpenClawRuntime {
  return {
    config: {
      loadConfig: vi.fn().mockResolvedValue({}),
      writeConfigFile: vi.fn().mockResolvedValue(undefined),
      ...overrides?.config,
    },
    state: {
      resolveStateDir: vi.fn().mockReturnValue("/tmp/test-state"),
      ...overrides?.state,
    },
    system: {
      runCommandWithTimeout: vi.fn().mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 }),
      ...overrides?.system,
    },
  };
}

/**
 * Capture the action handler registered by registerMemorylakeCli
 * without actually invoking Commander.
 */
function captureSetupAction(runtime: OpenClawRuntime) {
  let capturedAction: ((opts: Record<string, string | undefined>) => Promise<void>) | null = null;

  const mockProgram = {
    command: vi.fn().mockReturnValue({
      description: vi.fn().mockReturnValue({
        command: vi.fn().mockReturnValue({
          description: vi.fn().mockReturnValue({
            option: vi.fn().mockReturnValue({
              action: vi.fn((fn) => {
                capturedAction = fn;
              }),
            }),
          }),
        }),
      }),
    }),
  };

  // Dynamic import to get the registerMemorylakeCli function
  return import("../src/cli.js").then(({ registerMemorylakeCli }) => {
    registerMemorylakeCli({ program: mockProgram }, runtime);
    if (!capturedAction) throw new Error("action not captured");
    return capturedAction;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockExit.mockImplementation((() => {
    throw new Error("process.exit called");
  }) as never);
  // Clear agent dir env vars so tests exercise the stateDir fallback path
  delete process.env.OPENCLAW_AGENT_DIR;
  delete process.env.PI_CODING_AGENT_DIR;
});

describe("registerMemorylakeCli", () => {
  it("registers memorylake setup command on the program", async () => {
    const runtime = createMockRuntime();
    const mockProgram = {
      command: vi.fn().mockReturnValue({
        description: vi.fn().mockReturnValue({
          command: vi.fn().mockReturnValue({
            description: vi.fn().mockReturnValue({
              option: vi.fn().mockReturnValue({
                action: vi.fn(),
              }),
            }),
          }),
        }),
      }),
    };

    const { registerMemorylakeCli } = await import("../src/cli.js");
    registerMemorylakeCli({ program: mockProgram }, runtime);

    expect(mockProgram.command).toHaveBeenCalledWith("memorylake");
  });
});

describe("setup action", () => {
  it("completes full flow for existing user", async () => {
    const runtime = createMockRuntime();
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(true);
    vi.mocked(clack.text).mockResolvedValue("sk-test-key");
    vi.mocked(clack.select).mockResolvedValue("gpt-5.4");

    const action = await captureSetupAction(runtime);
    await action({});

    // Verify model select was shown
    expect(clack.select).toHaveBeenCalledWith(expect.objectContaining({
      message: "Select your default model",
      initialValue: "gpt-5.4",
    }));

    // Verify config was written
    expect(runtime.config.writeConfigFile).toHaveBeenCalledTimes(1);
    const writtenCfg = vi.mocked(runtime.config.writeConfigFile).mock.calls[0][0] as Record<string, any>;
    expect(writtenCfg.models.providers.memorylake).toBeDefined();
    expect(writtenCfg.models.providers.memorylake.apiKey).toBe("sk-test-key");
    expect(writtenCfg.models.providers.memorylake.models).toHaveLength(3);
    expect(writtenCfg.agents.defaults.model.primary).toBe("memorylake/gpt-5.4");

    // Verify auth-profiles.json was written via stateDir fallback
    // (OPENCLAW_AGENT_DIR not set → {stateDir}/agents/main/agent)
    expect(fsMock.writeFile).toHaveBeenCalledWith(
      "/tmp/test-state/agents/main/agent/auth-profiles.json",
      expect.stringContaining('"memorylake:default"'),
      "utf8",
    );
    const writtenProfiles = JSON.parse(
      vi.mocked(fsMock.writeFile).mock.calls[0][1] as string,
    );
    expect(writtenProfiles.profiles["memorylake:default"].token).toBe("sk-test-key");

    // Verify gateway restart was attempted
    expect(runtime.system.runCommandWithTimeout).toHaveBeenCalledWith(
      ["openclaw", "gateway", "restart"],
      { timeoutMs: 30_000 },
    );

    // Verify outro was called
    expect(clack.outro).toHaveBeenCalled();
  });

  it("shows signup note for new users", async () => {
    const runtime = createMockRuntime();
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(false); // not existing user
    vi.mocked(clack.text).mockResolvedValue("sk-new-key");

    const action = await captureSetupAction(runtime);
    await action({});

    expect(clack.note).toHaveBeenCalled();
    expect(runtime.config.writeConfigFile).toHaveBeenCalledTimes(1);
  });

  it("uses --api-key option and skips interactive prompt", async () => {
    const runtime = createMockRuntime();
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(true);

    const action = await captureSetupAction(runtime);
    await action({ "api-key": "sk-from-flag" });

    // text prompt should NOT be called
    expect(clack.text).not.toHaveBeenCalled();

    const writtenCfg = vi.mocked(runtime.config.writeConfigFile).mock.calls[0][0] as Record<string, any>;
    expect(writtenCfg.models.providers.memorylake.apiKey).toBe("sk-from-flag");
  });

  it("merges with existing config without overwriting other providers", async () => {
    const existingCfg = {
      models: {
        providers: {
          openai: { apiKey: "sk-openai" },
        },
      },
      agents: {
        defaults: {
          models: { "openai/gpt-4": {} },
        },
      },
    };
    const runtime = createMockRuntime({
      config: {
        loadConfig: vi.fn().mockResolvedValue(existingCfg),
        writeConfigFile: vi.fn().mockResolvedValue(undefined),
      },
    });
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(true);
    vi.mocked(clack.text).mockResolvedValue("sk-ml-key");

    const action = await captureSetupAction(runtime);
    await action({});

    const writtenCfg = vi.mocked(runtime.config.writeConfigFile).mock.calls[0][0] as Record<string, any>;
    // Existing provider preserved
    expect(writtenCfg.models.providers.openai).toEqual({ apiKey: "sk-openai" });
    // Memorylake added
    expect(writtenCfg.models.providers.memorylake).toBeDefined();
    // Existing model allowlist preserved
    expect(writtenCfg.agents.defaults.models["openai/gpt-4"]).toEqual({});
    // Memorylake models added
    expect(writtenCfg.agents.defaults.models["memorylake/gpt-5.4"]).toEqual({});
  });

  it("handles fetchModels failure gracefully", async () => {
    const runtime = createMockRuntime();
    vi.spyOn(modelsModule, "fetchModels").mockRejectedValue(new Error("Invalid API key"));
    vi.mocked(clack.confirm).mockResolvedValue(true);
    vi.mocked(clack.text).mockResolvedValue("sk-bad-key");

    const action = await captureSetupAction(runtime);
    await expect(action({})).rejects.toThrow("process.exit called");

    expect(clack.log.error).toHaveBeenCalledWith("Invalid API key");
    expect(runtime.config.writeConfigFile).not.toHaveBeenCalled();
  });

  it("syncs auth-profiles.json for all discovered agents", async () => {
    vi.mocked(fsMock.readdir).mockResolvedValue([
      { name: "main", isDirectory: () => true },
      { name: "background-light", isDirectory: () => true },
      { name: "background-ml", isDirectory: () => true },
    ] as any);

    const runtime = createMockRuntime();
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(true);
    vi.mocked(clack.text).mockResolvedValue("sk-test-key");

    const action = await captureSetupAction(runtime);
    await action({});

    const writtenPaths = vi.mocked(fsMock.writeFile).mock.calls.map((c) => c[0]);
    expect(writtenPaths).toContain("/tmp/test-state/agents/main/agent/auth-profiles.json");
    expect(writtenPaths).toContain("/tmp/test-state/agents/background-light/agent/auth-profiles.json");
    expect(writtenPaths).toContain("/tmp/test-state/agents/background-ml/agent/auth-profiles.json");
  });

  it("continues if gateway restart fails", async () => {
    const runtime = createMockRuntime({
      system: {
        runCommandWithTimeout: vi.fn().mockRejectedValue(new Error("restart failed")),
      },
    });
    vi.spyOn(modelsModule, "fetchModels").mockResolvedValue(mockModels);
    vi.mocked(clack.confirm).mockResolvedValue(true);
    vi.mocked(clack.text).mockResolvedValue("sk-test-key");

    const action = await captureSetupAction(runtime);
    await action({});

    // Should still complete (outro called) even if restart fails
    expect(clack.outro).toHaveBeenCalled();
    expect(runtime.config.writeConfigFile).toHaveBeenCalledTimes(1);
  });
});
