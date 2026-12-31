# 聊天菜单与模型切换

## 界面

输入框使用 [Radix Dropdown Menu](https://www.radix-ui.com/primitives/docs/components/dropdown-menu) 的单选菜单，参考 [assistant-ui 示例](https://www.assistant-ui.com/examples/grok) 的紧凑入口。菜单显示选中项、简短说明，支持键盘和窄屏自动避让。学习助手里的历史轮数改为单选按钮组。侧栏参考 [shadcn Scroll Area](https://ui.shadcn.com/docs/components/radix/scroll-area)，使用 Radix Scroll Area 保留滚轮与触控，并在悬停或滑动时显示细滚动条。

## 换模型后如何生效

1. 在运行设置保存 OpenAI 兼容的聊天模型与网关。返回问答助手时页面读取当前模型。浏览器重新获得焦点、问答状态变化也会刷新。模型名改变或档位失效时回到自动。
2. 后端在助手能力查询时尝试从已配置的网关 GET /models，读取匹配模型的 supported_parameters。目录不可用时仍可发起对话。请求仅发给当前网关，不跟随重定向，不通过生成付费回答探测能力。
3. 若有明确的 reasoning_effort 声明则提供轻量与深入选择。目录没有参数信息时，按模型族提供部分已知默认值，包括部分 GPT-5、o 系列、Qwen4 Max 和 DeepSeek V4 标识。不确定的模型隐藏手动档位，仍可按模型默认行为回答。部分网关可能接受但忽略参数，无法仅凭 HTTP 成功验证实际推理量。
4. 针对网关明确报告的不兼容字段，400 或 422 时可移除可选的温度、推理强度、JSON 格式、流用量或流式参数，或在 max_tokens 和 max_completion_tokens 间切换。每次调用最多调整五次。兼容逻辑不会以取消输出上限换取成功，不会因鉴权失败或已开始输出而重发。参数兼容与原有网络错误重试分别处理。
5. 能力与拒绝记录按网关、模型、授权头的摘要区分。每个后端进程最多 256 份，有效期 15 分钟。不会在记录里保存原始密钥或用户问题。同地址、同模型名、同凭据下的上游变更可能需要等待缓存过期。

## 范围

统一适配覆盖聊天、学习工具规划、查询改写、意图分类、思维导图、知识图谱抽取及聊天连通测试。支持 Chat Completions 的 SSE、普通 JSON 与文本内容数组。图表仍要求模型按约定返回结构化内容，工具参数仍须本地校验。切换模型不会更改用户资料或向量索引。其他原生协议、嵌入与重排服务有独立接口。

接口参考包括 [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[DeepSeek Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)、[Qwen 模型参数](https://www.alibabacloud.com/help/en/model-studio/token-plan-faq) 和 [OpenRouter 模型目录](https://openrouter.ai/docs/guides/overview/models)。

## 验证

在 backend 的虚拟环境运行 python -m pytest tests/test_gateway_adaptation.py tests/test_unified_chat.py -q -o addopts= 。在 frontend 运行 npm run test:workbench、npm run test:bge、npm run test:browser、npm test、npm run build。

浏览器使用三个模拟模型配置检查重新聚焦、隐藏不可用档位、清除旧值和键盘操作。后端模拟模型别名、不同授权范围、参数拒绝、非流式回答及部分输出不得重发。实际配置 qwen4-max 通过一次合成算术题的轻量思考调用，输入 386、输出 13、合计 399 Token。未替换用户配置，未实测其他供应商。
