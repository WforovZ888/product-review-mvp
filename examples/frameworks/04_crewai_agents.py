"""CrewAI 框架实践：多角色协作（运营自检专员 + 类目合规审核顾问 + 审计记录员）。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.agent import review_product_with_agent  # noqa: E402
from server.config import load_config  # noqa: E402


def build_review_crew_blueprint(product: Dict[str, Any]) -> Dict[str, Any]:
    """构建 CrewAI 三角色商品审核协作蓝图，若环境已安装 crewai 则实例化 Agent 与 Task。

    入参：
        product: 待协同审查的商品资料字典。
    出参：
        包含角色分工、任务链路及人工闸门约束的结果字典。
    失败时的行为：
        未安装 crewai 时输出标准角色配置并复用核心预审引擎生成预演结果，不抛异常。
    """
    roles = [
        {
            "role": "运营自检专员",
            "goal": "核查商品名称、SKU、价格、库存与详情字数是否符合 KB-01 基础红线",
            "backstory": "负责新品上架前初筛，拦截乱码、留空数值与重复 SKU。",
        },
        {
            "role": "类目合规审核顾问",
            "goal": "对照 KB-02 检查食品/数码/美妆等类目资质及广告法绝对化禁用词，起草驳回理由草稿",
            "backstory": "严格遵循人工确认闸门，只输出依据与建议，绝不自动通过或驳回。",
        },
        {
            "role": "审计摘要记录员",
            "goal": "整理引用规范编号与风险等级，输出可追溯的审核留痕摘要",
            "backstory": "确保每条预审意见均可回溯到规范条文与脱敏日志。",
        },
    ]

    try:
        from crewai import Agent, Crew, Process, Task  # type: ignore

        agents = [
            Agent(role=r["role"], goal=r["goal"], backstory=r["backstory"], allow_delegation=False)
            for r in roles
        ]
        tasks = [
            Task(
                description=f"围绕商品《{product.get('name', '')}》执行本角色检查，禁止自动改变审批状态。",
                expected_output="结构化中文检查要点与规范出处。",
                agent=agent,
            )
            for agent in agents
        ]
        _crew = Crew(agents=agents, tasks=tasks, process=Process.sequential)
        return {
            "framework": "CrewAI",
            "mode": "crew_initialized",
            "agent_count": len(agents),
            "human_gate_required": True,
            "roles": [r["role"] for r in roles],
        }
    except ImportError:
        cfg = load_config()
        cfg["llm"]["enabled"] = False
        preview = review_product_with_agent(product, cfg, role="reviewer")
        return {
            "framework": "CrewAI",
            "mode": "blueprint_preview_without_pkg",
            "note": "未安装可选依赖，可执行 pip install crewai 启动多智能体协同运行。",
            "roles": roles,
            "human_gate_required": True,
            "rule_preview": {
                "risk_level": preview["risk_level"],
                "rule_issues": preview["rule_issues"],
                "category_hints": preview["category_hints"],
            },
        }


if __name__ == "__main__":
    sample = {
        "sku": "CR-BEAUTY-01",
        "name": "温和玻尿酸保湿精华",
        "category": "美妆个护",
        "supplier": "光年个护",
        "price": 199,
        "stock": 40,
        "description": "含透明质酸钠保湿成分，适合干性与中性肤质日常补水保湿，30ml 滴管瓶装。",
    }
    print(json.dumps(build_review_crew_blueprint(sample), ensure_ascii=False, indent=2))
