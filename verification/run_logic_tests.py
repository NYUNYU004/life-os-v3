#!/usr/bin/env python3
"""
Life OS v3.0 — 자동 검증 실행기 (순수 로직: store.js + nlp.js)

이 환경에는 Node.js/npm 이 없으므로 QuickJS(파이썬 바인딩)로 브라우저 모듈의
순수 로직만 추출해 그대로 실행한다. (import/export 구문만 제거)

  - 실행: python3 verification/run_logic_tests.py
  - 결과: verification/logic_test_report.json
  - DOM·IndexedDB·레이아웃·브라우저 렌더링은 이 스크립트로 검증할 수 없다
    → prototype/tests/browser-selftest.html 로 실제 브라우저에서 수동 확인 필요
    (USABILITY-VERIFICATION.md 참고)
"""
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "prototype", "src")
PYLIB = os.path.join(HERE, ".pylib")


def ensure_quickjs():
    try:
        import quickjs  # noqa: F401
        return quickjs
    except ImportError:
        pass
    if PYLIB not in sys.path:
        sys.path.insert(0, PYLIB)
    try:
        import quickjs  # noqa: F401
        return quickjs
    except ImportError:
        pass
    os.makedirs(PYLIB, exist_ok=True)
    print("[setup] installing quickjs into verification/.pylib (small, pure test dependency)…")
    subprocess.run(
        [sys.executable, "-m", "pip", "install", "--quiet", "--no-cache-dir", "--target", PYLIB, "quickjs==1.19.4"],
        check=True,
    )
    sys.path.insert(0, PYLIB)
    import importlib

    importlib.invalidate_caches()
    import quickjs

    return quickjs


def strip_module(source: str) -> str:
    # import { ... } from './x.js';  (multi-line 가능)
    source = re.sub(r"(?ms)^import\s+\{[^}]*\}\s+from\s+['\"][^'\"]+['\"];?[ \t]*$", "", source)
    source = re.sub(r"(?ms)^export\s+\{[^}]*\};?[ \t]*$", "", source)
    # export function / export const ... → 전역 선언으로
    source = re.sub(r"(?m)^export\s+(?=(function|const|let|var|class|async))", "", source)
    return source


def main():
    quickjs = ensure_quickjs()
    with open(os.path.join(SRC, "question-generator.js"), encoding="utf-8") as f:
        question_generator_js = strip_module(f.read())
    with open(os.path.join(SRC, "workspace.js"), encoding="utf-8") as f:
        workspace_js = strip_module(f.read())
    with open(os.path.join(SRC, "store.js"), encoding="utf-8") as f:
        store_js = strip_module(f.read())
    with open(os.path.join(SRC, "bento.js"), encoding="utf-8") as f:
        bento_js = strip_module(f.read())
    with open(os.path.join(SRC, "nlp.js"), encoding="utf-8") as f:
        nlp_js = strip_module(f.read())
    with open(os.path.join(SRC, "sync.js"), encoding="utf-8") as f:
        sync_js = strip_module(f.read())
    # canvas.js — 순수 기하 함수(연결선 우회 라우팅 edgePath 등)만 추출해 함께 검증한다(DOM 없음).
    with open(os.path.join(SRC, "canvas.js"), encoding="utf-8") as f:
        canvas_src = f.read()
    _router_start = canvas_src.index("  function edgePath(a, b, obstacles) {")
    _router_end = canvas_src.index("  function renderEdges() {")
    edge_router_js = canvas_src[_router_start:_router_end]
    with open(os.path.join(HERE, "logic_tests.js"), encoding="utf-8") as f:
        tests_js = f.read()

    script = "\n".join([question_generator_js, "\n/* ===== workspace.js ===== */\n", workspace_js, "\n/* ===== store.js ===== */\n", store_js, "\n/* ===== bento.js ===== */\n", bento_js, "\n/* ===== nlp.js ===== */\n", nlp_js, "\n/* ===== sync.js ===== */\n", sync_js, "\n/* ===== canvas.js edge router ===== */\n", edge_router_js, "\n/* ===== tests ===== */\n", tests_js])
    tmp_path = os.path.join(HERE, "_combined_for_test.js")
    with open(tmp_path, "w", encoding="utf-8") as f:
        f.write(script)

    ctx = quickjs.Context()
    t0 = time.time()
    raw = ctx.eval(script)
    elapsed_ms = round((time.time() - t0) * 1000, 1)

    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    if not isinstance(raw, str):
        print("Unexpected result type:", type(raw), raw)
        sys.exit(1)
    try:
        report = json.loads(raw)
    except Exception as e:
        print("Failed to parse test output:", e)
        print(raw[:2000])
        sys.exit(1)

    report["elapsedMs"] = elapsed_ms
    report["engine"] = "quickjs 1.19.4 (Python binding) — DOM/IndexedDB 없음"
    report["module"] = {
        "question-generator.js lines": question_generator_js.count("\n") + 1,
        "workspace.js lines": workspace_js.count("\n") + 1,
        "store.js lines": store_js.count("\n") + 1,
        "bento.js lines": bento_js.count("\n") + 1,
        "nlp.js lines": nlp_js.count("\n") + 1,
        "sync.js lines": sync_js.count("\n") + 1,
    }
    report["verifiedAt"] = time.strftime("%Y-%m-%d %H:%M:%S")

    out_path = os.path.join(HERE, "logic_test_report.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    # 콘솔 요약
    current = ""
    for r in report["results"]:
        if r.get("section"):
            current = f"\n[{r['id']}] {r['title']}"
            print(current)
        else:
            mark = "PASS" if r["ok"] else "FAIL"
            print(f"  [{mark}] {r['name']}" + ("" if r["ok"] else f"  ← {r['detail'][:220]}"))
    print(f"\n총 {report['total']}개 검사 · 실패 {report['failed']}개 · {elapsed_ms}ms")
    print(f"리포트: {out_path}")
    sys.exit(0 if report["failed"] == 0 else 2)


if __name__ == "__main__":
    main()
