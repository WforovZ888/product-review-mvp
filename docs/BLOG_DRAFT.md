# 从“表单提交”到“AI 辅助审核闭环”：商审台项目技术复盘

> 说明：本文件为仓库技术博客 Markdown 稿；可直接复制到 CSDN 发布的完整版本见 [CSDN技术博客发布稿.md](./CSDN技术博客发布稿.md)，线上静态展示页见仓库根目录 [blog.html](../blog.html)。

## 项目背景

电商运营上架商品时，需要同时处理商品名称、唯一 SKU、价格、库存、供应商、主图和详情说明，并提交给审核人员检查资质与宣传合规。如果资料散落在聊天记录和表格里，容易出现版本漂移、驳回原因丢失、修改后重复出错和缺乏留痕等问题。

因此，我以“商品上架与资料审核”为选题，设计并迭代了「商审台（Listing Review Studio）」，把资料提交、AI 合规预审、审核员人工确认与审计时间线串成一条可追踪闭环。

## 核心规则与人工闸门

- **四态分支状态机**：`草稿 → 待审核（锁定）→ 已通过（永久锁定，变更须新建变更草稿） / 已驳回（必填 ≥6 字原因，修改后可重提）`。
- **强校验防脏数据**：拦截空价格/空库存、负价格、小数库存、纯符号乱码（`!!!@@@###`）、超长文本（详情 20–1000 字）、重复 SKU 及违禁绝对化宣传词。
- **AI 辅助不越权**：AI 审核助手仅生成合规风险提示、知识库出处和驳回理由草稿，最终“审核通过”或“审核驳回”必须由审核人员人工确认。

## 工程架构与规范

- **前端（`index.html` / `state.js` / `app.js` / `styles.css`）**：无构建依赖，可直接部署到 GitHub Pages；搜索采用局部 DOM 更新避免打断中文输入法，图片上传自动校验类型与 Canvas 压缩。
- **后端（`server/` + `config.yaml`）**：基于 FastAPI，统一返回 `{"ok": bool, "data": ..., "error": {"code", "msg"} | null}`；配置统一放在 `config.yaml` 与环境变量（支持本地 Ollama 及云端 OpenAI 兼容 API），每次调用写入脱敏日志 `logs/llm_calls.jsonl`。
- **自动化验证**：
  - `node --test tests/state.test.mjs`（10 项前端规则与边界单测）
  - `pytest -q`（9 项后端 API、红线拦截、资料外拒答与日志核验）
  - `python harness/run_eval.py`（22 条固定评估集回归）
  - `python scripts/verify_agent.py`（6 项一键端到端检查）

## 互测缺陷整改记录

针对 2026-12-14 同学互测发现的 5 项缺陷（D1 无模型调用、D2 无规范问答、D3 乱码通过校验、D4 详情无长度上限、D5 仅 toast 无字段级错误提示），已在 v2.0 全部闭环修复。

## 在线体验与仓库

- 项目仓库：https://github.com/WforovZ888/product-review-mvp
- 在线演示：https://wforovz888.github.io/product-review-mvp/
- 技术博客：https://wforovz888.github.io/product-review-mvp/blog.html
- 开源许可证：MIT License
