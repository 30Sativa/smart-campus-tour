#!/usr/bin/env python3
"""Run the evaluation set against the assistant and write a report.

Live run with the provider set in ai-assistant/.env (AI_PROVIDER), from inside ai-assistant/:
    .venv/Scripts/python scripts/run_eval.py            (Windows)
    .venv/bin/python scripts/run_eval.py                (Linux/macOS)

Options:
    --limit N           only the first N gradable questions (quick check)
    --only CAT[,CAT]    only these categories, e.g. robot,tour
    --delay S           seconds between LLM calls (default 5, for free-tier limits)
    --provider P        anthropic, gemini, openai_compat or fake (default: AI_PROVIDER from .env);
                        fake has no network and checks the pipeline only
    --replay FILE       re-grade recorded answers offline (no network)
    --model M           model id for this run, instead of GEMINI_MODEL / ANTHROPIC_MODEL / OPENAI_MODEL in .env
    --retrieval R       auto, full, bm25 or hybrid (default: AI_RETRIEVAL from .env, else auto, which is
                        full while the pack fits AI_RAG_AUTO_THRESHOLD_CHARS); a run whose resolved mode
                        is not "full" is labelled <model>+rag-<mode> and never replaces latest.json

Writes evals/reports/<time>-<model>.md/.json. A full live run with gemini (the
production provider) or anthropic also writes evals/recorded/latest.json, which
scripts/verify replays offline; an openai_compat run writes reports only, so the
recorded baseline is kept.
Question texts in evals/ are synthetic; never put real student questions there.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from campus_assistant import evaluation as ev  # noqa: E402
from campus_assistant.api import build_retriever, resolve_retrieval  # noqa: E402
from campus_assistant.config import ConfigError, Settings, load_dotenv  # noqa: E402
from campus_assistant.content import ContentPack  # noqa: E402
from campus_assistant.prompting import SYSTEM_PROMPT  # noqa: E402
from campus_assistant.providers.anthropic_claude import AnthropicProvider  # noqa: E402
from campus_assistant.providers.fake import ContentEchoProvider  # noqa: E402
from campus_assistant.providers.gemini import GeminiProvider  # noqa: E402
from campus_assistant.providers.openai_compat import OpenAICompatProvider  # noqa: E402

FATAL_HINTS = {
    "auth_error_400": "Key không hợp lệ.",
    "auth_error_401": "Key không hợp lệ hoặc đã bị xóa. "
    "Kiểm tra ANTHROPIC_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY trong .env.",
    "auth_error_403": "Key bị từ chối (403): key sai, hết quyền, hoặc project chưa bật Gemini API.",
    "http_404": "Không tìm thấy model. Kiểm tra ANTHROPIC_MODEL / GEMINI_MODEL / OPENAI_MODEL trong .env.",
    "http_400": "Provider từ chối request (400). Với Gemini thử đặt GEMINI_THINKING_LEVEL= (để trống); "
    "với Anthropic kiểm tra ANTHROPIC_MODEL / ANTHROPIC_EFFORT; hoặc đổi model.",
    "rate_limited_daily": "Hết lượt miễn phí trong ngày của model này. Các câu đã chạy được lưu lại; "
    "chạy lại cùng lệnh vào ngày mai để làm tiếp, hoặc đổi GEMINI_MODEL (mỗi model có hạn mức riêng; "
    "khi đổi model, bài thi chạy lại từ đầu cho model mới).",
}

# Full runs with these providers replace evals/recorded/latest.json (the offline regression baseline).
RECORDED_PROVIDERS = ("anthropic", "gemini")


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--provider", choices=["anthropic", "gemini", "openai_compat", "fake"])
    ap.add_argument("--replay", type=Path)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--only")
    ap.add_argument("--delay", type=float, default=5.0)
    ap.add_argument("--questions", type=Path, default=ROOT / "evals" / "questions.json")
    ap.add_argument("--out", type=Path, default=ROOT / "evals")
    ap.add_argument("--fresh", action="store_true", help="ignore answers saved by an interrupted run")
    ap.add_argument("--retrieval", choices=["auto", "full", "bm25", "hybrid"])
    ap.add_argument("--model")
    args = ap.parse_args(argv)

    env = load_dotenv(ROOT / ".env")
    if args.retrieval:
        env = {**env, "AI_RETRIEVAL": args.retrieval}
    if args.model:  # only the active provider's model is used
        env = {**env, "GEMINI_MODEL": args.model, "ANTHROPIC_MODEL": args.model, "OPENAI_MODEL": args.model}
    try:
        settings = Settings.from_env({**env, "AI_SERVICE_KEY": "x" * 16})
        if settings.retrieval == "hybrid" and not settings.gemini_api_key:
            raise ConfigError("AI_RETRIEVAL=hybrid cần GEMINI_API_KEY (embedding)")
    except ConfigError as exc:
        print(f"Lỗi cấu hình: {exc}")
        return 2
    pack = ContentPack.load(settings.content_dir)
    mode = resolve_retrieval(settings, pack)  # auto -> full | hybrid | bm25
    provider_name = args.provider or settings.provider

    recorded_meta: dict = {}
    if args.replay:
        data = json.loads(args.replay.read_text(encoding="utf-8"))
        recorded_meta = data["meta"]
        provider = ev.ReplayProvider(data["records"])
        model = f"replay:{recorded_meta.get('model', '?')}"
    elif provider_name == "fake":
        provider, model = ContentEchoProvider(), _label("fake", mode)
    else:
        if provider_name == "anthropic":
            if not settings.anthropic_api_key or not settings.anthropic_model:
                print("Thiếu ANTHROPIC_API_KEY hoặc ANTHROPIC_MODEL trong ai-assistant/.env")
                return 2
            model = settings.anthropic_model
            live = AnthropicProvider(
                settings.anthropic_api_key, settings.anthropic_model, effort=settings.anthropic_effort
            )
        elif provider_name == "openai_compat":
            if not (settings.openai_api_key and settings.openai_model and settings.openai_base_url):
                print("Thiếu OPENAI_API_KEY, OPENAI_MODEL hoặc OPENAI_BASE_URL trong ai-assistant/.env")
                return 2
            model = settings.openai_model
            live = OpenAICompatProvider(settings.openai_api_key, settings.openai_model, settings.openai_base_url)
        else:
            if not settings.gemini_api_key or not settings.gemini_model:
                print("Thiếu GEMINI_API_KEY hoặc GEMINI_MODEL trong ai-assistant/.env")
                return 2
            model = settings.gemini_model
            live = GeminiProvider(
                settings.gemini_api_key,
                settings.gemini_model,
                settings.gemini_base_url,
                thinking_level=settings.gemini_thinking_level,
            )
        model = _label(model, mode)
        partial_path = args.out / "recorded" / f"partial-{_safe(model)}.json"
        saved: dict[str, str] = {}
        if partial_path.exists() and not args.fresh:
            data = json.loads(partial_path.read_text(encoding="utf-8"))
            if data.get("key") == _resume_key(model, pack.version, args.questions):
                saved = data.get("records", {})
                print(f"Tiếp tục lần chạy trước: {len(saved)} câu đã có câu trả lời, không gọi lại.")
        provider = ev.RecordingProvider(live, saved)

    items = ev.load_items(args.questions)
    selected = ev.gradable(items, pack)
    if args.only:
        cats = set(args.only.split(","))
        selected = [it for it in selected if it["category"] in cats]
    if args.limit:
        selected = selected[: args.limit]
    print(f"Nội dung đã duyệt: {len(pack.docs)} file (contentVersion {pack.version})")
    if not pack.docs:
        print("CHÚ Ý: chưa có file nội dung nào được duyệt; chỉ chấm được câu từ chối/ngoài phạm vi.")
    if recorded_meta and recorded_meta.get("content_version") != pack.version:
        print("CHÚ Ý: bản ghi được tạo với nội dung khác; điểm có thể không so sánh được.")
    print(f"Chấm {len(selected)}/{len(items)} câu bằng {model}\n")

    fatal: list[str] = []

    def progress(n: int, total: int, r: ev.ItemResult) -> None:
        mark = {"pass": "ĐẠT", "fail": "SAI", "error": "LỖI"}[r.status]
        print(f"[{n:>2}/{total}] {mark:<3} {r.id:<16} {r.reason}", flush=True)
        if isinstance(provider, ev.RecordingProvider):  # save after every answer, so Ctrl+C loses nothing
            partial_path.parent.mkdir(parents=True, exist_ok=True)
            partial_path.write_text(
                json.dumps({"key": _resume_key(model, pack.version, args.questions), "records": provider.records},
                           ensure_ascii=False),
                encoding="utf-8",
            )
        for code, hint in FATAL_HINTS.items():
            if code in r.reason:
                fatal.append(hint)

    retriever = build_retriever(settings, pack)
    service = ev.eval_service(pack, provider, retriever)
    delay = args.delay if isinstance(provider, ev.RecordingProvider) else 0.0  # no network, no waiting

    async def run_all() -> list[ev.ItemResult]:
        # One event loop for the index build and the questions (the retriever holds an asyncio.Lock).
        warm = getattr(retriever, "warm", None)
        if warm is not None and retriever.mode == "hybrid" and not await warm():
            print("CHÚ Ý: không tạo được chỉ mục embedding; chạy với BM25 thay thế.")
        return await ev.run(selected, pack, service, delay_s=delay, progress=progress, stop=lambda: bool(fatal))

    results = asyncio.run(run_all())
    if fatal:
        print(f"\nDỪNG: {fatal[0]}")
        return 1
    if any(r.status == "error" for r in results) and isinstance(provider, ev.RecordingProvider):
        print("\nMột số câu bị lỗi; chạy lại cùng lệnh để chỉ chạy lại các câu đó.")

    now = datetime.now(timezone.utc).astimezone()
    meta = ev.RunMeta(
        model=model,
        content_version=pack.version,
        approved_docs=len(pack.docs),
        total_items=len(items),
        graded_items=len(results),
        created_at=now.strftime("%Y-%m-%d %H:%M"),
        extra={"questionsHash": _questions_hash(args.questions), "retrieval": mode},
    )
    reports = args.out / "reports"
    reports.mkdir(parents=True, exist_ok=True)
    stem = f"{now.strftime('%Y%m%d-%H%M')}-{_safe(model)}"
    (reports / f"{stem}.md").write_text(ev.render_report(results, meta), encoding="utf-8")
    (reports / f"{stem}.json").write_text(
        json.dumps(ev.to_json(results, meta), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    if isinstance(provider, ev.RecordingProvider) and not args.only and not args.limit:
        if provider_name not in RECORDED_PROVIDERS and not any(r.status == "error" for r in results):
            partial_path.unlink(missing_ok=True)
    full_live_run = isinstance(provider, ev.RecordingProvider) and not args.only and not args.limit
    if provider_name in RECORDED_PROVIDERS and full_live_run and mode == "full":
        recorded = args.out / "recorded"
        recorded.mkdir(parents=True, exist_ok=True)
        payload = {
            "meta": {**ev.to_json(results, meta)["meta"], "passIds": [r.id for r in results if r.status == "pass"]},
            "records": provider.records,
        }
        (recorded / "latest.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        if not any(r.status == "error" for r in results):
            partial_path.unlink(missing_ok=True)

    s = ev.summarize(results)["total"]
    print(f"\nKết quả: {s.get('pass', 0)} đạt, {s.get('fail', 0)} sai, {s.get('error', 0)} lỗi")
    print(f"Báo cáo: {reports / (stem + '.md')}")
    return 0 if results and s.get("error", 0) < len(results) else 1


def _label(model: str, retrieval: str) -> str:
    return model if retrieval == "full" else f"{model}+rag-{retrieval}"


def _safe(name: str) -> str:
    return name.replace(":", "_").replace("/", "_")


def _questions_hash(questions: Path) -> str:
    return hashlib.sha256(questions.read_bytes()).hexdigest()[:12]


def _resume_key(model: str, content_version: str, questions: Path) -> str:
    """Saved answers are reused only for the same model, content, questions and system prompt."""
    prompt = hashlib.sha256(SYSTEM_PROMPT.encode()).hexdigest()[:12]
    return f"{model}|{content_version}|{_questions_hash(questions)}|{prompt}"


if __name__ == "__main__":
    sys.exit(main())
