import httpx
import pytest

from app.core.config import Settings
from app.rag.query_rewrite import QueryRewriter

SYMPTOM = "模型训练集上表现很好，换一批数据就很差，怎么回事？"
WHY = "为什么神经网络训练到第20轮后验证集损失反而增大？"


def planner(**options):
    return QueryRewriter(
        Settings(
            query_rewrite_enabled=True,
            llm_model="test",
            llm_api_key="test",
            llm_base_url="https://example.invalid",
            **options,
        ),
        cache=None,
    )


@pytest.mark.parametrize(
    "q",
    ["期末考试占总成绩的比例是多少？", "实验报告什么时候截止？", "ID3 的信息增益计算公式是什么？"],
)
def test_exact_bypass(monkeypatch, q):
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("unnecessary rewrite"))
    plan = planner().plan(query=q, workspace_id="w")
    assert plan.strategy == "direct" and plan.queries == (q,) and not plan.fallback


@pytest.mark.parametrize(
    "q,kind,text",
    [
        (SYMPTOM, "hyde", "模型过拟合时训练误差低，泛化误差较大。"),
        (WHY, "step_back", "过拟合如何影响验证误差？"),
    ],
)
def test_adaptive(monkeypatch, q, kind, text):
    def post(*a, **kw):
        return httpx.Response(
            200,
            request=httpx.Request("POST", a[0]),
            json={"choices": [{"message": {"content": text}}]},
        )

    monkeypatch.setattr(httpx, "post", post)
    plan = planner().plan(query=q, workspace_id="w")
    assert plan.strategy == kind and plan.main_query == q and plan.variant_count == 2
    if kind == "hyde":
        assert plan.hypothesis == text and plan.queries == (q,)
    else:
        assert plan.queries == (q, text) and not plan.hypothesis


def test_budget_and_malformed(monkeypatch):
    monkeypatch.setattr(
        httpx,
        "post",
        lambda *a, **k: httpx.Response(
            200, request=httpx.Request("POST", a[0]), json={"choices": []}
        ),
    )
    assert planner(query_rewrite_max_variants=1).plan(query=WHY, workspace_id="w").queries == (WHY,)
    plan = planner().plan(query=SYMPTOM, workspace_id="w")
    assert plan.fallback and plan.queries == (SYMPTOM,) and not plan.hypothesis


def test_hyde_only_embeds_hypothesis(client, monkeypatch):
    from app.application.configuration_service import ConfigurationService
    from app.rag.embeddings import HashingEmbeddingProvider
    from app.rag.query_rewrite import OpenAICompatibleQueryRewriter

    kb = client.post("/api/v1/knowledge-bases", json={"name": "课程"}).json()["id"]
    note = client.post(
        f"/api/v1/knowledge-bases/{kb}/notes",
        json={
            "title": "模型训练",
            "content": "模型训练集表现很好，换一批数据就很差属于泛化误差较大。",
        },
    ).json()
    original = ConfigurationService.resolve_settings

    def settings(*a, **kw):
        return original(*a, **kw).model_copy(
            update={"query_rewrite_enabled": True, "llm_model": "mock", "llm_api_key": "mock"}
        )

    monkeypatch.setattr(ConfigurationService, "resolve_settings", settings)
    fake = "唯一虚构标记 模型泛化误差与训练集过拟合有关。"
    monkeypatch.setattr(OpenAICompatibleQueryRewriter, "rewrite", lambda *a, **k: fake)
    seen = []
    embed = HashingEmbeddingProvider.embed_documents

    def track(self, texts):
        seen.extend(texts)
        return embed(self, texts)

    monkeypatch.setattr(HashingEmbeddingProvider, "embed_documents", track)
    response = client.post(
        "/api/v1/retrieval/search", json={"knowledgeBaseId": kb, "query": SYMPTOM}
    )
    assert response.status_code == 200
    data = response.json()
    assert fake in seen and "唯一虚构标记" not in response.text
    assert data["diagnostics"]["queryStrategy"] == "hyde"
    assert data["diagnostics"]["queryVariantCount"] == 2
    assert data["rewrittenQuery"] == SYMPTOM
    assert data["evidences"][0]["sourceId"] == note["id"]


def test_no_credentials_fallback_and_comparison():
    from app.rag.query_rewrite import choose_strategy

    assert choose_strategy("比较 KNN 和 SVM 的优缺点") == "standard"
    settings = Settings(query_rewrite_enabled=True, llm_api_key="")
    for query in (WHY, SYMPTOM):
        plan = QueryRewriter(settings, cache=None).plan(query=query, workspace_id="w")
        assert plan.fallback and plan.queries == (query,) and plan.variant_count == 1
