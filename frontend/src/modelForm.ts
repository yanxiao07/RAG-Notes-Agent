import type {
  WorkspaceModelConfiguration,
  UpdateWorkspaceModelConfiguration,
} from "./api";

// 服务端按模型组校验配置，未更改的组和空白密钥都不提交。
export function modelPatch(
  form: FormData,
  current: WorkspaceModelConfiguration,
): UpdateWorkspaceModelConfiguration {
  const patch: UpdateWorkspaceModelConfiguration = {};
  const text = (field: string) => String(form.get(field) ?? "").trim();
  for (const toggle of [
    "useQueryRouter",
    "useQueryRewrite",
    "useReranker",
  ] as const) {
    const enabled = form.get(toggle) === "on";
    if (enabled !== current[toggle]) patch[toggle] = enabled;
  }
  const dimensions = Number(form.get("embeddingDimensions"));
  for (const [group, clear] of [
    ["llm", "clearLlmApiKey"],
    ["embedding", "clearEmbeddingApiKey"],
    ["reranker", "clearRerankerApiKey"],
  ] as const) {
    const provider = `${group}Provider` as const;
    const model = `${group}Model` as const;
    const url = `${group}BaseUrl` as const;
    const secret = `${group}ApiKey` as const;
    const key = text(secret);
    const remove = form.get(clear) === "on";
    const changed =
      [provider, model, url].some((field) => text(field) !== current[field]) ||
      (group === "embedding" && dimensions !== current.embeddingDimensions) ||
      (group === "reranker" && patch.useReranker !== undefined);
    if (!changed && !key && !remove) continue;
    patch[provider] = text(provider);
    patch[model] = text(model);
    patch[url] = text(url);
    if (group === "embedding") patch.embeddingDimensions = dimensions;
    if (key) patch[secret] = key;
    if (remove) patch[clear] = true;
  }
  return patch;
}
