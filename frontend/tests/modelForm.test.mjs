import { test } from "node:test";
import assert from "node:assert/strict";
import { modelPatch } from "../src/modelForm.ts";

test("provider changes and secret operations stay within their group", () => {
  const current = {
    llmProvider: "chat",
    llmModel: "m",
    llmBaseUrl: "u",
    embeddingDimensions: 512,
    embeddingProvider: "local_bge",
    embeddingModel: "b",
    embeddingBaseUrl: "",
    rerankerProvider: "rule",
    rerankerModel: "",
    rerankerBaseUrl: "",
    useQueryRewrite: false,
    useQueryRouter: true,
    useReranker: false,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(current)) {
    if (value !== false) form.set(key, value === true ? "on" : String(value));
  }
  assert.deepEqual(modelPatch(form, current), {});
  form.set("llmApiKey", "    ");
  form.delete("useQueryRouter");
  assert.deepEqual(modelPatch(form, current), { useQueryRouter: false });
  form.set("clearEmbeddingApiKey", "on");
  assert.deepEqual(modelPatch(form, current), {
    useQueryRouter: false,
    clearEmbeddingApiKey: true,
    embeddingProvider: "local_bge",
    embeddingModel: "b",
    embeddingBaseUrl: "",
    embeddingDimensions: 512,
  });
  form.delete("clearEmbeddingApiKey");
  form.set("useReranker", "on");
  assert.deepEqual(modelPatch(form, current), {
    useQueryRouter: false,
    useReranker: true,
    rerankerProvider: "rule",
    rerankerModel: "",
    rerankerBaseUrl: "",
  });
});
