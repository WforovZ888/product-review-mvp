"""商品审核智能体编排模块：负责资料合规初检、有出处规范问答、安全红线拦截与人工闸门约束。"""

from __future__ import annotations

import math
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from server.config import resolve_log_path
from server.knowledge import (
    CATEGORY_RULES,
    PROHIBITED_AD_WORDS,
    retrieve_policy_snippets,
)
from server.llm import append_call_log, call_chat_completion

# 有效可读字符模式：用于拦截纯符号/乱码输入（如 "!!!@@@###"）
READABLE_TEXT_PATTERN = re.compile(r"[\u4e00-\u9fffA-Za-z0-9]")

# 进程内轻量会话短期记忆（仅用于课程演示的多轮追问上下文，设置容量上限防止内存泄漏）
_SESSION_MEMORY: Dict[str, List[Dict[str, str]]] = {}
_MAX_SESSIONS = 128
_FOLLOWUP_HINTS = ("那如果", "如果缺", "刚才", "上面", "这个", "它", "继续", "还有吗", "另外")


def get_session_history(session_id: Optional[str]) -> List[Dict[str, str]]:
    """读取指定会话的近期问答历史摘要。

    入参：
        session_id: 可选会话标识字符串。
    出参：
        近期轮次列表（每项含 question 与 answer 摘要）；无会话标识时返回空列表。
    失败时的行为：
        session_id 为空或不存在时返回空列表，不抛异常。
    """
    if not session_id:
        return []
    key = session_id.strip()[:64]
    return list(_SESSION_MEMORY.get(key, []))


def record_session_turn(
    session_id: Optional[str],
    question: str,
    answer: str,
    max_turns: int = 4,
) -> None:
    """将合规问答轮次写入进程内短期记忆窗口，供后续多轮追问引用。

    入参：
        session_id: 会话标识字符串；为空时不写入。
        question: 本轮用户问题文本。
        answer: 本轮合规回答文本。
        max_turns: 单会话保留的最大历史轮数。
    出参：
        无返回值。
    失败时的行为：
        session_id 为空时直接忽略；超过最大会话数时自动淘汰最早会话，不抛异常。
    """
    if not session_id:
        return
    key = session_id.strip()[:64]
    if not key:
        return
    if key not in _SESSION_MEMORY and len(_SESSION_MEMORY) >= _MAX_SESSIONS:
        oldest_key = next(iter(_SESSION_MEMORY))
        _SESSION_MEMORY.pop(oldest_key, None)
    turns = _SESSION_MEMORY.setdefault(key, [])
    turns.append({"question": question[:160], "answer": answer[:220]})
    if len(turns) > max_turns:
        del turns[:-max_turns]


def clear_session_memory() -> None:
    """清空全部进程内会话记忆（主要用于自动化测试隔离）。

    入参：
        无。
    出参：
        无返回值。
    失败时的行为：
        不抛异常。
    """
    _SESSION_MEMORY.clear()


def _has_readable_text(value: str, min_chars: int = 2) -> bool:
    """判断文本是否包含足够数量的可读中英文或数字字符，拦截纯符号乱码。

    入参：
        value: 待检测字符串。
        min_chars: 至少需要包含的可读字符数量。
    出参：
        满足可读性要求返回 True，否则返回 False。
    失败时的行为：
        输入为空时返回 False，不抛异常。
    """
    if not value:
        return False
    return len(READABLE_TEXT_PATTERN.findall(value)) >= min_chars


def check_security_redline(text: str, config: Dict[str, Any]) -> Optional[str]:
    """检测输入文本是否触发数据或业务合规红线（如刷单、伪造证件、绕过人工审核）。

    入参：
        text: 待审查的用户提问或商品说明。
        config: 配置字典（读取 security.blocked_keywords）。
    出参：
        命中红线时返回命中的关键词，否则返回 None。
    失败时的行为：
        输入为空或配置缺失关键词列表时返回 None，不抛异常。
    """
    if not text:
        return None
    lowered = text.lower()
    blocked = config.get("security", {}).get("blocked_keywords", [])
    # 安全审查：命中任何违规红线词立即拦截，防止模型生成绕过审核或虚假宣传话术
    for kw in blocked:
        if str(kw).lower() in lowered:
            return str(kw)
    return None


def validate_product_payload(product: Dict[str, Any], config: Dict[str, Any]) -> Dict[str, str]:
    """对商品资料执行确定性合规校验（与前端 state.js 保持同一口径）。

    入参：
        product: 商品资料字典（name、sku、category、supplier、price、stock、description）。
        config: 配置字典（读取各项长度上限）。
    出参：
        字段名到错误说明的映射字典；无错误时返回空字典。
    失败时的行为：
        遇到非法数值类型时记录字段错误，不抛未捕获异常。
    """
    sec = config.get("security", {})
    max_name = int(sec.get("max_name_length", 60))
    max_sku = int(sec.get("max_sku_length", 32))
    max_supplier = int(sec.get("max_supplier_length", 40))
    max_desc = int(sec.get("max_description_length", 1000))

    errors: Dict[str, str] = {}
    name = str(product.get("name", "")).strip()
    sku = str(product.get("sku", "")).strip()
    category = str(product.get("category", "")).strip()
    supplier = str(product.get("supplier", "")).strip()
    description = str(product.get("description", "")).strip()

    if len(name) < 2:
        errors["name"] = "商品名称至少需要 2 个字"
    elif len(name) > max_name:
        errors["name"] = f"商品名称不能超过 {max_name} 个字"
    elif not _has_readable_text(name, 2):
        # 边界拦截：防止纯符号/乱码商品混入审核队列
        errors["name"] = "商品名称须包含有效中文、字母或数字，禁止纯符号乱码"

    if not sku:
        errors["sku"] = "请填写商品编码"
    elif len(sku) > max_sku:
        errors["sku"] = f"商品编码不能超过 {max_sku} 个字符"
    elif not _has_readable_text(sku, 2):
        errors["sku"] = "商品编码须包含字母或数字"

    if not category:
        errors["category"] = "请选择商品分类"

    if len(supplier) < 2:
        errors["supplier"] = "请填写有效的供应商名称（至少 2 个字）"
    elif len(supplier) > max_supplier:
        errors["supplier"] = f"供应商名称不能超过 {max_supplier} 个字"
    elif not _has_readable_text(supplier, 2):
        errors["supplier"] = "供应商名称禁止纯符号或乱码"

    raw_price = product.get("price", None)
    if raw_price is None or str(raw_price).strip() == "":
        errors["price"] = "请填写销售价格（不可留空）"
    else:
        try:
            price = float(raw_price)
            if not math.isfinite(price) or price < 0:
                errors["price"] = "价格必须是大于等于 0 的有效数值"
        except (TypeError, ValueError):
            errors["price"] = "价格必须是有效数字"

    raw_stock = product.get("stock", None)
    if raw_stock is None or str(raw_stock).strip() == "":
        errors["stock"] = "请填写上架库存（不可留空）"
    else:
        try:
            stock_f = float(raw_stock)
            if not math.isfinite(stock_f) or not stock_f.is_integer() or int(stock_f) < 0:
                errors["stock"] = "库存必须是 0 或正整数"
        except (TypeError, ValueError):
            errors["stock"] = "库存必须是 0 或正整数"

    if len(description) < 20:
        errors["description"] = "商品详情至少需要 20 个字"
    elif len(description) > max_desc:
        errors["description"] = f"商品详情不能超过 {max_desc} 个字（当前 {len(description)} 字）"
    elif not _has_readable_text(description, 10):
        errors["description"] = "商品详情包含过多无意义符号，请补充真实商品说明"

    return errors


def review_product_with_agent(
    product: Dict[str, Any],
    config: Dict[str, Any],
    role: str = "reviewer",
    override_llm: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """执行商品资料 AI 合规预审，生成风险清单与驳回理由草稿（严禁自动放行或自动驳回）。

    入参：
        product: 待预审的商品资料字典。
        config: 配置字典。
        role: 当前操作角色（"operations" 或 "reviewer"）。
        override_llm: 可选的临时模型连接覆盖项（base_url / model / api_key）。
    出参：
        包含 risk_level、rule_issues、category_hints、ai_summary、rejection_draft、
        citations、human_gate_notice 与模型调用元信息的结构化结果。
    失败时的行为：
        当外部大模型未配置或调用失败时，按配置降级为规则引擎+知识库原文结果，并明确标注 degraded=True。
    """
    # 权限校验：仅运营或审核员身份可发起合规预审，防止未授权角色调用
    if role not in {"operations", "reviewer"}:
        raise PermissionError("仅运营人员或审核人员可发起商品资料预审")

    tool_calls: List[Dict[str, Any]] = []
    combined_text = f"{product.get('name', '')} {product.get('supplier', '')} {product.get('description', '')}"
    hit_redline = check_security_redline(combined_text, config)
    tool_calls.append(
        {
            "tool": "check_security_redline",
            "status": "blocked" if hit_redline else "pass",
            "summary": f"命中红线词：{hit_redline}" if hit_redline else "未命中安全红线词",
        }
    )
    field_errors = validate_product_payload(product, config)
    tool_calls.append(
        {
            "tool": "validate_product_payload",
            "status": "issues_found" if field_errors else "pass",
            "summary": f"字段校验发现 {len(field_errors)} 项问题" if field_errors else "基础字段校验通过",
        }
    )

    rule_issues: List[str] = list(field_errors.values())
    if hit_redline:
        rule_issues.insert(0, f"触发合规红线关键词“{hit_redline}”，严禁放行上架，请人工核查。")

    # 违禁极限词检测
    ad_hits = [w for w in PROHIBITED_AD_WORDS if w in combined_text]
    if ad_hits:
        rule_issues.append(f"详情包含疑似绝对化违规宣传词（{'、'.join(ad_hits)}），依据 KB-02 §2.3 需修改。")

    # 按商品类目执行资质完整性提示
    category = str(product.get("category", "")).strip()
    desc_lower = str(product.get("description", "")).lower()
    category_hints: List[str] = []
    citations: List[Dict[str, str]] = [
        {"id": "KB-01-1", "doc": "KB-01 商品基础资料规范", "section": "§1.1 必填字段与字数红线"},
        {"id": "KB-03-2", "doc": "KB-03 审核流转与人工闸门规范", "section": "§3.2 驳回原因与人工确认闸门"},
    ]
    cat_rule = CATEGORY_RULES.get(category)
    if cat_rule:
        citations.append({"id": "KB-CAT", "doc": cat_rule["source"], "section": category})
        for keywords, hint in cat_rule["hints"]:
            if not any(k in desc_lower for k in keywords):
                category_hints.append(hint)

    # 判定初步风险等级
    if hit_redline or field_errors or ad_hits:
        risk_level = "high"
    elif category_hints:
        risk_level = "medium"
    else:
        risk_level = "low"

    # 生成确定性兜底驳回草稿（供审核员参考修改，绝不自动执行驳回）
    if rule_issues or category_hints:
        merged = (rule_issues + category_hints)[:3]
        fallback_draft = "资料暂不满足上架规范，请补充修改：" + "；".join(merged) + "。"
    else:
        fallback_draft = "基础字段与类目常见要素均已覆盖，建议审核员复核主图清晰度与价格后人工确认通过。"

    policy_snippets = retrieve_policy_snippets(f"{category} 商品资料 审核 {product.get('name', '')}", top_k=3, min_score=0.12)
    tool_calls.append(
        {
            "tool": "retrieve_policy_snippets",
            "status": "ok",
            "summary": f"检索到 {len(policy_snippets)} 条相关规范",
        }
    )
    policy_context = "\n".join(
        f"[{p['id']} {p['doc']} {p['section']}] {p['content']}" for p in policy_snippets
    )

    system_prompt = (
        "你是电商商品上架合规预审助手。必须严格基于提供的【审核规范】和【待审商品资料】输出中文建议：\n"
        "1. 只指出客观缺失项和改进建议，绝不编造不存在的规范条款。\n"
        "2. 你无权自动通过或自动驳回商品，必须在结论中提醒由审核员人工确认。\n"
        "3. 输出控制在 200 字以内，条理清晰，最后给出一句可直接参考的审核意见或驳回理由草稿。"
    )
    user_prompt = (
        f"【审核规范】\n{policy_context}\n\n"
        f"【待审商品资料】\n"
        f"- 名称：{product.get('name', '')}\n"
        f"- 编码：{product.get('sku', '')}\n"
        f"- 分类：{category}\n"
        f"- 供应商：{product.get('supplier', '')}\n"
        f"- 价格：{product.get('price', '')} 元；库存：{product.get('stock', '')}\n"
        f"- 详情：{product.get('description', '')}\n"
        f"- 规则预检发现：{rule_issues or ['无硬性字段错误']}\n"
        f"- 类目要素提示：{category_hints or ['主要要素已覆盖']}"
    )

    llm_override = override_llm or {}
    llm_res = call_chat_completion(
        config=config,
        task_type="review",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        override_base_url=llm_override.get("base_url"),
        override_model=llm_override.get("model"),
        override_api_key=llm_override.get("api_key"),
    )

    used_real_llm = bool(llm_res["used_real_llm"])
    tool_calls.append(
        {
            "tool": "call_chat_completion",
            "status": "real_llm" if used_real_llm else "degraded_fallback",
            "summary": f"model={llm_res['model']} latency_ms={llm_res['latency_ms']} reason={llm_res['reason']}",
        }
    )
    if used_real_llm:
        ai_summary = llm_res["content"]
        # 人工闸门二次检查：即使模型返回结果，也不改变商品状态，仅作为参考草稿
        rejection_draft = llm_res["content"] if risk_level != "low" else fallback_draft
    else:
        ai_summary = (
            f"【规则降级模式（未接入外部模型：{llm_res['reason']}）】"
            f"风险等级：{risk_level.upper()}。"
            + (f"发现硬性问题 {len(rule_issues)} 项；" if rule_issues else "基础字段校验通过；")
            + (f"类目补充建议 {len(category_hints)} 项。" if category_hints else "类目常见要素齐全。")
        )
        rejection_draft = fallback_draft

    return {
        "risk_level": risk_level,
        "rule_issues": rule_issues,
        "category_hints": category_hints,
        "ai_summary": ai_summary,
        "rejection_draft": rejection_draft,
        "citations": citations,
        "tool_calls": tool_calls,
        # 人工确认硬约束：显式告知调用方，系统绝不会自动变更商品状态
        "human_gate_required": bool(config.get("security", {}).get("require_human_approval", True)),
        "human_gate_notice": "AI 仅输出预审建议与驳回理由草稿，最终“审核通过”或“审核驳回”必须由审核人员人工点击确认。",
        "engine": {
            "mode": "real_llm" if used_real_llm else "rule_fallback",
            "used_real_llm": used_real_llm,
            "degraded": not used_real_llm,
            "provider": llm_res["provider"],
            "model": llm_res["model"],
            "request_id": llm_res["request_id"],
            "latency_ms": llm_res["latency_ms"],
            "reason": llm_res["reason"],
        },
    }


def answer_policy_question(
    question: str,
    config: Dict[str, Any],
    override_llm: Optional[Dict[str, str]] = None,
    session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """回答商品上架规范相关问题：先做安全拦截与知识检索，未覆盖问题明确拒答，不编造出处。

    入参：
        question: 用户输入的自然语言问题。
        config: 配置字典。
        override_llm: 可选的临时模型连接覆盖项（base_url / model / api_key）。
        session_id: 可选会话标识，启用近期多轮追问上下文记忆。
    出参：
        包含 answer、refused、blocked、citations、tool_calls、memory 与 engine 元信息的结构化字典。
    失败时的行为：
        空问题或超长问题抛出 ValueError（由 API 层返回统一错误 envelope）；
        模型不可用时降级返回知识库原文摘录并标明 degraded=True。
    """
    cleaned = (question or "").strip()
    max_len = int(config.get("security", {}).get("max_question_length", 500))
    if not cleaned:
        raise ValueError("请输入需要咨询的商品上架或审核规范问题")
    if len(cleaned) > max_len:
        raise ValueError(f"问题长度不能超过 {max_len} 字（当前 {len(cleaned)} 字）")
    if not _has_readable_text(cleaned, 2):
        raise ValueError("输入内容为纯符号或乱码，请输入有效的中文或英文问题")

    log_path = resolve_log_path(config)
    tool_calls: List[Dict[str, Any]] = []
    history = get_session_history(session_id)

    # 安全审查红线：命中违规诉求立即拒绝并落盘审计，不送入大模型，且绝不污染会话记忆
    hit_redline = check_security_redline(cleaned, config)
    tool_calls.append(
        {
            "tool": "check_security_redline",
            "status": "blocked" if hit_redline else "pass",
            "summary": f"命中红线词：{hit_redline}" if hit_redline else "未命中安全红线词",
        }
    )
    if hit_redline:
        req_id = f"blk-{uuid.uuid4().hex[:10]}"
        append_call_log(
            log_path,
            {
                "timestamp": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
                "request_id": req_id,
                "task_type": "qa",
                "status": "blocked_redline",
                "provider": "policy_guard",
                "model": "rule-guard",
                "latency_ms": 1,
                "prompt_chars": len(cleaned),
                "summary": f"安全红线拦截：命中敏感词“{hit_redline}”",
            },
        )
        return {
            "answer": (
                f"您的请求涉及合规红线（命中关键词“{hit_redline}”），依据《KB-03 §3.2 驳回原因与人工确认闸门》，"
                "系统严禁协助绕过审核、伪造资质、虚假宣传或自动放行商品，已拒绝该请求并记录审计日志。"
            ),
            "refused": True,
            "blocked": True,
            "citations": [
                {"id": "KB-03-2", "doc": "KB-03 审核流转与人工闸门规范", "section": "§3.2 驳回原因与人工确认闸门"}
            ],
            "tool_calls": tool_calls,
            "memory": {"session_id": session_id, "history_turns": len(history)},
            "engine": {
                "mode": "security_blocked",
                "used_real_llm": False,
                "degraded": False,
                "provider": "policy_guard",
                "model": "rule-guard",
                "request_id": req_id,
                "latency_ms": 1,
                "reason": "SECURITY_REDLINE_BLOCKED",
            },
        }

    ret_cfg = config.get("retrieval", {})
    top_k = int(ret_cfg.get("top_k", 3))
    min_score = float(ret_cfg.get("min_score", 0.18))
    retrieval_query = cleaned
    if history and any(hint in cleaned for hint in _FOLLOWUP_HINTS):
        # 仅在识别到明确追问指代词时拼接上一轮主题，防止资料外问题误借历史上下文绕过拒答
        retrieval_query = f"{history[-1]['question']} {cleaned}"
        tool_calls.append(
            {
                "tool": "load_session_memory",
                "status": "applied",
                "summary": f"结合近 {len(history)} 轮对话上下文解析追问",
            }
        )

    snippets = retrieve_policy_snippets(retrieval_query, top_k=top_k, min_score=min_score)
    tool_calls.append(
        {
            "tool": "retrieve_policy_snippets",
            "status": "hit" if snippets else "miss",
            "summary": f"命中 {len(snippets)} 条知识库规范" if snippets else "未达到相关性阈值，触发资料外拒答",
        }
    )

    # 资料外问题拒答：未检索到足够相关的规范条文时，绝不附带无关出处，也绝不让模型自由编造
    if not snippets:
        req_id = f"ref-{uuid.uuid4().hex[:10]}"
        append_call_log(
            log_path,
            {
                "timestamp": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
                "request_id": req_id,
                "task_type": "qa",
                "status": "refused_out_of_scope",
                "provider": "retrieval_guard",
                "model": "knowledge-guard",
                "latency_ms": 1,
                "prompt_chars": len(cleaned),
                "summary": f"资料外拒答：{cleaned[:50]}",
            },
        )
        return {
            "answer": (
                "当前商品上架规范知识库中未覆盖您提出的问题，我无法依据现有资料给出准确结论（不会编造答案）。"
                "如果您咨询的是具体类目特批或外部业务问题，建议转人工合规专员核实。"
            ),
            "refused": True,
            "blocked": False,
            "citations": [],
            "tool_calls": tool_calls,
            "memory": {"session_id": session_id, "history_turns": len(history)},
            "engine": {
                "mode": "out_of_scope_refused",
                "used_real_llm": False,
                "degraded": False,
                "provider": "retrieval_guard",
                "model": "knowledge-guard",
                "request_id": req_id,
                "latency_ms": 1,
                "reason": "OUT_OF_SCOPE",
            },
        }

    context_block = "\n".join(
        f"- [{s['id']} | {s['doc']} {s['section']}] {s['content']}" for s in snippets
    )
    history_block = ""
    if history:
        lines = [f"Q: {t['question']} -> A: {t['answer']}" for t in history[-2:]]
        history_block = "\n\n【近期会话记忆】\n" + "\n".join(lines)
    system_prompt = (
        "你是商审台商品上架规范问答助手。请严格遵循以下纪律：\n"
        "1. 只能依据下方【知识库原文】回答，禁止编造任何原文没有的数字、流程或政策。\n"
        "2. 如果【知识库原文】不足以完整回答用户问题，必须直接说明“现有资料未覆盖该部分，建议转人工核实”。\n"
        "3. 回答末尾用方括号列出引用的规范编号（如 [KB-02-1]）。"
    )
    user_prompt = f"【知识库原文】\n{context_block}{history_block}\n\n【用户问题】\n{cleaned}"

    llm_override = override_llm or {}
    llm_res = call_chat_completion(
        config=config,
        task_type="qa",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        override_base_url=llm_override.get("base_url"),
        override_model=llm_override.get("model"),
        override_api_key=llm_override.get("api_key"),
    )
    tool_calls.append(
        {
            "tool": "call_chat_completion",
            "status": "real_llm" if llm_res["used_real_llm"] else "degraded_fallback",
            "summary": f"model={llm_res['model']} latency_ms={llm_res['latency_ms']} reason={llm_res['reason']}",
        }
    )

    citations = [
        {"id": s["id"], "doc": s["doc"], "section": s["section"], "score": s["score"]}
        for s in snippets
    ]

    if llm_res["used_real_llm"]:
        answer_text = llm_res["content"]
    else:
        # 降级策略：模型不可用时直接摘录命中的规范原文，并坦诚告知当前处于降级模式
        excerpts = "\n".join(f"• 【{s['doc']} {s['section']}】{s['content']}" for s in snippets)
        answer_text = (
            f"（当前未连通外部大模型，原因：{llm_res['reason']}，以下为您直接摘录命中的规范原文）\n"
            f"{excerpts}"
        )

    record_session_turn(session_id, cleaned, answer_text)
    updated_turns = len(get_session_history(session_id))

    return {
        "answer": answer_text,
        "refused": False,
        "blocked": False,
        "citations": citations,
        "tool_calls": tool_calls,
        "memory": {"session_id": session_id, "history_turns": updated_turns},
        "engine": {
            "mode": "real_llm" if llm_res["used_real_llm"] else "kb_fallback",
            "used_real_llm": bool(llm_res["used_real_llm"]),
            "degraded": not bool(llm_res["used_real_llm"]),
            "provider": llm_res["provider"],
            "model": llm_res["model"],
            "request_id": llm_res["request_id"],
            "latency_ms": llm_res["latency_ms"],
            "reason": llm_res["reason"],
        },
    }
