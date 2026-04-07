import { describe, it, expect } from "vitest";
import {
  sortByNewest,
  pickDefaultModel,
  toCatalog,
  formatModelList,
  type ModelEntry,
} from "../src/models.js";

const makeModel = (id: string, created: number, owned_by = "memorylake"): ModelEntry => ({
  id,
  object: "model",
  created,
  owned_by,
});

const sampleModels: readonly ModelEntry[] = [
  makeModel("gpt-4o", 1700000000),
  makeModel("gpt-5.4", 1710000000),
  makeModel("claude-sonnet-4-6", 1705000000),
  makeModel("deepseek-r1", 1690000000),
];

describe("sortByNewest", () => {
  it("sorts models by created timestamp descending", () => {
    const sorted = sortByNewest(sampleModels);
    expect(sorted[0].id).toBe("gpt-5.4");
    expect(sorted[1].id).toBe("claude-sonnet-4-6");
    expect(sorted[2].id).toBe("gpt-4o");
    expect(sorted[3].id).toBe("deepseek-r1");
  });

  it("does not mutate the original array", () => {
    const original = [...sampleModels];
    sortByNewest(sampleModels);
    expect(sampleModels).toEqual(original);
  });

  it("handles empty array", () => {
    expect(sortByNewest([])).toEqual([]);
  });
});

describe("pickDefaultModel", () => {
  it("picks gpt-5.4 when available", () => {
    const result = pickDefaultModel(sampleModels);
    expect(result?.id).toBe("gpt-5.4");
  });

  it("falls back to newest model when gpt-5.4 is absent", () => {
    const modelsWithoutDefault = sampleModels.filter((m) => m.id !== "gpt-5.4");
    const result = pickDefaultModel(modelsWithoutDefault);
    expect(result?.id).toBe("claude-sonnet-4-6"); // highest created
  });

  it("returns undefined for empty array", () => {
    expect(pickDefaultModel([])).toBeUndefined();
  });
});

describe("toCatalog", () => {
  it("converts models to catalog format sorted by newest", () => {
    const catalog = toCatalog(sampleModels);
    expect(catalog).toHaveLength(4);
    expect(catalog[0]).toEqual({ id: "gpt-5.4", name: "gpt-5.4" });
  });

  it("returns empty array for no models", () => {
    expect(toCatalog([])).toEqual([]);
  });
});

describe("formatModelList", () => {
  it("marks the default model", () => {
    const output = formatModelList(sampleModels, "gpt-5.4");
    expect(output).toContain("gpt-5.4  (default)");
    expect(output).not.toContain("gpt-4o  (default)");
  });

  it("shows all models", () => {
    const output = formatModelList(sampleModels, "gpt-5.4");
    expect(output).toContain("gpt-4o");
    expect(output).toContain("claude-sonnet-4-6");
    expect(output).toContain("deepseek-r1");
  });
});
