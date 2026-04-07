import * as clack from "@clack/prompts";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { PROVIDER_ID, PROVIDER_LABEL } from "./constants.js";
import { fetchModels, pickDefaultModel } from "./models.js";
import { buildProviderConfig, buildModelAllowlist } from "./config-builder.js";
import { buildSignupNoteText, buildModelSelectOptions } from "./ui.js";
import type { OpenClawRuntime } from "./index.js";

/**
 * Context passed to the registerCli callback by OpenClaw.
 * `program` is a Commander.js Command instance.
 */
interface CliContext {
  readonly program: {
    command(name: string): CliCommand;
  };
}

interface CliCommand {
  description(desc: string): CliCommand;
  command(name: string): CliCommand;
  option(flags: string, description: string): CliCommand;
  action(fn: (opts: Record<string, string | undefined>) => Promise<void>): CliCommand;
}

/**
 * Register the `openclaw memorylake setup` CLI command.
 */
export function registerMemorylakeCli(
  ctx: CliContext,
  runtime: OpenClawRuntime,
): void {
  const cmd = ctx.program.command("memorylake").description(PROVIDER_LABEL);

  cmd
    .command("setup")
    .description("Configure Memorylake API key and models")
    .option("--api-key <key>", "API key (skip interactive prompt)")
    .action(async (opts) => {
      await runSetup(opts, runtime);
    });
}

/**
 * Interactive setup flow using @clack/prompts.
 */
async function runSetup(
  opts: Record<string, string | undefined>,
  runtime: OpenClawRuntime,
): Promise<void> {
  clack.intro(`${PROVIDER_LABEL} Setup`);

  // Step 1: Check if user already has an API key
  const isExistingUser = await clack.confirm({
    message: "Do you already have a Memorylake API key?",
    active: "Yes, I have one",
    inactive: "No, I need one",
  });

  if (clack.isCancel(isExistingUser)) {
    clack.cancel("Setup cancelled.");
    process.exit(0);
  }

  if (!isExistingUser) {
    clack.note(buildSignupNoteText(true), "Sign up for Memorylake.ai");
  }

  // Step 2: Get API key
  const apiKey = opts["api-key"] ?? await promptApiKey();
  if (apiKey === null) {
    clack.cancel("Setup cancelled.");
    process.exit(0);
  }

  // Step 3: Validate key + fetch models
  const s = clack.spinner();
  s.start("Validating API key...");

  let models;
  try {
    models = await fetchModels(apiKey.trim());
  } catch (err) {
    s.stop("Validation failed");
    clack.log.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  if (models.length === 0) {
    s.stop("Validation failed");
    clack.log.error("No models available. Please check your account status.");
    process.exit(1);
  }

  const suggestedDefault = pickDefaultModel(models);
  const suggestedDefaultId = suggestedDefault?.id ?? models[0].id;
  s.stop(`Found ${models.length} models`);

  // Step 4: Let user select default model
  const selectedModel = await clack.select({
    message: "Select your default model",
    initialValue: suggestedDefaultId,
    options: [...buildModelSelectOptions(models, suggestedDefaultId)],
  });

  if (clack.isCancel(selectedModel)) {
    clack.cancel("Setup cancelled.");
    process.exit(0);
  }

  const selectedModelId = selectedModel as string;

  // Step 6: Write config
  s.start("Writing configuration...");
  try {
    const cfg = await runtime.config.loadConfig();

    // Ensure nested structure exists, then merge
    const mutableCfg = cfg as Record<string, any>;
    mutableCfg.models = mutableCfg.models ?? {};
    mutableCfg.models.providers = mutableCfg.models.providers ?? {};
    mutableCfg.models.providers.memorylake = buildProviderConfig(apiKey.trim(), models);

    mutableCfg.agents = mutableCfg.agents ?? {};
    mutableCfg.agents.defaults = mutableCfg.agents.defaults ?? {};
    mutableCfg.agents.defaults.model = {
      ...mutableCfg.agents.defaults.model,
      primary: `memorylake/${selectedModelId}`,
    };
    mutableCfg.agents.defaults.models = {
      ...mutableCfg.agents.defaults.models,
      ...buildModelAllowlist(models),
    };

    await runtime.config.writeConfigFile(mutableCfg);
    await syncAuthProfile(apiKey.trim(), runtime.state.resolveStateDir());
    s.stop("Configuration saved");
  } catch (err) {
    s.stop("Failed to write configuration");
    clack.log.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  // Step 7: Restart gateway
  s.start("Restarting gateway...");
  try {
    await runtime.system.runCommandWithTimeout(
      ["openclaw", "gateway", "restart"],
      { timeoutMs: 30_000 },
    );
    s.stop("Gateway restarted");
  } catch {
    s.stop("Gateway restart failed — run `openclaw gateway restart` manually");
  }

  clack.outro("Done! Memorylake AI is ready to use.");
}

/**
 * Sync the API key into auth-profiles.json for every agent under
 * {stateDir}/agents/. Falls back to ["main"] if the directory can't be read.
 */
async function syncAuthProfile(apiKey: string, stateDir: string): Promise<void> {
  const agentsDir = join(stateDir, "agents");

  let agentNames: string[];
  try {
    const entries = await readdir(agentsDir, { withFileTypes: true });
    agentNames = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    agentNames = ["main"];
  }

  if (agentNames.length === 0) {
    agentNames = ["main"];
  }

  const profileId = `${PROVIDER_ID}:default`;

  await Promise.all(
    agentNames.map(async (name) => {
      const profilesPath = join(agentsDir, name, "agent", "auth-profiles.json");

      let store: Record<string, unknown> = { version: 1, profiles: {} };
      try {
        const raw = await readFile(profilesPath, "utf8");
        store = JSON.parse(raw);
      } catch {
        // file doesn't exist yet — start fresh
      }

      const profiles = (store.profiles ?? {}) as Record<string, unknown>;
      profiles[profileId] = { type: "token", provider: PROVIDER_ID, token: apiKey };
      store.profiles = profiles;

      await writeFile(profilesPath, JSON.stringify(store, null, 2) + "\n", "utf8");
    }),
  );
}

/**
 * Prompt the user for an API key with validation.
 * Returns null if cancelled.
 */
async function promptApiKey(): Promise<string | null> {
  const value = await clack.text({
    message: "Enter your Memorylake API Key",
    placeholder: "sk-...",
    validate: (v) => {
      if (!v?.trim()) return "API key cannot be empty";
      return undefined;
    },
  });

  if (clack.isCancel(value)) return null;
  return value;
}
