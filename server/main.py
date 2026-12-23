"""FastAPI 应用入口：提供统一 JSON 结构 API、模型调用日志查询与静态前端页面托管。"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from server.agent import (
    answer_policy_question,
    review_product_with_agent,
    validate_product_payload,
)
from server.config import PROJECT_ROOT, load_config, resolve_api_key, resolve_log_path
from server.knowledge import list_all_policies
from server.llm import read_recent_logs


class LlmOverride(BaseModel):
    """请求级可选模型覆盖参数（用于联调本地 Ollama 或自定义 OpenAI 兼容端点）。"""

    base_url: Optional[str] = Field(default=None, description="OpenAI 兼容接口地址")
    model: Optional[str] = Field(default=None, description="模型名称")
    api_key: Optional[str] = Field(default=None, description="临时密钥，仅本次请求内存使用，不落盘")


class ProductReviewRequest(BaseModel):
    """商品资料 AI 合规预审请求体。"""

    role: str = Field(default="reviewer", description="当前演示身份：operations 或 reviewer")
    product: Dict[str, Any] = Field(..., description="待预审的商品资料对象")
    llm_override: Optional[LlmOverride] = Field(default=None, description="可选模型端点覆盖")


class PolicyQuestionRequest(BaseModel):
    """商品上架规范问答请求体。"""

    question: str = Field(..., description="需要咨询的上架或审核规范问题")
    session_id: Optional[str] = Field(default=None, max_length=64, description="可选会话编号，用于多轮规范追问记忆")
    llm_override: Optional[LlmOverride] = Field(default=None, description="可选模型端点覆盖")


class ProductValidateRequest(BaseModel):
    """商品字段确定性校验请求体。"""

    product: Dict[str, Any] = Field(..., description="待校验的商品资料对象")


def ok_response(data: Any) -> Dict[str, Any]:
    """构造统一的成功响应结构。

    入参：
        data: 业务返回载荷。
    出参：
        符合课程代码规范的 {"ok": True, "data": ..., "error": None} 字典。
    失败时的行为：
        不抛异常。
    """
    return {"ok": True, "data": data, "error": None}


def error_response(code: str, msg: str, status_code: int = 400) -> JSONResponse:
    """构造统一的错误响应结构。

    入参：
        code: 机器可读的错误码字符串。
        msg: 面向用户的中文错误说明。
        status_code: HTTP 状态码。
    出参：
        JSONResponse 对象，正文严格为 {"ok": False, "data": None, "error": {"code": ..., "msg": ...}}。
    失败时的行为：
        不抛异常。
    """
    return JSONResponse(
        status_code=status_code,
        content={"ok": False, "data": None, "error": {"code": code, "msg": msg}},
    )


def create_app(config_path: Optional[Path] = None) -> FastAPI:
    """工厂函数：创建并初始化商审台 FastAPI 应用实例。

    入参：
        config_path: 可选自定义 config.yaml 路径（便于测试隔离）。
    出参：
        配置完成的 FastAPI 实例。
    失败时的行为：
        若配置文件缺失或损坏会直接抛出异常，阻止服务在无效配置下启动。
    """
    app = FastAPI(
        title="商审台 · 商品上架与资料审核智能体 API",
        version="2.0.0",
        description="《开源创新思维》课程综合项目：电商商品上架资料审核闭环 + 真实大模型合规助手。",
    )
    app.state.config_path = config_path

    # 允许 GitHub Pages 或本地不同端口前端跨域联调本后端
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    def _cfg() -> Dict[str, Any]:
        """实时读取当前生效配置，保证环境变量切换无需修改代码。

        入参：
            无。
        出参：
            配置字典。
        失败时的行为：
            配置非法时抛出异常并交由全局异常处理器转为统一错误结构。
        """
        return load_config(app.state.config_path)

    @app.exception_handler(HTTPException)
    async def handle_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
        """统一拦截 HTTPException 并包装为标准错误结构。

        入参：
            _request: 请求对象。
            exc: FastAPI HTTPException 实例。
        出参：
            标准错误 JSONResponse。
        失败时的行为：
            不抛二次异常。
        """
        return error_response(code=f"HTTP_{exc.status_code}", msg=str(exc.detail), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def handle_unexpected_exception(_request: Request, exc: Exception) -> JSONResponse:
        """兜底拦截未预期异常，防止泄露内部堆栈并保持统一返回结构。

        入参：
            _request: 请求对象。
            exc: 捕获到的异常对象。
        出参：
            HTTP 500 标准错误 JSONResponse。
        失败时的行为：
            不抛二次异常。
        """
        return error_response(code="INTERNAL_ERROR", msg=f"服务处理异常：{type(exc).__name__}", status_code=500)

    @app.get("/api/health")
    def api_health() -> Dict[str, Any]:
        """健康检查接口：返回服务版本、模型接入就绪状态与人工闸门开关。

        入参：
            无。
        出参：
            统一成功响应，包含 status、simulated、llm_enabled、llm_ready、provider、model 等字段。
        失败时的行为：
            配置读取失败时由全局异常处理器返回统一错误 JSON。
        """
        cfg = _cfg()
        llm_cfg = cfg.get("llm", {})
        provider = str(llm_cfg.get("provider", "openai_compatible"))
        base_url = str(llm_cfg.get("base_url", ""))
        is_ollama = provider.lower() == "ollama" or "11434" in base_url
        has_key = bool(resolve_api_key(cfg))
        llm_enabled = bool(llm_cfg.get("enabled", True))
        return ok_response(
            {
                "status": "ok",
                "app": cfg.get("app", {}).get("name", "商审台"),
                "version": cfg.get("app", {}).get("version", "2.0.0"),
                "simulated": True,
                "llm_enabled": llm_enabled,
                "llm_ready": llm_enabled and (is_ollama or has_key or not bool(llm_cfg.get("require_api_key", True))),
                "provider": provider,
                "model": llm_cfg.get("model", ""),
                "require_human_approval": bool(cfg.get("security", {}).get("require_human_approval", True)),
            }
        )

    @app.get("/api/knowledge")
    def api_knowledge() -> Dict[str, Any]:
        """获取商品上架规范知识库全部条文。

        入参：
            无。
        出参：
            统一成功响应，data.items 为规范条文列表。
        失败时的行为：
            不抛异常。
        """
        items = list_all_policies()
        return ok_response({"count": len(items), "items": items})

    @app.post("/api/products/validate")
    def api_validate_product(req: ProductValidateRequest) -> Dict[str, Any]:
        """对商品资料执行确定性字段与边界校验。

        入参：
            req: 包含 product 对象的请求体。
        出参：
            统一成功响应，包含 valid 布尔值与 errors 错误字段映射。
        失败时的行为：
            请求体格式错误时返回 HTTP 422 或统一错误响应。
        """
        cfg = _cfg()
        errors = validate_product_payload(req.product, cfg)
        return ok_response({"valid": len(errors) == 0, "errors": errors})

    @app.post("/api/agent/review")
    def api_agent_review(req: ProductReviewRequest) -> Any:
        """执行商品资料 AI 合规预审，返回风险清单、驳回理由草稿与调用元数据。

        入参：
            req: 包含 role、product 及可选 llm_override 的请求体。
        出参：
            统一成功响应，或权限/参数错误时的统一错误响应。
        失败时的行为：
            角色越权返回 HTTP 403；模型不可用时降级为规则引擎结果并标明 degraded=True。
        """
        cfg = _cfg()
        override = req.llm_override.model_dump(exclude_none=True) if req.llm_override else None
        try:
            result = review_product_with_agent(req.product, cfg, role=req.role, override_llm=override)
            return ok_response(result)
        except PermissionError as exc:
            return error_response(code="FORBIDDEN_ROLE", msg=str(exc), status_code=403)
        except ValueError as exc:
            return error_response(code="INVALID_INPUT", msg=str(exc), status_code=400)

    @app.post("/api/agent/qa")
    def api_agent_qa(req: PolicyQuestionRequest) -> Any:
        """商品上架规范有出处问答接口（含安全红线拦截与资料外问题拒答）。

        入参：
            req: 包含 question 及可选 llm_override 的请求体。
        出参：
            统一成功响应，包含 answer、refused、blocked、citations 与 engine 信息。
        失败时的行为：
            空输入、超长输入或纯符号乱码返回 HTTP 400 统一错误响应。
        """
        cfg = _cfg()
        override = req.llm_override.model_dump(exclude_none=True) if req.llm_override else None
        try:
            result = answer_policy_question(
                req.question,
                cfg,
                override_llm=override,
                session_id=req.session_id,
            )
            return ok_response(result)
        except ValueError as exc:
            return error_response(code="INVALID_QUESTION", msg=str(exc), status_code=400)

    @app.get("/api/agent/logs")
    def api_agent_logs(limit: int = 20) -> Dict[str, Any]:
        """查询最近的模型调用与安全拦截审计日志，供前端同框核验。

        入参：
            limit: 返回记录条数上限（自动限制在 1–100 之间）。
        出参：
            统一成功响应，包含 log_file 与 items 日志列表。
        失败时的行为：
            日志文件尚不存在时返回空列表，不报错。
        """
        cfg = _cfg()
        safe_limit = max(1, min(int(limit), int(cfg.get("logging", {}).get("max_recent_logs", 50))))
        log_path = resolve_log_path(cfg)
        items = read_recent_logs(log_path, limit=safe_limit)
        try:
            display_log = str(log_path.relative_to(PROJECT_ROOT))
        except ValueError:
            display_log = str(log_path)
        return ok_response({"log_file": display_log, "count": len(items), "items": items})

    # 静态文件白名单映射：避免把 config.yaml、.env 或 .git 暴露到 HTTP 根路径
    static_files = {
        "/": PROJECT_ROOT / "index.html",
        "/index.html": PROJECT_ROOT / "index.html",
        "/blog.html": PROJECT_ROOT / "blog.html",
        "/styles.css": PROJECT_ROOT / "styles.css",
        "/app.js": PROJECT_ROOT / "app.js",
        "/state.js": PROJECT_ROOT / "state.js",
    }

    def _make_static_handler(file_path: Path):
        """为白名单静态文件生成安全响应路由函数。

        入参：
            file_path: 白名单内的静态文件绝对路径。
        出参：
            FastAPI 路由处理函数。
        失败时的行为：
            文件缺失时返回 HTTP 404 统一错误响应。
        """
        def _serve() -> Any:
            if not file_path.exists():
                return error_response(code="NOT_FOUND", msg=f"静态文件不存在：{file_path.name}", status_code=404)
            return FileResponse(file_path)

        return _serve

    for route_path, file_path in static_files.items():
        app.add_api_route(route_path, _make_static_handler(file_path), methods=["GET"], include_in_schema=False)

    return app


app = create_app()
