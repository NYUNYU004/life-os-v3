#!/usr/bin/env python3
"""
Life OS v3.0 — 정적 검증 (실행 없이 확인 가능한 것들)

  1) 파일 구조/참조 존재성 (index.html → styles.css, src/*.js, 폰트)
  2) JS 문법 파싱 (QuickJS Function 생성자로 파싱만; 실행 안 함)
  3) import/export 이름 대조 (모듈 간 import 가 실제 export 로 존재하는지)
  4) app.js·canvas.js·mobile.js 가 참조하는 DOM id 가 index.html 에 존재하는지
  5) v3 레이아웃 요구사항이 CSS 에 반영되어 있는지 (22% 기본, 768px 미디어쿼리, 390px 프레임 등)
  6) WCAG 2.1 대비율 실측 (토큰 쌍) → verification/contrast_report.json

실행: python3 verification/run_static_checks.py
결과: verification/static_check_report.json
"""
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PROTO = os.path.join(ROOT, "prototype")
SRC = os.path.join(PROTO, "src")
PYLIB = os.path.join(HERE, ".pylib")

if PYLIB not in sys.path:
    sys.path.insert(0, PYLIB)


def ensure_quickjs():
    try:
        import quickjs
        return quickjs
    except ImportError:
        import subprocess
        import importlib

        os.makedirs(PYLIB, exist_ok=True)
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-cache-dir", "--target", PYLIB, "quickjs==1.19.4"], check=True)
        sys.path.insert(0, PYLIB)
        importlib.invalidate_caches()
        import quickjs

        return quickjs


def strip_module(src: str) -> str:
    src = re.sub(r"(?ms)^import\s+\{[^}]*\}\s+from\s+['\"][^'\"]+['\"];?[ \t]*$", "", src)
    src = re.sub(r"(?m)^export\s+(?=(function|const|let|var|class|async))", "", src)
    return src


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def hex_to_rgb(h):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def rel_lum(rgb):
    def f(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = [f(c) for c in rgb]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(fg, bg):
    a, b = rel_lum(hex_to_rgb(fg)), rel_lum(hex_to_rgb(bg))
    if a < b:
        a, b = b, a
    return round((a + 0.05) / (b + 0.05), 2)


def main():
    results = []

    def check(name, ok, detail=""):
        results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:400]})

    # ---------- 1. files ----------
    required = [
        "index.html",
        "styles.css",
        "src/store.js",
        "src/nlp.js",
        "src/canvas.js",
        "src/mobile.js",
        "src/app.js",
        "README.md",
        "tests/browser-selftest.html",
    ]
    for rel in required:
        check(f"파일 존재: prototype/{rel}", os.path.isfile(os.path.join(PROTO, rel)))

    html = read(os.path.join(PROTO, "index.html"))
    css = read(os.path.join(PROTO, "styles.css"))

    for ref in re.findall(r'(?:href|src)="(\./[^"]+)"', html):
        target = os.path.normpath(os.path.join(PROTO, ref))
        check(f"index.html 참조 존재: {ref}", os.path.exists(target))

    for font in re.findall(r"url\('(\./assets/fonts/[^']+)'\)", css):
        check(f"CSS 폰트 존재: {font}", os.path.isfile(os.path.normpath(os.path.join(PROTO, font))))

    # ---------- 2. syntax parse ----------
    quickjs = ensure_quickjs()
    ctx = quickjs.Context()
    for name in ["store.js", "nlp.js", "canvas.js", "mobile.js", "app.js"]:
        src = read(os.path.join(SRC, name))
        stripped = strip_module(src)
        try:
            # Function 생성자로 문법만 검사 (실행하지 않음)
            ctx.eval("(function(){ try { new Function(" + json.dumps(stripped) + "); return 'OK'; } catch(e) { return 'ERR: ' + e.message; } })()")
            res = ctx.eval("(function(){ try { new Function(" + json.dumps(stripped) + "); return 'OK'; } catch(e) { return 'ERR: ' + e.message; } })()")
            check(f"JS 문법 파싱: src/{name}", res == "OK", res)
        except Exception as e:  # noqa
            check(f"JS 문법 파싱: src/{name}", False, e)

    # ---------- 3. import/export 대조 ----------
    exports = {}
    for name in ["store.js", "nlp.js", "canvas.js", "mobile.js", "app.js"]:
        src = read(os.path.join(SRC, name))
        ex = set(re.findall(r"^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)", src, re.M))
        exports[name] = ex
    for name in ["nlp.js", "canvas.js", "mobile.js", "app.js"]:
        src = read(os.path.join(SRC, name))
        for m in re.finditer(r"import\s+\{([^}]*)\}\s+from\s+['\"]\./([a-z]+\.js)['\"]", src, re.S):
            names = [n.strip() for n in m.group(1).split(",") if n.strip()]
            target = m.group(2)
            missing = [n for n in names if n not in exports.get(target, set())]
            check(f"import 대조: {name} ← ./{target} ({len(names)}개)", not missing, ",".join(missing))

    # ---------- 4. DOM id 대조 ----------
    html_ids = set(re.findall(r'\bid="([^"]+)"', html))
    DYNAMIC_IDS = {"q-custom-until", "m-nlp-input"}  # JS 가 런타임에 만드는 요소
    for name in ["app.js", "canvas.js", "mobile.js"]:
        src = read(os.path.join(SRC, name))
        refs = set(re.findall(r"\$\('#([A-Za-z0-9_-]+)'\)", src)) | set(re.findall(r"querySelector\('#([A-Za-z0-9_-]+)'\)", src))
        missing = sorted(r for r in refs if r not in html_ids and r not in DYNAMIC_IDS)
        check(f"DOM id 존재: {name} ({len(refs)}개 참조)", not missing, ",".join(missing))

    # canvas.js 가 root(#canvas-area) 내부에서 찾는 선택자
    canvas_ids = set(re.findall(r"root\.querySelector\('#([A-Za-z0-9_-]+)'\)", read(os.path.join(SRC, "canvas.js"))))
    missing_canvas = sorted(i for i in canvas_ids if i not in html_ids)
    check(f"캔버스 내부 id 존재 ({len(canvas_ids)}개)", not missing_canvas, ",".join(missing_canvas))

    # ---------- 5. v3 layout requirements in CSS/HTML ----------
    check("좌측 리스트 기본 22% (.left-panel width: 22%)", bool(re.search(r"\.left-panel\s*\{[^}]*width:\s*22%", css, re.S)))
    check("좌측 접기(.left-panel.collapsed → display:none)", ".left-panel.collapsed" in css)
    check("리사이저 커서(col-resize)", "col-resize" in css)
    check("반응형 브레이크포인트 768px", re.search(r"max-width:\s*768px", css) is not None or "innerWidth <= 768" in read(os.path.join(SRC, "app.js")))
    check("모바일 프레임 390px", re.search(r"\.mobile-frame\s*\{[^}]*width:\s*390px", css, re.S) is not None)
    check("리스트 행 얇은 구조(30px)", re.search(r"\.row\s*\{[^}]*height:\s*30px", css, re.S) is not None)
    check("다크 차콜 배경 토큰(--bg)", "--bg: #101114" in css)
    check("보라 강조 토큰(--accent)", "--accent: #8b7cf6" in css)
    check("상단바 자연어 입력창(#nlp-input)", 'id="nlp-input"' in html)
    check("AI 알림 벨·배지(#bell-btn/#bell-badge)", 'id="bell-btn"' in html and 'id="bell-badge"' in html)
    check("질문함 컨테이너(#question-box)", 'id="question-box"' in html)
    check("모바일 뷰 컨테이너(#mobile-view)", 'id="mobile-view"' in html)
    check("엣지 메뉴(#edge-menu)", 'id="edge-menu"' in html)
    check("미니맵(#minimap-canvas)", 'id="minimap-canvas"' in html)
    check("통합 검색 오버레이(#search-overlay)", 'id="search-overlay"' in html)
    check("설정: 50개 프리셋 버튼", 'id="load-50"' in html and "loadPreset(50)" in read(os.path.join(SRC, "app.js")))
    check("설정: 100개 프리셋 버튼", 'id="load-100"' in html and "loadPreset(100)" in read(os.path.join(SRC, "app.js")))
    check("설정: 초기화 버튼", 'id="reset-default"' in html)
    check("설정: PC/모바일 미리보기 토글", 'id="toggle-mobile"' in html)
    check("보류 6옵션(1h/3h/tomorrow/custom/archive/dismiss) 렌더", all(s in read(os.path.join(SRC, "app.js")) for s in ['"1h"', '"3h"', '"tomorrow"', '"custom"', '"archive"', '"dismiss"']))
    check("알림 방식 3종(inapp/push/email)", all(s in read(os.path.join(SRC, "app.js")) for s in ['value="inapp"', 'value="push"', 'value="email"']))
    check("상단바·툴바 높이 토큰", "--topbar-h: 56px" in css and "--toolbar-h: 44px" in css)
    check("캔버스 SVG 엣지 레이어", 'id="edge-layer"' in html)

    # ---------- 6. contrast ----------
    tokens = dict(re.findall(r"(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6});", css))
    pairs = [
        ("본문 text / bg", "--text", "--bg", "text", 4.5),
        ("text / panel", "--text", "--panel", "text", 4.5),
        ("text / node", "--text", "--node", "text", 4.5),
        ("text-2 / panel", "--text-2", "--panel", "text", 4.5),
        ("text-2 / node", "--text-2", "--node", "text", 4.5),
        ("text-2 / top", "--text-2", "--top", "text", 4.5),
        ("muted / panel", "--muted", "--panel", "text", 4.5),
        ("muted / top", "--muted", "--top", "text", 4.5),
        ("muted / node", "--muted", "--node", "text", 4.5),
        ("faint / panel", "--faint", "--panel", "text", 4.5),
        ("accent-text / panel", "--accent-text", "--panel", "text", 4.5),
        ("accent-text / accent-soft", "--accent-text", "--accent-soft", "text", 4.5),
        ("accent-text / top", "--accent-text", "--top", "text", 4.5),
        ("on-accent / accent (버튼)", "--on-accent", "--accent", "text", 4.5),
        ("on-accent / accent-strong (hover)", "--on-accent", "--accent-strong", "text", 4.5),
        ("done 체크 / done", "#0c1a15", "--done", "text", 4.5),
        ("warn / warn-soft", "--warn", "--warn-soft", "text", 4.5),
        ("urgent / panel", "--urgent", "--panel", "text", 4.5),
        ("urgent / urgent-soft", "--urgent", "--urgent-soft", "text", 4.5),
        ("chip #ffc0c0 / urgent-soft", "#ffc0c0", "--urgent-soft", "text", 4.5),
        ("btn-danger #ffffff / #b23c43", "#ffffff", "#b23c43", "text", 4.5),
        ("text / fill (버튼)", "--text", "--fill", "text", 4.5),
        ("text-2 / panel-2", "--text-2", "--panel-2", "text", 4.5),
        ("node border / canvas", "--node-border", "--canvas", "ui", 3.0),
        ("node border / node", "--node-border", "--node", "ui", 3.0),
        ("toolbar 경계 line / top", "--line", "--top", "ui", 1.0),
        ("control / panel (체크박스 경계)", "--control", "--panel", "ui", 3.0),
        ("accent / panel (선택 경계)", "--accent", "--panel", "ui", 3.0),
        ("muted / canvas (그리드 대비 아님)", "--muted", "--canvas", "text", 4.5),
    ]
    contrast_rows = []
    for label, fgk, bgk, kind, minimum in pairs:
        fg = tokens.get(fgk, fgk)
        bg = tokens.get(bgk, bgk)
        if not fg or not bg:
            check(f"대비 토큰 존재: {label}", False, f"{fgk}={fg} {bgk}={bg}")
            continue
        ratio = contrast(fg, bg)
        ok = ratio >= minimum
        contrast_rows.append({"label": label, "fg": fg, "bg": bg, "ratio": ratio, "min": minimum, "kind": kind, "ok": ok})
        check(f"WCAG 대비 {label}: {ratio}:1 (≥{minimum})", ok, f"{fg} on {bg}")

    report = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total": len([r for r in results if "name" in r]),
        "failed": len([r for r in results if not r["ok"]]),
        "checks": results,
        "contrast": contrast_rows,
    }
    with open(os.path.join(HERE, "static_check_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    with open(os.path.join(HERE, "contrast_report.json"), "w", encoding="utf-8") as f:
        json.dump({"generatedAt": report["generatedAt"], "pairs": contrast_rows}, f, ensure_ascii=False, indent=2)

    for r in results:
        if not r["ok"]:
            print("  [FAIL]", r["name"], "←", r["detail"])
    print(f"정적 검사 {report['total']}개 · 실패 {report['failed']}개")
    print("대비 쌍:", sum(1 for c in contrast_rows if c["ok"]), "/", len(contrast_rows), "통과")
    for c in contrast_rows:
        print(f"   {'OK ' if c['ok'] else 'LOW'} {c['ratio']:>5}:1  {c['label']} ({c['fg']} on {c['bg']})")
    sys.exit(0 if report["failed"] == 0 else 2)


if __name__ == "__main__":
    main()
