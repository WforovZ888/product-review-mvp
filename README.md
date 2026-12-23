# 商审台 · 商品上架与资料审核智能体系统

> 《开源创新思维》综合项目 · FDE 九阶段实训  
> 作者：**王嘉铭（学号 `f25011136`）** · 仓库：`WforovZ888/product-review-mvp`

**课程模拟数据声明**：本仓库中的商品案例、公司与访谈角色、业务单量、报价与 ROI 数据均为《开源创新思维》课程教学仿真数据，不含任何真实商家、员工或消费者隐私信息；所有自动化测试与 Harness 评估均为接口层与页面层验证，未在真实商业环境上线。

---

## 一、项目简介

面向中小型电商运营团队的商品上架协作痛点（资料散落、审核口径不一、驳回原因含糊、缺少留痕），本项目实现了**「商审台（Listing Review Studio）」**：

1. **商品上架审核闭环（前端工作台）**：支持商品资料新建/编辑、主图压缩上传、实时字数统计、字段级错误提示、四态状态机（`草稿 → 待审核锁定 → 已通过永久锁定 / 已驳回修改重提`）、已通过商品“新建变更草稿”、角色切换（运营 / 审核）与审计时间线。
2. **AI 审核助手（FastAPI + 真实大模型调用）**：
   - **商品合规预审**：结合基础校验规则、类目资质清单（食品/数码/家居/美妆/办公）与大模型输出风险评估和**驳回理由草稿**。
   - **上架规范有出处问答（RAG + 多轮记忆）**：基于 `KB-01`～`KB-04` 规范知识库回答审核问题并附出处，支持 `session_id` 多轮追问记忆与结构化 `tool_calls` 执行轨迹；**资料外问题明确拒答且不附无关出处**；命中刷单、伪造许可证、绕过审核等红线词立即拦截。
   - **人工确认闸门与多模型兼容**：AI 永远只提供建议与草稿，严禁自动通过或自动驳回，最终结论必须由审核人员手动确认；支持本地 Ollama（`qwen2.5:7b`）及云端 DeepSeek / Qwen / OpenAI / LiteLLM 兼容端点，并在 [`examples/frameworks/`](./examples/frameworks/) 给出 **LangChain、LangGraph、LlamaIndex、CrewAI、Dify、LiteLLM** 六框架适配实践。
   - **可查证调用日志**：每次调用与拦截自动落盘 `logs/llm_calls.jsonl`（含 `request_id`、模型名、耗时 `latency_ms`、状态与脱敏摘要），页面可同框核验。

---

## 二、在线部署与交付链接

- **公网静态演示（GitHub Pages）**：https://wforovz888.github.io/product-review-mvp/
- **CSDN 技术博客**：https://blog.csdn.net/WforovZ/article/details/172792295 （博客主页：https://blog.csdn.net/WforovZ ）
- **项目技术复盘页**：https://wforovz888.github.io/product-review-mvp/blog.html
- **GitHub 项目仓库**：https://github.com/WforovZ888/product-review-mvp
- **本地完整版（含 FastAPI 后端与真实大模型调用）**：`http://127.0.0.1:8000`（Swagger API 文档：`http://127.0.0.1:8000/docs`）

> 说明：GitHub Pages 仅托管纯静态页面（数据存本机 `localStorage`），如需直接体验 FastAPI 后端接口与 `logs/llm_calls.jsonl` 审计日志，请按下方步骤本地运行，或在页面“AI 审核助手 → 配置模型端点”中填入本地 Ollama / OpenAI 兼容 API 地址。

---

## 三、环境依赖与运行步骤

### 3.1 依赖清单

- **Node.js 18+**（用于运行 `tests/state.test.mjs` 前端规则测试）
- **Python 3.9+**，核心依赖见 [requirements.txt](./requirements.txt)：
  - `fastapi`、`uvicorn[standard]`、`PyYAML`、`httpx`、`pytest`

### 3.2 快速启动（含后端与 AI 审核助手）

```bash
# 1. 创建虚拟环境并安装依赖
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. 配置模型（二选一，配置项统一在 config.yaml，环境变量优先覆盖，严禁硬编码密钥）
# 方式 A：本地 Ollama（推荐，免费免密钥）
export LLM_ENABLED=1
export LLM_PROVIDER=ollama
export LLM_BASE_URL=http://127.0.0.1:11434/v1
export LLM_MODEL=qwen2.5:7b

# 方式 B：云端 OpenAI 兼容 API（如 DeepSeek / 阿里云百炼 / 硅基流动）
# export LLM_ENABLED=1
# export LLM_PROVIDER=openai_compatible
# export LLM_BASE_URL=https://api.deepseek.com/v1
# export LLM_MODEL=deepseek-chat
# export LLM_API_KEY="你的密钥"

# 3. 启动服务（同时托管静态页面与 /api/* 接口）
.venv/bin/uvicorn server.main:app --host 0.0.0.0 --port 8000
```

浏览器打开 `http://127.0.0.1:8000` 即可体验完整功能；点击左侧 **「AI 审核助手」** 可测试合规预审、规范问答与同框调用日志。

### 3.3 仅运行纯静态前端

```bash
python3 -m http.server 8080
```

浏览器访问 `http://127.0.0.1:8080`（注意：`index.html` 使用 `<script type="module">`，请通过 HTTP 服务器访问，不要直接双击 `file://` 打开）。

### 3.4 容器与云平台部署

- Docker：
  ```bash
  docker build -f deploy/Dockerfile -t product-review-mvp .
  docker run -p 8000:8000 -e LLM_API_KEY="你的密钥" product-review-mvp
  ```
- Render：仓库内已提供 [deploy/render.yaml](./deploy/render.yaml)，健康检查路径 `/api/health`。

---

## 四、测试方法（一键可复现）

| 测试层次 | 执行命令 | 预期结果 |
|---|---|---|
| 开源许可合规扫描 | `npx --yes licensee --production --osi --ndjson`（详见 [测试工具使用报告.md](./测试工具使用报告.md)） | 34 / 34 通过（MIT 29 / ISC 4 / Apache-2.0 1，零 Copyleft 风险） |
| 前端状态机与边界单元测试 | `node --test tests/state.test.mjs` | 10 / 10 通过（覆盖乱码、超长、SKU 查重、留空拦截、状态锁定、变更草稿） |
| 后端 API 与安全红线回归 | `.venv/bin/pytest -q` | 11 / 11 通过（统一返回结构、红线拦截、资料外拒答、工具链追踪、会话记忆、真实调用日志、越权 403） |
| 固定评估集（Harness） | `.venv/bin/python harness/run_eval.py` | 24 / 24 通过（100%），生成 [harness/report.json](./harness/report.json) |
| 一键端到端验证脚本 | `.venv/bin/python scripts/verify_agent.py` | 6 / 6 `[PASS]` |

### 核心 API 接口（全部返回统一结构 `{"ok": bool, "data": ..., "error": {"code", "msg"} | null}`）

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/health` | 健康检查、模型就绪状态与人工闸门状态 |
| `GET` | `/api/knowledge` | 获取商品上架规范知识库全部条文 |
| `POST` | `/api/products/validate` | 商品字段、乱码与长度上限确定性校验 |
| `POST` | `/api/agent/review` | AI 商品合规预审（返回风险等级、驳回草稿、出处与调用元信息） |
| `POST` | `/api/agent/qa` | 上架规范有出处问答（含安全红线拦截与资料外拒答） |
| `GET` | `/api/agent/logs` | 查询 `logs/llm_calls.jsonl` 最近脱敏调用日志 |

---

## 五、项目目录与课程交付索引

```text
product-review-mvp/
├── index.html                   # 前端入口（GitHub Pages 直接托管）
├── blog.html                    # 项目技术复盘页
├── styles.css                   # 响应式视觉样式（含桌面/移动端适配）
├── state.js                     # 纯业务状态机与确定性校验规则
├── app.js                       # 前端交互、AI 助手面板与 localStorage 持久化
├── 测试工具使用报告.md          # 四类开源/工程测试工具使用报告（Licensee.js / Node / pytest / Harness）
├── config.yaml                  # 统一配置文件（模型地址、长度红线、禁用词、日志路径）
├── .env.example                 # 环境变量配置示例（无真实密钥）
├── requirements.txt             # Python 依赖清单
├── server/                      # FastAPI 后端与智能体编排
│   ├── config.py                # YAML + 环境变量加载
│   ├── knowledge.py             # 商品上架规范知识库与轻量检索（RAG）
│   ├── llm.py                   # OpenAI 兼容 / Ollama 真实调用与 JSONL 审计日志
│   ├── agent.py                 # 合规预审、规范问答、工具调用追踪、会话记忆、安全红线与人工闸门
│   └── main.py                  # FastAPI 路由、统一返回结构与静态文件白名单托管
├── examples/frameworks/         # 六大主流智能体框架实践（LangChain/LangGraph/LlamaIndex/CrewAI/Dify/LiteLLM）
├── scripts/verify_agent.py      # 一键端到端验证脚本
├── harness/                     # 24 条固定评估集与报告
├── tests/                       # Node.js 单元测试 + pytest API 测试
├── data/                        # FDE 六角色合成访谈结构化数据（JSON / CSV）
├── deploy/                      # Dockerfile 与 render.yaml
├── docs/                        # 课程核心报告、FDE 九阶段文档、报价包六件套与许可扫描归档
│   ├── 00-作业总览与评分对照.md
│   ├── 01-商品上架与资料审核-业务挖掘报告.md
│   ├── 02-调研记录.md
│   ├── 03-商品上架与资料审核-现场调研报告.md
│   ├── 04-商品上架与资料审核-智能体系统技术方案.md
│   ├── 05-方案设计与测试评估.md
│   ├── 06-上线交接与运营预案.md
│   ├── 综合项目完整报告.md
│   ├── 项目一页纸.md
│   ├── f25011136-王嘉铭-apache-cordova-common-软件许可测试报告.docx
│   ├── license/                 # 第 7 周 Licensee.js 五套策略原始扫描输出
│   ├── 框架实践/                # 六大主流智能体框架选型对照报告
│   ├── 图/                      # Mermaid 现状流程图与利益相关者地图
│   ├── 报价与成本/              # 练1–练6 CSV + 全公式咬合 Excel 报价包
│   ├── 测试报告/                # 实测与截图打卡指南（签字版报告实测后补充）
│   ├── BLOG_DRAFT.md            # 技术博客 Markdown 稿
│   ├── CSDN技术博客发布稿.md    # 可直接发布到 CSDN 的完整技术博客
│   └── SUBMISSION.md            # 课程提交自查清单
└── LICENSE                      # MIT 开源许可证
```

---

## 六、已知局限

1. **演示存储机制**：当前前端商品列表保存在浏览器 `localStorage`，未接入真实电商 ERP 或多用户关系数据库；刷新后可保留，但清除浏览器数据会重置。
2. **后端公网部署说明**：GitHub Pages 仅支持纯静态托管，公网链接默认处于静态演示模式（可直接在页面配置本地 Ollama 或兼容 API 端点联调，或按 README 第 3.2 节本地/Docker 启动完整 FastAPI 服务）。
3. **模型降级策略**：未配置 `LLM_API_KEY`（且未连本地 Ollama）或上游模型超时时，系统会如实降级为规则引擎与知识库原文摘录，并在界面与日志明确标记 `degraded: true`，绝不伪装成真实模型回答。
4. **阶段 07–09 仅交付预案**：试点上线、客户交接与 30/60/90 天运营迭代尚未在真实企业环境中发生，文档中均已如实标注“给出预案，未开展”。
5. **身份切换为演示态**：右上角“运营 / 审核”切换用于课程验收展示角色权限边界，生产环境需接入统一 SSO 与后端 RBAC 鉴权。

---

## 开源许可

本项目采用 [MIT License](./LICENSE)。
