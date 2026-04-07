import {
  BASE_URL,
  ENV_API_KEY,
  PROVIDER_ID,
  PROVIDER_LABEL,
} from "./constants.js";
import { runAuthWizard } from "./auth.js";
import type { ProviderAuthContext, ProviderAuthResult } from "./auth.js";
import { registerMemorylakeCli } from "./cli.js";

/**
 * OpenClaw runtime helpers exposed to plugins via api.runtime.
 */
export interface OpenClawRuntime {
  readonly config: {
    loadConfig(): Promise<Record<string, unknown>>;
    writeConfigFile(cfg: Record<string, unknown>): Promise<void>;
  };
  readonly state: {
    resolveStateDir(): string;
  };
  readonly system: {
    runCommandWithTimeout(
      argv: readonly string[],
      options: { readonly timeoutMs: number },
    ): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  };
}

/**
 * Minimal OpenClaw plugin API type.
 */
interface OpenClawPluginApi {
  registerProvider(provider: {
    readonly id: string;
    readonly label: string;
    readonly docsPath?: string;
    readonly envVars?: readonly string[];
    readonly auth: readonly {
      readonly id: string;
      readonly label: string;
      readonly hint?: string;
      readonly kind: string;
      run(ctx: ProviderAuthContext): Promise<ProviderAuthResult>;
    }[];
    readonly wizard?: {
      readonly onboarding?: {
        readonly choiceId: string;
        readonly choiceLabel: string;
        readonly choiceHint?: string;
        readonly groupId: string;
        readonly groupLabel: string;
        readonly groupHint?: string;
        readonly methodId: string;
      };
    };
  }): void;

  registerCli(
    callback: (ctx: { readonly program: unknown; [key: string]: unknown }) => void,
  ): void;

  readonly runtime: OpenClawRuntime;
}

/**
 * Memorylake AI provider plugin for OpenClaw.
 *
 * Registers:
 *  - Provider with onboard wizard (openclaw onboard)
 *  - CLI command for direct setup (openclaw memorylake setup)
 */
const memorylakePlugin = {
  id: PROVIDER_ID,
  name: PROVIDER_LABEL,
  description: "Memorylake.ai model provider — access all supported LLMs through a single API key",
  configSchema: { type: "object" as const, properties: {}, additionalProperties: false },

  register(api: OpenClawPluginApi) {
    // Register CLI command: openclaw memorylake setup
    api.registerCli((ctx) => {
      registerMemorylakeCli(ctx as Parameters<typeof registerMemorylakeCli>[0], api.runtime);
    });

    // Register provider with onboard wizard (existing path)
    api.registerProvider({
      id: PROVIDER_ID,
      label: PROVIDER_LABEL,

      envVars: [ENV_API_KEY],

      auth: [
        {
          id: "api-key",
          label: "API Key",
          hint: "Access all supported LLMs through a single API key",
          kind: "custom",

          async run(ctx: ProviderAuthContext): Promise<ProviderAuthResult> {
            return runAuthWizard(ctx);
          },
        },
      ],

      wizard: {
        onboarding: {
          choiceId: PROVIDER_ID,
          choiceLabel: PROVIDER_LABEL,
          choiceHint: "API key",
          groupId: PROVIDER_ID,
          groupLabel: PROVIDER_LABEL,
          groupHint: "Access all supported LLMs through a single API key",
          methodId: "api-key",
        },
      },
    });
  },
};

export default memorylakePlugin;

export { BASE_URL, PROVIDER_ID, PROVIDER_LABEL, ENV_API_KEY };
