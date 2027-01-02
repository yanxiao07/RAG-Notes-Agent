<div align="center">

<img src="frontend/public/favicon.svg" width="76" alt="RAG Notes Agent">

# RAG Notes Agent

**可追溯的 AI 学习工作台**

从课程资料中查证答案，把对话整理成笔记，用错题安排下一次复习。

[![Quality](https://github.com/yanxiao07/RAG-Notes-Agent/actions/workflows/quality.yml/badge.svg)](https://github.com/yanxiao07/RAG-Notes-Agent/actions/workflows/quality.yml)
[![Release](https://img.shields.io/github/v/release/yanxiao07/RAG-Notes-Agent)](https://github.com/yanxiao07/RAG-Notes-Agent/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

[下载最新版](https://github.com/yanxiao07/RAG-Notes-Agent/releases/latest) · [快速开始](#快速开始) · [功能预览](#从资料到复习) · [实验结果](#实验结果) · [开发与部署](docs/operations.md) · [更新记录](CHANGELOG.md)

</div>

![课程资料存在冲突时，点击引用检查不同来源](docs/images/v020-sources.png)

## 为什么用 RAG Notes Agent

一份教学大纲说期末占 60%，一份考核通知说占 50%。把两份材料放在同一知识库，问“期末占多少？”你可以并排查看两种说法，点击引用定位原句，再决定向老师核实什么。

- **读懂出处** · 从回答跳到生成时的证据快照，资料更新后仍能核对旧回答。
- **接着学** · 把对话整理成可编辑的笔记，生成练习，根据错题和先修关系安排复习。
- **知道哪里出了问题** · 在检索实验室查看候选和重排结果，区分资料缺失、检索漏项与生成失败。

## 快速开始

### Windows

安装 Docker Desktop，下载 [最新 Release](https://github.com/yanxiao07/RAG-Notes-Agent/releases/latest) 中的 `RAG-Notes-Agent-v*.zip`，解压后双击 `Start-RAG-Notes-Agent.bat`。首次运行需要联网构建镜像。

### Docker Compose

安装 Git 和 Docker Compose 后运行以下命令。

```sh
git clone https://github.com/yanxiao07/RAG-Notes-Agent.git
cd RAG-Notes-Agent
docker compose up -d --build
```

打开 [工作台](http://127.0.0.1:5173) · [健康检查](http://127.0.0.1:8000/health) · [API 文档](http://127.0.0.1:8000/docs)

### 第一次问答

1. 新建知识库，添加一条笔记，写入“实验报告需包含实验目的、方法和误差分析。答辩采用现场演示。”
2. 在运行设置中配置 OpenAI 兼容接口、模型名和密钥。默认本地模式可体验检索与证据摘要，完整的综合问答和学习工具需要模型。
3. 选择“仅资料库”，问“实验报告需要写哪些内容？”点击引用核对原句。再问“答辩在哪个教室？”检查系统是否指出资料缺失。
4. 停止服务可用 `docker compose down` 或 `Stop-RAG-Notes-Agent.bat`，保留数据卷。

**数据边界**　默认配置面向本机开发。启用远程模型后，问题及相关材料可能发往所配置的服务。请勿提交密钥或私有讲义。对外部署前请配置鉴权、数据库凭据和密钥管理，参阅[工作区访问管理](docs/07-workspace-access-management.md)。历史版本升级前请备份数据库和配置。

## 对话工作台

![编译原理复习大纲与右侧文稿编辑区](docs/images/workbench-split.png)

在「不检索」下试试 **“给我一份编译原理期末复习大纲，分词法、语法和语义三部分，各举一例。”** 生成过程中可以停止。打开文稿后，宽屏可对照回答编辑，窄屏会进入独立阅读窗口。

- **保留不同解法**　编辑旧问题或重新生成会创建分支，可切换版本，也能搜索正文、置顶常用会话。
- **整理长回答**　通用对话可分段写作。默认最多追加两次生成请求，共享分章与续写预算。每次请求可能计费，可用 `APP_LLM_AUTO_CONTINUATIONS=0` 关闭自动续写。
- **带走学习成果**　放大图解、导出图表，或将文稿下载为 Markdown。草稿仅保存在当前浏览器，请在清理站点数据前导出。

> 以上工作台功能自 [v0.3.0](https://github.com/yanxiao07/RAG-Notes-Agent/releases/tag/v0.3.0) 提供。从源码升级前先备份数据库，开发环境在 backend 目录运行 `uv run alembic upgrade head`。

## 从资料到复习

| 任务 | 可用能力 |
|---|---|
| 查资料 | 自动检索、仅资料库和通用聊天，支持关键词与向量混合召回、RRF、可选 BGE 和交叉重排 |
| 核对答案 | 分项补检、来源冲突提示、引用快照、语义核验与原句回退 |
| 组织学习 | [工具规划与笔记草稿](docs/29-study-agent.md)、交互图表、随堂练习、思维导图 |
| 安排复习 | [错题与间隔重复](docs/30-learning-center.md)、[掌握度图谱与个性化教学](docs/31-mastery.md) |
| 做实验 | 检索实验室、候选排序、消融对照、Token 用量和离线回放 |

| 交互式讲解 | 知识掌握度 |
|---|---|
| ![动态学习组件](docs/images/v020-dynamic-ui.png) | ![知识掌握度图谱](docs/images/v020-mastery.png) |

<details>
<summary>查看移动端与检索实验室</summary>

<img src="docs/images/v020-mobile.png" width="320" alt="移动端的冲突核对">

![检索策略比较](docs/images/v020-ablation.png)

</details>

截图使用隔离环境中的示例资料。工作台截图展示真实模型的一次回答，实际排版和内容随模型而异。

## 系统架构

```mermaid
flowchart LR
    A[讲义 · 网页 · 笔记] --> B[解析与索引]
    B --> C[(知识库)]
    Q[问题] --> R{路由}
    R -->|需要资料| H[混合检索与重排]
    C --> H
    H --> E[分项补检与证据筛选]
    E --> V[综合回答与原句核验]
    V --> D[带引用的回答或缺项提示]
    R -->|通用对话| T[模型与学习工具]
    D --> N[笔记与练习]
    T --> N
    N --> M[掌握度与间隔复习]
```

## 实验结果

| 实验 | 观察 | 资料 |
|---|---|---|
| 编译原理检索 | 30 道有答案题中，混合召回加入交叉重排后 Recall@5 从 85.00% 提升到 96.67%，中位耗时也随之增加 | [五组对照](docs/33-compiler-acceptance.md) |
| 两门课程问答 | 13 道有答案题均覆盖预设字符串要点，8 道无答案题均安全拒答 | [逐题口径](docs/34-trusted-answers.md) |
| 综合生成成本 | 21 题共用 22,832 Token，较原句组减少 35.6%，有一道题首次核验失败 | [成本与语义评测](docs/35-synthesis.md) |

这些是小样本单次回放。引用可定位不代表所有推断都正确。同模型评审曾对相同临界条件给出不同评分，重要结论仍需人工核对。两份真实课程原件未随仓库发布，仓库包含逐题记录和独立合成题。

## 开发与验证

后端使用 Python 3.11+、FastAPI 和 SQLAlchemy。前端使用 React 19、TypeScript 和 Vite。开发模式支持 SQLite，Compose 提供 PostgreSQL、pgvector 和 Redis。完整启动步骤见[维护手册](docs/operations.md#快速开始)。

```sh
cd backend
uv sync --locked --extra dev --extra agent --extra graph
uv run --no-sync pytest -q
uv run --no-sync python -m scripts.synthesis_report

cd ../frontend
npm ci
npm test
npx playwright install chromium
npm run test:workbench
npm run test:browser
npm run build
```

## 常见问题

**为什么没有回答？** 先确认所选知识库和索引状态，再查看检索过程。若只在通用聊天中出现问题，检查接口地址、模型名称和服务商余额。

**换模型后没有思考强度选项？** 可选档位取决于当前网关和模型能力。系统会隐藏无法确认支持的选项。

**如何更新？** 备份配置和数据库，拉取新版本，再运行 `docker compose up -d --build`。保留原项目目录名和数据卷，避免误连空库。更多配置请看[维护手册](docs/operations.md)。

## 参与贡献

欢迎在 [Issues](https://github.com/yanxiao07/RAG-Notes-Agent/issues) 提交可复现的错误或改进建议。请附操作系统、部署方式、复现步骤和预期结果。提交 PR 时请附相关测试，界面调整请附桌面与移动端截图。请使用合成资料，移除密钥、私有文档和个人信息。

[系统架构](docs/02-architecture.md) · [API 设计](docs/03-api-specification.md) · [工程规范](docs/05-engineering-standards.md) · [MIT 许可证](LICENSE)
