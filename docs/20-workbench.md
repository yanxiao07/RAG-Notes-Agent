# 第四阶段 · 知识工作台

目标是让提问、核对来源和查找资料在同一工作区内完成。沿用 React 19、TypeScript、Vite 和原有 API，不导入第三方品牌、图标包或产品素材。保留全部写操作确认，不在演示中读写日常工作区。

## 交互依据

- [Google Notebook 官方帮助](https://support.google.com/gemininotebook/answer/16179559) 提供由回答引用进入上下文的路径。采用句末编号和可关闭的来源面板。
- [Open WebUI](https://docs.openwebui.com/features/chat/) 将会话、内容工具与侧栏结合。采用单侧栏与独立滚动区，避免历史会话占用回答正文。
- [AnythingLLM](https://docs.anythingllm.com/features/chat-modes) 区分工作区问答模式。问答与高级检索分开，保留原有自动、强制、关闭策略。
- [Dify](https://docs.dify.ai/en/self-host/use-dify/nodes/knowledge-retrieval) 区分检索输出和后续消费。召回参数留在检索与诊断区，问答仅展示实际引用。
- [React Effect 清理](https://react.dev/reference/react/useEffect) 指导异步响应隔离。

## 验收顺序

1. 按工作区拆分组件与弹窗。检查 TypeScript、断流、BGE 设置及构建。
2. 单侧栏组织切库、会话及导航。可搜索、切换并保持知识库隔离，迟到响应不得覆盖当前会话。
3. 重做空态、编辑器和消息。保留中文输入、反馈、追踪，检查非连续编号、冲突并排与来源回查。
4. 统一资料、检索、设置、导图外壳。模拟数据回放和临时真实后端分别验证，检查 320 至 1440 像素的溢出与键盘操作。
