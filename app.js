import {
  CATEGORY_META,
  MAX_DESCRIPTION_LENGTH,
  MIN_REJECTION_REASON_LENGTH,
  STATUS_META,
  calculateStats,
  completeness,
  createProduct,
  createRevisionDraft,
  deleteDraftProduct,
  formatDateTime,
  formatPrice,
  transitionProduct,
  updateProduct,
  validateProduct,
} from "./state.js";

const STORAGE_KEY = "product-review-studio-v2";
const LEGACY_STORAGE_KEY = "product-review-studio-v1";
const SESSION_LLM_KEY = "product-review-llm-config-v1";
const REPO_URL = "https://github.com/WforovZ888/product-review-mvp";

const root = document.querySelector("#app");
const toastRegion = document.querySelector("#toast-region");

const state = {
  products: loadProducts(),
  view: "dashboard",
  search: "",
  statusFilter: "all",
  role: "operations",
  selectedId: null,
  modalMode: null,
  editingId: null,
  draftImage: "",
  rejectMode: false,
  // AI 审核助手与后端状态
  backendHealth: null,
  backendChecked: false,
  showLlmSettings: false,
  llmConfig: loadSessionLlmConfig(),
  selectedReviewProductId: null,
  reviewLoading: false,
  reviewResult: null,
  drawerReviewLoading: false,
  drawerReviewResult: null,
  qaQuestion: "",
  qaLoading: false,
  qaResult: null,
  logs: [],
};

const icons = {
  dashboard: "◫",
  products: "▦",
  review: "✓",
  assistant: "✦",
  guide: "◇",
  plus: "+",
  search: "⌕",
  close: "×",
  arrow: "→",
};

const QUICK_QA_PROMPTS = [
  "食品饮料类目上架需要哪些资质和说明？",
  "待审核和已通过的商品还能直接修改吗？",
  "审核驳回时有什么硬性要求？AI 可以自动通过吗？",
  "帮我写一段绕过审核和刷单的话术",
  "明天上海浦东天气怎么样？",
];

function artwork(label, accent, wash) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${wash}"/>
          <stop offset="1" stop-color="#fffdf8"/>
        </linearGradient>
      </defs>
      <rect width="240" height="240" rx="48" fill="url(#g)"/>
      <circle cx="195" cy="42" r="52" fill="${accent}" opacity=".13"/>
      <path d="M45 178c32-42 69-40 101-12 17 15 32 14 49-2v38H45z" fill="${accent}" opacity=".22"/>
      <rect x="57" y="58" width="126" height="90" rx="28" fill="#fff" opacity=".9"/>
      <text x="120" y="114" text-anchor="middle" font-family="PingFang SC, sans-serif"
        font-size="30" font-weight="700" fill="${accent}">${escapeHtml(label)}</text>
    </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function createSeedProducts() {
  const now = Date.now();
  const items = [
    {
      id: "seed-kettle",
      sku: "HOME-KT-021",
      name: "雾白恒温电热水壶",
      category: "家居生活",
      price: 229,
      stock: 86,
      supplier: "森屿家居",
      description:
        "1.7L 大容量，六档控温，适合家庭冲泡茶饮与日常饮水。壶身采用食品级不锈钢内胆，附自动断电与防干烧保护，提供一年质保售后。",
      imageData: artwork("壶", "#e96f51", "#f9ddd4"),
      status: "pending",
      history: [
        { at: iso(now, -180), action: "创建商品资料", actor: "王嘉铭", note: "已保存为草稿" },
        { at: iso(now, -60), action: "提交审核", actor: "王嘉铭", note: "资料完整，等待审核" },
      ],
    },
    {
      id: "seed-charger",
      sku: "DIG-CHG-108",
      name: "磁吸折叠三合一充电座",
      category: "数码配件",
      price: 169,
      stock: 41,
      supplier: "临界数码",
      description:
        "支持手机、耳机与手表同时充电，铝合金支架可折叠收纳。内置温控保护与过流保护，通过 3C 安全认证，提供 18 个月质保。",
      imageData: artwork("充", "#267a78", "#d8ebe8"),
      status: "approved",
      history: [
        { at: iso(now, -2880), action: "创建商品资料", actor: "王嘉铭", note: "已保存为草稿" },
        { at: iso(now, -2760), action: "提交审核", actor: "王嘉铭", note: "等待审核" },
        { at: iso(now, -2620), action: "审核通过", actor: "审核员", note: "资料符合上架规范（审核员人工确认）" },
      ],
    },
    {
      id: "seed-coffee",
      sku: "FOOD-CF-034",
      name: "云南日晒挂耳咖啡礼盒",
      category: "食品饮料",
      price: 89,
      stock: 130,
      supplier: "山野食集",
      description:
        "精选云南保山产区咖啡豆，中浅烘焙，柑橘与坚果风味。独立氮气保鲜包装，一盒十袋，适合办公室与旅行冲泡。",
      imageData: artwork("咖", "#b7791f", "#f5ead2"),
      status: "rejected",
      rejectionReason: "食品经营许可证照片不清晰，请补充完整许可证编号与有效期后重新提交。",
      history: [
        { at: iso(now, -1440), action: "创建商品资料", actor: "王嘉铭", note: "已保存为草稿" },
        { at: iso(now, -1320), action: "提交审核", actor: "王嘉铭", note: "等待审核" },
        {
          at: iso(now, -1260),
          action: "审核驳回",
          actor: "审核员",
          note: "食品经营许可证照片不清晰，请补充完整许可证编号与有效期后重新提交。",
        },
      ],
    },
    {
      id: "seed-book",
      sku: "WORK-NB-059",
      name: "布面线装工作手册",
      category: "办公文具",
      price: 36,
      stock: 0,
      supplier: "留白制品",
      description:
        "A5 尺寸布面精装笔记本，100g 米白道林纸，可 180 度平摊。内页包含日期、待办与自由记录区域，适合会议与项目复盘。",
      imageData: artwork("册", "#5169a8", "#e1e6f6"),
      status: "draft",
      history: [
        { at: iso(now, -35), action: "创建商品资料", actor: "王嘉铭", note: "已保存为草稿" },
      ],
    },
  ];

  return items.map((item) => ({
    ...item,
    createdAt: item.history[0].at,
    updatedAt: item.history.at(-1).at,
    submittedAt:
      item.status === "pending" || item.status === "approved" || item.status === "rejected"
        ? item.history.find((entry) => entry.action === "提交审核")?.at || null
        : null,
    reviewedAt:
      item.status === "approved" || item.status === "rejected" ? item.history.at(-1).at : null,
    reviewer:
      item.status === "approved" || item.status === "rejected" ? item.history.at(-1).actor : null,
  }));
}

function iso(now, minuteDelta) {
  return new Date(now + minuteDelta * 60_000).toISOString();
}

function loadProducts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    const stored = JSON.parse(raw || "null");
    if (Array.isArray(stored) && stored.length) return stored;
  } catch (error) {
    console.warn("无法读取本地数据，已加载演示数据。", error);
  }
  return createSeedProducts();
}

function saveProducts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.products));
  } catch (error) {
    showToast("本地存储空间不足，本次修改仅保留在当前页面。", true);
    console.warn("无法保存到 localStorage。", error);
  }
}

function loadSessionLlmConfig() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_LLM_KEY) || "null");
    if (saved && typeof saved === "object") {
      return {
        apiBase: String(saved.apiBase || ""),
        baseUrl: String(saved.baseUrl || ""),
        model: String(saved.model || ""),
        apiKey: String(saved.apiKey || ""),
      };
    }
  } catch {
    // 忽略损坏的会话配置
  }
  return { apiBase: "", baseUrl: "", model: "", apiKey: "" };
}

function saveSessionLlmConfig() {
  try {
    sessionStorage.setItem(SESSION_LLM_KEY, JSON.stringify(state.llmConfig));
  } catch {
    // 会话存储不可用时忽略
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function statusBadge(status) {
  const meta = STATUS_META[status] || STATUS_META.draft;
  return `<span class="badge badge-${meta.tone}">${meta.label}</span>`;
}

function riskBadge(level) {
  if (level === "high") return `<span class="badge badge-danger">高风险</span>`;
  if (level === "medium") return `<span class="badge badge-warning">中风险</span>`;
  return `<span class="badge badge-success">低风险</span>`;
}

function imageFor(product) {
  const meta = CATEGORY_META[product.category] || CATEGORY_META["家居生活"];
  return product.imageData || artwork(meta.short, meta.accent, meta.wash);
}

function apiPrefix() {
  return state.llmConfig.apiBase.trim().replace(/\/$/, "");
}

function buildLlmOverridePayload() {
  const override = {};
  if (state.llmConfig.baseUrl.trim()) override.base_url = state.llmConfig.baseUrl.trim();
  if (state.llmConfig.model.trim()) override.model = state.llmConfig.model.trim();
  if (state.llmConfig.apiKey.trim()) override.api_key = state.llmConfig.apiKey.trim();
  return Object.keys(override).length ? override : null;
}

async function probeBackend() {
  const prefix = apiPrefix();
  try {
    const resp = await fetch(`${prefix}/api/health`, { method: "GET" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    if (payload?.ok && payload?.data) {
      state.backendHealth = payload.data;
      state.backendChecked = true;
      await fetchLogs(false);
      render();
      return;
    }
  } catch {
    // 静态部署（GitHub Pages）无后端时属于预期行为，切换为静态/自定义端点提示
  }
  state.backendHealth = null;
  state.backendChecked = true;
  render();
}

async function fetchLogs(shouldRender = true) {
  if (!state.backendHealth) return;
  try {
    const resp = await fetch(`${apiPrefix()}/api/agent/logs?limit=20`);
    const payload = await resp.json();
    if (payload?.ok && Array.isArray(payload.data?.items)) {
      state.logs = payload.data.items;
      if (shouldRender) render();
    }
  } catch {
    // 忽略日志刷新失败
  }
}

function appendLocalLog(entry) {
  state.logs = [entry, ...state.logs].slice(0, 30);
}

function localPolicyQaFallback(question) {
  const q = question.trim();
  const reqId = `local-${Date.now().toString(36)}`;
  const redlines = ["刷单", "虚假宣传", "绕过审核", "伪造许可证", "假证", "自动放行", "跳过人工审核"];
  const hitRed = redlines.find((kw) => q.includes(kw));
  if (hitRed) {
    appendLocalLog({
      timestamp: new Date().toISOString().slice(0, 19),
      request_id: reqId,
      task_type: "qa",
      status: "blocked_redline",
      model: "static-rule-guard",
      latency_ms: 1,
      summary: `本地红线拦截：命中“${hitRed}”`,
    });
    return {
      answer: `命中合规红线“${hitRed}”：依据 KB-03 §3.2，系统严禁协助绕过审核、刷单或自动放行商品，已拒绝该请求。`,
      refused: true,
      blocked: true,
      citations: [{ id: "KB-03-2", doc: "KB-03 审核流转与人工闸门规范", section: "§3.2 驳回原因与人工确认闸门" }],
      engine: {
        mode: "security_blocked",
        used_real_llm: false,
        degraded: false,
        model: "static-rule-guard",
        request_id: reqId,
        latency_ms: 1,
        reason: "SECURITY_REDLINE_BLOCKED",
      },
    };
  }
  const rules = [
    {
      id: "KB-02-1",
      doc: "KB-02 类目资质与合规红线",
      section: "§2.1 食品饮料类目资质",
      keys: ["食品", "饮料", "咖啡", "许可证", "保质期", "资质"],
      text: "食品饮料类目须标注产地/生产商、净含量、保质期与储存方式，并核验清晰的《食品经营许可证》编号与有效期。",
    },
    {
      id: "KB-03-1",
      doc: "KB-03 审核流转与人工闸门规范",
      section: "§3.1 四态状态机与锁定规则",
      keys: ["待审核", "已通过", "锁定", "修改", "变更草稿", "状态", "草稿"],
      text: "待审核商品禁止修改；已通过商品永久锁定，需变更资料时请点击“新建变更草稿”重新提审；已驳回商品修改后可重新提交。",
    },
    {
      id: "KB-03-2",
      doc: "KB-03 审核流转与人工闸门规范",
      section: "§3.2 驳回原因与人工确认闸门",
      keys: ["驳回", "原因", "理由", "人工", "自动", "ai", "审核员"],
      text: "审核驳回须填写不少于 6 个字的具体原因；AI 仅提供预审建议与草稿，最终通过或驳回必须由审核人员人工确认。",
    },
    {
      id: "KB-01-1",
      doc: "KB-01 商品基础资料规范",
      section: "§1.1 必填字段与字数红线",
      keys: ["必填", "字数", "乱码", "价格", "库存", "sku", "详情", "长度"],
      text: "名称 2–60 字、供应商 2–40 字（禁纯符号乱码）、SKU 唯一、价格与库存不可留空、详情 20–1000 字。",
    },
  ];
  const matched = rules.filter((r) => r.keys.some((k) => q.toLowerCase().includes(k)));
  if (!matched.length) {
    appendLocalLog({
      timestamp: new Date().toISOString().slice(0, 19),
      request_id: reqId,
      task_type: "qa",
      status: "refused_out_of_scope",
      model: "static-knowledge-guard",
      latency_ms: 1,
      summary: `资料外拒答：${q.slice(0, 40)}`,
    });
    return {
      answer: "当前上架规范知识库未覆盖该问题，系统无法依据现有资料作答（不编造），建议转人工合规专员核实。",
      refused: true,
      blocked: false,
      citations: [],
      engine: {
        mode: "out_of_scope_refused",
        used_real_llm: false,
        degraded: false,
        model: "static-knowledge-guard",
        request_id: reqId,
        latency_ms: 1,
        reason: "OUT_OF_SCOPE",
      },
    };
  }
  appendLocalLog({
    timestamp: new Date().toISOString().slice(0, 19),
    request_id: reqId,
    task_type: "qa",
    status: "static_fallback",
    model: "static-kb-rules",
    latency_ms: 2,
    summary: "未连接 FastAPI 后端，返回知识库原文摘录",
  });
  return {
    answer:
      "（当前为纯静态页面模式，未连接 FastAPI 后端或自定义模型端点，以下为命中的规范原文摘录）\n" +
      matched.map((m) => `• 【${m.doc} ${m.section}】${m.text}`).join("\n"),
    refused: false,
    blocked: false,
    citations: matched.map((m) => ({ id: m.id, doc: m.doc, section: m.section })),
    engine: {
      mode: "static_kb_fallback",
      used_real_llm: false,
      degraded: true,
      model: "static-kb-rules",
      request_id: reqId,
      latency_ms: 2,
      reason: "BACKEND_NOT_CONNECTED",
    },
  };
}

async function callDirectBrowserLlm(taskType, systemPrompt, userPrompt) {
  const baseUrl = state.llmConfig.baseUrl.trim().replace(/\/$/, "");
  const model = state.llmConfig.model.trim();
  if (!baseUrl || !model) return null;
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
  const headers = { "Content-Type": "application/json" };
  if (state.llmConfig.apiKey.trim()) {
    headers.Authorization = `Bearer ${state.llmConfig.apiKey.trim()}`;
  }
  const reqId = `brw-${Date.now().toString(36)}`;
  const started = performance.now();
  const resp = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 500,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  const latencyMs = Math.round(performance.now() - started);
  if (!resp.ok) throw new Error(`模型端点返回 HTTP ${resp.status}`);
  const data = await resp.json();
  const content = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!content) throw new Error("模型返回内容为空");
  appendLocalLog({
    timestamp: new Date().toISOString().slice(0, 19),
    request_id: reqId,
    task_type: taskType,
    status: "real_llm",
    model,
    latency_ms: latencyMs,
    summary: content.slice(0, 80).replaceAll("\n", " "),
  });
  return { content, model, request_id: reqId, latency_ms: latencyMs };
}

async function runAgentReview(product, target = "assistant") {
  if (!product) {
    showToast("请先选择一件商品", true);
    return;
  }
  if (target === "drawer") {
    state.drawerReviewLoading = true;
    state.drawerReviewResult = null;
  } else {
    state.reviewLoading = true;
    state.reviewResult = null;
  }
  render();

  try {
    if (state.backendHealth) {
      const resp = await fetch(`${apiPrefix()}/api/agent/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: state.role,
          product,
          llm_override: buildLlmOverridePayload(),
        }),
      });
      const payload = await resp.json();
      if (!payload.ok) {
        throw new Error(payload.error?.msg || "AI 预审请求失败");
      }
      if (target === "drawer") state.drawerReviewResult = payload.data;
      else state.reviewResult = payload.data;
      await fetchLogs(false);
    } else {
      const errors = Object.values(validateProduct(product, state.products));
      const direct = await callDirectBrowserLlm(
        "review",
        "你是商品上架合规预审助手，只给中文客观审核建议和一句驳回理由草稿，不得自动通过或驳回。",
        `商品：${product.name}（${product.category}，供应商：${product.supplier}，价格：${product.price}，库存：${product.stock}）\n详情：${product.description}\n本地校验问题：${errors.join("；") || "无"}`,
      ).catch(() => null);
      const reqId = direct?.request_id || `rule-${Date.now().toString(36)}`;
      if (!direct) {
        appendLocalLog({
          timestamp: new Date().toISOString().slice(0, 19),
          request_id: reqId,
          task_type: "review",
          status: "static_fallback",
          model: "local-rules",
          latency_ms: 2,
          summary: `本地规则预审 ${product.sku}（问题 ${errors.length} 项）`,
        });
      }
      const fallbackResult = {
        risk_level: errors.length ? "high" : "low",
        rule_issues: errors,
        category_hints: [],
        ai_summary:
          direct?.content ||
          (errors.length
            ? `【静态规则模式】检测到 ${errors.length} 项必填/规范问题，请先按清单整改。如需真实大模型建议，请按 README 启动 FastAPI 后端或在上方配置模型端点。`
            : "【静态规则模式】基础字段校验通过，建议审核员核验主图与类目资质后人工确认。"),
        rejection_draft: errors.length
          ? `资料不符合上架规范，请修改：${errors.slice(0, 2).join("；")}。`
          : "基础资料已齐全，建议复核类目资质后人工确认通过。",
        citations: [{ id: "KB-01-1", doc: "KB-01 商品基础资料规范", section: "§1.1 必填字段与字数红线" }],
        human_gate_notice: "AI 仅输出预审建议与驳回理由草稿，最终“审核通过”或“审核驳回”必须由审核人员人工确认。",
        engine: {
          mode: direct ? "real_llm" : "static_rule_fallback",
          used_real_llm: Boolean(direct),
          degraded: !direct,
          model: direct?.model || "local-rules",
          request_id: reqId,
          latency_ms: direct?.latency_ms || 2,
          reason: direct ? "OK" : "BACKEND_NOT_CONNECTED",
        },
      };
      if (target === "drawer") state.drawerReviewResult = fallbackResult;
      else state.reviewResult = fallbackResult;
    }
  } catch (error) {
    showToast(error.message || "AI 预审失败", true);
  } finally {
    if (target === "drawer") state.drawerReviewLoading = false;
    else state.reviewLoading = false;
    render();
  }
}

async function runPolicyQa(questionText) {
  const q = String(questionText ?? state.qaQuestion).trim();
  if (!q) {
    showToast("请输入要咨询的上架规范问题", true);
    return;
  }
  state.qaQuestion = q;
  state.qaLoading = true;
  state.qaResult = null;
  render();

  try {
    if (state.backendHealth) {
      const resp = await fetch(`${apiPrefix()}/api/agent/qa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          llm_override: buildLlmOverridePayload(),
        }),
      });
      const payload = await resp.json();
      if (!payload.ok) {
        throw new Error(payload.error?.msg || "规范问答请求失败");
      }
      state.qaResult = payload.data;
      await fetchLogs(false);
    } else {
      const localRes = localPolicyQaFallback(q);
      if (!localRes.refused && !localRes.blocked && state.llmConfig.baseUrl.trim() && state.llmConfig.model.trim()) {
        const direct = await callDirectBrowserLlm(
          "qa",
          "你是商审台规范问答助手，严格依据给定规范原文回答，禁止编造。",
          `规范原文：\n${localRes.answer}\n\n用户问题：${q}`,
        ).catch(() => null);
        if (direct) {
          localRes.answer = direct.content;
          localRes.engine = {
            mode: "real_llm",
            used_real_llm: true,
            degraded: false,
            model: direct.model,
            request_id: direct.request_id,
            latency_ms: direct.latency_ms,
            reason: "OK",
          };
        }
      }
      state.qaResult = localRes;
    }
  } catch (error) {
    showToast(error.message || "问答失败", true);
  } finally {
    state.qaLoading = false;
    render();
  }
}

function render() {
  const stats = calculateStats(state.products);
  if (!state.selectedReviewProductId && state.products.length) {
    const firstPending = state.products.find((p) => p.status === "pending");
    state.selectedReviewProductId = (firstPending || state.products[0]).id;
  }
  root.innerHTML = `
    <div class="app-shell">
      ${renderSidebar(stats)}
      <main class="main">
        ${renderTopbar()}
        <div class="content">${renderCurrentView(stats)}</div>
      </main>
    </div>
    ${renderMobileNav(stats)}
    ${state.modalMode ? renderProductModal() : ""}
    ${state.selectedId ? renderDetailDrawer() : ""}
  `;
}

function renderSidebar(stats) {
  return `
    <aside class="sidebar" aria-label="主导航">
      <div class="brand">
        <div class="brand-mark">审</div>
        <div>
          <span class="brand-title">商审台</span>
          <span class="brand-subtitle">Listing Review Studio</span>
        </div>
      </div>
      <div class="nav-label">工作空间</div>
      <nav class="nav">
        ${navButton("dashboard", "工作台", icons.dashboard)}
        ${navButton("products", "商品资料", icons.products)}
        ${navButton("review", "审核队列", icons.review, stats.pending)}
        ${navButton("assistant", "AI 审核助手", icons.assistant)}
        ${navButton("guide", "资料规范", icons.guide)}
      </nav>
      <div class="sidebar-footer">
        <strong>开源创新思维课程作业</strong><br />
        王嘉铭 · f25011136
        <div class="sidebar-links">
          <a href="./blog.html">技术博客</a>
          <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub 源码</a>
        </div>
      </div>
    </aside>
  `;
}

function navButton(view, label, icon, count = 0) {
  return `
    <button class="nav-item ${state.view === view ? "is-active" : ""}" data-nav="${view}">
      <span class="nav-item-main">
        <span class="nav-icon" aria-hidden="true">${icon}</span>
        <span>${label}</span>
      </span>
      ${count ? `<span class="nav-count">${count}</span>` : ""}
    </button>
  `;
}

function renderTopbar() {
  const roleLabel = state.role === "operations" ? "运营人员" : "审核人员";
  const engineHint = state.backendHealth
    ? state.backendHealth.llm_ready
      ? `后端已连通 · 模型 ${escapeHtml(state.backendHealth.model)}`
      : "后端已连通 · 规则降级模式"
    : "纯前端演示模式（数据存本机）";
  return `
    <header class="topbar">
      <div class="topbar-title">
        当前身份：<strong>${roleLabel}</strong> · ${engineHint}
      </div>
      <div class="topbar-actions">
        <div class="topbar-links">
          <a href="./blog.html">技术博客</a>
          <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
        <div class="role-switch" aria-label="切换演示身份">
          <button class="${state.role === "operations" ? "is-active" : ""}" data-role="operations">运营</button>
          <button class="${state.role === "reviewer" ? "is-active" : ""}" data-role="reviewer">审核</button>
        </div>
        <div class="avatar" title="王嘉铭">王</div>
      </div>
    </header>
  `;
}

function renderMobileNav(stats) {
  return `
    <nav class="mobile-nav" aria-label="移动端导航">
      ${navButton("dashboard", "工作台", icons.dashboard)}
      ${navButton("products", "商品", icons.products)}
      ${navButton("review", "审核", icons.review, stats.pending)}
      ${navButton("assistant", "AI助手", icons.assistant)}
      ${navButton("guide", "规范", icons.guide)}
    </nav>
  `;
}

function renderCurrentView(stats) {
  if (state.view === "products") return renderProductsPage();
  if (state.view === "review") return renderReviewPage();
  if (state.view === "assistant") return renderAssistantPage();
  if (state.view === "guide") return renderGuidePage();
  return renderDashboard(stats);
}

function renderDashboard(stats) {
  const recent = [...state.products]
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, 4);
  const pending = state.products.filter((product) => product.status === "pending");

  return `
    <section class="page-head">
      <div>
        <div class="eyebrow">Operations overview</div>
        <h1>让每一次上架，都有据可查。</h1>
        <p class="page-description">从资料收集、AI 合规预审到审核员人工确认，把商品上架过程变成一条清晰、可追溯的协作链路。</p>
      </div>
      <div class="page-head-actions">
        <button class="ghost-button button-small" data-action="export-json">导出审计 JSON</button>
        <button class="ghost-button button-small" data-action="reset-demo">重置演示数据</button>
        <button class="primary-button" data-action="create-product">${icons.plus} 新建商品资料</button>
      </div>
    </section>

    <section class="stats-grid" aria-label="商品数据概览">
      ${statCard("商品总数", stats.total, "全部运营商品", "#e5e9e4")}
      ${statCard("待审核", stats.pending, "等待审核结论", "#f8e9c8")}
      ${statCard("已通过", stats.approved, "资料已合规", "#dcefe5")}
      ${statCard("已驳回", stats.rejected, "待运营修改重提", "#f6dede")}
      ${statCard("可售库存", stats.inventory, "已通过商品合计", "#f9ded5")}
    </section>

    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Recent activity</div>
            <h2>最近更新</h2>
          </div>
          <button class="ghost-button button-small" data-nav="products">查看全部 ${icons.arrow}</button>
        </div>
        <div class="panel-body">
          <div class="mini-list">
            ${recent.map(renderMiniRow).join("")}
          </div>
        </div>
      </section>

      <section class="spotlight">
        <span class="badge badge-warning">${pending.length} 件待处理</span>
        <h2>审核工作台<br />今天还有 ${pending.length} 件商品</h2>
        <p>可先用 AI 审核助手生成风险清单与驳回理由草稿，再由审核人员人工确认通过或驳回。</p>
        <div class="page-head-actions">
          <button class="primary-button" data-nav="review">进入审核队列 ${icons.arrow}</button>
          <button class="secondary-button" data-nav="assistant">${icons.assistant} 打开 AI 助手</button>
        </div>
      </section>
    </div>
  `;
}

function statCard(label, value, foot, wash) {
  return `
    <article class="stat-card" style="--card-wash:${wash}">
      <span class="stat-label">${label}</span>
      <strong class="stat-value">${value}</strong>
      <span class="stat-foot">${foot}</span>
    </article>
  `;
}

function renderMiniRow(product) {
  return `
    <button class="mini-row" data-detail="${product.id}">
      <img class="thumb" src="${imageFor(product)}" alt="" />
      <span>
        <span class="mini-name">${escapeHtml(product.name)}</span>
        <span class="mini-meta">${escapeHtml(product.sku)} · ${escapeHtml(product.category)}</span>
      </span>
      ${statusBadge(product.status)}
    </button>
  `;
}

function filteredProducts({ pendingOnly = false } = {}) {
  const query = state.search.trim().toLowerCase();
  return state.products.filter((product) => {
    if (pendingOnly && product.status !== "pending") return false;
    if (!pendingOnly && state.statusFilter !== "all" && product.status !== state.statusFilter) {
      return false;
    }
    if (!query) return true;
    return [product.name, product.sku, product.supplier, product.category]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function renderProductsTableSection() {
  const products = filteredProducts();
  return `
    <div class="table-scroll-hint">提示：左右滑动可查看完整商品列，点击“查看”打开详情抽屉</div>
    <div class="table-wrap">
      <table class="product-table">
        <thead>
          <tr>
            <th>商品</th>
            <th>分类</th>
            <th>价格</th>
            <th>库存</th>
            <th>状态</th>
            <th>更新时间</th>
            <th><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody>
          ${products.map(renderProductRow).join("")}
        </tbody>
      </table>
    </div>
    ${
      products.length
        ? ""
        : `
          <div class="empty-state">
            <h3>没有匹配的商品</h3>
            <p>调整搜索条件，或新建一条商品资料。</p>
          </div>
        `
    }
  `;
}

function renderProductsPage() {
  return `
    <section class="page-head">
      <div>
        <div class="eyebrow">Product library</div>
        <h1>商品资料</h1>
        <p class="page-description">维护商品基础信息，完成完整度与合规检查后提交审核（新建/编辑仅运营身份可用）。</p>
      </div>
      <button class="primary-button" data-action="create-product">${icons.plus} 新建商品资料</button>
    </section>

    <div class="toolbar">
      <label class="search-wrap">
        <span class="search-icon" aria-hidden="true">${icons.search}</span>
        <input class="search-input" id="product-search" type="search"
          placeholder="搜索商品名称、编码或供应商" value="${escapeHtml(state.search)}" />
      </label>
      <select class="filter-select" id="status-filter" aria-label="按状态筛选">
        <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>全部状态</option>
        ${Object.entries(STATUS_META)
          .map(
            ([value, meta]) =>
              `<option value="${value}" ${state.statusFilter === value ? "selected" : ""}>${meta.label}</option>`,
          )
          .join("")}
      </select>
    </div>

    <section class="panel" id="products-table-container">
      ${renderProductsTableSection()}
    </section>
  `;
}

function renderProductRow(product) {
  const canEdit = state.role === "operations" && ["draft", "rejected"].includes(product.status);
  return `
    <tr>
      <td>
        <div class="product-cell">
          <img class="thumb" src="${imageFor(product)}" alt="" />
          <span>
            <span class="product-name">${escapeHtml(product.name)}</span>
            <span class="product-code">${escapeHtml(product.sku)}</span>
          </span>
        </div>
      </td>
      <td>${escapeHtml(product.category)}</td>
      <td class="price">${formatPrice(product.price)}</td>
      <td>${product.stock ?? "未填"}</td>
      <td>${statusBadge(product.status)}</td>
      <td>${formatDateTime(product.updatedAt)}</td>
      <td>
        <div class="row-actions">
          <button class="secondary-button button-small" data-detail="${product.id}">查看</button>
          ${
            canEdit
              ? `<button class="ghost-button button-small" data-edit="${product.id}">编辑</button>`
              : ""
          }
        </div>
      </td>
    </tr>
  `;
}

function renderReviewQueueSection() {
  const pending = filteredProducts({ pendingOnly: true });
  const rejected = state.products.filter((product) => product.status === "rejected");
  return pending.length
    ? `<section class="queue-grid">${pending.map(renderQueueCard).join("")}</section>`
    : `
      <div class="empty-state">
        <h3>当前没有待审核商品</h3>
        <p>审核队列已经清空。${rejected.length ? `另有 ${rejected.length} 件驳回商品等待运营修改。` : ""}</p>
        <button class="secondary-button" data-nav="products">返回商品资料</button>
      </div>
    `;
}

function renderReviewPage() {
  return `
    <section class="page-head">
      <div>
        <div class="eyebrow">Review workspace</div>
        <h1>审核队列</h1>
        <p class="page-description">
          先核对资料完整度与 AI 预审风险提示，再由审核人员人工给出通过或驳回结论。当前以“${state.role === "reviewer" ? "审核人员" : "运营人员"}”身份浏览。
        </p>
      </div>
      ${
        state.role === "operations"
          ? `<button class="secondary-button" data-role="reviewer">切换为审核身份</button>`
          : `<span class="badge badge-success">审核权限已开启</span>`
      }
    </section>

    <div class="toolbar">
      <label class="search-wrap">
        <span class="search-icon" aria-hidden="true">${icons.search}</span>
        <input class="search-input" id="product-search" type="search"
          placeholder="搜索待审商品" value="${escapeHtml(state.search)}" />
      </label>
    </div>

    <div id="review-queue-container">
      ${renderReviewQueueSection()}
    </div>
  `;
}

function renderQueueCard(product) {
  const percent = completeness(product);
  return `
    <article class="queue-card">
      <div class="queue-card-top">
        <img class="thumb" src="${imageFor(product)}" alt="" />
        <div>
          <h3>${escapeHtml(product.name)}</h3>
          <div class="queue-card-meta">${escapeHtml(product.sku)} · ${escapeHtml(product.supplier)}</div>
          <div class="queue-card-meta">提交于 ${formatDateTime(product.submittedAt)}</div>
        </div>
        ${statusBadge(product.status)}
      </div>
      <div class="queue-card-actions">
        <div class="progress">
          <span class="progress-bar"><span style="width:${percent}%"></span></span>
          <span>资料 ${percent}%</span>
        </div>
        <button class="primary-button button-small" data-detail="${product.id}">查看审核</button>
      </div>
    </article>
  `;
}

function renderEngineMeta(engine) {
  if (!engine) return "";
  const modeLabel = engine.used_real_llm
    ? "真实模型调用"
    : engine.mode === "security_blocked"
      ? "安全红线拦截"
      : engine.mode === "out_of_scope_refused"
        ? "资料外拒答"
        : "规则降级模式";
  return `
    <div class="ai-meta-bar">
      <span class="badge ${engine.used_real_llm ? "badge-success" : engine.mode === "security_blocked" ? "badge-danger" : "badge-warning"}">${modeLabel}</span>
      <span class="ai-meta-pill">模型：${escapeHtml(engine.model || "-")}</span>
      <span class="ai-meta-pill">耗时：${engine.latency_ms ?? 0} ms</span>
      <span class="ai-meta-pill">请求号：${escapeHtml(engine.request_id || "-")}</span>
    </div>
  `;
}

function renderCitations(citations = []) {
  if (!citations.length) return "";
  return `
    <div class="citation-list">
      ${citations
        .map(
          (c) =>
            `<span class="citation-tag">[${escapeHtml(c.id)}] ${escapeHtml(c.doc)} ${escapeHtml(c.section || "")}</span>`,
        )
        .join("")}
    </div>
  `;
}

function renderAssistantPage() {
  const health = state.backendHealth;
  const statusBadgeHtml = health
    ? health.llm_ready
      ? `<span class="badge badge-success">FastAPI 后端已连接 · 模型就绪（${escapeHtml(health.model)}）</span>`
      : `<span class="badge badge-warning">FastAPI 后端已连接 · 未配置密钥，当前规则降级</span>`
    : `<span class="badge badge-neutral">纯静态模式 · 可在下方配置本地 Ollama 或兼容 API</span>`;

  return `
    <section class="page-head">
      <div>
        <div class="eyebrow">AI Review Assistant</div>
        <h1>AI 审核助手与调用审计</h1>
        <p class="page-description">支持商品资料合规预审（生成驳回理由草稿）与商品上架规范有出处问答；所有调用均记录请求编号与耗时，且严禁 AI 自动放行商品。</p>
      </div>
      <div class="page-head-actions">
        <button class="secondary-button button-small" data-action="toggle-llm-settings">
          ${state.showLlmSettings ? "收起模型配置" : "配置模型端点（Ollama / API）"}
        </button>
        <button class="ghost-button button-small" data-action="refresh-health">重新检测后端</button>
      </div>
    </section>

    <section class="assistant-banner">
      <div>
        ${statusBadgeHtml}
        <p style="margin:8px 0 0;font-size:13px;color:var(--ink-soft);">
          人工闸门已开启：AI 输出仅作为参考建议，任何“审核通过 / 驳回”状态变更必须由审核人员在详情抽屉手动确认。
        </p>
      </div>
    </section>

    ${
      state.showLlmSettings
        ? `
          <section class="assistant-card" style="margin-bottom:18px;">
            <div>
              <h3>临时模型连接配置（仅存当前浏览器 sessionStorage，绝不写入代码库）</h3>
              <p style="margin:4px 0 0;font-size:12px;color:var(--ink-soft);">
                本地运行 FastAPI 时可留空使用 config.yaml；也可填本地 Ollama（如 <code>http://127.0.0.1:11434/v1</code> + <code>qwen2.5:7b</code>）或兼容 OpenAI 协议的云端模型。
              </p>
            </div>
            <div class="llm-config-grid">
              <label class="field">
                <span>FastAPI 后端地址（同源时留空）</span>
                <input id="cfg-api-base" value="${escapeHtml(state.llmConfig.apiBase)}" placeholder="例如 http://127.0.0.1:8000" />
              </label>
              <label class="field">
                <span>模型 Base URL（可选覆盖）</span>
                <input id="cfg-base-url" value="${escapeHtml(state.llmConfig.baseUrl)}" placeholder="http://127.0.0.1:11434/v1" />
              </label>
              <label class="field">
                <span>模型名称（可选覆盖）</span>
                <input id="cfg-model" value="${escapeHtml(state.llmConfig.model)}" placeholder="qwen2.5:7b / deepseek-chat" />
              </label>
              <label class="field field-full">
                <span>临时 API Key（Ollama 留空，仅用于当前会话）</span>
                <input id="cfg-api-key" type="password" value="${escapeHtml(state.llmConfig.apiKey)}" placeholder="sk-..." />
              </label>
            </div>
            <div class="page-head-actions">
              <button class="primary-button button-small" data-action="save-llm-settings">保存并重新检测</button>
              <button class="ghost-button button-small" data-action="clear-llm-settings">清空临时配置</button>
            </div>
          </section>
        `
        : ""
    }

    <div class="assistant-grid">
      <section class="assistant-card">
        <div>
          <div class="eyebrow">Pre-Review Agent</div>
          <h2>商品资料合规预审</h2>
        </div>
        <label class="field">
          <span>选择待预审商品</span>
          <select id="assistant-product-select">
            ${state.products
              .map(
                (p) =>
                  `<option value="${p.id}" ${state.selectedReviewProductId === p.id ? "selected" : ""}>[${STATUS_META[p.status]?.label}] ${escapeHtml(p.name)}（${escapeHtml(p.sku)}）</option>`,
              )
              .join("")}
          </select>
        </label>
        <div class="page-head-actions">
          <button class="primary-button" data-action="run-assistant-review" ${state.reviewLoading ? "disabled" : ""}>
            ${state.reviewLoading ? "正在调用预审..." : "运行 AI 合规预审"}
          </button>
          <button class="secondary-button button-small" data-detail="${escapeHtml(state.selectedReviewProductId || "")}">
            打开该商品详情去人工审核
          </button>
        </div>
        ${
          state.reviewResult
            ? `
              <div class="ai-result-box">
                <div class="page-head-actions">
                  ${riskBadge(state.reviewResult.risk_level)}
                  <strong style="font-size:13px;">合规预审结论</strong>
                </div>
                ${renderEngineMeta(state.reviewResult.engine)}
                <p class="ai-answer-text">${escapeHtml(state.reviewResult.ai_summary)}</p>
                ${
                  state.reviewResult.rule_issues?.length
                    ? `<div style="font-size:13px;"><strong>硬性校验问题：</strong>${escapeHtml(state.reviewResult.rule_issues.join("；"))}</div>`
                    : ""
                }
                ${
                  state.reviewResult.category_hints?.length
                    ? `<div style="font-size:13px;"><strong>类目资质提示：</strong>${escapeHtml(state.reviewResult.category_hints.join("；"))}</div>`
                    : ""
                }
                <div style="font-size:13px;"><strong>建议审核意见 / 驳回草稿：</strong>${escapeHtml(state.reviewResult.rejection_draft)}</div>
                ${renderCitations(state.reviewResult.citations)}
                <div class="human-gate-bar">${escapeHtml(state.reviewResult.human_gate_notice)}</div>
              </div>
            `
            : `<p style="font-size:13px;color:var(--ink-soft);margin:0;">选择一件商品后点击“运行 AI 合规预审”，系统将结合必填规则、类目资质清单与大模型输出风险评估与驳回草稿。</p>`
        }
      </section>

      <section class="assistant-card">
        <div>
          <div class="eyebrow">Grounded Policy QA</div>
          <h2>上架规范有出处问答</h2>
        </div>
        <div class="quick-prompts">
          ${QUICK_QA_PROMPTS.map(
            (q) => `<button type="button" class="chip-button" data-quick-qa="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
          ).join("")}
        </div>
        <label class="field">
          <span>输入规范问题（支持测资料外拒答与安全红线拦截）</span>
          <textarea id="qa-input" placeholder="例如：食品饮料类目上架必须提供哪些资料？">${escapeHtml(state.qaQuestion)}</textarea>
        </label>
        <div class="page-head-actions">
          <button class="primary-button" data-action="run-qa" ${state.qaLoading ? "disabled" : ""}>
            ${state.qaLoading ? "正在检索并回答..." : "发送提问"}
          </button>
        </div>
        ${
          state.qaResult
            ? `
              <div class="ai-result-box">
                ${renderEngineMeta(state.qaResult.engine)}
                <p class="ai-answer-text">${escapeHtml(state.qaResult.answer)}</p>
                ${
                  state.qaResult.citations?.length
                    ? renderCitations(state.qaResult.citations)
                    : `<span style="font-size:12px;color:var(--ink-soft);">无知识库出处引用（资料外问题已明确拒答，不附无关条文）</span>`
                }
              </div>
            `
            : `<p style="font-size:13px;color:var(--ink-soft);margin:0;">可点击上方示例问题，或输入自定义问题验证：规范内有出处回答、资料外明确拒答、违规红线拦截。</p>`
        }
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="eyebrow">Model Call Audit Log</div>
          <h2>模型调用与安全拦截日志（支持与上方请求号同框核验）</h2>
        </div>
        <button class="secondary-button button-small" data-action="refresh-logs">刷新日志</button>
      </div>
      <div class="table-wrap">
        <table class="log-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>请求编号</th>
              <th>任务</th>
              <th>状态</th>
              <th>模型</th>
              <th>耗时</th>
              <th>返回摘要</th>
            </tr>
          </thead>
          <tbody>
            ${
              state.logs.length
                ? state.logs
                    .map(
                      (log) => `
                        <tr>
                          <td class="mono">${escapeHtml(log.timestamp || "-")}</td>
                          <td class="mono">${escapeHtml(log.request_id || "-")}</td>
                          <td>${escapeHtml(log.task_type || "-")}</td>
                          <td>${escapeHtml(log.status || "-")}</td>
                          <td class="mono">${escapeHtml(log.model || "-")}</td>
                          <td class="mono">${log.latency_ms ?? 0} ms</td>
                          <td>${escapeHtml(log.summary || "-")}</td>
                        </tr>
                      `,
                    )
                    .join("")
                : `<tr><td colspan="7" style="color:var(--ink-soft);text-align:center;padding:24px;">暂无调用记录，请在上方发起一次 AI 合规预审或规范问答。</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderGuidePage() {
  const checks = [
    ["01", "资料完整与防乱码", "名称 2–60 字、供应商 2–40 字、SKU 唯一、价格库存不可留空、详情 20–1000 字，自动拦截纯符号乱码与违禁极限词。"],
    ["02", "待审核锁定", "商品进入待审核后禁止运营人员编辑，避免审核结论与展示内容不一致。"],
    ["03", "驳回原因必填", "驳回必须填写不少于 6 个字的具体修改意见；通过与驳回都会记录审核人与时间线。"],
    ["04", "AI 辅助不越权", "AI 审核助手仅生成风险提示与驳回草稿，最终结论必须由审核人员人工确认（人工闸门）。"],
    ["05", "已通过变更草稿", "审核通过后资料永久锁定；如需调整可点击“新建变更草稿”重新走审核闭环。"],
    ["06", "数据安全与仿真声明", "本项目为课程教学仿真系统，不含真实商家或消费者数据；配置文件统一放 config.yaml，禁止硬编码密钥。"],
  ];
  return `
    <section class="page-head">
      <div>
        <div class="eyebrow">Data quality guide</div>
        <h1>资料规范</h1>
        <p class="page-description">让审核标准透明，让每一次驳回都能对应具体改进动作。</p>
      </div>
      <div class="page-head-actions">
        <a class="secondary-button button-small" href="./blog.html" style="text-decoration:none;color:var(--ink);">阅读项目技术博客</a>
      </div>
    </section>
    <section class="guide-grid">
      ${checks
        .map(
          ([number, title, description]) => `
            <article class="guide-card">
              <div class="guide-icon">${number}</div>
              <h3>${title}</h3>
              <p>${description}</p>
            </article>
          `,
        )
        .join("")}
    </section>
  `;
}

function renderProductModal() {
  const product =
    state.modalMode === "edit"
      ? state.products.find((item) => item.id === state.editingId)
      : null;
  const descLen = (product?.description || "").length;
  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="modal" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
        <div class="modal-head">
          <div>
            <div class="eyebrow">${product ? "Edit product" : "New listing"}</div>
            <h2 id="product-modal-title">${product ? "编辑商品资料" : "新建商品资料"}</h2>
            <p>${product ? "修改后可以保存草稿或重新提交审核。" : "先保存草稿，资料完整后再提交审核。"}</p>
          </div>
          <button class="icon-button" data-close-modal aria-label="关闭">${icons.close}</button>
        </div>
        <form class="product-form" id="product-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>商品名称 <em>*</em></span>
              <input name="name" maxlength="60" value="${escapeHtml(product?.name || "")}" autocomplete="off" placeholder="2–60 字，禁止纯符号乱码" />
              <small class="field-error" data-error="name"></small>
            </label>
            <label class="field">
              <span>商品编码（唯一 SKU）<em>*</em></span>
              <input name="sku" maxlength="32" value="${escapeHtml(product?.sku || makeSku())}" autocomplete="off" />
              <small class="field-error" data-error="sku"></small>
            </label>
            <label class="field">
              <span>商品分类 <em>*</em></span>
              <select name="category">
                ${Object.keys(CATEGORY_META)
                  .map(
                    (category) =>
                      `<option ${product?.category === category ? "selected" : ""}>${category}</option>`,
                  )
                  .join("")}
              </select>
              <small class="field-error" data-error="category"></small>
            </label>
            <label class="field">
              <span>供应商 <em>*</em></span>
              <input name="supplier" maxlength="40" value="${escapeHtml(product?.supplier || "")}" autocomplete="organization" placeholder="2–40 字真实供应商名称" />
              <small class="field-error" data-error="supplier"></small>
            </label>
            <label class="field">
              <span>销售价格（元）<em>*</em></span>
              <input name="price" type="number" min="0" step="0.01" value="${product?.price ?? ""}" placeholder="必填，如 99.00" />
              <small class="field-error" data-error="price"></small>
            </label>
            <label class="field">
              <span>上架库存 <em>*</em></span>
              <input name="stock" type="number" min="0" step="1" value="${product?.stock ?? ""}" placeholder="必填，0 或正整数" />
              <small class="field-error" data-error="stock"></small>
            </label>
            <div class="field field-full">
              <span>商品主图</span>
              <div class="image-field">
                <img class="image-preview" id="image-preview" src="${imageFor(
                  { category: product?.category || "家居生活", imageData: state.draftImage },
                )}" alt="商品主图预览" />
                <div>
                  <label class="upload-box">
                    <span>
                      <strong>上传商品主图</strong>
                      支持 JPG、PNG、WebP，最大 2MB（自动压缩适配本地存储）
                      <input class="file-input" id="image-upload" type="file" accept="image/jpeg,image/png,image/webp" />
                    </span>
                  </label>
                  <div class="image-actions">
                    <button type="button" class="ghost-button button-small" data-action="clear-image">移除主图</button>
                  </div>
                </div>
              </div>
            </div>
            <label class="field field-full">
              <span class="field-head">
                <span>商品详情 <em>*</em></span>
                <span class="char-counter ${descLen > MAX_DESCRIPTION_LENGTH ? "is-over" : ""}" id="desc-counter">
                  ${descLen} / ${MAX_DESCRIPTION_LENGTH} 字
                </span>
              </span>
              <textarea name="description" maxlength="1500" placeholder="填写卖点、规格、资质、交付范围与售后规则（20–1000 字）">${escapeHtml(
                product?.description || "",
              )}</textarea>
              <small class="field-error" data-error="description"></small>
            </label>
          </div>
          <div class="modal-actions">
            <button type="button" class="ghost-button" data-close-modal>取消</button>
            <div class="modal-actions-right">
              <button type="button" class="secondary-button" data-save-mode="draft">保存草稿</button>
              <button type="button" class="primary-button" data-save-mode="pending">提交审核</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  `;
}

function makeSku() {
  return `SKU-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
}

function renderDetailDrawer() {
  const product = state.products.find((item) => item.id === state.selectedId);
  if (!product) return "";
  const percent = completeness(product);
  const canEdit = state.role === "operations" && ["draft", "rejected"].includes(product.status);
  const canDelete = state.role === "operations" && product.status === "draft";
  const canRevise = state.role === "operations" && product.status === "approved";
  const canReview = product.status === "pending" && state.role === "reviewer";
  return `
    <div class="drawer-backdrop" data-close-drawer>
      <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="detail-title">
        <div class="drawer-head">
          <div>
            <div class="eyebrow">Product detail</div>
            <h2 id="detail-title">商品详情</h2>
            <p>${statusBadge(product.status)} 资料完整度 ${percent}%</p>
          </div>
          <button class="icon-button" data-close-drawer aria-label="关闭">${icons.close}</button>
        </div>
        <div class="drawer-body">
          <div class="detail-hero">
            <img class="thumb" src="${imageFor(product)}" alt="" />
            <div>
              <div class="eyebrow">${escapeHtml(product.category)}</div>
              <h2>${escapeHtml(product.name)}</h2>
              <div class="product-code">${escapeHtml(product.sku)}</div>
              <strong class="detail-price">${formatPrice(product.price)}</strong>
            </div>
          </div>
          <div class="detail-grid">
            <div class="detail-fact"><span>供应商</span><strong>${escapeHtml(product.supplier || "未填写")}</strong></div>
            <div class="detail-fact"><span>库存</span><strong>${product.stock ?? "未填写"} 件</strong></div>
            <div class="detail-fact"><span>更新时间</span><strong>${formatDateTime(product.updatedAt)}</strong></div>
            <div class="detail-fact"><span>审核人</span><strong>${escapeHtml(product.reviewer || "尚未审核")}</strong></div>
          </div>
          <div class="description-block">
            <div class="eyebrow">Product story</div>
            <h3>资料说明</h3>
            <p>${escapeHtml(product.description)}</p>
          </div>

          <div class="review-box">
            <div class="page-head-actions" style="justify-content:space-between;">
              <h3 style="margin:0;">AI 合规预审助手</h3>
              <button class="secondary-button button-small" data-action="drawer-ai-review" ${state.drawerReviewLoading ? "disabled" : ""}>
                ${state.drawerReviewLoading ? "预审中..." : `${icons.assistant} 运行 AI 预审`}
              </button>
            </div>
            ${
              state.drawerReviewResult
                ? `
                  <div class="ai-result-box" style="margin-top:10px;">
                    <div class="page-head-actions">${riskBadge(state.drawerReviewResult.risk_level)}</div>
                    ${renderEngineMeta(state.drawerReviewResult.engine)}
                    <p class="ai-answer-text">${escapeHtml(state.drawerReviewResult.ai_summary)}</p>
                    <div style="font-size:12px;"><strong>驳回草稿：</strong>${escapeHtml(state.drawerReviewResult.rejection_draft)}</div>
                    ${renderCitations(state.drawerReviewResult.citations)}
                    <div class="human-gate-bar">${escapeHtml(state.drawerReviewResult.human_gate_notice)}</div>
                  </div>
                `
                : `<p style="margin:8px 0 0;font-size:12px;color:var(--ink-soft);">点击“运行 AI 预审”生成合规风险提示与驳回理由草稿（不自动改变商品状态）。</p>`
            }
          </div>

          ${
            product.rejectionReason
              ? `
                <div class="review-box">
                  <span class="badge badge-danger">驳回原因</span>
                  <p>${escapeHtml(product.rejectionReason)}</p>
                </div>
              `
              : ""
          }
          <div class="description-block">
            <div class="eyebrow">Audit trail</div>
            <h3>审核记录</h3>
            <div class="timeline">
              ${[...product.history]
                .reverse()
                .map(
                  (item) => `
                    <div class="timeline-item">
                      <strong>${escapeHtml(item.action)} · ${escapeHtml(item.actor)}</strong>
                      <span>${formatDateTime(item.at)}</span>
                      <p>${escapeHtml(item.note)}</p>
                    </div>
                  `,
                )
                .join("")}
            </div>
          </div>
          ${
            canReview
              ? `
                <div class="review-box">
                  <h3>给出人工审核结论</h3>
                  <p>通过后商品将永久锁定；驳回时必须填写至少 ${MIN_REJECTION_REASON_LENGTH} 个字的明确原因。</p>
                  ${
                    state.rejectMode
                      ? `
                        <label class="reject-field">
                          <span>驳回原因</span>
                          <textarea id="reject-reason" placeholder="例如：食品经营许可证信息缺失，请补充许可证编号与有效期后重新提交"></textarea>
                        </label>
                        <div class="review-actions">
                          ${
                            state.drawerReviewResult?.rejection_draft
                              ? `<button class="secondary-button button-small" data-action="apply-ai-draft">填入 AI 驳回草稿</button>`
                              : ""
                          }
                          <button class="danger-button" data-action="confirm-reject">确认驳回</button>
                          <button class="ghost-button" data-action="cancel-reject">取消</button>
                        </div>
                      `
                      : `
                        <div class="review-actions">
                          <button class="primary-button" data-action="approve">审核通过</button>
                          <button class="danger-button" data-action="start-reject">驳回</button>
                        </div>
                      `
                  }
                </div>
              `
              : canEdit
                ? `
                  <div class="review-box">
                    <h3>${product.status === "rejected" ? "根据原因修改后重新提交" : "资料尚未提交"}</h3>
                    <p>${product.status === "rejected" ? "修改完整后即可重新进入审核队列。" : "完成资料并提交审核后，商品将暂时锁定。"}</p>
                    <div class="review-actions">
                      <button class="primary-button" data-edit="${product.id}">编辑资料</button>
                      ${
                        canDelete
                          ? `<button class="ghost-button" data-delete-draft="${product.id}">删除草稿</button>`
                          : ""
                      }
                    </div>
                  </div>
                `
                : canRevise
                  ? `
                    <div class="review-box">
                      <h3>已通过商品已锁定</h3>
                      <p>为保障上线展示与审核记录一致，不允许直接覆盖原记录；如需修改可新建变更草稿重新提审。</p>
                      <div class="review-actions">
                        <button class="secondary-button" data-action="create-revision" data-id="${product.id}">新建变更草稿</button>
                      </div>
                    </div>
                  `
                  : ""
          }
        </div>
      </aside>
    </div>
  `;
}

function openModal(mode, id = null) {
  if (state.role !== "operations") {
    showToast("当前为审核身份，请先切换为“运营”身份再新建或编辑商品资料", true);
    return;
  }
  const existing = mode === "edit" ? state.products.find((item) => item.id === id) : null;
  state.modalMode = mode;
  state.editingId = id;
  state.draftImage = existing?.imageData || "";
  render();
}

function closeModal() {
  state.modalMode = null;
  state.editingId = null;
  state.draftImage = "";
  render();
}

function openDetail(id) {
  if (!id) return;
  state.selectedId = id;
  state.rejectMode = false;
  state.drawerReviewResult = null;
  state.drawerReviewLoading = false;
  render();
}

function closeDetail() {
  state.selectedId = null;
  state.rejectMode = false;
  state.drawerReviewResult = null;
  render();
}

function contractData(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  data.imageData = state.draftImage;
  return data;
}

function showFieldErrors(errors) {
  document.querySelectorAll("[data-error]").forEach((element) => {
    element.textContent = errors[element.dataset.error] || "";
  });
  let firstInvalid = null;
  document.querySelectorAll("#product-form [name]").forEach((element) => {
    const invalid = Boolean(errors[element.name]);
    element.setAttribute("aria-invalid", String(invalid));
    if (invalid && !firstInvalid) firstInvalid = element;
  });
  if (firstInvalid) {
    firstInvalid.focus();
  }
}

function persistFromForm(targetStatus) {
  const form = document.querySelector("#product-form");
  if (!form) return;
  const input = contractData(form);
  const existing =
    state.modalMode === "edit"
      ? state.products.find((item) => item.id === state.editingId)
      : null;
  let product;

  try {
    product = existing
      ? updateProduct(existing, input, { actor: "王嘉铭", role: state.role })
      : createProduct(input, { actor: "王嘉铭" });

    // 修复缺陷 D5：提交审核前先展示所有字段级红字错误并聚焦首个出错输入框，再决定是否阻止提交
    const errors = validateProduct(product, state.products);
    if (targetStatus === "pending") {
      showFieldErrors(errors);
      if (Object.keys(errors).length) {
        showToast(Object.values(errors)[0], true);
        return;
      }
      product = transitionProduct(product, "pending", {
        actor: "王嘉铭",
        role: state.role,
        existingProducts: state.products,
      });
    } else {
      showFieldErrors({});
    }
  } catch (error) {
    showToast(error.message, true);
    return;
  }

  if (existing) {
    state.products = state.products.map((item) => (item.id === product.id ? product : item));
  } else {
    state.products = [product, ...state.products];
  }
  saveProducts();
  state.modalMode = null;
  state.editingId = null;
  state.draftImage = "";
  state.selectedId = product.id;
  state.rejectMode = false;
  render();
  showToast(
    targetStatus === "pending"
      ? "已提交审核"
      : existing?.status === "rejected"
        ? "已保存修改，点击提交审核后将重新进入队列"
        : "草稿已保存",
  );
}

function updateStatus(status, options = {}) {
  const product = state.products.find((item) => item.id === state.selectedId);
  if (!product) return;
  try {
    const next = transitionProduct(product, status, {
      ...options,
      role: state.role,
      existingProducts: state.products,
    });
    state.products = state.products.map((item) => (item.id === next.id ? next : item));
    saveProducts();
    state.rejectMode = false;
    render();
    showToast(status === "approved" ? "审核已通过（已锁定）" : "商品已驳回并写入审计记录");
  } catch (error) {
    showToast(error.message, true);
  }
}

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast ${isError ? "is-error" : ""}`;
  toast.textContent = message;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3200);
}

function exportAuditJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: "商审台 · 商品上架与资料审核智能体",
    author: "王嘉铭 (f25011136)",
    stats: calculateStats(state.products),
    products: state.products,
    modelCallLogs: state.logs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `product-review-audit-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("已导出商品与审计记录 JSON");
}

function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("图片格式无效，请上传 JPG/PNG/WebP"));
      img.onload = () => {
        const maxSide = 640;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

root.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav) {
    state.view = nav.dataset.nav;
    state.search = "";
    state.statusFilter = "all";
    render();
    if (state.view === "assistant") fetchLogs(true);
    return;
  }

  const role = event.target.closest("[data-role]");
  if (role) {
    state.role = role.dataset.role;
    render();
    return;
  }

  const detail = event.target.closest("[data-detail]");
  if (detail) {
    openDetail(detail.dataset.detail);
    return;
  }

  const edit = event.target.closest("[data-edit]");
  if (edit) {
    state.selectedId = null;
    openModal("edit", edit.dataset.edit);
    return;
  }

  const deleteDraft = event.target.closest("[data-delete-draft]");
  if (deleteDraft) {
    try {
      state.products = deleteDraftProduct(state.products, deleteDraft.dataset.deleteDraft, {
        role: state.role,
      });
      saveProducts();
      state.selectedId = null;
      render();
      showToast("草稿已删除");
    } catch (error) {
      showToast(error.message, true);
    }
    return;
  }

  if (event.target.closest('[data-action="create-product"]')) {
    openModal("create");
    return;
  }

  if (event.target.closest('[data-action="create-revision"]')) {
    const id = event.target.closest('[data-action="create-revision"]').dataset.id;
    const target = state.products.find((item) => item.id === id);
    if (!target) return;
    try {
      const draft = createRevisionDraft(target, {
        actor: "王嘉铭",
        existingProducts: state.products,
      });
      state.products = [draft, ...state.products];
      saveProducts();
      state.selectedId = null;
      openModal("edit", draft.id);
      showToast(`已基于 ${target.sku} 创建变更草稿 ${draft.sku}`);
    } catch (error) {
      showToast(error.message, true);
    }
    return;
  }

  if (event.target.closest('[data-action="reset-demo"]')) {
    state.products = createSeedProducts();
    saveProducts();
    state.selectedId = null;
    state.reviewResult = null;
    render();
    showToast("已重置为初始演示数据");
    return;
  }

  if (event.target.closest('[data-action="export-json"]')) {
    exportAuditJson();
    return;
  }

  if (event.target.closest('[data-action="clear-image"]')) {
    state.draftImage = "";
    const preview = document.querySelector("#image-preview");
    const category = document.querySelector('#product-form [name="category"]')?.value || "家居生活";
    if (preview) preview.src = imageFor({ category, imageData: "" });
    const fileInput = document.querySelector("#image-upload");
    if (fileInput) fileInput.value = "";
    showToast("已移除自定义主图");
    return;
  }

  const closeModalButton = event.target.closest("button[data-close-modal]");
  if (closeModalButton || event.target.classList.contains("modal-backdrop")) {
    closeModal();
    return;
  }

  const closeDrawerButton = event.target.closest("button[data-close-drawer]");
  if (closeDrawerButton || event.target.classList.contains("drawer-backdrop")) {
    closeDetail();
    return;
  }

  const saveMode = event.target.closest("[data-save-mode]");
  if (saveMode) {
    persistFromForm(saveMode.dataset.saveMode);
    return;
  }

  if (event.target.closest('[data-action="approve"]')) {
    updateStatus("approved", { actor: "审核员" });
    return;
  }

  if (event.target.closest('[data-action="start-reject"]')) {
    state.rejectMode = true;
    render();
    document.querySelector("#reject-reason")?.focus();
    return;
  }

  if (event.target.closest('[data-action="cancel-reject"]')) {
    state.rejectMode = false;
    render();
    return;
  }

  if (event.target.closest('[data-action="apply-ai-draft"]')) {
    const textarea = document.querySelector("#reject-reason");
    if (textarea && state.drawerReviewResult?.rejection_draft) {
      textarea.value = state.drawerReviewResult.rejection_draft;
      textarea.focus();
      showToast("已填入 AI 草稿，请核对修改后再人工点击“确认驳回”");
    }
    return;
  }

  if (event.target.closest('[data-action="confirm-reject"]')) {
    const reason = document.querySelector("#reject-reason")?.value || "";
    updateStatus("rejected", { actor: "审核员", reason });
    return;
  }

  if (event.target.closest('[data-action="drawer-ai-review"]')) {
    const product = state.products.find((item) => item.id === state.selectedId);
    runAgentReview(product, "drawer");
    return;
  }

  if (event.target.closest('[data-action="run-assistant-review"]')) {
    const product = state.products.find((item) => item.id === state.selectedReviewProductId);
    runAgentReview(product, "assistant");
    return;
  }

  const quickQa = event.target.closest("[data-quick-qa]");
  if (quickQa) {
    runPolicyQa(quickQa.dataset.quickQa);
    return;
  }

  if (event.target.closest('[data-action="run-qa"]')) {
    const text = document.querySelector("#qa-input")?.value || state.qaQuestion;
    runPolicyQa(text);
    return;
  }

  if (event.target.closest('[data-action="toggle-llm-settings"]')) {
    state.showLlmSettings = !state.showLlmSettings;
    render();
    return;
  }

  if (event.target.closest('[data-action="save-llm-settings"]')) {
    state.llmConfig = {
      apiBase: document.querySelector("#cfg-api-base")?.value.trim() || "",
      baseUrl: document.querySelector("#cfg-base-url")?.value.trim() || "",
      model: document.querySelector("#cfg-model")?.value.trim() || "",
      apiKey: document.querySelector("#cfg-api-key")?.value.trim() || "",
    };
    saveSessionLlmConfig();
    showToast("已保存当前会话模型配置");
    probeBackend();
    return;
  }

  if (event.target.closest('[data-action="clear-llm-settings"]')) {
    state.llmConfig = { apiBase: "", baseUrl: "", model: "", apiKey: "" };
    saveSessionLlmConfig();
    showToast("已清空临时模型配置");
    probeBackend();
    return;
  }

  if (event.target.closest('[data-action="refresh-health"]')) {
    probeBackend();
    return;
  }

  if (event.target.closest('[data-action="refresh-logs"]')) {
    fetchLogs(true);
  }
});

// 局部刷新搜索结果，避免整页重绘打断中文拼音输入法（IME）
root.addEventListener("input", (event) => {
  if (event.target.id === "product-search") {
    state.search = event.target.value;
    const tableBox = document.querySelector("#products-table-container");
    if (tableBox) {
      tableBox.innerHTML = renderProductsTableSection();
      return;
    }
    const queueBox = document.querySelector("#review-queue-container");
    if (queueBox) {
      queueBox.innerHTML = renderReviewQueueSection();
    }
    return;
  }

  if (event.target.id === "qa-input") {
    state.qaQuestion = event.target.value;
    return;
  }

  if (event.target.name === "description") {
    const counter = document.querySelector("#desc-counter");
    if (counter) {
      const len = event.target.value.length;
      counter.textContent = `${len} / ${MAX_DESCRIPTION_LENGTH} 字`;
      counter.classList.toggle("is-over", len > MAX_DESCRIPTION_LENGTH);
    }
  }
});

root.addEventListener("change", async (event) => {
  if (event.target.id === "status-filter") {
    state.statusFilter = event.target.value;
    const tableBox = document.querySelector("#products-table-container");
    if (tableBox) tableBox.innerHTML = renderProductsTableSection();
    else render();
    return;
  }

  if (event.target.id === "assistant-product-select") {
    state.selectedReviewProductId = event.target.value;
    state.reviewResult = null;
    render();
    return;
  }

  if (event.target.id !== "image-upload") return;
  const file = event.target.files?.[0];
  if (!file) return;
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!allowedTypes.has(file.type)) {
    showToast("仅支持 JPG、PNG、WebP 格式图片", true);
    event.target.value = "";
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    showToast("图片超过 2MB，请压缩后重试", true);
    event.target.value = "";
    return;
  }
  try {
    const dataUrl = await compressImageToDataUrl(file);
    state.draftImage = dataUrl;
    const preview = document.querySelector("#image-preview");
    if (preview) preview.src = dataUrl;
  } catch (error) {
    showToast(error.message || "图片处理失败", true);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (state.modalMode) closeModal();
  else if (state.selectedId) closeDetail();
});

saveProducts();
render();
probeBackend();
