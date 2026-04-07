import { PROVIDER_ID } from "./constants.js";
import {
  fetchModels,
  pickDefaultModel,
  type ModelEntry,
} from "./models.js";
import { buildProviderConfig, buildModelAllowlist } from "./config-builder.js";
import { buildSignupNoteText } from "./ui.js";

/**
 * Prompter interface matching OpenClaw's ProviderAuthContext.prompter.
 * Only includes methods confirmed to exist in the actual SDK.
 */
export interface Prompter {
  text(options: {
    message: string;
    initialValue?: string;
    placeholder?: string;
    validate?: (value: string) => string | undefined;
  }): Promise<string>;
  select<T>(options: {
    message: string;
    options: readonly { value: T; label: string; hint?: string }[];
    initialValue?: T;
  }): Promise<T>;
  confirm(options: { message: string; active?: string; inactive?: string }): Promise<boolean>;
  note(message: string, title?: string): Promise<void>;
}

/** OpenClaw ProviderAuthContext */
export interface ProviderAuthContext {
  readonly prompter: Prompter;
}

/** Auth profile returned to OpenClaw */
export interface AuthProfile {
  readonly profileId: string;
  readonly credential: {
    readonly type: "token";
    readonly provider: string;
    readonly token: string;
  };
}

/** Result shape expected by OpenClaw from auth[].run */
export interface ProviderAuthResult {
  readonly profiles: readonly AuthProfile[];
  readonly configPatch: {
    readonly models: {
      readonly providers: Record<string, unknown>;
    };
    readonly agents: {
      readonly defaults: {
        readonly models: Record<string, Record<string, never>>;
      };
    };
  };
  readonly defaultModel: string;
  readonly notes?: readonly string[];
}

/**
 * Interactive wizard flow for the `openclaw onboard` command.
 */
export async function runAuthWizard(ctx: ProviderAuthContext): Promise<ProviderAuthResult> {
  const { prompter } = ctx;

  // Step 1: Check if user already has an API key
  const isExistingUser = await prompter.confirm({
    message: "Do you already have a Memorylake API key?",
    active: "Yes",
    inactive: "No, I need one",
  });

  if (!isExistingUser) {
    await prompter.note(buildSignupNoteText(true), "Sign up for Memorylake.ai");
  }

  // Step 2: Prompt for API key
  const apiKey = await prompter.text({
    message: "Enter your Memorylake API Key",
    placeholder: "sk-...",
    validate: (value) => {
      if (!value.trim()) return "API key cannot be empty";
      return undefined;
    },
  });

  // Step 3: Validate key by fetching models
  const models = await fetchModels(apiKey.trim());

  if (models.length === 0) {
    throw new Error("No models available. Please check your account status.");
  }

  // Step 4: Auto-pick default model — OpenClaw's onboard flow handles
  // the final model selection step itself after the wizard completes.
  const suggestedDefault = pickDefaultModel(models);
  const defaultModelId = suggestedDefault?.id ?? models[0].id;

  return buildAuthResult(apiKey.trim(), models, defaultModelId);
}

/**
 * Build the ProviderAuthResult with configPatch for OpenClaw.
 */
function buildAuthResult(
  apiKey: string,
  models: readonly ModelEntry[],
  defaultModelId: string,
): ProviderAuthResult {
  return {
    profiles: [
      {
        profileId: `${PROVIDER_ID}:default`,
        credential: {
          type: "token",
          provider: PROVIDER_ID,
          token: apiKey,
        },
      },
    ],
    configPatch: {
      models: {
        providers: {
          [PROVIDER_ID]: buildProviderConfig(apiKey, models),
        },
      },
      agents: {
        defaults: {
          models: buildModelAllowlist(models),
        },
      },
    },
    defaultModel: `${PROVIDER_ID}/${defaultModelId}`,
    notes: [
      `${models.length} models enabled via Memorylake's OpenAI-compatible API.`,
      "Invitation code required for new accounts — contact memorylakeai@gmail.com.",
    ],
  };
}
