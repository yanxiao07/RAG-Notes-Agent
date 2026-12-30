# 第二阶段记录 · 本地语义检索与实验基线

## 设计决定

已采纳。保留现有 EmbeddingProvider 接口，将中文 BGE 作为可选后端。模型为 [Xenova/bge-small-zh-v1.5](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781) 的量化 ONNX 版本。CPU 执行，批量上限 8，单条输入最多 512 个分词，取首位向量并做 L2 归一化。问题有检索指令前缀，资料没有。长输入可能截断，课程材料评测应检查分块后长度。权重和分词器都校验 SHA-256，运行时缺失或校验失败直接报错，不自动使用哈希替代。CPU 方案无需占用显存。

入库和查询都用同一模型。工作区、知识库和修订号过滤之外，语义召回还要求提供方、模型名、实际维度相同。关键词通道独立存在。配置页按当前工作区检查文档和笔记的库存元数据，发现不匹配时提示，并取消生产就绪标志。该提示也可能包含尚未清理的旧版本。更换提供方、模型或维度将触发原有索引失效机制，不自动重建。查询前先确认目标知识库已重建。旧模型密钥不会因选择本地 BGE 而清除。

## 复跑

从仓库根目录执行。以下命令假设已按照 README 安装后端及 dev 依赖。本地 BGE 依赖单独安装，重新执行 uv sync 后需要再安装。仅安装阶段需要网络。

~~~powershell
Set-Location backend
uv pip install -r requirements-local-bge.txt
.venv/Scripts/python.exe -m scripts.install_local_bge
.venv/Scripts/python.exe -m scripts.course_baseline --output "$env:TEMP/course-replay.json"
.venv/Scripts/python.exe -m pytest tests/test_course_baseline.py tests/test_local_bge.py
Set-Location ../frontend
npm.cmd run test:bge
~~~

浏览器回归依赖 Playwright Chromium 和同目录的后端虚拟环境，临时启动隔离 FastAPI 与 Vite，保存配置后刷新核验。可选模型未安装时真实推理的 pytest 用例会跳过，基线命令和浏览器回归则会失败。基线命令省略 --output 时会覆盖仓库中的同名报告。

Docker 用户可从仓库根目录选择构建含权重的服务。宿主机的模型缓存不会自动进入容器。普通启动脚本仍使用默认镜像，选择本地 BGE 后请持续使用同一组合启动。

~~~powershell
docker compose -f docker-compose.yml -f docker-compose.bge.yml up -d --build
~~~

在运行设置中选择“本地 BGE 中文 · CPU”，点“测试 Embedding 连通性”即可验证 512 维推理，无需保存。只在准备好重建整个工作区的知识库时再保存。此设置只控制向量计算，LLM、改写、路由和外部重排仍各自独立。原有网关的连通性测试会发出一次请求并显示实测维度。

## 回放结果

[原始报告](../backend/evaluations/course-baseline.json) 记录输入指纹、模型版本、维度、逐题候选定位、门禁原因及评测值。语料和问题取自项目原有 synthetic-enterprise 数据，12 篇虚构资料，48 个结构化切块，37 题有答案，2 题无答案。每组独立构建 SQLite 内存库。通过项目的 Markdown 解析、结构化切块、EmbeddingService 入库和 LocalHybridRetriever 检索。关闭元数据加权，不用查询改写、图谱、生成和外部服务。纯向量取前 15；混合模式复用现有多路候选扩展和 RRF 融合后保留 15；规则组再按原有 RuleReranker 排序。取前 5 后统一执行局部证据门禁。所有组都无模型回退。

|策略|首位命中|文档 Recall@5|MRR|来源与关键词齐全|无答案时清空候选|中位 / P95 毫秒|
|---|---:|---:|---:|---:|---:|---:|
|哈希 256|30/37|98.65%|0.879|35/37|1/2|6.62 / 9.78|
|BGE 512|33/37|95.95%|0.928|33/37|2/2|28.69 / 34.53|
|BGE + 关键词 + RRF|33/37|100%|0.941|37/37|2/2|33.78 / 39.01|
|混合 + 规则重排|32/37|94.59%|0.893|34/37|1/2|32.90 / 38.39|

文档召回按每题命中的目标标题比例取平均。来源与关键词齐全要求全部目标标题出现，且各必要关键词能在这些目标文档的返回片段中找到。它无法证明语义正确或答案忠实。无答案列只计空候选。延迟为单轮预热后检索和门禁，不含建库、模型加载和生成，微小差异不宜解读。

**后续实验选混合检索作为参照组。** 单用 BGE 时首位命中改善，但在跨文档通报题 multi-hop-incident-customer 等题上漏掉必要信息。加入规则重排后，supplier-security、remote-confidential、multi-hop-security-data 三题丢失规定来源或关键词。保留规则作为对照，不默认开启。还需使用独立课程资料、段落级标注和更多无答案样本验证泛化，再做第三阶段的事实核验与补检。
