"""LangGraph 框架实践：带安全红线条件分支与人工确认中断点的商品审核状态图。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, TypedDict

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.agent import check_security_redline, validate_product_payload  # noqa: E402
from server.config import load_config  # noqa: E402
from server.knowledge import retrieve_policy_snippets  # noqa: E402


class ReviewGraphState(TypedDict, total=False):
    """LangGraph 商品审核状态字典定义。"""

    product: Dict[str, Any]
    blocked_keyword: str
    field_errors: Dict[str, str]
    citations: List[Dict[str, Any]]
    draft_advice: str
    human_approved: bool


def _node_guard_and_validate(state: ReviewGraphState) -> ReviewGraphState:
    """节点 1：执行安全红线检查与确定性字段校验。

    入参：
        state: 当前状态图上下文。
    出参：
        更新 blocked_keyword 与 field_errors 后的状态字典。
    失败时的行为：
        缺失商品字段时记入 field_errors，不抛异常。
    """
    cfg = load_config()
    product = state["product"]
    text = f"{product.get('name', '')} {product.get('description', '')}"
    hit = check_security_redline(text, cfg) or ""
    errors = validate_product_payload(product, cfg)
    return {"blocked_keyword": hit, "field_errors": errors}


def _node_retrieve_and_draft(state: ReviewGraphState) -> ReviewGraphState:
    """节点 2：检索上架规范知识库并生成仅供审核员参考的意见草稿。

    入参：
        state: 当前状态图上下文。
    出参：
        更新 citations 与 draft_advice 后的状态字典。
    失败时的行为：
        知识库无命中时返回空 citations 并给出转人工提示。
    """
    product = state["product"]
    query = f"{product.get('category', '')} {product.get('name', '')} 上架规范"
    snippets = retrieve_policy_snippets(query, top_k=2, min_score=0.12)
    issues = list(state.get("field_errors", {}).values())
    advice = (
        f"规则校验发现 {len(issues)} 项问题：{'；'.join(issues)}。请审核员核实后手动决定驳回。"
        if issues
        else "基础字段校验通过，已匹配相关规范条文，请审核员复核主图与资质后人工确认。"
    )
    return {"citations": snippets, "draft_advice": advice}


def _node_human_gate(state: ReviewGraphState) -> ReviewGraphState:
    """节点 3：人工确认闸门节点（生产接入 LangGraph interrupt_before 暂停等待审核员操作）。

    入参：
        state: 当前状态图上下文。
    出参：
        显式保持 human_approved=False，严禁系统自动放行。
    失败时的行为：
        不抛异常。
    """
    # 人工确认硬约束：在真实部署中通过 compile(interrupt_before=["human_gate"]) 挂起等待人工签批
    return {"human_approved": False}


def run_langgraph_workflow(product: Dict[str, Any]) -> Dict[str, Any]:
    """构建并运行 LangGraph 状态图；若未安装 langgraph 则按同等拓扑顺序演示执行。

    入参：
        product: 待审核商品资料字典。
    出参：
        状态图最终输出字典，附带 framework 与执行模式说明。
    失败时的行为：
        未安装 langgraph 时不报错，降级顺序运行各节点并提示安装命令。
    """
    try:
        from langgraph.graph import END, StateGraph  # type: ignore

        builder = StateGraph(ReviewGraphState)
        builder.add_node("guard_validate", _node_guard_and_validate)
        builder.add_node("retrieve_draft", _node_retrieve_and_draft)
        builder.add_node("human_gate", _node_human_gate)
        builder.set_entry_point("guard_validate")

        def _route_after_guard(state: ReviewGraphState) -> str:
            # 安全红线路由：命中敏感词直接跳转结束并阻断放行
            return END if state.get("blocked_keyword") else "retrieve_draft"

        builder.add_conditional_edges("guard_validate", _route_after_guard)
        builder.add_edge("retrieve_draft", "human_gate")
        builder.add_edge("human_gate", END)
        graph = builder.compile()
        result = graph.invoke({"product": product})
        return {"framework": "LangGraph", "mode": "native_langgraph", "state": result}
    except ImportError:
        state: ReviewGraphState = {"product": product}
        state.update(_node_guard_and_validate(state))
        if not state.get("blocked_keyword"):
            state.update(_node_retrieve_and_draft(state))
            state.update(_node_human_gate(state))
        return {
            "framework": "LangGraph",
            "mode": "topology_preview_without_pkg",
            "note": "未安装可选依赖，可执行 pip install langgraph 运行原生状态图与 interrupt_before 中断。",
            "state": state,
        }


if __name__ == "__main__":
    sample = {
        "sku": "LG-DIG-01",
        "name": "便携磁吸快充底座",
        "category": "数码配件",
        "supplier": "临界数码",
        "price": 159,
        "stock": 30,
        "description": "铝合金折叠充电座，具备过温保护与过流保护，通过3C认证，提供18个月售后质保。",
    }
    print(json.dumps(run_langgraph_workflow(sample), ensure_ascii=False, indent=2))
