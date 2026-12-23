# 六大智能体框架实践示例（`examples/frameworks/`）

本目录包含面向**商品上架与资料审核**业务场景的 6 个主流框架适配代码与工作流配置，配套选型分析见 [`docs/框架实践/六框架实践对照报告.md`](../../docs/框架实践/六框架实践对照报告.md)。

> 为保持主工程 `requirements.txt` 轻量稳定，以下框架均为**可选扩展依赖**；未安装对应第三方包时直接运行脚本也不会崩溃，会自动提示安装命令并安全降级展示核心调用逻辑。

| 文件 | 框架 | 运行 / 导入方式 |
|---|---|---|
| [`01_langchain_review.py`](./01_langchain_review.py) | LangChain | `pip install langchain-core langchain-openai` 后执行 `python examples/frameworks/01_langchain_review.py` |
| [`02_langgraph_workflow.py`](./02_langgraph_workflow.py) | LangGraph | `pip install langgraph` 后执行 `python examples/frameworks/02_langgraph_workflow.py` |
| [`03_llamaindex_kb.py`](./03_llamaindex_kb.py) | LlamaIndex | `pip install llama-index-core` 后执行 `python examples/frameworks/03_llamaindex_kb.py` |
| [`04_crewai_agents.py`](./04_crewai_agents.py) | CrewAI | `pip install crewai` 后执行 `python examples/frameworks/04_crewai_agents.py` |
| [`05_dify_workflow.yml`](./05_dify_workflow.yml) | Dify | 在 Dify 控制台「工作室 → 导入 DSL 文件」导入本 YAML |
| [`06_litellm_gateway.py`](./06_litellm_gateway.py) | LiteLLM | `pip install litellm` 后执行 `python examples/frameworks/06_litellm_gateway.py` |
