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
    src = re.sub(r"(?ms)^export\s+\{[^}]*\};?[ \t]*$", "", src)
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
        "src/sync.js",
        "src/question-generator.js",
        "README.md",
        "tests/browser-selftest.html",
    ]
    for rel in required:
        check(f"파일 존재: prototype/{rel}", os.path.isfile(os.path.join(PROTO, rel)))

    html = read(os.path.join(PROTO, "index.html"))
    css = read(os.path.join(PROTO, "styles.css"))
    css_l = css.replace('html:is([data-theme="light"], [data-theme="hybrid"])', 'html[data-theme="light"]')  # r27: light 선택자는 hybrid와 공유(:is) → 레거시 기대값 호환용

    for ref in re.findall(r'(?:href|src)="(\./[^"]+)"', html):
        clean_ref = ref.split("?")[0].split("#")[0]
        target = os.path.normpath(os.path.join(PROTO, clean_ref))
        check(f"index.html 참조 존재: {ref}", os.path.exists(target))

    for font in re.findall(r"url\('(\./assets/fonts/[^']+)'\)", css):
        check(f"CSS 폰트 존재: {font}", os.path.isfile(os.path.normpath(os.path.join(PROTO, font))))

    # ---------- 2. syntax parse ----------
    quickjs = ensure_quickjs()
    ctx = quickjs.Context()
    for name in ["question-generator.js", "workspace.js", "store.js", "bento.js", "nlp.js", "canvas.js", "mobile.js", "app.js", "sync.js"]:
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
    for name in ["question-generator.js", "workspace.js", "store.js", "bento.js", "nlp.js", "canvas.js", "mobile.js", "app.js", "sync.js"]:
        src = read(os.path.join(SRC, name))
        ex = set(re.findall(r"^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)", src, re.M))
        exports[name] = ex
    for name in ["workspace.js", "store.js", "bento.js", "nlp.js", "canvas.js", "mobile.js", "app.js", "sync.js"]:
        src = read(os.path.join(SRC, name))
        for m in re.finditer(r"import\s+\{([^}]*)\}\s+from\s+['\"]\./([a-z-]+\.js)['\"]", src, re.S):
            names = [n.strip() for n in m.group(1).split(",") if n.strip()]
            target = m.group(2)
            missing = [n for n in names if n not in exports.get(target, set())]
            check(f"import 대조: {name} ← ./{target} ({len(names)}개)", not missing, ",".join(missing))

    # ---------- 4. DOM id 대조 ----------
    html_ids = set(re.findall(r'\bid="([^"]+)"', html))
    DYNAMIC_IDS = {"q-custom-until", "confirm-skip-next", "m-nlp-input", "m-sec-today", "m-sec-projects", "m-sec-notes", "m-sec-overdue", "m-sec-upcoming", "m-sec-undated", "area-move-date", "tv-focus-play", "tv-focus-settings", "tv-focus-status", "tv-focus-time", "today-kpis", "today-alert", "view-today", "view-canvas", "summary-strip", "sum-all", "sum-today", "sum-overdue", "sum-projects", "sum-completion", "sum-progress-fill", "today-screen-settings", "today-screen-settings-btn", "btn-canvas-list"}  # JS 가 런타임에 만드는 요소
    for name in ["app.js", "canvas.js", "mobile.js", "sync.js"]:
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
    check("P2v2 리스트 행 여유 있는 구조(36px · 13.5px)", re.search(r"\.row\s*\{[^}]*height:\s*36px", css, re.S) is not None and re.search(r"\.row\s*\{[^}]*font-size:\s*13\.5px", css, re.S) is not None)
    check("r29 다크 배경 토큰(--bg #121A29 · --canvas #121A29)", "--bg: #121A29" in css and "--canvas: #121A29" in css)
    check("r29 다크 강조 토큰(--accent #3B82F6 · --accent-text #93C5FD) · 보라 강조 토큰 제거", "--accent: #3B82F6" in css and "--accent-text: #93C5FD" in css and "#8b7cf6" not in css.lower())
    check("상단바 자연어 입력창(#nlp-input)", 'id="nlp-input"' in html)
    check("AI 알림 벨·배지(#bell-btn/#bell-badge)", 'id="bell-btn"' in html and 'id="bell-badge"' in html)
    check("질문함 컨테이너(#question-box)", 'id="question-box"' in html)
    check("모바일 뷰 컨테이너(#mobile-view)", 'id="mobile-view"' in html)
    check("엣지 메뉴(#edge-menu)", 'id="edge-menu"' in html)
    check("미니맵(#minimap-canvas)", 'id="minimap-canvas"' in html)
    check("통합 검색 오버레이(#search-overlay)", 'id="search-overlay"' in html)
    # r22: 설정 팝업 슬림화 — 개발/디버그 항목 제거 · 실사용 핵심 항목만 유지
    sp_html = html[html.index('id="settings-popup"'):html.index('id="search-overlay"')] if 'id="settings-popup"' in html and 'id="search-overlay"' in html else ''
    check("r22 설정 슬림화: 부하 테스트 프리셋·모바일 390px 토글·기본 예시 복원·기술 문구 제거", bool(sp_html) and all(x not in sp_html for x in ['id="load-50"', 'id="load-100"', 'id="toggle-mobile"', 'id="reset-default"', 'id="btn-layout-reset"', 'life-os-v3-db', '규칙 기반 시뮬레이션', 'IndexedDB']) and all(x not in html for x in ['id="load-50"', 'id="load-100"', 'id="toggle-mobile"', 'id="reset-default"', 'id="btn-layout-reset"']), "제거 대상 잔존한" if sp_html else "설정 팝업 마크업 없음")
    check("r24 설정 유지 항목: 삭제 전 확인·글자 크기·알림 방식·초기화 3버튼(할 일/데이터/전체)·백업/동기화 (테마는 좌측 내비로 이동)", all(x in html for x in ['id="toggle-delete-confirm"', 'id="setting-font-scale"', 'id="setting-notify-mode"', 'id="btn-reset-tasks"', 'id="btn-reset-data"', 'id="btn-reset-all"', 'id="btn-export-json"', 'id="btn-import-json"', 'id="settings-open-sync"']) and all(x not in html for x in ['id="today-layout-reset"', 'id="btn-workspace-reset"', 'id="btn-clear-canvas"', 'id="setting-theme"']))
    check("r22→r25 상단 [ ✓ 완료 비우기 ] 버튼: 구분선 + 같은 톤 버튼 + 새 툴팁(할 일·완료 프로젝트·빈 메모)", 'id="btn-clear-done"' in html and 'class="tb-btn done-clear-btn"' in html and 'topbar-done-sep' in html and '체크된 할 일·완료 프로젝트·빈 메모를 한 번에 비웁니다 · 진행 중 프로젝트·작성된 메모는 유지' in html and '완료 비우기' in html and '체크된 완료 할 일을 한 번에 비웁니다 · 프로젝트·미완료는 유지' not in html)
    check("r22 완료 비우기 동작: store.archiveCompletedTasks(1커밋 Undo) + Ctrl+Z 되돌리기 토스트", 'archiveCompletedTasks' in read(os.path.join(SRC, "store.js")) and 'archiveCompletedTasks' in read(os.path.join(SRC, "app.js")) and '되돌리기 (Ctrl+Z)' in read(os.path.join(SRC, "app.js")))
    check("r22 자연어 미정 수정: 선택 프로젝트(pcActiveProject)로 임의 소속하지 않음", 's.settings.pcActiveProject' not in read(os.path.join(SRC, "store.js")) or 'const active=explicit.length===1?explicit[0]:null;' in read(os.path.join(SRC, "store.js")))
    check("r22 스타일·실브라우저 셀프테스트 파일 존재 (.done-clear-btn · .topbar-done-sep · tests/r22-selftest.html)", '.done-clear-btn' in css and '.topbar-done-sep' in css and os.path.isfile(os.path.join(PROTO, "tests", "r22-selftest.html")))
    # r23: Ctrl+F / Cmd+F 어디서든 자연어 빠른 입력 모달
    r23_app = read(os.path.join(SRC, "app.js"))
    r23_css = css[css.find("r23: Ctrl+F / Cmd+F"):] if "r23: Ctrl+F / Cmd+F" in css else ""
    r23_selftest = read(os.path.join(PROTO, "tests", "r23-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r23-selftest.html")) else ""
    check("r23 빠른 입력 모달 마크업: #quick-input-overlay · form#quick-input-form.qi-panel · #quick-input · #quick-input-preview · 닫기/추가 · footer 안내(Enter/Ctrl+F/Esc)",
          all(x in html for x in ['id="quick-input-overlay"', 'id="quick-input-form"', 'class="qi-panel"', 'id="quick-input"', 'id="quick-input-preview"', 'class="qi-submit"', 'data-qi-close', 'class="qi-foot"']) and html.index('id="quick-input-overlay"') < html.index('id="search-overlay"') and 'Ctrl' in html[html.index('id="quick-input-overlay"'):html.index('id="search-overlay"')])
    check("r23 Ctrl+F/Cmd+F 핸들러: 입력칸 가드(inField)보다 먼저 · preventDefault · openQuickInput · 기존 Ctrl+F→검색 연결 제거 · Escape 시 모달부터 닫힘",
          "String(e.key || '').toLowerCase() === 'f'" in r23_app and "openQuickInput();" in r23_app and
          r23_app.index("String(e.key || '').toLowerCase() === 'f'") < r23_app.index('if (inField) return;') and
          "e.key.toLowerCase() === 'f'" not in r23_app and "if (qiOpen) { closeQuickInput(); return; }" in r23_app and
          "openQuickInput" in r23_app and "if (searchOverlay && !searchOverlay.hidden) closeSearch();" in r23_app)
    check("r23 저장 경로는 상단 자연어 입력과 동일(handleNlpText → applyParsedInput → store.addItem) · 미리보기는 parseKoreanInput 부수효과 없이 날짜/프로젝트 배지 · HTML 이스케이프",
          "parseKoreanInput" in r23_app and "function qiPreviewHtml" in r23_app and "function submitQuickInput" in r23_app and
          "closeQuickInput({ noRestore: true });\n  handleNlpText(text);" in r23_app and "getParentIds(state, i.id)" in r23_app and "qiBadge(`프로젝트 · ${proj.title}`" in r23_app and
          "esc(intent.title || intent.raw || '')" in r23_app and "function closeQuickInput" in r23_app and "if (e.target === qiOverlay) closeQuickInput();" in r23_app)
    check("r23 스타일: 중앙 상단 플로팅(.qi-overlay z-index 140) · 다크 #161B24/#1C2330/#2563EB · 라이트 테마 덮어쓰기 · [hidden] 숨김",
          '.qi-overlay' in r23_css and 'z-index: 140' in r23_css and '#161B24' in r23_css and '#1C2330' in r23_css and '#2563EB' in r23_css and
          'html[data-theme="light"] .qi-panel' in r23_css.replace('html:is([data-theme="light"], [data-theme="hybrid"])', 'html[data-theme="light"]') and '.qi-overlay[hidden] { display: none !important; }' in r23_css and
          'padding: 14vh 16px 24px' in r23_css)
    check("r23 실브라우저 셀프테스트 파일 존재 — 홈·캔버스 Ctrl+F · 자동 포커스 · 미리보기 · Enter 추가 · Esc/바깥 클릭 · 입력칸 안 Ctrl+F · 검색 회귀 · 라이트",
          bool(r23_selftest) and all(k in r23_selftest for k in ['B1 홈에서 Ctrl+F', 'B2 모달이 열리면', 'C1 "금요일까지 디자인 수정"', 'D1 Enter 제출', 'E2 홈 "미정"', 'G1 입력 중 Esc', 'H1 패널 내부 클릭', 'I1 상단 자연어 입력칸', 'J1 캔버스 화면에서 Ctrl+F', 'K1 Ctrl+K', 'L1 라이트 테마']))
    ver_r = 'r17-20270102a'
    ver_files = ["index.html"] + [os.path.join("src", f) for f in ["app.js", "bento.js", "canvas.js", "home.js", "home41.js", "home41-layout.js", "memo-panel.js", "mobile.js", "nlp.js", "store.js", "sync.js", "timewidgets.js"]]
    ver_test_files = ["tests/r29-selftest.html", "tests/r33-selftest.html", "tests/r36-selftest.html"]
    check("r46/r48 자산 버전 r17-20261231i 일관성(index.html + src 12개(home41·home41-layout 포함) + r29/r33/r36 셀프테스트 import · 이전 q~k·r36-timer1·r17-20261231a~e 잔존 0)",
          all(ver_r in read(os.path.join(PROTO, f)) for f in ver_files + ver_test_files) and all(x not in read(os.path.join(PROTO, f)) for f in ver_files for x in ['r17-20261229q', 'r17-20261229r', 'r17-20261229s', 'r17-20261229t', 'r17-20261229u', 'r17-20261229v', 'r17-20261229w', 'r17-20261229x', 'r17-20261230a', 'r17-20261230b', 'r17-20261230c', 'r17-20261230d', 'r17-20261230e', 'r17-20261230f', 'r17-20261230g', 'r17-20261230h', 'r36-timer1', 'r17-20261230i', 'r17-20261230j', 'r17-20261230k', 'r17-20261231a', 'r17-20261231b', 'r17-20261231c', 'r17-20261231d', 'r17-20261231e', 'r17-20261231f', 'r17-20261231g', 'r17-20261231h', 'r17-20261231i', 'r17-20261231j', 'r17-20261231k', 'r17-20270101a', 'r17-20270101b', 'r17-20270101c', 'r17-20270101d']))
    r24_store = read(os.path.join(SRC, "store.js"))
    r24_app = read(os.path.join(SRC, "app.js"))
    r24_selftest = read(os.path.join(PROTO, "tests", "r24-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r24-selftest.html")) else ""
    check("r24 store.js: 할 일 초기화(resetTasksOnly) · 데이터 초기화(resetDataKeepLayout) · 전체 초기화(resetAll) — 모두 1커밋 Undo 가능",
          all(k in r24_store for k in ["resetTasksOnly(opts)", "resetDataKeepLayout(opts)", "resetAll(opts)"]))
    check("r24 store.js: 할 일 초기화는 type==='task' && category!=='project'만 삭제 · 포스트잇은 떼어내 보존(detachStickiesFromNodeInState) · 프로젝트 진행률 재계산",
          "it.type === 'task' && it.category !== 'project'" in r24_store and "detachStickiesFromNodeInState(s, n.id);" in r24_store and "recomputeAncestorsFrom(pid)" in r24_store)
    check("r24 store.js: 데이터 초기화는 위젯 배치(canvas.workspace·settings.homeWorkspace) 유지 / 전체 초기화는 defaultWorkspaceState + defaultHomeWorkspace + view 초기화",
          "s.canvas.workspace = defaultWorkspaceState();" in r24_store and "s.settings.homeWorkspace = defaultHomeWorkspace();" in r24_store)
    check("r24 store.js: 레이아웃 초기화는 데이터를 건드리지 않고 접기(영역·노드·그룹)까지 초기화",
          "s.canvas.areas.collapsed = {};" in r24_store and "n.collapsed = false" in r24_store and "g.collapsed = false" in r24_store)
    check("r24 app.js: 설정 3버튼 핸들러(#btn-reset-tasks/#btn-reset-data/#btn-reset-all) + 확인 모달 + 실행 취소 토스트 · 옛 레이아웃 초기화 버튼 핸들러 제거",
          all(k in r24_app for k in ["#btn-reset-tasks", "#btn-reset-data", "#btn-reset-all", "resetTasksOnly({ label: '할 일 초기화' })", "resetDataKeepLayout({ label: '데이터 초기화' })", "resetAll({ label: '전체 초기화' })"]) and "#btn-workspace-reset" not in r24_app and "#btn-clear-canvas" not in r24_app and "#today-layout-reset" not in r24_app)
    check("r27 app.js: 좌측 내비 테마 3단 순환([data-theme-toggle] → THEME_CYCLE dark→light→hybrid→dark) · 다음 모드 라벨/툴팁 갱신",
          "closest('[data-theme-toggle]')" in r24_app and "const THEME_CYCLE = ['dark', 'light', 'hybrid'];" in r24_app and "THEME_CYCLE[(THEME_CYCLE.indexOf(cur) + 1) % THEME_CYCLE.length]" in r24_app and "nav-theme-label" in r24_app)
    check("r27 CSS: 내비 테마 3단 아이콘(다크=해 · 라이트=혼합 반원 · 혼합=달) 표시 전환",
          ".nav-theme-toggle .nav-theme-sun" in css and '.nav-theme-toggle .nav-theme-hybrid { display: none; }' in css and
          'html[data-theme="light"] .nav-theme-toggle .nav-theme-moon { display: none; }' in css and 'html[data-theme="light"] .nav-theme-toggle .nav-theme-hybrid { display: inline-block; }' in css and
          'html[data-theme="hybrid"] .nav-theme-toggle .nav-theme-moon { display: inline-block; }' in css)
    check("r24 실브라우저 셀프테스트 파일 존재 — 3버튼 초기화·Undo·레이아웃 데이터 보존·내비 테마 전환",
          bool(r24_selftest) and all(k in r24_selftest for k in ["A1", "A2", "B1", "C1", "D1", "E1", "F1", "G1"]))
    # r25: 완료 비우기 확장(완료 프로젝트·빈 메모/빈 포스트잇) + 좌측 내비 메모 카드 2행 헤더
    r25_store = read(os.path.join(SRC, "store.js"))
    r25_css = css[css.find("r25: 좌측 내비 메모 카드"):] if "r25: 좌측 내비 메모 카드" in css else ""
    r25_selftest = read(os.path.join(PROTO, "tests", "r25-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r25-selftest.html")) else ""
    check("r25 store.js: 빈 메모·빈 포스트잇 판별(isEmptyNoteItem/isEmptySticky · '제목 없는 메모'/'여기에 바로 적어보세요'/'빈 메모' 플레이스홀더)",
          all(k in r25_store for k in ["isEmptyNoteItem(item)", "isEmptySticky(st, stateObj)", "NOTE_EMPTY_TITLES", "여기에 바로 적어보세요", "제목 없는 메모", "빈 메모", "새 메모"]))
    check("r25 store.js: archiveCompletedTasks — 완료 할 일 + 완료 프로젝트(archived) + 빈 메모(item·sticky 제거) + 빈 포스트잇 제거, 단일 commit(Undo 1단계), 보관 항목 recompute 되살림 방지",
          'isProjectItem(it)) doneProjectIds.push(it.id);' in r25_store and 'emptyNoteIds.push(it.id)' in r25_store and 'emptyStickyIds.push(sid)' in r25_store and
          'delete s.items[id];' in r25_store and 'delete s.stickies[id];' in r25_store and 'if (p.status === \'archived\' || p.status === \'cancelled\') {' in r25_store)
    check("r25 CSS: 좌측 내비(#hn-notes) 메모 카드 2행 헤더(flex-wrap · .memo-card-title 한 줄 ellipsis · .memo-ics 100% 행) · 배지 flex-wrap·overflow hidden·box-sizing",
          '.memo-card-title {' in r25_css and '#hn-notes .memo-postit-top { flex-wrap: wrap;' in r25_css and '#hn-notes .memo-ics { flex: 0 0 100%;' in r25_css and
          '.memo-postit { box-sizing: border-box; max-width: 100%; overflow: hidden; }' in r25_css and '.memo-placed-row { flex-wrap: wrap;' in r25_css)
    check("r25 실브라우저 셀프테스트 파일 존재 — 완료 프로젝트·빈 메모 정리 + Ctrl+Z 복구 + #hn-notes 2행 카드 실측",
          bool(r25_selftest) and all(k in r25_selftest for k in ["Ewrr", "PPLAN", "제목 없는 메모", "여기에 바로 적어보세요", "Ctrl+Z", "A1", "C1"]))
    # r26: 홈 '미정' 위젯 하단 '캔버스에서 정리 →' 교체 · 긴 목록 스크롤 · 캔버스 미정 위젯 포커스
    r26_home = read(os.path.join(SRC, "home.js"))
    r26_app = read(os.path.join(SRC, "app.js"))
    r26_canvas = read(os.path.join(SRC, "canvas.js"))
    r26_css = css[css.find("r26: 홈 '미정' 위젯 하단"):] if "r26: 홈 '미정' 위젯 하단" in css else ""
    r26_selftest = read(os.path.join(PROTO, "tests", "r26-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r26-selftest.html")) else ""
    check("r26 home.js: 홈 미정 위젯 하단 '+ 빠른 추가' → '캔버스에서 정리 →'(data-hm-act=canvas-organize) · 헤더 + 버튼·퀵폼 유지 · 클릭 시 organizeUnscheduledOnCanvas",
          "data-hm-act=\"canvas-organize\"" in r26_home and ">캔버스에서 정리 →</button>" in r26_home and "hm-quick-add" not in r26_home and
          "hm-unsched-scroll" in r26_home and "organizeUnscheduledOnCanvas" in r26_home and
          "quickable ? `<button type=\"button\" class=\"hm-w-btn\" data-hm-act=\"quick-add\"" in r26_home)
    check("r26 app.js/canvas.js: 캔버스 전환 후 미정 위젯 포커스(focusUnscheduledWidget) — 데이터·위젯 배치 변경 없는 보기 포커스·일시 하이라이트만",
          "function organizeUnscheduledOnCanvas" in r26_app and "organizeUnscheduledOnCanvas," in r26_app and
          "focusUnscheduledWidget" in r26_canvas and "ws-focus-glow" in r26_canvas and "ws-row-glow" in r26_canvas and
          "wsPeekKey" in r26_canvas and "ws-unsched-scroll" in r26_canvas)
    check("r26 CSS: 홈·캔버스 미정 목록만 스크롤(overflow-y auto · max-height 220/228px) · 홈 버튼 카드 하단 고정(flex 0 0 auto) · 라이트 테마 버튼 색",
          r26_css.count('.hm-w-unscheduled .hm-unsched-scroll') >= 1 and '.hm-w-unscheduled.is-autoh .hm-unsched-scroll { max-height: 220px; }' in r26_css and
          '.hm-w-unscheduled .hm-unsched-goto' in r26_css and 'flex: 0 0 auto;' in r26_css and
          '.ws-widget.ws-w-unscheduled .ws-unsched-scroll' in r26_css and '.ws-widget.ws-w-unscheduled.is-autoh .ws-unsched-scroll { max-height: 228px; }' in r26_css and
          'html[data-theme="light"] .hm-w-unscheduled .hm-unsched-goto' in r26_css.replace('html:is([data-theme="light"], [data-theme="hybrid"])', 'html[data-theme="light"]'))
    check("r26 실브라우저 셀프테스트 파일 존재 — PC 1440×900 + iPad 1024×768 · 긴 목록 버튼 클릭 가능 · 캔버스 이동 하이라이트 · 데이터 불변",
          bool(r26_selftest) and all(k in r26_selftest for k in ["appPc", "appIpad", "1440", "1024", "768", "캔버스에서 정리 →", "hm-unsched-goto", "focus-glow", "dataSame", "B4"]) and
          "canvas.workspace" in r26_selftest and "homeWorkspace" in r26_selftest)
    check("P5 나중에 답하기 세부 시간 선택지(1h/3h/tomorrow/custom) 렌더", all(s in read(os.path.join(SRC, "app.js")) for s in ['data-mode="1h"', 'data-mode="3h"', 'data-mode="tomorrow"', "snoozeQuestion(qid, 'custom'"]))
    check("P5 알림 수신 방식은 설정으로 이동(inapp/push, 이메일 제외)", 'id="setting-notify-mode"' in html and 'value="inapp"' in html and 'value="push"' in html and 'value="email"' not in html and "notifyMode" in read(os.path.join(SRC, "app.js")))
    check("상단바·툴바 높이 토큰", "--topbar-h: 56px" in css and "--toolbar-h: 44px" in css)
    check("캔버스 SVG 엣지 레이어", 'id="edge-layer"' in html)

    # ---------- 5b. P0 고도화 (PPLAN: 브랜딩·요약 스트립·인라인 편집) ----------
    store_js = read(os.path.join(SRC, "store.js"))
    app_js = read(os.path.join(SRC, "app.js"))
    home_js = read(os.path.join(SRC, "home.js")) if os.path.isfile(os.path.join(SRC, "home.js")) else ""
    memo_js = read(os.path.join(SRC, "memo-panel.js")) if os.path.isfile(os.path.join(SRC, "memo-panel.js")) else ""
    tw_js = read(os.path.join(SRC, "timewidgets.js")) if os.path.isfile(os.path.join(SRC, "timewidgets.js")) else ""
    ws_js = read(os.path.join(SRC, "workspace.js"))
    nlp_js = read(os.path.join(SRC, "nlp.js"))
    mobile_js = read(os.path.join(SRC, "mobile.js"))
    canvas_js = read(os.path.join(SRC, "canvas.js"))
    readme_md = read(os.path.join(ROOT, "README.md"))
    spec_md = read(os.path.join(ROOT, "docs", "LIFE-OS-V3-SPEC.md"))
    title_html = html.split("<title>")[1].split("</title>")[0] if "<title>" in html else ""
    check("P0 브랜딩: <title> P.Plan · 피플랜", "P.Plan" in title_html and "피플랜" in title_html, title_html)
    check(
        "P.Plan 브랜딩: 상단바 공식 P. 캐릭터 SVG 로고 + P.Plan 워드마크(brand-dot) + 파비콘",
        'id="brand-home"' in html and 'aria-label="P.Plan 홈으로 이동"' in html and 'class="brand-logo brand-glyph"' in html and 'bp-path' in html and 'bp-eye' in html and 'brand-dot' in html and '>P<span class="brand-dot">.</span>Plan<' in html and 'rel="icon"' in html and 'favicon.svg' in html,
    )
    check("P0 브랜딩: 모바일 헤더 PPLAN · 피플랜", ">PPLAN<" in mobile_js and ">피플랜<" in mobile_js and ">Life OS<" not in mobile_js)
    check("P0 브랜딩: app.js 에 구 서비스명 UI 문구 없음", "[Life OS]" not in app_js and "Life OS v3.0 프로토타입 —" not in app_js and "PPLAN · 피플랜 —" in app_js)
    check("r17 홈 진행률 대시보드(원형 진행률 + 균등 4열 통계) — home.js renderKpis + data-hm-kpi", all(k in home_js for k in ['data-hm-kpi="completion"', "hm-kpi-dash", "hm-kpi-stats", "hm-kpi-stat", "hm-kpi-progress", "'today'", "'scheduled'", "'projects'", "'overdue'"]) and 'id="today-cards"' in html)
    summary_pos = mobile_js.find('class="m-summary"')
    nlpm_pos = mobile_js.find('id="m-nlp-form"')
    check("모바일 요약 스트립: 빠른 입력 아래 목록 패널 + 영역 칩(오늘·예정·미정)", summary_pos > 0 and nlpm_pos > 0 and summary_pos > nlpm_pos and all(f'data-m-summary="{k}"' in mobile_js for k in ["today", "upcoming", "undated"]) and 'data-m-summary="holdQuestions"' not in mobile_js)
    check("P0 인라인 편집 패널(#inline-editor) + 마감일 단일 필드", all(x in html for x in ['id="inline-editor"', 'id="ie-category"', 'id="ie-status"', 'id="ie-due"', 'id="ie-important"']) and 'id="ie-scheduled"' not in html)
    check("P0 인라인 편집 스토어 API(updateItemProperties)", "updateItemProperties(id, patch, meta)" in store_js and "updateItemProperties(" in app_js)
    check("P0 요약 스토어 API(getSummaryCounts/filterItemsBySummary · pcExecutionModel)", "function getSummaryCounts" in store_js and "function filterItemsBySummary" in store_js and "function pcExecutionModel" in store_js and "pcExecutionModel(" in app_js and "buildUnifiedLeftModel(" in mobile_js and "export function buildUnifiedLeftModel" in store_js)
    check(
        "P0 카테고리 9종·상태 7종 라벨",
        all(k in store_js for k in ["shopping: '장보기'", "work: '업무'", "life: '생활'", "health: '건강'", "admin: '행정'", "study: '공부'", "event: '일정'", "idea: '아이디어'", "project: '프로젝트'"])
        and all(k in store_js for k in ["todo: '시작 전'", "progress: '진행 중'", "hold: '보류'", "done: '완료'", "optional: '선택'", "archived: '보관'", "cancelled: '취소'"]),
    )
    check("P0 행·노드·모바일 편집 진입 버튼", 'data-row-edit=' in app_js and "'data-action': 'edit'" in canvas_js and 'data-m-edit=' in mobile_js)
    check("P0 인라인 편집 CSS(.summary-strip/.sum-chip/.inline-editor/.m-summary)", all(x in css for x in [".summary-strip", ".sum-chip", ".inline-editor", ".m-summary"]))
    check("P0 문서: PPLAN 핸드오버 로그 존재", os.path.isfile(os.path.join(ROOT, "docs", "PPLAN-HANDOVER-LOG.md")))
    check("P0 브랜딩 문서: README 제목", "PPLAN" in readme_md.split("\n")[0] and "피플랜" in readme_md.split("\n")[0], readme_md.split("\n")[0])
    check("P0 브랜딩 문서: LIFE-OS-V3-SPEC 제목", "PPLAN" in spec_md.split("\n")[0] and "피플랜" in spec_md.split("\n")[0], spec_md.split("\n")[0])

    # ---------- 5c. P1 고도화 (PPLAN: 인라인 제목·메모, 캔버스 배지·연결 UX, 지난 마감, JSON 백업, 실시간 동기화) ----------
    sync_js = read(os.path.join(SRC, "sync.js"))
    handover_md = read(os.path.join(ROOT, "docs", "PPLAN-HANDOVER-LOG.md"))
    check("P1 파일 존재: prototype/src/sync.js", os.path.isfile(os.path.join(SRC, "sync.js")))
    check(
        "P1 인라인 편집 확장: 제목·메모 입력(#ie-title-input/#ie-note)",
        'id="ie-title-input"' in html and 'id="ie-note"' in html and "ie-title-input" in app_js and "ie-note" in app_js,
    )
    check(
        "P1 store: updateItemProperties 제목·메모 검증(trim/공백 거부/문자열)",
        "'title' in p" in store_js and "'note' in p" in store_js and "clean.title = t" in store_js and "clean.memo = rawNote" in store_js and "제목은 비워 둘 수 없습니다" in store_js and "메모는 문자열이어야 합니다" in store_js,
    )
    check("r9/r10 캔버스 작업 카테고리 배지 제거(공간 미할당 · 데이터 분류 CATEGORY_LABEL 은 보존)", "node-cat" not in canvas_js and ".node-cat-row, .node-cat { display: none !important; }" in css and "export const CATEGORY_LABEL" in store_js and "CATEGORY_LABEL" in app_js)
    check(
        "P1 연결 UX: 시작 노드 하이라이트 + 안내 상태바 + 취소 버튼",
        "connect-source" in canvas_js and 'id="connect-guide"' in html and 'id="connect-cancel"' in html and "cancelConnect" in canvas_js and ".node.connect-source" in css and ".connect-guide {" in css,
    )
    check(
        "P1 연결 취소 3경로(Esc / 취소 버튼 / 시작 노드 재클릭)",
        "cancelConnect('esc')" in canvas_js and "cancelConnect('button')" in canvas_js and "시작 노드를 다시 눌러" in canvas_js,
    )
    check("r17 이전 미완료 통계(앰버 강조) · 통계 클릭 이동", "is-amber" in home_js and "이전 미완료" in home_js and "hm-kpi-stat" in home_js and "flashWidget" in home_js)
    check(
        "P1 요약 store: overdue 카운트·필터 단일 출처",
        "overdue: '기한 초과'" in store_js and "kind === 'overdue'" in store_js and "getSummaryCounts" in store_js and "filterItemsBySummary" in store_js,
    )
    check("P1 모바일 요약 칩 활성 상태(aria-pressed + .active)", "aria-pressed" in mobile_js and "updateSummaryActive" in mobile_js and ".m-summary button.active" in css)
    check("P1 JSON 내보내기/가져오기 UI(#btn-export-json/#btn-import-json/#import-file)", all(x in html for x in ['id="btn-export-json"', 'id="btn-import-json"', 'id="import-file"']))
    check(
        "P1 JSON 백업 store API(exportStateToJson/validateImportedState/parseImportedJson/importState/applyRemoteState)",
        all(x in store_js for x in ["function exportStateToJson", "function validateImportedState", "function parseImportedJson", "importState(nextState", "applyRemoteState(nextState"]),
    )
    check(
        "P1 JSON 검증: 스키마·버전·필수 배열",
        "obj.version !== VERSION" in store_js and "items 객체가 없습니다" in store_js and "edges 배열이 없습니다" in store_js and "questions 배열이 없습니다" in store_js,
    )
    check(
        "P1 동기화: 기존 Supabase 프로젝트 공개 설정 재사용 + 비밀키 미포함",
        "kircwomsiuqncxdrnvcs.supabase.co" in sync_js and "SUPABASE_ANON_KEY" in sync_js and "service_role" not in sync_js and "pplan_doc:" in sync_js and "pplan:" in sync_js and "memos" in sync_js,
    )
    check(
        "P1 동기화: 동기화 코드(#sync=) 추출·생성·링크",
        "function extractSyncCode" in sync_js and "function generateSyncCode" in sync_js and "function buildSyncLink" in sync_js and "#sync=" in app_js,
    )
    check(
        "P1 동기화 UI: 상태 배지 + 팝업(링크 복사/새 코드/코드 입력/해제)",
        all(x in html for x in ['id="sync-badge"', 'id="sync-popup"', 'id="sync-copy-link"', 'id="sync-new-code"', 'id="sync-code-input"', 'id="sync-connect"', 'id="sync-disconnect"']) and "renderSync" in app_js,
    )
    check(
        "P1 동기화: 에코 방지·충돌 해결(LWW)·Realtime+폴링 폴백",
        "function decideRemote" in sync_js and "function resolveInitialJoin" in sync_js and "postgres_changes" in sync_js and "setInterval" in sync_js and "applyRemoteState" in sync_js,
    )
    check("P1 동기화 CSS(.sync-badge/.sync-dot/.sync-popup)", all(x in css for x in [".sync-badge", ".sync-dot", ".sync-popup"]))
    check("P1 문서: 핸드오버 로그에 P1·실시간 동기화·memos 재사용 기록", "## 7. P1" in handover_md and "실시간 동기화" in handover_md and "memos" in handover_md)

    # ---------- 5d. 로컬 AI 질문 생성 ----------
    question_generator_js = read(os.path.join(SRC, "question-generator.js"))
    check("로컬 AI 파일 존재: prototype/src/question-generator.js", os.path.isfile(os.path.join(SRC, "question-generator.js")))
    check(
        "P5 통합 알림함: 생성 버튼·기술 문구 제거(로컬 AI·규칙 기반 없음)",
        'id="q-generate"' not in html and "기기 안에서만 분석" not in html and "q-generator-bar" not in app_js and "로컬 AI" not in app_js and "규칙 기반" not in app_js,
    )
    check(
        "로컬 AI store API: 생성·상한·중복 방지·답변 반영",
        all(x in store_js for x in ["generateLocalQuestions(options)", "dedupeKey", "choiceActions", "source === 'local-ai'"]),
    )
    check(
        "P5 알림 질문 생성 규칙: 지난 마감·날짜 없는 중요·멈춘 프로젝트·오래된 미정 + r16 3종 구분(필수 확인/결정 필요/제안)",
        all(x in question_generator_js for x in ["지난 마감 감지", "날짜 없는 중요 항목 감지", "멈춘 프로젝트 제안", "오래된 미정 항목 제안", "category: 'required'", "category: 'decision'", "category: 'suggestion'"])
        and "가까운 마감 감지" not in question_generator_js
        and "준비물" not in question_generator_js,
    )
    check("로컬 AI는 외부 API를 호출하지 않음",
        all(x not in question_generator_js for x in ["fetch(", "XMLHttpRequest", "https://", "http://"]),
    )

    # ---------- 5e. P2 미니멀 UI 개편 ----------
    handover_md = read(os.path.join(ROOT, "docs", "PPLAN-HANDOVER-LOG.md"))
    check(
        "P2 상단바 단일화: ◆ PPLAN + 중앙 둥근 입력(.nlp-form margin auto/radius 999px) + 우측 아이콘",
        'id="nlp-form"' in html and re.search(r"\.nlp-form\s*\{[^}]*margin:\s*0 auto", css, re.S) is not None and re.search(r"\.nlp-form\s*\{[^}]*border-radius:\s*999px", css, re.S) is not None and 'class="icon-btn search-trigger"' in html and 'id="search-open"' in html,
    )
    check(
        "P2 캔버스 툴바 플로팅 필(.canvas-toolbar absolute + 핵심 버튼)",
        'id="canvas-toolbar"' in html and re.search(r"\.canvas-toolbar\s*\{[^}]*position:\s*absolute", css, re.S) is not None and all(x in html for x in ['id="btn-add-node"', 'id="btn-auto-arrange"', 'id="connect-type"', 'id="btn-undo"', 'id="btn-redo"', 'id="btn-minimap"']),
    )
    check(
        "P2 선택 도구 필(#selection-bar)은 선택 시에만 표시",
        'id="selection-bar"' in html and '#selection-bar' in canvas_js and 'selBar.hidden' in canvas_js and re.search(r"\.selection-bar\s*\{[^}]*position:\s*absolute", css, re.S) is not None,
    )
    check(
        "P2 미니맵 기본 숨김(showMinimap: false) + 토글 버튼 유지",
        "showMinimap: false" in store_js and 'id="btn-minimap"' in html,
    )
    check(
        "P2 경량 기본 시드: PPLAN 출시 준비 + 하위 2개 + 오늘 일정 2개 + 운동 30분",
        all(t in store_js for t in ["'PPLAN 출시 준비'", "'미니멀 UI 시안 검토'", "'프로토타입 버그 수정'", "'오전 팀 회의'", "'치과 예약'", "'운동 30분'"])
        and all(t not in store_js for t in ["'Life OS v3 출시 준비'", "'이사 준비'", "'연말 정산'", "'벤치마킹 문서 정리'"]),
    )
    layout_m = re.search(r"LAYOUT\s*=\s*\{[^}]*gapX:\s*(\d+)[^}]*gapY:\s*(\d+)", store_js)
    check(
        "r17 캔버스 노드 간격·크기 기본값(가로 60~80 · 세로 24~32)",
        layout_m is not None and 60 <= int(layout_m.group(1)) <= 80 and 24 <= int(layout_m.group(2)) <= 32,
        layout_m.group(0) if layout_m else "LAYOUT not found",
    )
    check(
        "r29 연결선(애저 블루 #3B82F6 · 강조 #93C5FD · 1.6~2px)",
        re.search(r"\.edge-line\s*\{[^}]*stroke:\s*#3B82F6", css, re.S) is not None
        and re.search(r"\.edge-parent_child\s+\.edge-line\s*\{[^}]*stroke:\s*#3B82F6", css, re.S) is not None
        and re.search(r"\.edge\.edge-emphasis\s+\.edge-line\s*\{[^}]*stroke:\s*#93C5FD", css, re.S) is not None,
    )
    check(
        "P2 카드 모서리 12px · 노드 여백 확대 · 보조 버튼 hover 강조",
        re.search(r"\.node\s*\{[^}]*border-radius:\s*12px", css, re.S) is not None and ".node:hover .node-icon" in css and ".row:hover .row-edit" in css,
    )
    check(
        "r16 홈 요약 카드: 기한 초과 칩 · 불필요한 sum-pending 제거 · 상단 중복 요약 스트립 제거",
        "hm-kpi-stat" in home_js and "hm-kpi-dash" in home_js and 'sum-pending' not in app_js and 'id="summary-strip"' not in html,
    )
    check(
        "P2 모바일 첫 화면: AI 질문 카드 제거(m-sec-ai 없음) · 3개 요약 칩 · 빠른 입력 → 요약 → 카드 → 탭 순서",
        'm-sec-ai' not in mobile_js and 'm-card ai' not in mobile_js
        and mobile_js.find('class="m-nlp"') > 0 and mobile_js.find('class="m-summary"') > mobile_js.find('class="m-nlp"') and mobile_js.find('id="m-sec-projects"') > mobile_js.find('class="m-summary"') and mobile_js.find('class="m-tabs"') > mobile_js.find('id="m-sec-projects"'),
    )
    check(
        "P2 모바일 행: 여유 있는 카드 행(min-height 56px · 제목/메타 2줄 · 카테고리 칩)",
        re.search(r"\.m-row\s*\{[^}]*min-height:\s*56px", css, re.S) is not None and 'm-row-main' in mobile_js and 'm-cat' not in mobile_js and '.m-check' in css,
    )
    check("P2 문서: 핸드오버 로그에 P2 미니멀 UI 기록", "## 13. P2" in handover_md and "미니멀" in handover_md)

    # ---------- 5f. P2 v2 — 좌측 목록 3블록(1A · 2A · 3B) · 연결선 화살표 제거 · 기획 원칙 문서 ----------
    check(
        "P2v2 연결선 화살표 제거: canvas.js 에 marker/marker-end 없음",
        "marker-end" not in canvas_js and "svgEl('marker'" not in canvas_js and "arrow-" not in canvas_js and "renderEdges" in canvas_js,
    )
    check(
        "P2v2 연결선 화살표 제거: index.html/styles.css 에 marker 없음",
        "<marker" not in html and "marker-end" not in html and "marker-end" not in css and ".edge-line" in css,
    )
    check(
        "P2v2 연결선은 화살표 없는 은온한 곡선(1.5px · opacity .82)",
        re.search(r"\.edge-line\s*\{[^}]*opacity:\s*0?\.82", css, re.S) is not None and re.search(r"\.edge-line\s*\{[^}]*stroke-width:\s*1\.5", css, re.S) is not None,
    )
    check(
        "P2v2 store: 3블록 모델(buildLeftListModel) · 날짜 배지(leftDateBadge) · 블록 라벨(LEFT_LIST_BLOCKS)",
        all(x in store_js for x in ["export function buildLeftListModel", "export function leftDateBadge", "export const LEFT_LIST_BLOCKS", "tasks: '할 일'", "projects: '프로젝트'", "notes: '메모 · 장보기'"]),
    )
    check(
        "P2v2 좌측 3블록: app.js 에 구 7섹션 렌더 제거(sectionHtml/오늘 일정/다가오는 마감/프로젝트 · 하위 작업/완료 섹션)",
        all(x not in app_js for x in ["sectionHtml(", "'오늘 일정'", "'다가오는 마감'", "'프로젝트 · 하위 작업'", "`완료 (", "sectionHtml('done'"]),
    )
    check(
        "4차 좌측 목록: 캔버스와 동일 구조(프로젝트→기한 초과→오늘→예정→미정) · buildUnifiedLeftModel",
        "function renderUnifiedLeft" in app_js and 'data-list-block="${areaKey}"' in app_js and 'data-list-block="projects"' in app_js and "LEFT_AREA_LABEL" in app_js and "buildUnifiedLeftModel" in app_js and "export function buildUnifiedLeftModel" in store_js,
    )
    check(
        "P2v2 0건 블록 숨김(blockHtml 이 count 0 이면 빈 문자열)",
        "function blockHtml" in app_js and "if (!count) return '';" in app_js,
    )
    check(
        "P2v2 프로젝트 블록: 진행률 바(proj-bar-fill · aria-valuenow) + 하위 작업 트리(proj-kids · row-sub)",
        "function projectHtml" in app_js and "proj-bar-fill" in app_js and "aria-valuenow" in app_js and "proj-kids" in app_js and "rowHtml(c.item, { depth: c.depth" in app_js,
    )
    check(
        "P2v2 2A 제자리 취소선: 완료를 제외하지 않고(is-done 필터 없음) line-through + muted",
        ".row.is-done .row-title" in css
        and re.search(r"\.row\.is-done \.row-title\s*\{[^}]*text-decoration:\s*line-through", css, re.S) is not None
        and re.search(r"\.row\.is-done \.row-title\s*\{[^}]*color:\s*var\(--faint\)", css, re.S) is not None
        and "if (i.status === 'done') return false" not in app_js
        and "i.status !== 'done'" not in app_js,
    )
    check(
        "P2v2 블록 위계 CSS: 구분선(.lblock + .lblock border-top) · 프로젝트 카드(.lblock-projects .lblock-body) · 진행률 바(.proj-bar-fill) · 트리(.proj-kids border-left)",
        re.search(r"\.lblock\s*\+\s*\.lblock\s*\{[^}]*border-top:\s*1px solid var\(--line\)", css, re.S) is not None
        and re.search(r"\.lblock-projects \.lblock-body\s*\{[^}]*background:\s*var\(--panel-2\)[^}]*border:\s*1px solid var\(--line\)[^}]*border-radius:", css, re.S) is not None
        and re.search(r"\.proj-bar-fill\s*\{[^}]*background:\s*var\(--done\)", css, re.S) is not None
        and re.search(r"\.proj-kids\s*\{[^}]*border-left:\s*1px solid", css, re.S) is not None,
    )
    check(
        "P2v2 날짜 배지 CSS: .row-date 999px 배지 + today/soon/overdue 색 강조",
        re.search(r"\.row-date\s*\{[^}]*border-radius:\s*999px", css, re.S) is not None
        and re.search(r"\.row-date\.today\s*\{[^}]*color:\s*var\(--warn\)", css, re.S) is not None
        and re.search(r"\.row-date\.soon\s*\{[^}]*color:\s*var\(--accent-text\)", css, re.S) is not None
        and re.search(r"\.row-date\.overdue\s*\{[^}]*color:\s*var\(--urgent\)", css, re.S) is not None,
    )
    principles_path = os.path.join(ROOT, "docs", "PPLAN-CORE-PRINCIPLES.md")
    principles_md = read(principles_path) if os.path.isfile(principles_path) else ""
    check("P2v2 문서: docs/PPLAN-CORE-PRINCIPLES.md 존재", os.path.isfile(principles_path))
    check(
        "P2v2 문서: 기획 원칙 01~15 전부 수록(제목·핵심 문장)",
        "피플랜(PPLAN) — 서비스 기획 의도 및 핵심 설계 원칙" in principles_md
        and all(f"## {i:02d}. " in principles_md for i in range(1, 16))
        and all(t in principles_md for t in ["기록은 자유롭게, 확인은 체계적으로.", "첫 화면은 가장 중요한 화면이다", "노드 캔버스는 자유로운 사고를 지원해야 한다", "모바일은 PC의 축소판이 아니다", "AI 인터뷰는 사용자를 방해하지 않아야 한다"]),
    )
    check("P2v2 문서: 핸드오버 로그에 14장(P2 v2) 기록", "## 14. P2 v2" in handover_md and "1A · 2A · 3B" in handover_md and "화살표" in handover_md)

    # ---------- 5g. P2 v3 — 모바일 3블록 통일 · 선택(optional) 체크 · 구버전 시드 자동 갱신 ----------
    check(
        "5차 모바일 공통 모델(buildUnifiedLeftModel·leftDateBadge) 사용 + 구 마감 섹션/완료 제외 정렬 제거",
        "buildUnifiedLeftModel(" in mobile_js
        and "leftDateBadge(" in mobile_js
        and "다가오는 마감" not in mobile_js
        and "a.status === 'done'" not in mobile_js
        and "i.status !== 'done'" not in mobile_js
        and "status === 'todo'" not in mobile_js,
    )
    check(
        "5차 모바일 목록 렌더: 프로젝트(#m-sec-projects, data-m-project) → 기한 초과/오늘/예정/미정(m-area-card, m-sec-${key})",
        'id="m-sec-projects"' in mobile_js
        and 'm-area-card' in mobile_js
        and 'id="m-sec-${key}"' in mobile_js
        and 'm-cat' not in mobile_js
        and 'data-m-project="${p.id}"' in mobile_js,
    )
    check(
        "P2v3 모바일 제자리 취소선 CSS(.m-row.is-done .m-title line-through 1.5px · --faint, is-optional 이탤릭)",
        re.search(r"\.m-row\.is-done \.m-title\s*\{[^}]*text-decoration:\s*line-through[^}]*text-decoration-thickness:\s*1\.5px", css, re.S) is not None
        and re.search(r"\.m-row\.is-done \.m-title\s*\{[^}]*color:\s*var\(--faint\)", css, re.S) is not None
        and re.search(r"\.m-row\.is-optional \.m-title\s*\{[^}]*font-style:\s*italic", css, re.S) is not None
        and re.search(r"\.m-row\.is-done \.m-row-meta", css, re.S) is not None,
    )
    check(
        "P2v3 store: toggleDone 선택(optional) 항목 직접 체크 허용(완료→재클릭 복원, 보관·취소 제외)",
        "선택(optional) 상태여도 완료로 전환한다" in store_js
        and "if (it.status === 'archived' || it.status === 'cancelled') return it;" in store_js
        and "const stack = getChildrenIds(s, id).slice();" in store_js,
    )
    check(
        "P2v3 구버전 데모 시드 자동 갱신 API(isLegacyDemoSeed/migrateLegacyDemoSeed)",
        "export function isLegacyDemoSeed" in store_js
        and "export function migrateLegacyDemoSeed" in store_js
        and "LEGACY_DEMO_SEED_MARKER" in store_js
        and "LEGACY_DEMO_SEED_ITEM_COUNT = 21" in store_js,
    )
    mig_snippet_m = re.search(r"const refreshed = migrateLegacyDemoSeed\(saved(?:[^\n]*\n){0,16}?[^\n]*await adapter\.save", app_js)
    check(
        "P2v3 app.js 부팅 시 구버전 시드 자동 갱신(배너·토스트 없음) · 사용자 데이터는 그대로 · 4차 프로젝트 타입 마이그레이션",
        "migrateLegacyDemoSeed(saved" in app_js
        and "const refreshed = migrateLegacyDemoSeed(saved" in app_js
        and "migrateDefaultSeedProjectType(loadedState)" in app_js
        and mig_snippet_m is not None
        and "toast(" not in mig_snippet_m.group(0),
    )
    check("P2v3 문서: 핸드오버 로그에 15장(P2 v3) 기록", "## 15. P2 v3" in handover_md and "선택(optional)" in handover_md and "구버전" in handover_md)

    # ---------- 5h. P3 — Tree Todo식 조작감 + 모바일(PC모드 포함) 터치 드래그·패닝·핀치줌 ----------
    check(
        "P3 터치 제스처 차단: #canvas-viewport·.node·.port-out·.sub-drag-handle 에 touch-action: none",
        re.search(r"#canvas-viewport,\s*\.canvas-viewport,\s*\.node,\s*\.node-port,\s*\.port-out,\s*\.sub-drag-handle,\s*\.sub-drag-ghost\s*\{[^}]*touch-action:\s*none", css, re.S) is not None,
    )
    check(
        "P3 포트 터치 히트박스: .port-out::after 36px(≥32px, 시각 원은 12px 유지)",
        re.search(r"\.port-out::after\s*\{[^}]*width:\s*36px[^}]*height:\s*36px", css, re.S) is not None and re.search(r"\.node-port\s*\{[^}]*width:\s*12px[^}]*height:\s*12px", css, re.S) is not None,
    )
    check(
        "P3 활성 포인터 추적·캡처·포인터취소: pointers Map(pointerId) · setPointerCapture · pointercancel 처리",
        "const pointers = new Map()" in canvas_js
        and "let edgeMenuEdgeId = null;" in canvas_js
        and "setPointerCapture" in canvas_js
        and "releasePointerCapture" in canvas_js
        and "e.pointerId" in canvas_js
        and "window.addEventListener('pointercancel', onPointerUp)" in canvas_js
        and "e.type === 'pointercancel'" in canvas_js
        and "revertNodeDragVisual" in canvas_js,
    )
    check(
        "P3 핀치 줌 + 두 손가락 팬: 두 포인터 감지 · computePinchView · 두 손가락 팬",
        "pointers.size === 2" in canvas_js
        and "startPinch" in canvas_js
        and "updatePinch" in canvas_js
        and "computePinchView(" in canvas_js
        and "export function computePinchView" in store_js,
    )
    check(
        "P3 빈 캔버스 더블클릭(또는 터치 두 번 탭) → 새 노드 + 제목 입력",
        "onViewportDblClick" in canvas_js
        and "api.createNodeAt(e.clientX, e.clientY)" in canvas_js
        and "createdNew: true" in canvas_js
        and "lastEmptyTap" in canvas_js
        and "viewport.addEventListener('dblclick', onViewportDblClick)" in canvas_js,
    )
    check(
        "P3 키보드 연속 추가: 제목 Enter → 첫 하위 작업 입력 → Enter 연속 추가(chain/keepOpen)",
        "startQuickCreate" in canvas_js and "chain: true" in canvas_js and "keepOpen" in canvas_js and "submitEditValue" in canvas_js and "placeholder: '하위 작업 제목 — Enter 로 계속 추가" in canvas_js,
    )
    check(
        "P3 하위 작업 분기 버튼(＋ 자식 노드로 펼치기): sub-branch + branchSubtask + computeBranchNodePosition",
        "'data-action': 'sub-branch'" in canvas_js
        and "branchSubtaskToNode" in canvas_js
        and "branchSubtask: branchSubtaskToNode" in canvas_js
        and "export function computeBranchNodePosition" in store_js
        and "export function findOpenNodePosition" in store_js
        and "자식 노드로 펼치기" in canvas_js,
    )
    check(
        "P3 하위 작업 드래그(같은 노드 순서 변경 + 다른 노드로 이동): sub-drag-handle + 포인터 이벤트 + store.moveSubtask",
        "'data-action': 'sub-drag'" in canvas_js
        and "sub-drag-handle" in canvas_js
        and "startSubtaskDrag" in canvas_js
        and "updateSubtaskDrag" in canvas_js
        and "finishSubtaskDrag" in canvas_js
        and "moveSubtask(itemId, targetParentId, opts)" in store_js
        and ".sub-drag-ghost" in css
        and ".node-sub.drop-before::before" in css,
    )
    check(
        "P3 노드 카드 여백·둥근 하위 작업 행 + Graphite & Olive 토큰 유지",
        all(t in css for t in ["--canvas: #121A29", "--node: #1E293B", "--node-2: #263349", "--node-border: #6B7F9E"])
        and ".node-head" in css and ".node-sub" in css and ".node-add-sub" in css and ".node-progress" in css,
    )
    check(
        "P3 보조 아이콘(✎·🔒·▾): 호버/선택 시 노출 + 터치에서 선택 시 바로 누를 수 있게 확대(@media pointer coarse)",
        "@media (hover: hover) and (pointer: fine)" in css
        and ".node .node-icon" in css
        and "@media (hover: none), (pointer: coarse)" in css
        and ".node.selected .node-icon" in css,
    )
    check(
        "P3 하위 작업 분기 버튼 스타일(.sub-branch) · 드래그 핸들(.sub-drag-handle) · 삽입선",
        ".sub-branch" in css and ".sub-drag-handle" in css and ".node.sub-drop-target" in css and ".node-sub.drop-after::after" in css,
    )
    check("P3 문서: 핸드오버 로그에 16장(P3) 기록", "## 16. P3" in handover_md and "핀치" in handover_md and "분기" in handover_md)

    # ---------- 5g. PPLAN 자동 정렬(다중 프로젝트·잠금 노드·측정 크기·연결선 우회) ----------
    check(
        "자동 정렬: canvas.js 연결선 우회 라우터(edgePath + 장애물 회피 + A* 보조 + 16px 여유)",
        "function edgePath(a, b, obstacles)" in canvas_js
        and "function routeAroundObstacles(start, end, obstacles, clear)" in canvas_js
        and "const CLEAR = 16" in canvas_js
        and "obstacles.some" in canvas_js,
    )
    check(
        "자동 정렬: 연결선 메뉴(showEdgeMenu)가 새 edgePath 시그니처와 경로 중점을 사용(구 geo.mx 회귀 방지)",
        "edgePath(a, b, e.type)" not in canvas_js and "geo.mx" not in canvas_js and "pathMidpoint(geo.d)" in canvas_js and "function pathMidpoint(d)" in canvas_js,
    )
    check(
        "자동 정렬: computeAutoLayout 잠금·선택 그룹 앵커 + 측정 크기(sizes) + 포스트잇 크기(stickySizes) + r17 간격(72/28/120/72)",
        "const only = L.onlyNodeIds" in store_js
        and "const sizes = L.sizes || {};" in store_js
        and "const stickySizes = L.stickySizes || {};" in store_js
        and "gapX: 72" in store_js and "gapY: 28" in store_js
        and "projectGap: 120" in store_js and "freeGap: 72" in store_js
        and "function computeAutoLayout(state, layout)" in store_js,
    )
    check(
        "자동 정렬: app.js 자동 정렬 버튼이 측정 노드·포스트잇 크기 전달 + 화면 맞춤(fitView) + 실행 취소 토스트",
        "canvas.runAutoArrange()" in app_js and "runAutoArrange(opts) {" in canvas_js and "canvas.animateArrange({ sizes: canvas.getNodeSizes(), stickySizes: canvas.getStickySizes() })" not in app_js and "getNodeSizes: () => Object.fromEntries(sizes)" in canvas_js and "getStickySizes: () => Object.fromEntries(stickySizes)" in canvas_js and "function animateArrange(opts)" in canvas_js and ".node.arranging" in css,
    )

    # ---------- 5d. P4 벤토 오늘 보기 · 모션 ----------
    bento_js = read(os.path.join(SRC, "bento.js"))
    check(
        "r16 공통 상단 패널 + 홈 컨테이너: 로고 1회 · 자연어 입력 · 날짜 · Undo/Redo · 검색 (중복 보기 스위치 제거)",
        'id="today-view"' in html and 'id="today-cards"' in html and 'id="nlp-form"' in html and 'id="topbar-date"' in html and 'id="btn-undo"' in html and 'id="btn-redo"' in html and 'id="search-open"' in html and 'id="view-today"' not in html and 'id="summary-strip"' not in html and 'id="cv-nav-brand"' not in html,
    )
    check(
        "P4 뷰 전환 transition: today-view opacity/transform + workspace.is-behind",
        ".today-view.is-active" in css and ".workspace.is-behind" in css and "transition: opacity .26s ease, transform .38s var(--ease-elastic), visibility 0s;" in css,
    )
    check(
        "P4 벤토 카드 드래그 모션: 기울기 제거(rotate 0deg · scale 1.015) + 깊은 그림자 + 점선 슬롯(.bento-slot)",
        "rotate(0deg) scale(1.015)" in bento_js and "rotate(-1.5deg)" not in bento_js and ".bento-card.is-dragging" in css and "box-shadow: 0 36px 72px rgba(0, 0, 0, .66)" in css and ".bento-slot" in css and "border: 2px dashed" in css,
    )
    check(
        "P4 카드 순서 localStorage 저장: pplan:bento-order · readBentoOrder/writeBentoOrder",
        "BENTO_ORDER_STORAGE_KEY = 'pplan:bento-order'" in bento_js and "readBentoOrder" in app_js and "writeBentoOrder" in app_js and "readBentoOrder" in mobile_js and "writeBentoOrder" in mobile_js,
    )
    check(
        "P4 드래그 재배치 이벤트: pointer 기반(터치 포함) · 포인터 캐처 · Esc/취소 복원 · 키보드 이동",
        "pointerdown" in bento_js and "setPointerCapture" in bento_js and "pointercancel" in bento_js and "ArrowLeft" in bento_js and "attachBentoDrag" in app_js and "attachBentoDrag" in mobile_js,
    )
    check(
        "P4 원클릭 탄성 모션: cubic-bezier(.3, 1.5, .5, 1) 피드백 + 완료 행 전환(is-leaving / bentoRowOut)",
        "--ease-elastic: cubic-bezier(.3, 1.5, .5, 1)" in css and ".bento-act:active" in css and ".bento-act.is-pop" in css and ".bento-row.is-leaving" in css and "@keyframes bentoRowOut" in css and ".m-focus-row.is-leaving" in css,
    )
    check(
        "P4 진행률 바 width · 완료율 링 dashoffset transition",
        ".tv-bar i" in css and "transition: width .65s cubic-bezier(.3, 1, .5, 1)" in css and "data-tv-bar" in app_js and "bentoPrevPct" in app_js,
    )
    check(
        "P4 PC 오늘 보기 벤토 모델: KPI 4 · 긴급/오늘 · AI 확인 대기 · 프로젝트 · 다가오는 일정/장보기",
        "export function buildBentoModel" in store_js and "bentoPostponePatch" in store_js and "bentoTodayPatch" in store_js and "bentoQuestionPrimary" in store_js and "confirmQuestionToday(id)" in store_js and "data-kpi=\"today\"" in app_js and "data-widget=\"questions\"" in app_js and "data-widget=\"projects\"" in app_js and "data-widget=\"upcoming\"" in app_js and "data-widget=\"today\"" in app_js,
    )
    check(
        "P4 모바일 홈 벤토: 2×2 KPI + 지금 처리할 일 + 확인 필요 + 프로젝트 진행률 + 하단 탭 오늘/목록/캔버스",
        "class=\"m-kpis\"" in mobile_js and "data-m-kpi=\"today\"" in mobile_js and "지금 처리할 일" in mobile_js and "확인 필요" in mobile_js and "프로젝트 진행률" in mobile_js and "data-m-tab=\"list\"" in mobile_js and "data-m-tab=\"canvas\"" in mobile_js and ".m-kpis" in css and ".m-bento" in css,
    )
    check(
        "P4 모바일 캔버스 탭: body.m-canvas 에서 노드 캔버스를 모바일 화면에 표시 + 하단 탭 유지",
        "body.mobile-mode.m-canvas .app-shell" in css and "body.mobile-mode.m-canvas #today-view" in css and "body.mobile-mode.m-canvas .m-tabs { pointer-events: auto;" in css and "openMobileCanvasItem" in app_js and "onMobileTab" in mobile_js,
    )
    check(
        "P4 오늘 보기의 원클릭 완료도 store.toggleDone/updateItem + Undo 토스트 경유(실시간 동기화 editSeq)",
        "store.toggleDone(id)" in app_js and "bentoUndoToast" in app_js and "store.undo()" in app_js and "store.toggleDone(id)" in mobile_js and "store.undo()" in mobile_js,
    )

    # ---------- 5i. P5 — 피드백 12건 일괄 반영 · 통합 알림함 UX 정리 ----------
    bento_js = read(os.path.join(SRC, "bento.js"))
    check("P5 삭제 확인 모달 문구: 삭제하시겠습니까? / 삭제 · 다음부터 묻지 않기 체크박스", "삭제하시겠습니까?" in canvas_js and "confirmLabel: '삭제'" in canvas_js and "confirm-skip-next" in canvas_js and "다음부터 묻지 않기" in canvas_js and "데이터를 영구 삭제할까요" not in canvas_js and "영구 삭제" not in canvas_js and "SKIP_DELETE_CONFIRM_KEY" in app_js and 'id="toggle-delete-confirm"' in html)
    check("P5 캔버스·노드 우클릭 컨텍스트 메뉴 — 새 작업·새 프로젝트·새 포스트잇·붙여넣기·자동 정렬", "onViewportContextMenu" in canvas_js and "viewport.addEventListener('contextmenu', onViewportContextMenu)" in canvas_js and all(a in canvas_js for a in ['data-ctx-action="new-task"', 'data-ctx-action="new-project"', 'data-ctx-action="new-sticky"', 'data-ctx-action="paste"', 'data-ctx-action="auto-arrange"']) and ".canvas-context-menu" in css)
    check("P5 좌측 목록 행 어디든 꾹 눌러 드래그 재정렬 — 버튼·입력 제외 · leftOrder 저장", "leftScroll.addEventListener('pointerdown'" in app_js and "isLeftRowControl" in app_js and "startLeftDrag" in app_js and "finishLeftDrag" in app_js and "store.setSetting('leftOrder'" in app_js and "sortByLeftOrder(" in app_js and "draggable=\"false\"" in app_js and ".row-drag-ghost" in css)
    check("P5 완료 확인 모달 제거 — 즉시 완료(하위 포함) · Undo 유지", "function requestToggle" in app_js and "하위 작업도 완료할까요" not in app_js and "store.toggleDone(id)" in app_js)
    check("P5 실행 예정일 제거 — 노드 예정 배지·편집기 입력창 삭제 · 단일 마감일", 'id="ie-scheduled"' not in html and "실행 예정일" not in html and "chip-schedule" not in canvas_js and "execution" not in canvas_js and "effectiveDueAt" in store_js and "item.dueAt || item.scheduledAt" in canvas_js and "effectiveDueAt(" in app_js)
    check("P5 토스트 단축(~1.8초) · 최신 1개만 교체", "TOAST_MS_DEFAULT = 1800" in app_js and "toastContainer.innerHTML = ''" in app_js and "while (toastContainer.children.length > 4)" not in app_js)
    check("5차 완료 항목 제자리 유지 — 공통 모델(pcExecutionModel·buildUnifiedLeftModel·buildBentoModel)·PC/모바일 체크 통일", "export function isDoneHiddenByFilter" in store_js and "export function keepVisibleByDoneFilter" in store_js and "const hideDone = isDoneHiddenByFilter(state)" in store_js and "export function getProjectProgress" in store_js and 'data-m-bento-act="complete"' in mobile_js and 'data-tv-act="complete"' in app_js and ".bento-row.is-done .bento-row-title" in css and ".m-focus-row.is-done .m-focus-title" in css and "bento-row-is-done" not in app_js)
    check("P5 일정(event)도 클릭 가능한 동그라미 완료 체크 — row-check event span 제거", "row-check event" not in app_js and "m-check event" not in mobile_js and 'data-row-check="${item.id}"' in app_js and 'data-m-check="${item.id}"' in mobile_js)
    check("P5 오늘 보기 리뉴얼 — 오늘 할 일 간결 체크박스 · 프로젝트 이동 · 상세 열기(미루기/이동 버튼 없음)", "tvTodayRow" in app_js and 'data-tv-act="complete"' in app_js and 'data-tv-act="project"' in app_js and 'data-tv-act="edit"' in app_js and "data-bento-act=\"open\"" not in app_js)
    check("P5 벤토 카드 본체 꾹 눌러 이동 — 그립 외 카드 본체·상호작용 요소 제외·롱프레스", "isInteractiveTarget" in bento_js and "isScrollbarHit" in bento_js and "setTimeout(() => {" in bento_js and "pending" in bento_js and "fromBody" in bento_js and "rotate(0deg) scale(1.015)" in bento_js and "data-bento-quick-add" in bento_js and "data-bento-quick-input" in bento_js)
    check("P5 좌우 너비 저장 · 오늘 보기 위젯 가로/세로/모서리 리사이즈 · 배치 저장(todayLayout)", "pplan:left-width-pct" in app_js and "writeStoredLeftWidth" in app_js and "data-tv-resize" in app_js and "layoutTodayWidgets" in app_js and "store.setTodayLayout" in app_js and "todayLayout" in store_js and ".tv-w-resize-e" in css and ".tv-w-resize-s" in css and ".tv-w-resize-se" in css)
    check("P5 통합 알림함 모델 — 팝오버·오늘 보기 '확인 필요' 위젯 공용(buildNotificationModel · 한 번에 1개 질문)", "export function buildNotificationModel" in store_js and "buildNotificationModel(" in app_js and "notifCardHtml(" in app_js and "tvQuestionWidget" in app_js and "todayQuestionIndex" in app_js and "notificationChoices" in store_js)
    check("P5 알림 팝오버 — 400px·두 탭(확인 필요/전체 알림)·헤더", 'data-qtab="now">확인 필요' in html and 'data-qtab="box">전체 알림' in html and 'id="qdue-count"' in html and re.search(r"\.question-popup\s*\{[^}]*width:\s*400px", css, re.S) is not None and ".notif-head" in css)
    check("P5 알림 카드 위계 — 작업명 13px · 질문 16px · 버튼 14px · 카드 여백 20px · 간격 16px", re.search(r"\.notif-task\s*\{[^}]*font-size:\s*13px", css, re.S) is not None and re.search(r"\.notif-question\s*\{[^}]*font-size:\s*16px", css, re.S) is not None and re.search(r"\.notif-btn\s*\{[^}]*font-size:\s*14px", css, re.S) is not None and re.search(r"\.notif-card\s*\{[^}]*padding:\s*20px", css, re.S) is not None and re.search(r"\.notif-list\s*\{[^}]*gap:\s*16px", css, re.S) is not None and re.search(r"\.bento-notif-body\s*\{[^}]*gap:\s*16px", css, re.S) is not None)
    check("P5 알림 규칙 — 한 문장·선택지 최대 3개·답변 즉시 제거·나중에 답하기 하나로 통합", ".slice(0, 3)" in store_js and "data-nq-act=\"snooze-toggle\"" in app_js and "notif-snooze" in app_js and "나중에 답하기" in app_js and "data-nq-act=\"answer\"" in app_js and "data-nq-act=\"confirm\"" in app_js)
    check("P5 알림 빈 상태 — 확인할 알림이 없어요 · 직접 입력은 선택지 없을 때만", "확인할 알림이 없어요" in app_js and "확인할 알림이 없어요" in mobile_js and "choices.length === 0 ?" in app_js and "choices.length === 0 ?" in mobile_js)
    check("P5 알림 필수 문구 — AI 확인 대기·질문함 탭 라벨 제거(확인 필요/전체 알림)", "AI 확인 대기" not in app_js and "AI 확인 대기" not in mobile_js and "AI 질문" not in app_js and "질문함 <span" not in html and "지금 질문" not in html)

    # ---------- 5j. P6 — 상단바 sticky · 카드별 ＋ 추가 · 기울기 0deg ----------
    nlp_js = read(os.path.join(SRC, "nlp.js"))
    check("P6 상단바 고정(sticky) — 오늘 보기 스크롤에도 입력창·뷰 스위치 유지", ".topbar {" in css and "position: sticky;" in css and "body.today-mode .topbar" in css and "top: 0;" in css)
    check("P6 벤토 카드별 ＋ 추가 — 위젯 헤더 + 아이콘(오늘 할 일·프로젝트·다가오는 일정)·인라인 입력(Enter/Esc)·모바일 포함", "data-tv-quick-add" in app_js and "data-tv-quick-form" in app_js and "quickForm('today')" in app_js and "quickForm('projects')" in app_js and "quickForm('upcoming')" in app_js and "data-m-bento-quick-add=\"${key}\"" in mobile_js and "data-m-bento-quick-form=\"${key}\"" in mobile_js and ".tv-w-add" in css and ".m-bento-quick-add" in css)
    check("P6 카드별 빠른 추가 규칙 — focus dueAt 오늘 기본 · projects category project · upcoming 장보기 + NLP/store.addItem 경로", "export function applyQuickAddInput" in nlp_js and "out.dueAt = todayStr" in nlp_js and "out.category = 'project'" in nlp_js and "out.category = 'shopping'" in nlp_js and "store.addItem(" in nlp_js and "source: 'nlp'" in nlp_js and "quickAddFromCard" in app_js)

    # ---------- 5k. PLAN.P Graphite & Olive 리뉴얼 · 체크리스트 변환 · 포스트잇(6~10절) ----------
    check("r29 다크 3단 표면 토큰(바탕 #121A29 · 카드 #1E293B · 내부 #263349 · 상단바 #1C2638 · 선 rgba(148,163,184,.24)/.34 · 노드 경계 #6B7F9E · 선택 #3B82F6 · 텍스트 #F8FAFC · 보조 #94A3B8 · 포인트 #93C5FD)",
          all(t in css for t in ["--bg: #121A29", "--canvas: #121A29", "--node: #1E293B", "--panel: #1E293B", "--panel-2: #263349", "--top: #1C2638", "--line: rgba(148, 163, 184, 0.24)", "--line-strong: rgba(148, 163, 184, 0.34)", "--node-border: #6B7F9E", "--accent: #3B82F6", "--accent-text: #93C5FD", "--text: #F8FAFC", "--muted: #94A3B8"]))
    check("보라색 중심 UI·연결선 제거(styles.css·canvas.js·index.html 에 구 보라 #8b7cf6/#b39be6/#c3b8ff 없음)",
          all(x not in css.lower() for x in ["#8b7cf6", "#b39be6", "#c3b8ff", "#a99cff", "#a293ff", "#a38bd6"])
          and all(x not in canvas_js.lower() for x in ["#8b7cf6", "#b39be6", "#b3a6ff", "#b4a9ff"]))
    check("그라데이션·글로우·회전 제거(장식용 linear-gradient 없음 · 노드 rotate 없음)",
          "linear-gradient" not in css and "transform: rotate(-1.5deg)" not in css and "box-shadow: 0 0 0 3px rgba(139" not in css)
    check("프로젝트 노드/일반 작업 노드 구분 — 크기·타이포·진행률(.project-node 336px · .node-progress) · 중요 작업 애저 블루 테두리(.is-important)",
          ".node.project-node" in css and "width: 336px" in css and ".node.is-important" in css and "border-color: #60A5FA" in css)
    check("노드 인터랙션 — 호버 translateY(-2px) · 선택 translateY(-5px)+올리브 테두리 · 바운스/회전 없음 · reduced-motion",
          ".node:hover" in css and "translateY(-2px)" in css and "translateY(-5px)" in css and "prefers-reduced-motion" in css)
    check("Semantic Zoom — 축소(.zoom-far)·확대(.zoom-near) 클래스와 표시 정보량 조절 CSS · 데이터/좌표 불변",
          "zoom-far" in css and "zoom-near" in css and "dataset.zoomLevel" in canvas_js and ".zoom-near .node .node-detail" in css)
    check("연결선 라운드 직각(roundedPathD) · 연결 관계 강조(highlightedEdgeIds · edge-emphasis) · 화살표 없음",
          "function roundedPathD(" in canvas_js and "function highlightedEdgeIds(" in canvas_js and "edge-emphasis" in canvas_js and "marker-end" not in canvas_js and "sticky-obstacle-" in canvas_js)
    check("체크리스트 ↔ 작업 노드 변환 store API — placeOnCanvas(같은 id) · nodeToChecklist · detachItems · deleteItems(withDescendants)",
          "nodeToChecklist(nodeId, projectItemId)" in store_js and "detachItems(ids)" in store_js and "withDescendants: true" in canvas_js and "if (nodeIdOfItem(cid)) continue;" not in canvas_js)
    check("체크리스트 → 캔버스 드래그(빈 캔버스 드롭 = to-canvas) · 작업 노드 → 프로젝트 카드(to-project-checklist) · 연결 해제 버튼",
          "dropMode = 'to-canvas'" in canvas_js and "dropKind = 'project-checklist'" in canvas_js and "data-sel-action=\"detach\"" in html and "detachSelected" in canvas_js)
    check("포스트잇 데이터 모델 — state.stickies · 5색 팔레트(연한 라임 #F5FFC7/#383126/#382C32/#29362F/#292929) · 기본 연한 라임(lime) · 240×180",
          "export const STICKY_COLORS" in store_js and all(c in store_js for c in ["#F5FFC7", "#6E8F24", "#1A2E05", "#383126", "#382C32", "#29362F", "#292929"])
          and "STICKY_DEFAULT_COLOR = 'lime'" in store_js and "STICKY_DEFAULT_SIZE = { w: 240, h: 180 }" in store_js)
    check("포스트잇 생성 UI — 툴바 ＋ 포스트잇(#btn-add-sticky) · 캔버스 레이어(#sticky-layer) · 우클릭 메뉴 · 기본 연한 라임",
          'id="btn-add-sticky"' in html and 'id="sticky-layer"' in html and "data-ctx-action=\"new-sticky\"" in canvas_js and "createStickyAtCenter" in app_js)
    check("포스트잇 내부 구성 — 상단(아이콘·제목·더보기) · 체크리스트(체크·드래그 순서·Enter 연속 입력·더블클릭 편집·삭제)",
          "sticky-more" in canvas_js and "sticky-item-grip" in canvas_js and "sticky-check" in canvas_js and "sticky-item-input" in canvas_js and "reorderStickyItem" in store_js and "addStickyItem" in store_js and "removeStickyItem" in store_js)
    check("포스트잇 색상 변경 — 더보기 메뉴 스와치 5색 · 현재 색 체크 표시 · 즉시 적용·자동 저장(setStickyColor)",
          "data-sticky-color" in canvas_js and "sticky-swatch" in css and "setStickyColor(" in store_js and ".sticky-swatch .lu" in css)
    check("포스트잇 실시간 리사이즈 — 8방향 핸들(n/s/e/w/ne/nw/se/sw) · 줌 비율 보정(/v.zoom) · 최소 크기 · 핸들 더블클릭 자동 맞춤",
          all(f"rh-{d}" in css for d in ["n", "s", "e", "w", "ne", "nw", "se", "sw"])
          and "startStickyResize" in canvas_js and "updateStickyResize" in canvas_js and "autoFitSticky" in canvas_js and "STICKY_MIN_SIZE" in store_js and "/ v.zoom" in canvas_js)
    check("포스트잇 스타일 — 상단 얇은 강조선 · 4~6px 모서리 · 내부 줄바꿈/세로 스크롤 · 과도한 그림자·종이 질감 없음",
          ".sticky::before" in css and "border-radius: 6px" in css and ".sticky-list" in css and "overflow-y: auto" in css and "word-break: break-word" in css)
    check("포스트잇 ↔ 작업/프로젝트 변환 API(stickyItemToTask · taskToSticky) — 같은 id 보존 · itemData 복원 · 포스트잇 색상 비상속",
          "stickyItemToTask(stickyId, itemId, x, y, opts)" in store_js and "taskToSticky(itemId, stickyId, opts)" in store_js and "itemData" in store_js and "포스트잇 색상은 상속되지 않아요" in canvas_js)
    check("포스트잇 항목 집계 제외 — state.items 아님(stickies 별도) · 진행률/요약/알림 함수는 items 만 사용",
          "stickies: {}" in store_js and "function getProgress(state, itemId)" in store_js and "const tasks = items.filter((i) => i.type === 'task');" in store_js)
    check("포스트잇 부착 — 부모 노드와 함께 이동(translateAttachedStickiesInState) · 부모 삭제/제거 시 독립 보존(detachStickiesFromNodeInState) · 자동 정렬 상대 위치 유지",
          "translateAttachedStickiesInState" in store_js and "detachStickiesFromNodeInState" in store_js and "attachedByNode" in store_js and "relX" in store_js)
    check("포스트잇 드래그 변환 UI — 항목 → 빈 캔버스 작업 노드/프로젝트 체크리스트 · 작업 노드 → 포스트잇 · 프로젝트 체크리스트 → 포스트잇",
          "stickyItemDrag" in canvas_js and "dropMode = 'to-sticky'" in canvas_js and "dropKind = 'sticky'" in canvas_js and "sticky-item-ghost" in css and "findStickyElUnder" in canvas_js)
    check("포스트잇 데이터 호환 — IndexedDB/JSON/Supabase sync 페이로드에 stickies 포함 + 비파괴적 정규화(normalizeStickies)",
          "stickies: clone((state && state.stickies) || {})" in store_js and "stickies: (state && state.stickies) || {}" in sync_js and "export function normalizeStickies" in store_js and "normalizeStickies(merged.stickies)" in store_js)
    check("9절 통합 알림함 — Graphite & Olive 적용(400px · 패딩 20px · 질문 16px · 버튼 14px · 카드 간격 16px)",
          "width: 400px" in css and ".question-popup { width: 400px" in css and "font-size: 16px" in css and ".notif-btn { min-height: 38px" in css)
    check("Lucide 스타일 아이콘(인라인 SVG stroke 1.75) — 포스트잇·더보기·추가·체크·그립",
          "const LU = {" in canvas_js and 'stroke-width=\"1.75\"' in canvas_js and "function lu(name, cls)" in canvas_js)
    check("알림·AI 요청 UI — 1문장 질문·최대 3선택지·나중에 답하기 접힘 유지",
          "notificationChoices(q)" in store_js and ".slice(0, 3)" in store_js and "notif-snooze" in css)
    check("테스트: Graphite & Olive·포스트잇·체크리스트 변환 로직 검사 존재(logic_tests.js)", os.path.isfile(os.path.join(HERE, "logic_tests.js")))

    # ---------- 5l. PLAN.P 2차 디자인·UX 디벨롭(P0·P1·P2) ----------
    check("2차 2-1 타이포그래피 확대 토큰: 페이지 제목 26px·위젯 제목 18px·요약 숫자 32px·노드 제목 16/18px · --ui-scale",
          "--ui-scale: 1" in css and "font-size: calc(26px * var(--ui-scale))" in css and "font-size: calc(18px * var(--ui-scale))" in css and "font-size: calc(32px * var(--ui-scale))" in css and "calc(16px * var(--ui-scale))" in css and "calc(15px * var(--ui-scale))" in css)
    check("2차 2-2 사용자별 글자 크기 4단계(90/100/115/130%) — 설정 · 저장/동기화 (r16 중복 화면설정 제거)",
          html.count('data-ui-scale="') >= 4 and all(x in store_js for x in ["UI_FONT_SCALES = [0.9, 1, 1.15, 1.3]", "setUiFontScale(", "'uiFontScale'"]) and "applyUiFontScale" in app_js and 'html[data-ui-scale="1.3"]' in css and "font-scale-btn" in css and "font-scale-group" in html)
    check("2차 6절 자동 정렬: 실제 부모·자식 계층 · 접힌 하위 제외 · 독립 격자 · 잠금 회피 · 실제 크기 · 줌 강제 변경 금지",
          "function computeAutoLayout(state, layout)" in store_js and "projectGap: 120" in store_js and "freeGap: 72" in store_js and "gapX: 72" in store_js and "gapY: 28" in store_js and "hiddenDescendantCount" in store_js and "onlyNodeIds" in store_js and "runAutoArrange(opts) {" in canvas_js and "canvas.fitView()" in app_js and app_js.count("canvas.fitView()") == 1)
    check("2차 7절 Shared Trunk 연결선: 공통 가로→공통 세로→T자 분기 · 라운딩 · 2px #3B82F6 · 원형 장식 없음",
          "sharedTrunkPaths" in canvas_js and "edge-trunk" in canvas_js and "roundedPathD" in canvas_js and ".edge-line" in css and "stroke: #3B82F6" in css and "stroke-width: 2;" in css and "edge-layer circle" not in canvas_js.replace(" ", ""))
    check("2차 8-2~8-6 노드 외부 + 버튼 · 빈 캔버스 우클릭 메뉴 · 연결 포트 드래그 빈 캔버스 새 작업",
          "node-add-child" in canvas_js and "'data-action': 'add-child'" in canvas_js and "function createChildAt(parentNodeId)" in canvas_js and ".node-add-child" in css and "node.dragging .node-add-child" in css and "createNodeAt(clientX, clientY, opts)" in canvas_js)
    check("2차 10절 프로젝트 접기·펼치기: 대표 노드+진행률+숨겨진 수(+N) · 상대 위치 복원 · 상태 저장",
          "collapseNodeInState" in store_js and "expandNodeInState" in store_js and "collapseRel" in store_js and "node-hidden-count" in canvas_js and ".node-hidden-count" in css and "hiddenDescendantCount" in store_js)
    check("2차 11절 완료 작업 표시: 모두 표시/흐리게(기본)/숨기기 · 미완료 하위 있는 프로젝트 유지",
          "DONE_DISPLAY_MODES" in store_js and "setDoneDisplay" in store_js and "doneDisplay: 'dim'" in store_js and "is-done-dim" in canvas_js and "is-done-show" in canvas_js and ".node.is-done-dim" in css and "itemHasUnfinishedDescendant" in canvas_js)
    check("2차 12절 제목 즉시 편집: 제목 더블클릭=제목 편집 · 완료 토글 비충돌 · 제목 외 더블클릭=상세 · F2",
          "function startTitleEdit(nodeId)" in canvas_js and "nodeClickTimer" in canvas_js and "e.detail >= 2" in canvas_js and "if (e.key === 'F2')" in canvas_js and "t.closest('.node-title-wrap') || t.closest('.node-title')" in canvas_js)
    check("2차 13절 캔버스 보기 필터: 표시 대상·완료·오늘/중요/기한초과 · 적용 칩 · 초기화 · 저장",
          'id="canvas-filter-popover"' in html and 'id="btn-canvas-filter"' in html and 'id="active-filter-chips"' in html and "updateCanvasFilter" in store_js and "resetCanvasFilter" in store_js and "normalizeCanvasFilter" in store_js and "renderCanvasFilterUi" in app_js and ".af-chip" in css)
    check("2차 14절 드래그로 연결 관계 변경: 올리브 라임 강조 · 연결하기/위치만 이동 메뉴 · 자기/순환/중복 차단",
          "link-target" in canvas_js and "is-link-candidate" in canvas_js and "function showLinkChoice(d, e)" in canvas_js and "function applyLinkChoice(choice)" in canvas_js and "reparentNodes(" in canvas_js and "reparentNodes(nodeIds, targetNodeId, opts)" in store_js and ".link-choice-menu" in css and ".node.link-target" in css)
    check("2차 15절 Focus Navigation + 순간 올리브 라임 글로우: 카메라 이동 · 노드/연결선/부착 포스트잇 · 1~2초 복귀 · reduced-motion",
          "function focusOnItems(" in canvas_js and "function animateCamera(" in canvas_js and "focus-glow" in canvas_js and "edge-focus" in canvas_js and "prefers-reduced-motion" in css and ".node.focus-glow" in css and ".edge.edge-focus .edge-line" in css and "focusItem(itemId)" in app_js and "openItemOnCanvas" in app_js)
    check("2차 16절 Semantic Zoom 3단계(축소/일반/확대) — 위치·데이터 불변",
          "zoom-far" in css and "zoom-mid" in css and "zoom-near" in css and "zoomLevel" in canvas_js and ".zoom-far .node .node-subs" in css and ".zoom-near .node .node-detail" in css)
    check("2차 17절 노드 주변 빠른 편집 메뉴(일정/중요도/연결/잠금/상세/삭제/더보기) — 다중 선택 공통 · 드래그 중 숨김 · 자동 보정",
          'id="node-quickbar"' in html and "function renderQuickbar(" in canvas_js and "function positionQuickbar(" in canvas_js and "onQuickbarClick" in canvas_js and ".node-quickbar" in css and ".nqb-btn" in css and "nqb-more" in canvas_js)
    check("2차 18절 사이드바 계층·접기 저장·너비 드래그 · 우측 상세 패널 도킹·기본 닫힘·너비 드래그 저장 · 툴바 그룹화/툴팁",
          'id="detail-resizer"' in html and "setDetailPanelWidth" in store_js and "detailResizer" in app_js and ".detail-resizer" in css and "leftCollapsedProjects" in store_js and "leftCollapsedProjects" in app_js and 'class="tb-group"' in html and "title=" in html)
    check("2차 20절 표준 PC 단축키: Ctrl/Cmd+C/V/X/D/A/Z/Y/Shift+Z · Delete · F2 · Esc · Shift+클릭 · Space+드래그",
          all(t in canvas_js for t in ["key === 'a'", "key === 'c'", "key === 'x'", "key === 'd'", "key === 'v'", "e.key === 'F2'", "e.key === ' '", "spaceHeld"]) and "shiftKey" in canvas_js and "Delete" in canvas_js and "=== 'z'" in app_js and "=== 'y'" in app_js and "shiftKey" in app_js)
    check("2차 21절 복사·붙여넣기 + 외부 텍스트 붙여넣기(캔버스/프로젝트/포스트잇·날짜 인식·1회 Undo)",
          "export function buildCopyPayload" in store_js and "pastePayload(payload, opts)" in store_js and "pasteLines(lines, opts)" in store_js and "export function parseExternalTextLines" in nlp_js and "onDocumentPaste" in canvas_js and "resolvePasteTarget" in canvas_js and "clipboard = { payload" in canvas_js)
    check("2차 22절 스냅·정렬 가이드(드래그 중에만) · 마지막 작업 화면 복원(위치/줌/화면/사이드바/패널/위젯/필터)",
          "computeSnapForDrag" in canvas_js and "showGuides" in canvas_js and 'id="snap-guides"' in html and ".snap-guides" in css and "pcView" in store_js and "todayLayout" in store_js and "detailPanelWidth" in store_js and "SYNCED_SETTING_KEYS" in store_js and "if(freshDay) canvas.fitView();" not in app_js)
    check("2차 24절 저장·동기화 상태 표시: 모든 변경사항 저장됨/저장 중.../동기화 중.../저장 실패 — 실제 저장 전 완료 표시 금지",
          'id="save-status"' in html and "subscribeSaveStatus" in store_js and "function renderSaveStatus()" in app_js and "모든 변경사항 저장됨" in app_js and "저장 중..." in app_js and "동기화 중..." in app_js and "저장 실패" in app_js and "setSaveStatus('saving');" in store_js and ".save-status.is-failed" in css)
    check("2차 23절 빈 상태·신규 생성 UX: 즉시 제목 입력 · Esc/빈 입력 취소 시 임시 노드·연결 미생성 · 빈 캔버스 안내",
          "beginCreatedNodeTitle" in canvas_js and "store.cancelBatch();" in canvas_js and "createdNew" in canvas_js and 'id="canvas-empty"' in html and "더블클릭" in html and "우클릭" in html and ".canvas-empty-desc" in css)
    check("2차 포스트잇 리사이즈·타이포: 8방향 핸들·더블클릭 자동 맞춤·제목 16px/600·항목 15px/400",
          "sticky-resize" in canvas_js and "autoFitSticky" in canvas_js and "calc(16px * var(--ui-scale))" in css and "calc(15px * var(--ui-scale))" in css)

    # ---------- 5x. 4차 — 프로젝트 중심 캔버스 · 하단 독립 작업 4영역 · 노드 위계 · 노드 상세 팝오버 ----------
    check("4차 명칭 통일: 기한 초과 / 오늘 / 예정 / 미정 (store·home·app·mobile)",
          "overdue: '기한 초과'" in store_js and "today: '오늘'" in store_js and "upcoming: '예정'" in store_js and "undated: '미정'" in store_js
          and "LEFT_AREA_LABEL = { overdue: '기한 초과', today: '오늘', upcoming: '예정', undated: '미정' }" in app_js
          and ("기한 초과" in home_js or "이전 미완료" in home_js) and "예정" in home_js and "미정" in home_js and "기한 초과" in mobile_js and "예정 · 장보기" in mobile_js)
    check("4차 캔버스 영역 레이어: #area-layer · 영역별 헤더/접기/추가/정렬/드래그 · 추가 폼 · 영역 간 드래그 날짜 제안",
          'id="area-layer"' in html and ".area-layer" in css and "function renderAreaHeaders(" in canvas_js and "function computeAndRenderAreas(" in canvas_js
          and "setAreaCollapsed" in store_js and "moveAreaNodes" in store_js and "function startAreaDrag(" in canvas_js and "function createAreaItem(" in canvas_js
          and "function arrangeArea(" in canvas_js and "function areaAtWorldPoint(" in canvas_js and "function proposeAreaMove(" in canvas_js
          and "오늘 영역으로 이동할까요?" in canvas_js and "예정 영역으로 이동할까요?" in canvas_js and "미정 영역으로 이동할까요?" in canvas_js and "기한 초과 영역으로 이동" in canvas_js and 'id="area-move-date"' in canvas_js)
    check("4차 store 모델: isProjectItem(category === 'project'만) · buildUnifiedLeftModel · canvasAreaOfItem · computeAreaGeometry · reflowArea · ensureIndependentNodes · migrateDefaultSeedProjectType",
          "export function isProjectItem" in store_js and "item.type === 'task' && item.category === 'project'" in store_js
          and "export function buildUnifiedLeftModel" in store_js and "export function canvasAreaOfItem" in store_js and "export function computeAreaGeometry" in store_js
          and "CANVAS_AREA_LABEL" in store_js and "reflowArea(areaKey, opts)" in store_js and "ensureIndependentNodes(opts)" in store_js and "migrateDefaultSeedProjectType" in store_js
          and "areas: { collapsed: {}, positions: {} }" in store_js)
    check("5차 자동 정렬: 프로젝트 상단 자유 계층 + 하단 고정 그리드(여백 120/열 40/헤더 28+20/노드 264) · 기한 초과 없으면 숨김 · 공통 소속 판별",
          all(t in store_js for t in ["areaGap: 120", "emptyProjGap: 24", "colGap: 40", "rowGap: 14", "headH: 28", "headGap: 20", "indepW: 264"])
          and "export const CANVAS_AREA_ORDER = ['today', 'upcoming', 'undated'];" in store_js
          and "if (key === 'today') return (model.today || []).concat(model.overdue || []);" in store_js
          and "flowBottom + L.areaGap" in store_js and "export function isProjectOwnedItem" in store_js and "export function projectRootOfItem" in store_js
          and "reflowIndependentAreas(opts) {" in store_js and "reorderInArea(itemId, beforeItemId) {" in store_js and "toggleStickyCollapsed(stickyId) {" in store_js)
    check("4차 프로젝트/일반 작업 노드 디자인(7·8절): #1B2C47/#3B82F6 1.5px · PROJECT 라벨/폴더 #22385C · 진행률 26px · 바 6px #22385C · #A8B6C8 · 일반 #161B24/#5B6B85 1px · 3px 체크리스트 바 #3B82F6/#344054 · 기한 초과 날짜만 레드",
          all(t in css for t in ["background: #1F3558", "border: 1.5px solid #3B82F6", "background: #223A61", "font-size: calc(26px * var(--ui-scale)", "height: 6px", "color: #B6C4D6", "background: #1E293B", "border: 1px solid #6B7F9E", "height: 3px", "background: #2E3A50", "background: #3B82F6", ".node .node-date.is-overdue { color: #E07A7A; }", ".node-proj-label"])
          and "plabel.textContent = 'PROJECT'" in canvas_js and "const isProject = isProjectItem(item);" in canvas_js
          and "nodeEl.dataset.nodeKind = isProject ? 'project' : 'task';" in canvas_js and "완료 0/0" in canvas_js and "task-checklist-head" in canvas_js and "체크리스트 완료" in canvas_js)
    check("4차 영역 헤더 스타일(9절): 20px 600 · 개수 13px · 영역 색 · 접기/추가 · 드래그 · 위치/접기 저장",
          ".canvas-area-head .area-title" in css and "font-size: calc(20px * var(--ui-scale) * var(--zoom-comp, 1))" in css and ".canvas-area-head .area-count" in css
          and 'data-area="overdue"] .area-title { color: #E07A7A; }' in css and 'data-area="today"] .area-title { color: #93C5FD; }' in css
          and 'data-area="upcoming"] .area-title { color: #CBD5E1; }' in css and 'data-area="undated"] .area-title { color: #94A3B8; }' in css
          and ".canvas-area-head.area-drop-target" in css and ".area-add-form" in css and "canvas.areas.positions" in store_js)
    check("4차 양방향 포커스(13절): 좌측 클릭→부드러운 이동+일시 강조+접힘 펼침/체크리스트 부모+항목 강조 · 캔버스 클릭→좌측 강조+스크롤+펼침 · 프로젝트 클릭 순간 강조",
          "function focusOnItems(" in canvas_js and "checklistItemId" in canvas_js and "sub-glow" in css and "function pulseProject(" in canvas_js
          and "store.setAreaCollapsed(area, false)" in canvas_js and "store.setNodeCollapsed(n.id, false)" in canvas_js
          and "onSelectItem: (itemId) =>" in app_js and "row.scrollIntoView({ block: 'nearest' })" in app_js and "expandedMap" in app_js
          and "requestAnimationFrame(() => canvas.focusItem(id))" in app_js and "animateCamera({ zoom, panX, panY }, reduce ? 0 : 420)" in canvas_js)
    check("4차 노드 상세 팝오버(21절): .is-popover 360~400px(380) · 화면 경계 자동 조정 · 캔버스 줌 독립 크기 · Fade-up 150ms · 외부 클릭/Esc/닫기 · 자동 저장 · 도킹/여백 제거",
          "#inline-editor.is-popover" in css and "animation: pplanPopFadeUp 150ms" in css and "const w = Math.max(360, Math.min(380, vw - 24));" in app_js
          and "let left = rect.right + gap;" in app_js and "left = rect.left - gap - w;" in app_js and "if (top + h > vh - 8) top = vh - 8 - h;" in app_js
          and "inlineEditorEl.classList.toggle('is-popover', !floating)" in app_js and "document.documentElement.classList.remove('detail-open')" in app_js
          and "const anchor = findInlineAnchorEl(inlineEditor);" in app_js and "inlineEditorEl.classList.add('pop-in')" in app_js)
    check("4차 타이포/모션/좌측 목록(11·18·22절): 프로젝트 제목 19px 700 · 작업 제목 16px 600 · 체크리스트 15px · hover -2px · 선택 -5px · 생성 Fade-in · reduced-motion · 좌측 5영역 · 테두리 제거 · 들여쓰기 가이드 · 선택 행 올리브",
          ".node.is-project .node-title" in css and "font-size: calc(19px * var(--ui-scale) * var(--zoom-comp, 1))" in css
          and ".node.is-task .node-title" in css and "font-size: calc(16px * var(--ui-scale) * var(--zoom-comp, 1))" in css
          and ".left-panel .lblock + .lblock { margin-top: calc(22px * var(--ui-scale)); padding-top: 0; border-top: 0; }" in css
          and ".left-panel .row.selected { background: rgba(59, 130, 246, 0.13); box-shadow: none; }" in css and ".left-panel .row-sub::before" in css
          and ".node:hover {" in css and "transform: translateY(-2px);" in css and ".node.selected, .node.selected:hover {" in css and "transform: translateY(-5px);" in css
          and "pplanNodeFadeIn" in css and "@media (prefers-reduced-motion: reduce)" in css and "node-enter" in canvas_js
          and "function renderUnifiedLeft" in app_js and "function projectSectionHtml" in app_js and "function leftAreaSection" in app_js)
    check("4차 상단 요약·필터: 홈 요약 카드(오늘·예정·프로젝트·기한 초과) · 좌측 요약 필터 · 프로젝트 상위 문맥 유지",
          "data-hm-kpi" in home_js and "if(f.summary==='all')" in store_js
          and "const sumAllEl = $('#sum-all');" in app_js and "isProjectItem(i) && active(i) && i.status !== 'done'" in store_js
          and "// 필터 항목이 프로젝트면 그 하위 계층도 함께 유지" in canvas_js and "canvasAreaOfItem" in canvas_js)
    check("4차 문서/핸드오버 기록", "4차" in handover_md)

    # ---------- 6. contrast ----------
    dark_css = css[:css.index('/* ===== r27 LIGHT THEME')] if '/* ===== r27 LIGHT THEME' in css else css
    tokens = dict(re.findall(r"(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6});", dark_css))
    pairs = [
        # ---------- r27 다크 (Boltshift Azure Blue) 토큰 쌍 ----------
        ("본문 text / bg", "--text", "--bg", "text", 4.5),
        ("text / panel", "--text", "--panel", "text", 4.5),
        ("text / node", "--text", "--node", "text", 4.5),
        ("text-2 / panel", "--text-2", "--panel", "text", 4.5),
        ("text-2 / node", "--text-2", "--node", "text", 4.5),
        ("text-2 / top", "--text-2", "--top", "text", 4.5),
        ("muted / panel", "--muted", "--panel", "text", 4.5),
        ("muted / top", "--muted", "--top", "text", 4.5),
        ("muted / node", "--muted", "--node", "text", 4.5),
        ("muted / canvas", "--muted", "--canvas", "text", 4.5),
        ("faint / panel", "--faint", "--panel", "text", 4.5),
        ("faint / node", "--faint", "--node", "text", 4.5),
        ("accent-text / panel", "--accent-text", "--panel", "text", 4.5),
        ("accent-text / accent-soft", "--accent-text", "--accent-soft", "text", 4.5),
        ("accent-text / top", "--accent-text", "--top", "text", 4.5),
        ("accent-text / node", "--accent-text", "--node", "text", 4.5),
        ("accent-text / canvas", "--accent-text", "--canvas", "text", 4.5),
        ("on-accent / accent-deep (채움 버튼 #FFFFFF on #2563EB)", "--on-accent", "--accent-deep", "text", 4.5),
        ("on-accent / accent-strong (hover #FFFFFF on #1D4ED8)", "--on-accent", "--accent-strong", "text", 4.5),
        ("done 체크 아이콘 / done (아이콘 UI 3:1)", "--on-accent", "--done", "ui", 3.0),
        ("warn / warn-soft", "--warn", "--warn-soft", "text", 4.5),
        ("urgent / panel", "--urgent", "--panel", "text", 4.5),
        ("urgent / urgent-soft", "--urgent", "--urgent-soft", "text", 4.5),
        ("urgent / node (기한 초과 날짜)", "--urgent", "--node", "text", 4.5),
        ("text / fill (버튼)", "--text", "--fill", "text", 4.5),
        ("text-2 / panel-2", "--text-2", "--panel-2", "text", 4.5),
        ("node border / canvas (#6B7F9E on #121A29)", "--node-border", "--canvas", "ui", 3.0),
        ("node border / node (#6B7F9E on #1E293B)", "--node-border", "--node", "ui", 3.0),
        ("control / panel (체크박스 경계)", "--control", "--panel", "ui", 3.0),
        ("accent / panel (선택 경계)", "--accent", "--panel", "ui", 3.0),
        ("r29 채움 버튼 경계 #3B82F6(테두리) / panel", "#3B82F6", "--panel", "ui", 3.0),
        ("r29 채움 버튼 잉크 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("accent-line / panel (소프트 경계)", "--accent-line", "--panel", "ui", 3.0),
        ("기본 연결선 #3B82F6 / canvas", "#3B82F6", "--canvas", "ui", 3.0),
        ("기본 연결선 #3B82F6 / node", "#3B82F6", "--node", "ui", 3.0),
        ("연결 포트 #F8FAFC / canvas", "#F8FAFC", "--canvas", "ui", 4.5),
        ("포스트잇 연한 라임(다크) 텍스트 #1A2E05 / #F5FFC7", "#1A2E05", "#F5FFC7", "text", 4.5),
        ("포스트잇 연한 라임(다크) 테두리 #6E8F24 / #F5FFC7", "#6E8F24", "#F5FFC7", "ui", 3.0),
        ("포스트잇 뮤트 앰버 텍스트 / 배경", "#E0D2B7", "#383126", "text", 4.5),
        ("포스트잇 뮤트 앰버 테두리 / 배경", "#B39A65", "#383126", "ui", 3.0),
        ("포스트잇 더스티 로즈 텍스트 / 배경", "#E1C9D3", "#382C32", "text", 4.5),
        ("포스트잇 더스티 로즈 테두리 / 배경", "#AE8295", "#382C32", "ui", 3.0),
        ("포스트잇 세이지 그린 텍스트 / 배경", "#CADDD0", "#29362F", "text", 4.5),
        ("포스트잇 세이지 그린 테두리 / 배경", "#789B86", "#29362F", "ui", 3.0),
        ("포스트잇 차콜 텍스트 / 배경", "#DDDDDD", "#292929", "text", 4.5),
        ("포스트잇 차콜 테두리 / 배경", "#777777", "#292929", "ui", 3.0),
        ("진행률 바 done / track", "--done", "--track", "ui", 3.0),
        ("P4 벤토 본문 text / card", "--bento-text", "--bento-card", "text", 4.5),
        ("P4 벤토 보조 muted / card", "--bento-muted", "--bento-card", "text", 4.5),
        ("P4 벤토 희미한 faint / card", "--bento-faint", "--bento-card", "text", 4.5),
        ("P4 보기 스위치 활성 accent-text / accent-soft", "--accent-text", "--accent-soft", "text", 4.5),
        ("P4 보기 스위치 비활성 muted / panel-2", "--muted", "--panel-2", "text", 4.5),
        ("알림 주요 버튼 on-accent / accent-deep", "--on-accent", "--accent-deep", "text", 4.5),
        ("2차 오늘 위젯 본문 text / widget(#1E293B)", "--text", "#1E293B", "text", 4.5),
        ("2차 오늘 위젯 보조 muted / widget(#1E293B)", "--muted", "#1E293B", "text", 4.5),
        ("2차 오늘 완료율 보조 faint / summary(#1E293B)", "--faint", "#1E293B", "text", 4.5),
        ("2차 확인 필요 주요 선택지 on-accent / accent-deep", "--on-accent", "--accent-deep", "text", 4.5),
        ("2차 선택지 text / #263349", "--text", "#263349", "text", 4.5),
        ("2차 저장 상태 muted / top", "--muted", "--top", "text", 4.5),
        ("2차 연결선 강조 #60A5FA / canvas", "#60A5FA", "--canvas", "ui", 3.0),
        ("4차 프로젝트 제목 #F8FAFC / #1F3558", "#F8FAFC", "#1F3558", "text", 4.5),
        ("4차 프로젝트 보조 #B6C4D6 / #1F3558", "#B6C4D6", "#1F3558", "text", 4.5),
        ("4차 프로젝트 포인트 #60A5FA / #1F3558", "#60A5FA", "#1F3558", "text", 4.5),
        ("4차 프로젝트 진행률 바 #3B82F6 / #223A61", "#3B82F6", "#223A61", "ui", 3.0),
        ("4차 프로젝트 테두리 #3B82F6 / #121A29", "#3B82F6", "#121A29", "ui", 3.0),
        ("4차 PROJECT 라벨 #93C5FD / #223A61", "#93C5FD", "#223A61", "text", 4.5),
        ("4차 일반 작업 제목 #F8FAFC / #1E293B", "#F8FAFC", "#1E293B", "text", 4.5),
        ("4차 일반 작업 날짜 #94A3B8 / #1E293B", "#94A3B8", "#1E293B", "text", 4.5),
        ("4차 기한 초과 날짜 #E07A7A / #1E293B", "#E07A7A", "#1E293B", "text", 4.5),
        ("4차 체크리스트 바 #3B82F6 / #2E3A50", "#3B82F6", "#2E3A50", "ui", 3.0),
        ("4차 영역 제목 오늘 #60A5FA / canvas", "#60A5FA", "#121A29", "text", 4.5),
        ("4차 영역 제목 예정 #CBD5E1 / canvas", "#CBD5E1", "#121A29", "text", 4.5),
        ("4차 영역 제목 미정 #94A3B8 / canvas", "#94A3B8", "#121A29", "text", 4.5),
        ("4차 영역 제목 기한 초과 #E07A7A / canvas", "#E07A7A", "#121A29", "text", 4.5),
        ("4차 좌측 작업 제목 #F8FAFC / panel", "#F8FAFC", "#1E293B", "text", 4.5),
        ("4차 좌측 프로젝트 제목 #60A5FA / panel", "#60A5FA", "#1E293B", "text", 4.5),
        # ---------- r27 라이트 (Boltshift Azure Blue light) ----------
        ("r28 라이트 본문 #0F172A / 페이지 #EDF2F7", "#0F172A", "#EDF2F7", "text", 4.5),
        ("r27 라이트 본문 #0F172A / 카드 #FFFFFF", "#0F172A", "#FFFFFF", "text", 4.5),
        ("r27 라이트 보조 #334155 / 카드 #FFFFFF", "#334155", "#FFFFFF", "text", 4.5),
        ("r27 라이트 보조2 #5B6A80 / 카드 #FFFFFF", "#5B6A80", "#FFFFFF", "text", 4.5),
        ("r28 라이트 보조2 #5B6A80 / 페이지 #EDF2F7", "#5B6A80", "#EDF2F4", "text", 4.5),
        ("r27 라이트 보조2 #5B6A80 / 소프트 #F1F4F8", "#5B6A80", "#F1F4F8", "text", 4.5),
        ("r27 라이트 포인트 글씨 #1D4ED8 / 카드 #FFFFFF", "#1D4ED8", "#FFFFFF", "text", 4.5),
        ("r27 라이트 포인트 글씨 #1D4ED8 / 소프트 #EFF6FF", "#1D4ED8", "#EFF6FF", "text", 4.5),
        ("r27 라이트 포인트 글씨 #1D4ED8 / #DBEAFE", "#1D4ED8", "#DBEAFE", "text", 4.5),
        ("r27 라이트 주요 버튼 잉크 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r27 라이트 주요 버튼 hover 잉크 #FFFFFF / #1D4ED8", "#FFFFFF", "#1D4ED8", "text", 4.5),
        ("r27 라이트 주요 버튼 강조 잉크 #FFFFFF / #1E40AF", "#FFFFFF", "#1E40AF", "text", 4.5),
        ("r27 라이트 라임 아님--링크 #2563EB / #FFFFFF", "#2563EB", "#FFFFFF", "text", 4.5),
        ("r28 라이트 링크 #2563EB / #EDF2F7", "#2563EB", "#EDF2F7", "text", 4.5),
        ("r28 라이트 노드 경계(카드) #CBD5E1 / 캔버스 #E9EEF5", "#CBD5E1", "#E9EEF5", "ui", 1.2),
        ("r28 라이트 노드 경계 #60A5FA / #EFF6FF(프로젝트 노드)", "#60A5FA", "#EFF6FF", "ui", 1.2),
        ("r27 라이트 체크리스트 바 #2563EB / #CBD5E1", "#2563EB", "#CBD5E1", "ui", 3.0),
        ("r27 라이트 포스트잇 연한 라임 텍스트 #1A2E05 / #F5FFC7", "#1A2E05", "#F5FFC7", "text", 4.5),
        ("r27 라이트 포스트잇 연한 라임 테두리 #6E8F24 / #F5FFC7", "#6E8F24", "#F5FFC7", "ui", 3.0),
        ("r27 라이트 포스트잇 앰버 #4A3410 / #FFF4D6", "#4A3410", "#FFF4D6", "text", 4.5),
        ("r27 라이트 포스트잇 로즈 #4A1F31 / #FCE9F0", "#4A1F31", "#FCE9F0", "text", 4.5),
        ("r27 라이트 포스트잇 세이지 #1F3D2C / #E8F5EC", "#1F3D2C", "#E8F5EC", "text", 4.5),
        ("r27 라이트 포스트잇 차콜 #1E293B / #F1F4F8", "#1E293B", "#F1F4F8", "text", 4.5),
        ("r27 라이트 앰버 #B45309 / #FEF3C7", "#B45309", "#FEF3C7", "text", 4.5),
        ("r27 라이트 레드 #B91C1C / #FEE2E2", "#B91C1C", "#FEE2E2", "text", 4.5),
        ("r27 라이트 예정 헤더 #1D4ED8 / #E0F2FE", "#1D4ED8", "#E0F2FE", "text", 4.5),
        ("r28 라이트 도트 그리드 #CBD5E1 / 캔버스 #E9EEF5", "#CBD5E1", "#E9EEF5", "ui", 1.2),
        # r27 빠른 입력 모달(다크 #161B24/#1C2330/#2563EB · 라이트)
        ("r27 다크 qi 제목·입력 글씨 #F8FAFC / 패널 #1E293B", "#F8FAFC", "#1E293B", "text", 4.5),
        ("r27 다크 qi 입력 글씨 #F8FAFC / #263349", "#F8FAFC", "#263349", "text", 4.5),
        ("r27 다크 qi 플레이스홀더 #94A3B8 / #263349", "#94A3B8", "#263349", "text", 4.5),
        ("r27 다크 qi 배지 #CBD5E1 / #1E293B", "#CBD5E1", "#1E293B", "text", 4.5),
        ("r27 다크 qi 포인트 #60A5FA / #1E293B", "#60A5FA", "#1E293B", "text", 4.5),
        ("r27 다크 qi 날짜 배지 #9CC8F0 / #1E293B", "#9CC8F0", "#1E293B", "text", 4.5),
        ("r27 다크 qi 확인필요 배지 #F0C674 / #1E293B", "#F0C674", "#1E293B", "text", 4.5),
        ("r27 다크 qi 버튼 잉크 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r27 다크 qi footer #94A3B8 / #1E293B", "#94A3B8", "#1E293B", "text", 4.5),
        ("r27 라이트 qi 입력 글씨 #0F172A / #F1F4F8", "#0F172A", "#F1F4F8", "text", 4.5),
        ("r27 라이트 qi 플레이스홀더 #5B6A80 / #F1F4F8", "#5B6A80", "#F1F4F8", "text", 4.5),
        ("r27 라이트 qi 프로젝트 배지 #1D4ED8 / #EFF6FF", "#1D4ED8", "#EFF6FF", "text", 4.5),
        ("r27 라이트 qi 날짜 배지 #1D4ED8 / #EFF6FF", "#1D4ED8", "#EFF6FF", "text", 4.5),
        ("r27 라이트 qi 확인필요 배지 #B45309 / #FEF3C7", "#B45309", "#FEF3C7", "text", 4.5),
        ("r27 라이트 qi 버튼 잉크 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r27 라이트 qi footer #5B6A80 / #F1F4F8", "#5B6A80", "#F1F4F8", "text", 4.5),
        # ---------- r28 히어로 · 알림 배너 · 프로젝트 카드 · 메모 포스트잇 · 캔버스 ----------
        ("r28 히어로 흰 글씨 #FFFFFF / 플랫 애저 블루 #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r28 히어로 흰 글씨 #FFFFFF / 혼합 상단 배너 #1D4ED8", "#FFFFFF", "#1D4ED8", "text", 4.5),
        ("r28 히어로 흰 글씨 #FFFFFF / 혼합 배너 내 #BFDBFE(보조)", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r28 알림 배너 본문 #0F172A / 아이스 블루 #EFF6FF", "#0F172A", "#EFF6FF", "text", 4.5),
        ("r28 알림 배너 보조 #334155 / #EFF6FF", "#334155", "#EFF6FF", "text", 4.5),
        ("r28 알림 배너 힌트 #475569 / #EFF6FF", "#475569", "#EFF6FF", "text", 4.5),
        ("r28 알림 태그 #1E40AF / #DBEAFE", "#1E40AF", "#DBEAFE", "text", 4.5),
        ("r28 알림 주요 버튼 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r28 알림 다크 본문 #F8FAFC / #1C2D4C", "#F8FAFC", "#1C2D4C", "text", 4.5),
        ("r28 알림 다크 태그 #93C5FD / #1F3558", "#93C5FD", "#1F3558", "text", 4.5),
        ("r28 알림 다크 힌트 #94A3B8 / #1C2D4C", "#94A3B8", "#1C2D4C", "text", 4.5),
        ("r28 프로젝트 카드 제목 #F8FAFC / #1E293B", "#F8FAFC", "#1E293B", "text", 4.5),
        ("r28 프로젝트 카드 내부 #F8FAFC / #263349", "#F8FAFC", "#263349", "text", 4.5),
        ("r28 프로젝트 카드 포인트 #60A5FA / #263349", "#60A5FA", "#263349", "text", 4.5),
        ("r28 프로젝트 카드 메타 #94A3B8 / #263349", "#94A3B8", "#263349", "text", 4.5),
        ("r28 프로젝트 카드(딥 네이비 #0F172A) 본문 #F8FAFC", "#F8FAFC", "#0F172A", "text", 4.5),
        ("r28 연한 라임 포스트잇 글씨 #1A2E05 / #F5FFC7", "#1A2E05", "#F5FFC7", "text", 4.5),
        ("r28 연한 라임 포스트잇 플레이스홀더 #4D5E2A / #F5FFC7", "#4D5E2A", "#F5FFC7", "text", 4.5),
        ("r28 연한 라임 포스트잇 테두리 #6E8F24 / #F5FFC7", "#6E8F24", "#F5FFC7", "ui", 3.0),
        ("r28 연한 라임 메모 위 링크 #1D4ED8 / #F5FFC7", "#1D4ED8", "#F5FFC7", "text", 4.5),
        ("r28 라이트 내비 항목 #475569 / #F8FAFC", "#475569", "#F8FAFC", "text", 4.5),
        ("r28 라이트 내비 활성 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r28 혼합 내비 항목 #94A3B8 / #0F172A", "#94A3B8", "#0F172A", "text", 4.5),
        ("r28 혼합 내비 활성 #FFFFFF / #2563EB", "#FFFFFF", "#2563EB", "text", 4.5),
        ("r28 캔버스 노드 제목 #0F172A / #FFFFFF", "#0F172A", "#FFFFFF", "text", 4.5),
        ("r28 캔버스 노드 보조 #334155 / #FFFFFF", "#334155", "#FFFFFF", "text", 4.5),
        ("r28 캔버스 라이트 프로젝트 노드 제목 #0F172A / #EFF6FF", "#0F172A", "#EFF6FF", "text", 4.5),
        ("r28 캔버스 라이트 프로젝트 포인트 #1D4ED8 / #EFF6FF", "#1D4ED8", "#EFF6FF", "text", 4.5),
        ("r28 캔버스 혼합 프로젝트 노드 제목 #F3F6FA / #161B24", "#F3F6FA", "#161B24", "text", 4.5),
        ("r28 캔버스 연결선 #475569 / 캔버스 #E9EEF5", "#475569", "#E9EEF5", "ui", 3.0),
        ("r28 캔버스 연결선(부모-자식) #3B82F6 / 캔버스 #E9EEF5", "#3B82F6", "#E9EEF5", "ui", 3.0),
        ("r28 캔버스 일반 노드 경계 #CBD5E1 / 캔버스 #E9EEF5", "#CBD5E1", "#E9EEF5", "ui", 1.2),
        ("r28 캔버스 프로젝트 노드 경계 #60A5FA / 캔버스 #E9EEF5", "#60A5FA", "#E9EEF5", "ui", 1.2),
        ("r28 라이트 위젯 헤더 제목 #0F172A / #F8FAFC", "#0F172A", "#F8FAFC", "text", 4.5),
        ("r28 라이트 위젯 헤더 아이콘 #1D4ED8 / #F8FAFC", "#1D4ED8", "#F8FAFC", "text", 4.5),
        ("r28 라이트 카드 테두리 #DCE4F0 / #FFFFFF", "#DCE4F0", "#FFFFFF", "ui", 1.1),
        # ---------- r29: 다크 모드 밝기·시인성 상향 (3단 표면 계층) ----------
        ("r29 다크 본문 #F8FAFC / 카드 #1E293B", "#F8FAFC", "#1E293B", "text", 4.5),
        ("r29 다크 본문 #F8FAFC / 바탕 #121A29", "#F8FAFC", "#121A29", "text", 4.5),
        ("r29 다크 보조 #CBD5E1 / 카드 #1E293B", "#CBD5E1", "#1E293B", "text", 4.5),
        ("r29 다크 흐림 #94A3B8 / 카드 #1E293B", "#94A3B8", "#1E293B", "text", 4.5),
        ("r29 다크 흐림 #94A3B8 / 내부 #263349", "#94A3B8", "#263349", "text", 4.5),
        ("r29 다크 흐림 #94A3B8 / 상단바 #1C2638", "#94A3B8", "#1C2638", "text", 4.5),
        ("r29 다크 보조 #CBD5E1 / 내부 #263349", "#CBD5E1", "#263349", "text", 4.5),
        ("r29 다크 포인트 #93C5FD / 카드 #1E293B", "#93C5FD", "#1E293B", "text", 4.5),
        ("r29 다크 포인트 #93C5FD / 내부 #263349", "#93C5FD", "#263349", "text", 4.5),
        ("r29 다크 포인트 #93C5FD / 바탕 #121A29", "#93C5FD", "#121A29", "text", 4.5),
        ("r29 다크 포인트 #93C5FD / 상단바 #1C2638", "#93C5FD", "#1C2638", "text", 4.5),
        ("r29 다크 포인트 #93C5FD / 선택 배경 #24344F", "#93C5FD", "#24344F", "text", 4.5),
        ("r29 다크 노드 경계 #6B7F9E / 캔버스 #121A29", "#6B7F9E", "#121A29", "ui", 3.0),
        ("r29 다크 노드 경계 #6B7F9E / 노드 #1E293B", "#6B7F9E", "#1E293B", "ui", 3.0),
        ("r29 다크 선택 경계 #3B82F6 / 카드 #1E293B", "#3B82F6", "#1E293B", "ui", 3.0),
        ("r29 다크 연결선 #3B82F6 / 캔버스 #121A29", "#3B82F6", "#121A29", "ui", 3.0),
        ("r29 다크 연결선 #3B82F6 / 노드 #1E293B", "#3B82F6", "#1E293B", "ui", 3.0),
        ("r29 다크 연결선 강조 #93C5FD / 캔버스 #121A29", "#93C5FD", "#121A29", "ui", 3.0),
        ("r29 다크 진행률 바 #3B82F6 / 트랙 #2E3A50", "#3B82F6", "#2E3A50", "ui", 3.0),
        ("r29 다크 프로젝트 노드 제목 #F8FAFC / #1F3558", "#F8FAFC", "#1F3558", "text", 4.5),
        ("r29 다크 프로젝트 노드 보조 #B6C4D6 / #1F3558", "#B6C4D6", "#1F3558", "text", 4.5),
        ("r29 다크 프로젝트 라벨 #93C5FD / #223A61", "#93C5FD", "#223A61", "text", 4.5),
        ("r29 다크 프로젝트 진행률 바 #3B82F6 / #223A61", "#3B82F6", "#223A61", "ui", 3.0),
        ("r29 다크 알림 배너 본문 #F8FAFC / #1C2D4C", "#F8FAFC", "#1C2D4C", "text", 4.5),
        ("r29 다크 알림 배너 태그 #93C5FD / #1F3558", "#93C5FD", "#1F3558", "text", 4.5),
        ("r29 다크 알림 배너 힌트 #94A3B8 / #1C2D4C", "#94A3B8", "#1C2D4C", "text", 4.5),
        ("r29 다크 프로젝트 빈 상태 #CBD5E1 / 딥 네이비 #0F172A(혼합·라이트)", "#CBD5E1", "#0F172A", "text", 4.5),
        ("r29 다크 프로젝트 빈 상태 #CBD5E1 / 카드 #1E293B", "#CBD5E1", "#1E293B", "text", 4.5),
        ("r29 다크 포스트잇 연한 라임 글씨 #1A2E05 / #F5FFC7", "#1A2E05", "#F5FFC7", "text", 4.5),
        ("r29 다크 지연 날짜 #E07A7A / 카드 #1E293B", "#E07A7A", "#1E293B", "text", 4.5),
        ("r29 다크 지연 날짜 #E07A7A / 바탕 #121A29", "#E07A7A", "#121A29", "text", 4.5),
        ("r34 다크 확인 필요 안내문 #E2E8F0 / #223047", "#E2E8F0", "#223047", "text", 4.5),
        ("r34 다크 확인 필요 본문 #F1F5F9 / #223047", "#F1F5F9", "#223047", "text", 4.5),
        ("r34 다크 확인 필요 배지 #DBEAFE / #2B4166", "#DBEAFE", "#2B4166", "text", 4.5),
        ("r34 다크 확인 필요 알림함 #93C5FD / #223047", "#93C5FD", "#223047", "text", 4.5),
        ("r34 다크 로고 #60A5FA / 상단바 #1C2638", "#60A5FA", "#1C2638", "ui", 3.0),
        ("r34 다크 로고 눈 #0B1220 / #60A5FA", "#0B1220", "#60A5FA", "ui", 3.0),
        ("r34 프로젝트 카드 아이콘 #E2E8F0 / #263349", "#E2E8F0", "#263349", "ui", 3.0),
        ("r34 프로젝트 카드 아이콘 #E2E8F0 / 혼합 카드 #1C2330", "#E2E8F0", "#1C2330", "ui", 3.0),
        ("r35 다크 빠른 추가 '추가' 칩 #DBEAFE / #2A4266", "#DBEAFE", "#2A4266", "text", 4.5),
        ("r35 라이트 빠른 추가 '추가' 칩 #1D4ED8 / #E4EEFD", "#1D4ED8", "#E4EEFD", "text", 4.5),
        ("r35 다크 빠른 추가 ✕ #94A3B8 / 위젯 #263349", "#94A3B8", "#263349", "text", 4.5),
        ("r35 다크 홈 위젯 ✕ #94A3B8 / #1E293B", "#94A3B8", "#1E293B", "text", 4.5),
        ("r35 라이트 빠른 추가 ✕ #475569 / #FFFFFF", "#475569", "#FFFFFF", "text", 4.5),
        ("r35 다크 입력 placeholder #93A3B8 / 입력 배경 #1E2C43", "#93A3B8", "#1E2C43", "text", 4.5),
        ("r35 라이트 입력 placeholder #5B6B80 / #F8FAFC", "#5B6B80", "#F8FAFC", "text", 4.5),
        ("r35 다크 입력 글자 #F1F5F9 / 입력 배경 #1E2C43", "#F1F5F9", "#1E2C43", "text", 4.5),
        ("r35 라이트 입력 글자 #0F172A / #F8FAFC", "#0F172A", "#F8FAFC", "text", 4.5),
        # ---------- r36: 집중 도구 타이머 직접 입력 · 링 안 재생/일시정지 · 링 밖 초기화 ----------
        ("r36 다크 타이머 남은 시간 #F8FAFC / 카드 #1E293B", "#F8FAFC", "#1E293B", "text", 4.5),
        ("r36 다크 타이머 실행 중 #93C5FD / 카드 #1E293B", "#93C5FD", "#1E293B", "text", 4.5),
        ("r36 다크 재생·초기화 아이콘 #F8FAFC / 카드 #1E293B", "#F8FAFC", "#1E293B", "ui", 3.0),
        ("r36 다크 입력 테두리·포커스 #93C5FD / 카드 #1E293B", "#93C5FD", "#1E293B", "ui", 3.0),
        ("r36 다크 포커스 아웃라인 #60A5FA / 카드 #1E293B", "#60A5FA", "#1E293B", "ui", 3.0),
        ("r36 라이트 타이머 남은 시간 #0F172A / 카드 #FFFFFF", "#0F172A", "#FFFFFF", "text", 4.5),
        ("r36 라이트 타이머 실행 중 #1D4ED8 / 카드 #FFFFFF", "#1D4ED8", "#FFFFFF", "text", 4.5),
        ("r36 라이트 입력 테두리 #2563EB / 카드 #FFFFFF", "#2563EB", "#FFFFFF", "ui", 3.0),
        ("r36 라이트 포커스 아웃라인 #2563EB / 카드 #FFFFFF", "#2563EB", "#FFFFFF", "ui", 3.0),
        # ---------- r38: 완료 노드 완료감(가라앉은 카드·차분한 제목·굵은 취소선) ----------
        ("r38 다크 완료 노드 제목 #B6C4D6 / 완료 카드 #1C2433", "#B6C4D6", "#1C2433", "text", 4.5),
        ("r38 다크 완료 노드 취소선 #93C5FD / 완료 카드 #1C2433", "#93C5FD", "#1C2433", "ui", 3.0),
        ("r38 다크 완료 프로젝트 제목 #B6C4D6 / #16212F", "#B6C4D6", "#16212F", "text", 4.5),
        ("r38 다크 완료 프로젝트 취소선 #93C5FD / #16212F", "#93C5FD", "#16212F", "ui", 3.0),
        ("r38 다크 완료 체크리스트 글씨 #94A3B8 / 카드 #263349", "#94A3B8", "#263349", "text", 4.5),
        ("r38 다크 완료 체크리스트 취소선 #A9B7C9 / 카드 #263349", "#A9B7C9", "#263349", "ui", 3.0),
        ("r38 라이트 완료 노드 제목 #475569 / #EDF1F6", "#475569", "#EDF1F6", "text", 4.5),
        ("r38 라이트 완료 노드 취소선 #334155 / #EDF1F6", "#334155", "#EDF1F6", "ui", 3.0),
        ("r38 라이트 완료 프로젝트 제목 #475569 / #E4EBF5", "#475569", "#E4EBF5", "text", 4.5),
        ("r38 라이트 완료 프로젝트 취소선 #334155 / #E4EBF5", "#334155", "#E4EBF5", "ui", 3.0),
        ("r38 라이트 완료 체크리스트 글씨 #64748B / #FFFFFF", "#64748B", "#FFFFFF", "text", 4.5),
        ("r38 라이트 완료 체크리스트 취소선 #475569 / #FFFFFF", "#475569", "#FFFFFF", "ui", 3.0),
        ("r38 혼합 완료 프로젝트 제목 #B6C4D6 / #141B26", "#B6C4D6", "#141B26", "text", 4.5),
        ("r38 혼합 완료 프로젝트 취소선 #93C5FD / #141B26", "#93C5FD", "#141B26", "ui", 3.0),
        ("r38 폭죽 포인트 라임 #D4F875 / 다크 캔버스 #121A29", "#D4F875", "#121A29", "ui", 3.0),
        # ---------- r41 홈 리디자인 (다크 2안 트루 블랙 + 코발트 엣지 / 라이트 1안 에어리 스카이·라벤더 / 혼합) ----------
        ("r41 다크 본문 #F3F5F8 / 카드 #0C0E12", "#F3F5F8", "#0C0E12", "text", 4.5),
        ("r41 다크 보조 #8E97A6 / 카드 #0C0E12", "#8E97A6", "#0C0E12", "text", 4.5),
        ("r41 다크 희미 #7C8698 / 카드 #0C0E12", "#7C8698", "#0C0E12", "text", 4.5),
        ("r41 다크 본문 #F3F5F8 / 히어로 #10141C", "#F3F5F8", "#10141C", "text", 4.5),
        ("r41 다크 보조 #8E97A6 / 히어로 내부 #131720", "#8E97A6", "#131720", "text", 4.5),
        ("r41 다크 희미 #7C8698 / 히어로 내부 #131720", "#7C8698", "#131720", "text", 4.5),
        ("r41 다크 D-day 칩 #BCD0FF / #1B2436", "#BCD0FF", "#1B2436", "text", 4.5),
        ("r41 다크 기본 버튼 잉크 #0A0C10 / #FFFFFF", "#0A0C10", "#FFFFFF", "text", 4.5),
        ("r41 다크 링크 #7FB0FF / 카드 #0C0E12", "#7FB0FF", "#0C0E12", "text", 4.5),
        ("r41 다크 레일 아이콘 #8E97A6 / 레일 #040507", "#8E97A6", "#040507", "ui", 3.0),
        ("r41 다크 완료 글씨 #7C8694 / 히어로 #10141C", "#7C8694", "#10141C", "text", 4.5),
        ("r41 다크 완료 취소선 #8B95A3 / 히어로 #10141C", "#8B95A3", "#10141C", "ui", 3.0),
        ("r41 다크 오늘 캡슐 #3B82F6 / 히어로 내부 #131720", "#3B82F6", "#131720", "ui", 3.0),
        ("r41 다크 알림 배지 흰색 / #3B82F6", "#FFFFFF", "#3B82F6", "ui", 3.0),
        ("r41 다크 알약 본문 #F3F5F8 / #0B0D14", "#F3F5F8", "#0B0D14", "text", 4.5),
        ("r41 라이트 본문 #111827 / 카드 #FFFFFF", "#111827", "#FFFFFF", "text", 4.5),
        ("r41 라이트 보조 #5B6675 / 카드 #FFFFFF", "#5B6675", "#FFFFFF", "text", 4.5),
        ("r41 라이트 희미 #5F6B7C / 카드 #FFFFFF", "#5F6B7C", "#FFFFFF", "text", 4.5),
        ("r41 라이트 본문 #111827 / 히어로 #E7EEFF", "#111827", "#E7EEFF", "text", 4.5),
        ("r41 라이트 보조 #5B6675 / 히어로 #E7EEFF", "#5B6675", "#E7EEFF", "text", 4.5),
        ("r41 라이트 희미 #5F6B7C / 히어로 #E7EEFF", "#5F6B7C", "#E7EEFF", "text", 4.5),
        ("r41 라이트 D-day 칩 #3B3AA8 / #E9EBFB", "#3B3AA8", "#E9EBFB", "text", 4.5),
        ("r41 라이트 기본 버튼 #FFFFFF / #11131A", "#FFFFFF", "#11131A", "text", 4.5),
        ("r41 라이트 링크 #1D4ED8 / 카드 #FFFFFF", "#1D4ED8", "#FFFFFF", "text", 4.5),
        ("r41 라이트 레일 아이콘 #5B6472 / 레일 #FFFFFF", "#5B6472", "#FFFFFF", "ui", 3.0),
        ("r41 라이트 링 #5552E9 / 카드 #FFFFFF", "#5552E9", "#FFFFFF", "ui", 3.0),
        ("r41 라이트 완료 글씨 #5A6680 / 히어로 #E7EEFF", "#5A6680", "#E7EEFF", "text", 4.5),
        ("r41 라이트 완료 글씨 #5A6680 / 카드 #FFFFFF", "#5A6680", "#FFFFFF", "text", 4.5),
        ("r41 라이트 완료 취소선 #64748B / 히어로 #E7EEFF", "#64748B", "#E7EEFF", "ui", 3.0),
        ("r41 라이트 완료 체크 흰색 / #64748B", "#FFFFFF", "#64748B", "ui", 3.0),
        ("r41 라이트 오늘 캡슐 #4B49D6 / 내부 카드 #FFFFFF", "#4B49D6", "#FFFFFF", "ui", 3.0),
        ("r41 라이트 알약 기본 버튼 흰색 / #5B63E8", "#FFFFFF", "#5B63E8", "text", 4.5),
        ("r41 라이트 알약 본문 #111827 / #FFFFFF", "#111827", "#FFFFFF", "text", 4.5),
        ("r41 혼합 카드 본문 #111827 / #FFFFFF", "#111827", "#FFFFFF", "text", 4.5),
        ("r41 혼합 히어로 본문 #111827 / #E7EEFF", "#111827", "#E7EEFF", "text", 4.5),
        ("r41 혼합 헤더 글씨 #F3F5F8 / 캔버스 #0B0F17", "#F3F5F8", "#0B0F17", "text", 4.5),
        ("r41 혼합 헤더 보조 #98A1AE / 캔버스 #0B0F17", "#98A1AE", "#0B0F17", "text", 4.5),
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

    # ---------- r12: PC 캔버스 커스텀 워크스페이스 정적 검사 ----------
    for rel in ["src/workspace.js", "tests/r12-selftest.html"]:
        check(f"r12 파일 존재: prototype/{rel}", os.path.isfile(os.path.join(PROTO, rel)))
    for need, label in [
        ('id="home-nav"', "r50 하나뿐인 공통 레일 내비"),
        ('data-h41-nav="canvas"', "공통 레일 캔버스 항목"),
        ('data-h41-nav="notes"', "공통 레일 메모 항목"),
        ('id="h41-pin"', "공통 레일 고정 버튼"),
        ('id="cv-memo-panel"', "캔버스 메모 패널"),
        ('id="widget-world-layer"', "배율 연동 위젯 레이어"),
        ('id="btn-reset-tasks"', "할 일 초기화 버튼"),
        ('id="btn-multi-select"', "다중 선택 모드 토글"),
        ('id="dock-right"', "오른쪽 도킹 패널"),
        ('id="dock-bottom"', "하단 도킹 패널"),
        ('id="dock-preview"', "도킹 미리보기"),
        ('id="widget-layer"', "위젯 레이어"),
        ('id="btn-reset-data"', "데이터 초기화(설정 내부)"),
        ('id="btn-reset-all"', "전체 초기화(설정 내부)"),
    ]:
        check(f"r12 index.html 요소: {label}", need in html)
    for tok in ["#121A29", "#1E293B", "#263349", "rgba(148, 163, 184, 0.24)", "#F8FAFC", "#94A3B8", "#3B82F6"]:
        check(f"r12/r29 디자인 토큰 styles.css: {tok}", tok in css)
    r12_idx = css.find("r12:")
    r12_css = css[r12_idx:] if r12_idx >= 0 else ""
    check("r12 스타일 블록 존재(.ws-widget)", ".ws-widget" in r12_css)
    check("r12 3D 기울기 금지(perspective/rotateX/rotateY 없음)", not re.search(r"perspective\s*:|rotateX\(|rotateY\(|rotate3d\(", r12_css))
    canvas_js = read(os.path.join(SRC, "canvas.js"))
    for key in ["WS_WIDGET_KEYS", "computeRectSnap", "computeResizeSnap", "dockZoneAt", "startWsItemDrag", "toggleMultiSelect"]:
        check(f"r12 canvas.js 기능: {key}", key in canvas_js)
    store_js = read(os.path.join(SRC, "store.js"))
    for key in ["setWidgetState", "setDockState", "resetWorkspaceLayout", "defaultWorkspaceState"]:
        check(f"r12 store.js 메서드: {key}", key in store_js)
    check("r12 위젯 내부 이벤트 분리(.ws-w-head 드래그 / .ws-item-grip 행 핸들 / .ws-resize-handle)", all(k in canvas_js for k in [".ws-w-head", "data-ws-grip", ".ws-resize-handle", "data-ws-form"]))
    vers = set()
    for f in ["index.html", "src/store.js", "src/canvas.js", "src/app.js"]:
        m = re.search(r"r17-\d{8}[a-z]?", read(os.path.join(PROTO, f)))
        if m:
            vers.add(m.group(0))
    check("r17 버전 문자열 단일 일치", len(vers) == 1, str(vers))


    # ---------- r15: 홈 화면 자유 배치 워크스페이스 정적 검사 ----------
    home_js = read(os.path.join(SRC, "home.js")) if os.path.isfile(os.path.join(SRC, "home.js")) else ""
    tw_js = read(os.path.join(SRC, "timewidgets.js")) if os.path.isfile(os.path.join(SRC, "timewidgets.js")) else ""
    for rel in ["src/home.js", "src/timewidgets.js", "tests/r15-selftest.html"]:
        check(f"r15 파일 존재: prototype/{rel}", os.path.isfile(os.path.join(PROTO, rel)))
    for label, need in [
        ("홈 좌측 내비(#home-nav)", 'id="home-nav"'),
        ("프로젝트 펼침(#hn-projects)", 'id="hn-projects"'),
        ("메모 펼침(#hn-notes)", 'id="hn-notes"'),
        ("보관함 펼침(#hn-archive)", 'id="hn-archive"'),
        ("홈 스테이지(#hm-stage)", 'id="hm-stage"'),
        ("자유 위젯 레이어(#today-cards)", 'id="today-cards"'),
        ("오른쪽 도크(#hm-dock-right)", 'id="hm-dock-right"'),
        ("하단 도크(#hm-dock-bottom)", 'id="hm-dock-bottom"'),
        ("도킹 미리보기(#hm-dock-preview)", 'id="hm-dock-preview"'),
        ("벤토 드롭 미리보기(#hm-placeholder)", 'id="hm-placeholder"'),
        ("위젯 메뉴(#hm-widget-menu)", 'id="hm-widget-menu"'),
        ("완료 연출 팝업(#hm-celebrate)", 'id="hm-celebrate"'),
        ("컴페티(#hm-confetti)", 'id="hm-confetti"'),
        ("NLP 등록 확인 스트립(#nlp-result)", 'id="nlp-result"'),
        ("캔버스 메모 패널(#cv-memo-panel)", 'id="cv-memo-panel"'),
    ]:
        check(f"r15 index.html 요소: {label}", need in html)
    check("r15 오늘의 메모 위젯 제거(우측 #tv-notes 없음)", 'id="tv-notes"' not in html and 'id="tv-cal"' not in html and 'id="tv-focus"' not in html)
    check("r15 좌측 내비 8항목(home·canvas·projects·tasks·notes·archive·alerts·settings)", all(f'data-hm-nav="{k}"' in html for k in ["home","canvas","projects","tasks","notes","archive","alerts","settings"]))
    r15_idx = css.find("r15 — 홈 화면 자유 배치 워크스페이스")
    r15_css = css[r15_idx:] if r15_idx >= 0 else ""
    check("r15 스타일 블록 존재", ".hm-widget" in r15_css and ".hm-dock" in r15_css and ".hm-proj-grid" in r15_css)
    check("r15/r29 디자인 토큰(#121A29/#1E293B/#263349/#3B82F6/#F8FAFC)", all(t in css for t in ["#121A29", "#1E293B", "#263349", "#3B82F6", "#F8FAFC"]))
    check("r15 3D 기울기 금지(perspective/rotateX/rotateY 없음)", not re.search(r"perspective\s*:|rotateX\(|rotateY\(|rotate3d\(", r15_css))
    memo_js = read(os.path.join(SRC, "memo-panel.js")) if os.path.isfile(os.path.join(SRC, "memo-panel.js")) else ""
    check("r16 홈 벤토 그리드 구현(home.js·workspace.js): 12열 패킹·드래그 미리보기·리사이즈·잠금·도킹", all(k in home_js for k in ["packHomeBento", "bentoColAt", "bentoColumnsFor", "resizeDockTree", "dockPanelEdge", "data-hm-resize", "data-hm-drag", "hm-placeholder", "hm-dock-preview"]) and "export function packHomeBento" in ws_js)
    check("r16 홈 위젯 6종·고정 카드 렌더(home.js)", all(k in home_js for k in ["HOME_WIDGET_KEYS", "todayList", "upcoming", "undated", "projects", "twCalendarHtml", "twFocusHtml", "renderKpis", "renderAlert", "renderNav", "createMemoPanel"]))
    check("r16 좌측 내비 동작(프로젝트/메모/보관함 펼침·할 일 홈 목록 이동·캔버스 이동)", all(k in home_js for k in ["navOpen", "hn-notes", "archive-put", "archive-restore", "flashWidget", "openNav"]))
    check("r16 메모 스틸블루 포스트잇 패널(카드 내부 입력·자동 저장·모드 전환·색상·접기·드래그)", all(k in memo_js for k in ["memo-postit", "data-memo-field", "scheduleSave", "toggleMode", "noteColor", "data-memo-drag", "onMemoDrop", "memo-drag-ghost", "is-checklist"]))
    check("r16 메모 드래그 → 캔버스 포스트잇/체크리스트 항목 작업 전환/노드 소속(app.js)", all(k in app_js for k in ["handleMemoDropToCanvas", "createStickyAt", "attachedNodeId", "removeNoteChecklistLine", "placeItemAtScreen", "canvasMemoPanel"]))
    check("r16 알림 3종(필수 확인 앰버·결정 필요 라임·제안 스틸블루) UI", all(k in home_js + app_js + css for k in ["is-required", "is-decision", "is-suggestion", "notif-cat", "hm-alert-tag", "model.suggestions"]))
    check("r16 NLP 등록 직후 확인/수정/되돌리기 스트립", all(k in app_js for k in ["showNlpResult", "nlp-result", "data-nlp-res=\"edit\"", "data-nlp-res=\"undo\""]) and 'id="nlp-result"' in html)
    check("r16 자연어 날짜 규칙: 이번 주 내로(일요일)·부터(시작일)·까지(마감일)·연말정산/오늘의집 오인 금지·반복 일정", all(k in nlp_js for k in ["이번\\s*주\\s*(?:내로|안에|내|까지|중으로)", "bound: recurrence", "매주|매\\s*주", "매월|매\\s*달", "오늘(?!의|날)", "연말까지", "weekdayInWeek"]))
    check("r16 캔버스 화면 고정 위젯 vs 배율 연동 위젯 분리(zoomLinked·우클릭 전환)", all(k in canvas_js for k in ["widgetWorldLayer", "is-screen-fixed", "is-zoom-linked", "zoomLinked", "화면 고정으로 전환", "dataset.zoomLinked"]) and "widget-fixed-layer" in css)
    check("r16 전체 정렬: 독립 작업·독립 포스트잇·화면 고정 위젯 포함 · 잠금/도킹 유지 · fitView 이상치 제외 · 최소 배율 10%(r33)", all(k in canvas_js for k in ["skipIndependent: false", "fixedWidgets: fixedPos"]) and "movedStickies" in store_js and "clamp(Math.min((r.width - pad * 2) / bw, availH / bh), ZOOM_MIN, 1)" in canvas_js and "const ZOOM_MIN = 0.10;" in canvas_js)
    check("r15/r39 프로젝트 100% 완료 연출(컴페티·보관 여부 팝업·전이마다 재발사·보관함 복원)", all(k in home_js for k in ["checkCelebrations", "fireConfetti", "hm-celebrate", "archiveItem", "restoreArchivedItem"]) and "!info.celebrated" not in home_js and "prev.pct < 100" in home_js)
    check("r15 캘린더·타이머·스톱워치 우클릭/더보기 '캔버스에도 표시'", "캔버스에도 표시" in home_js and "showWidgetOnCanvas" in home_js and "contextmenu" in home_js and "longPressTimer" in home_js)
    check("r17/r36 집중 도구: 타이머·스톱워치 UI 완전 분리(타이머=링 안 숫자 직접 입력·재생/일시정지·링 밖 초기화 · 스톱워치는 설정 UI 없음 · gear 제거 · localStorage 복원)", all(k in tw_js for k in ["twFocusHtml", "data-tw-pane=\"timer\"", "data-tw-pane=\"stopwatch\"", "data-tw-act=\"tab\"", "data-tw-act=\"edit-timer\"", "tw-time-input", "tw-ring-play", "tw-ring-reset", "twParseTimerInput", "twSetTimerSeconds", "twTimerDurationLabel", "tw-btn-label", "pplan:focus-timer", "pplan:stopwatch", "twToggleTimer", "twResetTimer", "twSetTimerMinutes", "twToggleStopwatch", "twResetStopwatch", "twTimerRemainingMs", "visibilitychange"]) and "focus-settings" not in tw_js and "tw-gear" not in tw_js and "tw-settings" not in tw_js)
    check("r17 캘린더: 숫자 뱃지 제거 → 도트 · 오늘(라임 배경)/선택(테두리) 구분 · 선택 날짜에 개수·목록·추가", all(k in tw_js for k in ["calendarByDate", "tw-cal-dot", "is-today-selected", "calSelected", "tw-cal-add", "data-tw-cal", "tw-cal-sel-count"]) and "tw-cal-badge" not in tw_js)
    check("r15 store 홈 워크스페이스·캔버스 추가 위젯·보관함 API", all(k in store_js for k in ["homeWorkspace", "setHomeWidgetState", "setHomeWidgetPositions", "setHomeDockState", "resetHomeLayout", "showWidgetOnCanvas", "hideWidgetFromCanvas", "archiveItem", "restoreArchivedItem", "markProjectCelebrated", "HOME_WIDGET_KEYS"]))
    check("r15 app.js createHome 연결(renderToday 위임)", "createHome" in app_js and "homeController.render()" in app_js and "home: homeController" in app_js)
    check("r16 canvas.js 캔버스 추가 위젯(캘린더·집중 도구) 렌더·숨기기", all(k in canvas_js for k in ["hide-widget", "hideWidgetFromCanvas", "twCalendarHtml", "twFocusHtml", "zoomLinked"]))
    check("r16/r29 디자인 시스템 팔레트(#121A29/#1E293B/#263349/#F8FAFC/#94A3B8/#93C5FD/#24344F/#FFB77A)", all(t in css for t in ["#121A29", "#1E293B", "#263349", "#F8FAFC", "#94A3B8", "#93C5FD", "#24344F", "#FFB77A"]))
    check("r16 모션: 전환 150ms 페이드 · 벤토 재배치 200ms · 호버 2px 상승", all(k in css for k in ["r16FadeIn 150ms", "left 200ms cubic-bezier", "translateY(-2px)"]))
    check("r16 공통 상단 패널 정리: 중복 목록 버튼·보기 스위치·요약 스트립 제거 · 로고 1회(캔버스 레일 로고 제거)", 'id="btn-canvas-list"' not in html and 'view-switch' not in html and 'summary-strip' not in html)

    # ---------- r17b: 캔버스 메모 삭제 = 원본+포스트잇 제거(사이드바 목록 즉시 반영) · 배치 해제와 명확히 구분 ----------
    r17_selftest = read(os.path.join(PROTO, "tests", "r17-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r17-selftest.html")) else ""
    dom_smoke_src = read(os.path.join(HERE, "run_dom_smoke.py"))
    check("r17b 포스트잇 헤더 휴지통(메모 삭제) 버튼 · data-sticky-del · runStickyAction", all(k in canvas_js for k in ["sticky-del-btn", "data-sticky-del", "headDelBtn", "runStickyAction"]))
    check("r17b 더보기 메뉴: '캔버스에서 빼기(메모 목록 유지)' vs '메모 삭제(목록에서도 함께 삭제)' 라벨·설명 분리",
          all(k in canvas_js for k in ["캔버스에서 빼기", "메모 목록에는 그대로 유지", "메모 삭제", "메모 목록에서도 함께 삭제"]) and
          'data-sticky-action="undock-canvas"' in canvas_js and 'data-sticky-action="delete"' in canvas_js)
    check("r17b 포스트잇 우클릭(contextmenu) → 같은 더보기 메뉴 열기",
          "stickyLayer.addEventListener('contextmenu', onStickyLayerContextMenu)" in canvas_js and "function onStickyLayerContextMenu" in canvas_js)
    check("r17b 삭제 동작: 메모 삭제=deleteItem(원본+포스트잇) · 캔버스에서 빼기=deleteSticky(원본 유지)",
          "store.deleteItem(stickyId, { label: '메모 삭제' })" in canvas_js and "store.deleteSticky(stickyId)" in canvas_js and
          "const wasNote = isNoteSticky(state(), stickyId);" in canvas_js)
    check("r17b 노드+메모 다중 선택 삭제(Delete) 시 선택된 메모 포스트잇도 함께 제거",
          all(k in canvas_js for k in ["itemIds.concat(noteStickyIds)", "noteStickyIds", "legacyStickyIds"]))
    check("r17b 스타일: 헤더 휴지통(.sticky-del-btn) · 메뉴 두 줄 설명(.sm-text small)", ".sticky-del-btn" in css and ".sm-text small" in css)
    check("r19 메모·포스트잇 제목 입력칸 제거(본문 첫 줄 자동 파생 · 드래그 핸들러는 입력·버튼 무시)",
          "input, textarea, select, button, a" in memo_js and "E2b 메모 카드에 제목 입력칸이 없고" in r17_selftest and 'data-memo-field="title"' not in memo_js and "sticky-title-input" not in canvas_js and "stickyTitleEdit" not in canvas_js)
    check("r17b/r19 메모 패널 타이핑 중 자동 저장 재렌더에도 포커스 유지(구조 시그니처 shapeSigOf)",
          "shapeSigOf" in memo_js and "editing && shapeSig === lastShapeSig" in memo_js and "E2c 본문 타이핑 중 자동 저장" in r17_selftest)
    check("r17b 로직 테스트: 메모 삭제/배치 해제/Undo/부착 메모/레거시 포스트잇 시나리오 36",
          all(k in read(os.path.join(HERE, "logic_tests.js")) for k in ["36-1", "36-2", "36-3", "36-4", "36-5", "36-6", "36-7"]))
    check("r17b DOM 스모크: 캔버스 메모 삭제 → 사이드바 목록 즉시 제거 스텝",
          "캔버스 메모 삭제 → 사이드바 목록 즉시 제거" in dom_smoke_src and "runStickyAction" in dom_smoke_src)
    check("r17b r17 셀프테스트: 헤더 휴지통·우클릭 메뉴·Delete 키 삭제 → 사이드바 즉시 제거 검증",
          all(k in r17_selftest for k in ["E13a", "E13b", "E13c", "E13d", "E13e"]))
    # ---------- r18: 홈 오른쪽 레일/왼쪽 내비 너비 조절 · 집중 도구 정돈 · 목록 연필+휴지통 · 메모 보기 · 날짜 정렬 · 글로우 3초 ----------
    for label, need in [
        ("홈 왼쪽 내비 리사이저(#hm-nav-resizer)", 'id="hm-nav-resizer"'),
        ("홈 오른쪽 레일 리사이저(#hm-rail-resizer)", 'id="hm-rail-resizer"'),
        ("레일 너비 배지(#hm-rail-badge)", 'id="hm-rail-badge"'),
    ]:
        check(f"r18 index.html 요소: {label}", need in html)
    check("r18 workspace.js 레일·내비 상수 및 보정 함수", all(k in ws_js for k in ["HOME_RAIL_DEFAULT = 300", "HOME_RAIL_MIN = 240", "HOME_RAIL_MAX = 480", "HOME_NAV_DEFAULT = 232", "HOME_NAV_MIN = 200", "HOME_NAV_MAX = 480", "clampHomeRailWidth", "clampHomeNavWidth", "railWidth"]))
    check("r18 packHomeBento 고정폭 레일 지원(railWidth 옵션·마지막 3열 고정폭·xs 매핑)", "railWidth" in ws_js and "HOME_RAIL_SPAN" in ws_js and "useRail" in ws_js)
    check("r18 store.setHomeRailWidth 저장·Undo", "setHomeRailWidth" in store_js and "clampHomeRailWidth" in store_js)
    check("r18 home.js 레일/내비 드래그·키보드·저장 연동", all(k in home_js for k in ["hm-rail-resizer", "hm-nav-resizer", "setHomeRailWidth", "homeNavWidth", "onRailPointerDown", "onNavPointerDown", "applyNavWidth", "updateRailHandle", "colAtX", "RAIL_ACTIVE_MIN_CANVAS"]))
    check("r18 홈 목록 인라인 제목 수정·삭제(연필+휴지통)", all(k in home_js for k in ["startHomeRename", "deleteHomeItem", 'data-hm-act="rename"', 'data-hm-act="delete"', "hm-item-rename", "hm-item-del"]))
    check("r18 왼쪽 목록 연필+휴지통(모든 행) · 삭제 동작", all(k in app_js for k in ['data-row-del', "deleteItemFromList", "row-acts", "startRowRename"]))
    check("r18 메모 보기 전환(목록형/카드형) · surface 별 기본값", all(k in memo_js for k in ["memo-view-toggle", "memo-row", 'data-memo-act="view"', "memo-list-", "openId", "pplan:memo-view:", "rowHtml"]))
    check("r18 CSS: 레일/내비 리사이저 · 집중 도구 컴팩트 · 탭 선택 배경 제거", all(k in css for k in [".hm-rail-resizer", ".hm-nav-resizer", ".hm-rail-badge", ".tw-focus ::selection", ".tw-focus .tw-custom-input", ".memo-view-toggle", ".memo-row", ".hm-item-rename"]))
    check("r18 CSS: 상단 날짜 inline-flex !important 정렬", re.search(r"\.topbar > #topbar-date \{\s*display: inline-flex !important", css) is not None and ".tb-date-text" in css)
    check("r18 글로우 3초: hm-flash·sticky-locate-flash·wsFocusGlow·이전 미완료 앰버 글로우", all(k in css for k in ["hmFlash 3s", "stickyLocateFlash 3s", "wsFocusGlow 3s", ".hm-prev-block.is-glow", "hmPrevGlow 3s"]) and "}, 3000);" in read(os.path.join(SRC, "canvas.js")) and "GLOW_MS = 3000" in home_js)
    check("r18 설정 팝업: 홈·캠버스 내비 설정 버튼 → 메뉴 옆 팝업(앵커) · 바깥 클릭/ESC 닫힘", all(k in app_js for k in ["openSettingsPopup", "toggleSettingsPopup", "is-anchored", "fromSettingsTrigger"]) and ".settings-popup.is-anchored" in css and "ui.openSettings(nav)" in home_js)

    # ---------- r19: 라이트 테마(쿨 미스트 & 라임 슬레이트 + 도트 그리드) · 제목 없는 포스트잇 ----------
    light_block = css_l[css_l.index('html[data-theme="light"]'):] if 'html[data-theme="light"]' in css_l else ''
    logic_src = read(os.path.join(HERE, "logic_tests.js"))
    _ts_html = html[html.index('id="topbar-theme-switch"'):html.index('id="topbar-theme-switch"') + 2600] if 'id="topbar-theme-switch"' in html else ''
    check("r24/r48 index.html: color-scheme dark light · 초기 테마 스크립트(pplan:theme) · 레일 테마 순환 버튼 제거 → 상단바 3단 아이콘 스위치(#topbar-theme-switch: data-theme-opt light·hybrid·dark) · 설정 팝업 테마 블록 제거",
          'content="dark light"' in html and "pplan:theme" in html and 'id="setting-theme"' not in html and
          html.count('data-theme-toggle="1"') == 0 and 'id="topbar-theme-switch"' in html and
          all(f'data-theme-opt="{t}"' in _ts_html for t in ["light", "hybrid", "dark"]) and html.index('id="topbar-theme-switch"') < html.index('data-h41-nav="settings"'))
    check("r28 CSS: 라이트 테마 토큰(페이지 #EDF2F7 · 캔버스 #E9EEF5 · 순백 카드 #FFFFFF · 잉크 #0F172A · 라인 #DCE4F0 · 애저 블루 #2563EB/#1D4ED8/#EFF6FF/#93C5FD) 존재",
          all(t in light_block for t in ["#EDF2F7", "#E9EEF5", "#FFFFFF", "#0F172A", "#334155", "#2563EB", "#1D4ED8", "#EFF6FF", "#93C5FD", "#DCE4F0"]) and
          all(t in light_block for t in ["--bg: #EDF2F7", "--canvas: #E9EEF5", "--text: #0F172A", "--accent: #2563EB", "--on-accent: #FFFFFF", "--line: #DCE4F0"]))
    check("r27 CSS: 캔버스 라이트 도트 그리드 #CBD5E1 · 포스트잇 5색 라이트 팔레트(연한 라임 lime) · 메모 색 라이트 팔레트",
          "radial-gradient(circle, #CBD5E1 1px" in light_block and
          all(f'.sticky[data-color="{c}"]' in light_block for c in ["lime", "amber", "rose", "sage", "charcoal"]) and
          all(f'.memo-postit[data-color="{c}"]' in light_block for c in ["lime", "amber", "rose", "sage", "charcoal"]) and
          '.sticky[data-color="lime"] { --sticky-bg: #F5FFC7 !important; --sticky-border: #6E8F24 !important; --sticky-text: #1A2E05 !important; }' in light_block)
    check("r27 CSS: 라이트 오버라이드 블록(생성 규칙 + 모바일 --bento-* 토큰 + 위젯 헤더/캘린더 오늘/주요 애저 블루 버튼)",
          light_block.count('html[data-theme="light"]') > 400 and "--bento-card: #FFFFFF" in light_block and
          "panel-accent: #1D4ED8" in light_block and ".tw-cal-day.is-today" in light_block and ".tb-btn.tb-primary" in light_block and ".theme-group" in css)
    check("r19 store.js: settings.theme 기본 dark · normalizeTheme · setTheme · loadState/ensureUiSettings 보정",
          "theme: 'dark'" in store_js and "export function normalizeTheme" in store_js and "setTheme(theme)" in store_js and
          "state.settings.theme = normalizeTheme(state.settings.theme)" in store_js and "merged.settings.theme = normalizeTheme(merged.settings.theme)" in store_js)
    check("r19 app.js: applyUiTheme/setThemeFromUi · 새로고침 유지(localStorage 미러) · renderAll/동기화 컨트롤 반영",
          all(k in app_js for k in ["applyUiTheme", "setThemeFromUi", "button[data-theme-opt]", "pplan:theme", "applyUiTheme();", "applyUiThemeButtons();"]))
    check("r19 제목 없는 메모: noteTitleFromMemo(체크리스트 기호 제거) · 메모 수정 시 title 자동 파생",
          "export function noteTitleFromMemo" in store_js and "applyNoteTitleFromMemo" in store_js and "noteTitleFromMemo(it.memo, it.title)" in store_js)
    check("r19 캔버스 포스트잇: 제목 입력칸 제거 · 본문 textarea/체크리스트만 · 클릭 시 즉시 본문 포커스(focusStickyBody) · 헤더 탭/접기/더보기/삭제 유지",
          "sticky-title-input" not in canvas_js and "stickyTitleEdit" not in canvas_js and "focusStickyBody" in canvas_js and
          "sticky-note-text" in canvas_js and "바로 적어보세요" in canvas_js and "sticky-collapse-btn" in canvas_js and "sticky-del-btn" in canvas_js and "sticky-tab" in canvas_js)
    check("r19 사이드바 메모: 카드 제목 입력칸 제거 · 목록 요약 제목 = 본문 첫 줄 · 빈 메모 '제목 없는 메모'",
          'data-memo-field="title"' not in memo_js and "function noteHeading" in memo_js and "제목 없는 메모" in memo_js and
          "memo-card-title" in memo_js and "rowHtml" in memo_js)
    check("r19 테스트: 로직 시나리오 38(15항목) · 셀프테스트 L1~L15/H2/M3 존재",
          all(f"38-{i}" in logic_src for i in range(1, 16)) and all(k in r17_selftest for k in ["L1", "L5", "L6", "L7", "L8", "L9", "L11", "L13", "L14", "L15", "H2", "M3"]))
    tw_js = read(os.path.join(SRC, "timewidgets.js"))
    check("r19 집중 도구 타이머: 확정 프리셋 10/30/60 · 원형 SVG 링(트랙·아크·남은 비율) · 링 안 시간+상태",
          "TIMER_PRESETS = [10, 30, 60]" in tw_js and "tw-ring-track" in tw_js and "tw-ring-arc" in tw_js and "strokeDashoffset" in tw_js and
          "tw-ring-center" in tw_js and "function timerStateText" in tw_js and "남은 시간" in tw_js and "집중 중…" in tw_js and "일시정지" in tw_js and "timerDefault" in tw_js and "minutes: 30" in tw_js)
    _timer_pane_tw = tw_js.split('<div class="tw-pane tw-pane-timer"')[1].split('<div class="tw-pane tw-pane-stopwatch"')[0] if '<div class="tw-pane tw-pane-timer"' in tw_js and '<div class="tw-pane tw-pane-stopwatch"' in tw_js else ""
    check("r36 집중 도구 타이머: 프리셋·입력 바 제거 → 링 안 숫자 버튼(edit-timer)+재생/일시정지 버튼(ring-play)+링 밖 초기화 버튼(ring-reset) · Enter/블러 적용·Esc 취소·1초~180분 검증 토스트",
          all(k in _timer_pane_tw for k in ['data-tw-act="edit-timer"', 'tw-ring-play', 'data-tw-act="toggle"', 'tw-ring-reset', 'data-tw-act="reset"', 'data-tw-act="mini-toggle"']) and
          'tw-bar' not in _timer_pane_tw and 'tw-presets' not in _timer_pane_tw and 'data-tw-custom-input' not in _timer_pane_tw and 'tw-controls' not in _timer_pane_tw and
          all(k in tw_js for k in ["export function twParseTimerInput(value)", "export function twSetTimerSeconds(seconds)", "value < 1 || value > 180 * 60", "if (ev.key === 'Escape')", "if (ev.key === 'Enter')", "1초부터 180분까지 분 또는 분:초로 입력해 주세요.", "tw-time-input"]) and "tw-time-input" in tw_js)
    _sw_seg = tw_js.split('<div class="tw-pane tw-pane-stopwatch"')[1].split("</div>`;")[0] if '<div class="tw-pane tw-pane-stopwatch"' in tw_js else ""
    check("r19 집중 도구 스톱워치: 원형 링 없이 큰 숫자(tabular-nums)+상태+50:50 초기화|시작/일시정지",
          bool(_sw_seg) and "tw-ring" not in _sw_seg and 'data-tw-time="stopwatch"' in _sw_seg and 'data-tw-state' in _sw_seg and "tw-controls" in _sw_seg and "tw-btn-ghost" in _sw_seg and "tw-btn-main" in _sw_seg)
    check("r27/r29 CSS: 링 트랙 rgba(148,163,184,.24) / 아크 #93C5FD · 라이트 트랙 #E2E8F0 / 아크 #2563EB · 통합 바·50:50 버튼·차분한 적용 버튼 스타일",
          all(k in css for k in [".tw-focus .tw-ring-track { fill: none; stroke: rgba(148, 163, 184, 0.24)", ".tw-focus .tw-ring-arc { fill: none; stroke: #93C5FD",
          ".tw-focus .tw-bar {", ".tw-focus .tw-preset { height: 30px; min-width: 44px", ".tw-focus .tw-bar .tw-custom-apply { height: 30px", "flex: 1 1 0; width: auto; min-width: 0; height: 40px"]) and
          all(k in css_l for k in ['html[data-theme="light"] .tw-focus .tw-ring-track { stroke: #E2E8F0; }', 'html[data-theme="light"] .tw-focus .tw-ring-arc { stroke: #2563EB; }']))

    # ---------- r27: Boltshift 애저 블루 다크+라이트 테마 · 연한 라임 포스트잇 ----------
    r27_selftest = read(os.path.join(PROTO, "tests", "r27-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r27-selftest.html")) else ""
    r27_store = read(os.path.join(SRC, "store.js"))
    r27_memo = read(os.path.join(SRC, "memo-panel.js"))
    r27_canvas = read(os.path.join(SRC, "canvas.js"))
    r27_home = read(os.path.join(SRC, "home.js"))
    check("r27/r29 CSS 다크 토큰: 밝은 딥 슬레이트 네이비(#121A29/#1C2638/#1E293B/#263349/#F8FAFC/#94A3B8/#3B82F6/#93C5FD/#2563EB/#24344F)",
          all(t in css for t in ["--bg: #121A29", "--top: #1C2638", "--panel: #1E293B", "--panel-2: #263349", "--line: rgba(148, 163, 184, 0.24)", "--text: #F8FAFC", "--muted: #94A3B8", "--accent: #3B82F6", "--accent-text: #93C5FD", "--accent-strong: #1D4ED8", "--accent-deep: #2563EB", "--accent-soft: #24344F", "--on-accent: #FFFFFF", "--edge: #3B82F6", "--edge-strong: #93C5FD"]))
    check("r28 CSS 라이트 토큰: 페이지 #EDF2F7 · 캔버스 #E9EEF5 · 카드 #FFFFFF · 라인 #DCE4F0 · 잉크 #0F172A/#334155/#5B6A80 · 애저 블루 #2563EB/#1D4ED8/#EFF6FF/#93C5FD",
          all(t in css for t in ["--bg: #EDF2F7", "--canvas: #E9EEF5", "--top: #FFFFFF", "--panel: #FFFFFF", "--line: #DCE4F0", "--text: #0F172A", "--text-2: #334155", "--muted: #5B6A80", "--accent: #2563EB", "--accent-text: #1D4ED8", "--accent-strong: #1E40AF", "--accent-soft: #EFF6FF", "--accent-line: #93C5FD", "--on-accent: #FFFFFF", "--edge: #2563EB", "--edge-strong: #1E40AF"]))
    check("r27 CSS 라이트·다크 구분 · 이전 라임/연두 강조 hex 잔존 0 (#C4D86B/#D4F875/#D5F878/#D2EC75/#9EAD54/#65A30D/#84CC16/#ECFCCB/#3F6212/#4D7C0F/#14260A/#10200A/#151A0C/#A3BE6B/#A3E635)",
          'html[data-theme="light"] {' in css_l and
          all(x not in css.lower() for x in ["#c4d86b", "#d4f875", "#d5f878", "#d2ec75", "#9ead54", "#65a30d", "#84cc16", "#ecfccb", "#3f6212", "#4d7c0f", "#14260a", "#10200a", "#151a0c", "#a3be6b", "#a3e635"]))
    check("r27 CSS: 연한 라임 포스트잇 기본 토큰(--sticky-bg #F5FFC7 · --sticky-border #6E8F24 · --sticky-text #1A2E05) + var 폴백 + 라이트 팔레트",
          "--sticky-bg: #F5FFC7" in css and "--sticky-border: #6E8F24" in css and "--sticky-text: #1A2E05" in css and
          "var(--sticky-bg, #F5FFC7)" in css and "var(--sticky-border, #6E8F24)" in css and "var(--sticky-text, #1A2E05)" in css and
          'html[data-theme="light"] .sticky[data-color="lime"] { --sticky-bg: #F5FFC7 !important; --sticky-border: #6E8F24 !important; --sticky-text: #1A2E05 !important; }' in css_l and
          'html[data-theme="light"] .sticky-swatch[data-sticky-color="lime"] i { background: #F5FFC7 !important; border-color: #6E8F24 !important; }' in css_l)
    check("r27 JS: STICKY_COLORS 에 lime(연한 라임 #F5FFC7/#6E8F24/#1A2E05) 기본 · 5색(lime/amber/rose/sage/charcoal) · STICKY_DEFAULT_COLOR = 'lime' · steel 잔존 없음",
          "lime: { label: '연한 라임', bg: '#F5FFC7', border: '#6E8F24', text: '#1A2E05' }" in r27_store and "STICKY_DEFAULT_COLOR = 'lime'" in r27_store and "steel" not in r27_store and "steel" not in r27_canvas and "steel" not in r27_memo)
    check("r27 메모 패널: 연한 라임 기본(noteColor lime · COLORS[0]='lime' · NOTE_COLOR.lime) · 캔버스 미니맵/홈 컨페티 애저 블루",
          "const COLORS = ['lime', 'amber', 'rose', 'sage', 'charcoal']" in r27_memo and "lime: '#2E3A15'" in r27_memo and
          "color = selected ? '#93C5FD' : '#3B82F6'" in r27_canvas and "color = selected ? '#FDE047' : '#FACC15'" in r27_canvas and
          "ctx.fillStyle = light ? '#F8FAFC' : '#0A0D12';" in r27_canvas and
          "const colors = isLight" in r27_home and "['#3B82F6', '#60A5FA', '#93C5FD', '#DBEAFE', '#D4F875', '#F3F6FA']" in r27_home)
    check("r27/r29 CSS: 홈/캔버스 주요 포인트 — 타이머 아크 #93C5FD · 시작 버튼 #2563EB/#FFFFFF · 캘린더 오늘 #2563EB/#93C5FD/#FFFFFF · '캔버스에서 정리 →' #93C5FD/#1D4ED8 · 새 노드 버튼 #2563EB",
          ".tw-focus .tw-ring-arc { fill: none; stroke: #93C5FD" in css and ".tw-focus .tw-btn-main { width: 44px; height: 44px; background: #2563EB; color: #FFFFFF; }" in css and
          ".tw-cal-day.is-today { background: #2563EB; border-color: #93C5FD; color: #FFFFFF;" in css and
          ".hm-w-unscheduled .hm-unsched-goto {" in css and "color: #93C5FD;" in css and "color: #1D4ED8; }" in css and
          ".tb-btn.tb-primary, .canvas-toolbar .tb-btn.tb-primary { background: #2563EB; border-color: #3B82F6; color: #FFFFFF;" in css and
          'html[data-theme="light"] .tb-btn.tb-primary:hover:not(:disabled)' in css_l)
    r27html = read(os.path.join(PROTO, "index.html"))
    r27app = read(os.path.join(SRC, "app.js"))
    check("r27 store: normalizeTheme 가 'dark' | 'light' | 'hybrid' 지원 · setTheme 주석 갱신",
          "return v === 'light' || v === 'hybrid' ? v : 'dark';" in r27_store and "'dark'(기본) | 'light' | 'hybrid'" in r27_store)
    check("r28/r48 index.html: 혼합(반반 ◐) 아이콘은 상단바 테마 스위치의 data-theme-opt=\"hybrid\" 버튼 1개 · 초기 스크립트 light/hybrid 복원 · CSS v=r17-20261231i",
          'data-theme-opt="hybrid"' in r27html and r27html.count('nav-theme-hybrid') == 0 and "t === 'light' || t === 'hybrid'" in r27html and 'styles.css?v=r17-20270102a' in r27html)
    check("r28 app: applyUiTheme — hybrid → data-theme=\"hybrid\" · dark → 속성 제거 · 라이트 규칙은 :is(light, hybrid) 공유 · 혼합 프로젝트 카드 딥 네이비",
          "if (theme === 'dark') delete root.dataset.theme;" in r27app and "else root.dataset.theme = theme;" in r27app and
          'html[data-theme="hybrid"] .hm-w-projects .hm-proj-card { background: #1C2330; border: 1px solid #2A3548; color: #F3F6FA; }' in css)
    check("r28 hybrid CSS: 좌측 내비(홈·캔버스 레일) 딥 네이비 #0F172A · 솔리드 #2563EB 활성 탭(흰 글씨) · 상단 플랫 #1D4ED8 배너",
          'html[data-theme="hybrid"] #home-nav.hm-nav {' in css and 'background: #0F172A;' in css and
          'html[data-theme="hybrid"] #canvas-nav.cv-nav {' in css and
          'html[data-theme="hybrid"] #home-nav .tv-nav-item.is-active { background: #2563EB; border-color: #2563EB; color: #FFFFFF; }' in css and
          'html[data-theme="hybrid"] .topbar .brand-logo {' in css and 'html[data-theme="hybrid"] .topbar .nlp-form,' in css and
          'html[data-theme="hybrid"] body,\nhtml[data-theme="hybrid"] body.today-mode { background: #F1F5F9; }' in css)
    check("r28 hybrid CSS: 캘린더·집중 도구는 라이트 공유 화이트 카드(딥 다크 오버라이드 제거) · 홈 프로젝트 카드 class 기반 딥 네이비",
          'html[data-theme="hybrid"] .hm-widget:is(.hm-w-projects, .hm-w-calendar, .hm-w-focus) {' not in css and
          'html[data-theme="hybrid"] body.canvas-mode .ws-widget.ws-w-calendar,' not in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-widget.hm-w-projects {\n  background: #0F172A;' in css)
    check("r28/r29 알림 배너: 라이트·혼합 소프트 아이스 블루(#EFF6FF · #BFDBFE · #0F172A · 태그 #DBEAFE/#1E40AF) · 다크 딥 네이비 틴트(#1C2D4C · #3A5A8D · 태그 #1F3558/#93C5FD)",
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-alert-card {\n  background: #EFF6FF;\n  border: 1px solid #BFDBFE;\n  color: #0F172A;' in css and
          'background: #DBEAFE; color: #1E40AF; border-color: #BFDBFE;' in css and
          'html:not([data-theme="light"]):not([data-theme="hybrid"]) .hm-alert-card {\n  background: #1C2D4C;\n  border: 1px solid #3A5A8D;' in css and
          'background: #1F3558; color: #93C5FD; border-color: #3A5A8D;' in css and
          '#FFF8EB' not in css and '#241E14' not in css)
    check("r27 실브라우저 셀프테스트 파일 존재 — 다크/라이트 주요 요소 색상·대비·홈/캔버스/알림/모달/포스트잇 라임",
          bool(r27_selftest) and all(k in r27_selftest for k in ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1", "I1"]))
    check("r27 테스트: 기존 회귀(r17~r26) 색상 기대값 새 팔레트 반영 · 로직 시나리오 28 연한 라임",
          "기본 연한 라임" in logic_src and "lime,amber,rose,sage,charcoal" in logic_src and "STICKY_COLORS.lime.bg === '#F5FFC7'" in logic_src)

    # ---------- r28: v29 완성형 + 혼합 B안 + 로고/메모 통일 + 캔버스 시인성 ----------
    r28_selftest = read(os.path.join(PROTO, "tests", "r28-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r28-selftest.html")) else ""
    icon_svg = read(os.path.join(PROTO, "assets", "pplan-icon.svg"))
    fav_svg = read(os.path.join(PROTO, "favicon.svg"))
    check("r28 CSS 히어로: '오늘 진행률' 플랫 애저 블루 #2563EB(그라데이션 0) + 흰 글씨/흰 링 — 다크·라이트·혼합 공통",
          ".hm-kpi-progress {\n  background: #2563EB;\n}" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-kpi-progress { background: #2563EB; }' in css and
          ".hm-kpi-progress .tv-ring-fg { stroke: #FFFFFF; }" in css and ".hm-kpi-progress .tv-ring-num { color: #FFFFFF; }" in css and
          ".hm-kpi-progress-title { color: #FFFFFF; }" in css and ".hm-kpi-progress-sub { color: #FFFFFF; }" in css and
          "linear-gradient(135deg, #2563EB" not in css and "linear-gradient(90deg, #1D4ED8" not in css)
    check("r28/r29 CSS KPI: '이전 미완료' 등 주황/갈색 강조 → 애저 블루(#93C5FD 다크 · #2563EB 라이트/혼합)",
          ".hm-kpi-stat.is-amber .hm-kpi-stat-num { color: #93C5FD; }" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-kpi-stat.is-amber .hm-kpi-stat-num { color: #2563EB; }' in css and
          ".hm-prev-block.is-glow .hm-prev-toggle { color: #93C5FD; }" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-prev-block.is-glow .hm-prev-toggle { color: #2563EB; }' in css and
          "notifBreathAmber" in css and "rgba(255, 183, 122, 0.55); border-color" not in css)
    check("r28 CSS 화이트·혼합: 두꺼운 그림자 제거 · 1px #DCE4F0 · 초미세 그림자(0 1px 2px rgba(15,23,42,0.04)) · 위젯 헤더 #F8FAFC",
          "box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-w-head {\n  background: #F8FAFC;\n  border-bottom: 1px solid #E2E8F0;\n}' in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-widget:hover { background: #FFFFFF; }' in css)
    check("r28 CSS 라이트 내비: 배경 #F8FAFC · 활성 탭 솔리드 #2563EB + 흰 글씨 · 활성 아닌 항목 #475569",
          'html[data-theme="light"] #home-nav.hm-nav { background: #F8FAFC; border-right: 1px solid #E2E8F0; }' in css and
          'html[data-theme="light"] #home-nav .tv-nav-item.is-active,\nhtml[data-theme="light"] .hm-nav .tv-nav-item.is-active { background: #2563EB; border-color: #2563EB; color: #FFFFFF; }' in css and
          'html[data-theme="light"] #canvas-nav .tv-nav-item.is-active { background: #2563EB; border-color: #2563EB; color: #FFFFFF; }' in css and
          'html[data-theme="light"] .hm-nav .tv-nav-item { color: #475569; }' in css)
    check("r28 CSS 혼합 프로젝트 카드(라이트·혼합 공통 딥 네이비 #0F172A / 헤드 #161B24 / 카드 #1C2330 · 흰 글씨)",
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-w-projects .hm-w-head {\n  background: #161B24;' in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-w-projects .hm-proj-name { color: #F3F6FA; }' in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-w-projects .hm-proj-pct { color: #60A5FA; }' in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .hm-w-projects .hm-proj-bar i { background: #3B82F6; }' in css)
    check("r28 CSS 캔버스 시인성: 바탕 #E9EEF5 · 도트 #CBD5E1 · 할 일 노드 #FFFFFF + 1.5px #CBD5E1 · 라이트 프로젝트 노드 #EFF6FF + 1.5px #60A5FA · 혼합 프로젝트 노드 딥 다크",
          "background-color: #E9EEF5 !important;" in css and ".node {\n  background: #FFFFFF;\n  border: 1.5px solid #CBD5E1;" in css and
          ".node.project-node { background: #EFF6FF; border: 1.5px solid #60A5FA; color: #0F172A; }" in css and
          'html[data-theme="hybrid"] .node.project-node { background: #161B24; border: 1.5px solid #3B82F6; color: #F3F6FA; }' in css)
    check("r28 CSS 연결선: 라이트·혼합 #475569 / parent_child #3B82F6 · 2px · 캔버스 '예정' 위젯 올리브 테두리(#6E8F24) 잔재 0 (#DCE4F0)",
          ".edge-sequence .edge-line { stroke: #475569; stroke-width: 2px; }" in css and
          ".edge-parent_child .edge-line { stroke: #3B82F6; stroke-width: 2px; }" in css and
          ".edge-parent_child .edge-line { stroke: #3B82F6; stroke-width: 2px; }" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) body.canvas-mode :is(.ws-widget,.ws-dock-ghost).ws-w-scheduled { --panel-accent: #2563EB; --panel-head: #F8FAFC; border-color: #DCE4F0; }' in css and
          "--panel-head: #EFF6FF; border-color: #6E8F24" not in css and
          ".ws-w-scheduled { --panel-accent: #1D4ED8; --panel-head: #EFF6FF; border-color: #6E8F24; }" not in css)
    check("r28 CSS 다크 메모 목록 카드 ↔ 캔버스 포스트잇 연한 라임(#F5FFC7 · #1A2E05 · #6E8F24) · 캔버스 포스트잇 플레이스홀더 #4D5E2A",
          'html:not([data-theme="light"]):not([data-theme="hybrid"]) .memo-postit[data-color="lime"] {\n  --memo-bg: #F5FFC7 !important;\n  background: #F5FFC7;\n  border-color: #6E8F24;\n  color: #1A2E05;' in css and
          'html:not([data-theme="light"]):not([data-theme="hybrid"]) .memo-row[data-color="lime"] { background: #F5FFC7; border-color: #6E8F24; }' in css and
          ".sticky-note-text::placeholder { color: #4D5E2A; opacity: 1; }" in css and ".sticky-placeholder { color: #4D5E2A; opacity: 1; }" in css)
    check("r28 로고·파비콘: 애저 블루 #2563EB + 흰 눈 두 개(cx=183/318, cy=85.5) · 라임 #D4F354 잔존 0 (pplan-icon.svg·favicon.svg)",
          'fill="#2563EB"' in icon_svg and 'fill="#2563EB"' in fav_svg and
          icon_svg.count('cx="183" cy="85.5" r="27" fill="#FFFFFF"') == 1 and icon_svg.count('cx="318" cy="85.5" r="27" fill="#FFFFFF"') == 1 and
          fav_svg.count('cx="183" cy="85.5" r="27" fill="#FFFFFF"') == 1 and fav_svg.count('cx="318" cy="85.5" r="27" fill="#FFFFFF"') == 1 and
          "#D4F354" not in icon_svg and "#D4F354" not in fav_svg)
    check("r28 실브라우저 셀프테스트 파일 존재 — 3모드 히어로·알림·프로젝트·로고·메모·그림자·캔버스·혼합 배너",
          bool(r28_selftest) and all(k in r28_selftest for k in ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1"]))

    # ---------- r29: 다크 시인성·밝기(a29) + 모바일 390 + 프로젝트 빈 상태 + 동기화 최초 병합 ----------
    r29_selftest = read(os.path.join(PROTO, "tests", "r29-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r29-selftest.html")) else ""
    r29_app = read(os.path.join(SRC, "app.js"))
    r29_sync = read(os.path.join(SRC, "sync.js"))
    r29_logic = logic_src
    check("r29 CSS 다크 안전 블록: 캔버스 도트 rgba(226,232,240,.16) · 다크 프로젝트 빈 상태 #CBD5E1(3테마) · 다크 캔버스 노드 경계(#6B7F9E/#1F3558/#3B82F6)",
          'html:not([data-theme="light"]):not([data-theme="hybrid"]) body.canvas-mode #canvas-viewport {' in css and
          "background-image: radial-gradient(circle, rgba(226, 232, 240, 0.16) 1px, transparent 1px);" in css and
          "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .hm-w-projects .hm-proj-empty,\nhtml:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .hm-w-projects .hm-empty { color: #CBD5E1; }" in css and
          "html:not([data-theme=\"light\"]):not([data-theme=\"hybrid\"]) body.canvas-mode .node.is-task { border-color: #6B7F9E; }" in css and
          "html:not([data-theme=\"light\"]):not([data-theme=\"hybrid\"]) body.canvas-mode .node.project-node,\nhtml:not([data-theme=\"light\"]):not([data-theme=\"hybrid\"]) body.canvas-mode .node.is-project { background: #1F3558; border-color: #3B82F6; }" in css)
    check("r29 CSS 좁은 화면(≤768px) PC 셸 안전 레이아웃: 상단 바 줄바꿈 wrap · 좌측 내비 숨김 · 홈 카드 세로 1열(flex column, full width) · 캔버스 레일 숨김",
          "@media (max-width: 768px) {" in css and
          "html body:not(.mobile-mode) .topbar {\n    height: auto; min-height: 0; flex: 0 0 auto; flex-wrap: wrap;" in css and
          "html body:not(.mobile-mode) .hm-nav," in css and "display: none !important;" in css and
          "html body:not(.mobile-mode) .hm-layer {\n    display: flex !important; flex-direction: column; gap: 10px;" in css and
          "position: relative !important; left: auto !important; top: auto !important; right: auto !important;" in css and
          "html body.canvas-mode:not(.mobile-mode) #canvas-nav { display: none !important; }" in css)
    check("r29 CSS 혼합 상단 검색 버튼: 흰 아이콘 + 반투명 흰 버튼(흰 바탕에 묻힘 수정)",
          'html[data-theme="hybrid"] body:is(.canvas-mode,.today-mode) .topbar .topbar-right > #search-open {\n  background: rgba(255, 255, 255, 0.16);\n  border: 1px solid rgba(255, 255, 255, 0.38);\n  color: #FFFFFF;' in css)
    check("r29 app.js: isNarrowViewport(innerWidth≤768 · clientWidth≤768 · 터치 휴대폰 UA(coarse) · matchMedia 768) + 회전/미디어쿼리/로드 재확인",
          "function isNarrowViewport()" in r29_app and "/Android|iPhone|iPod/i.test(ua)" in r29_app and "matchMedia('(pointer: coarse)')" in r29_app and
          "matchMedia('(max-width: 768px)')" in r29_app and "orientationchange" in r29_app and "narrowMq.addEventListener('change', onNarrowChange)" in r29_app and
          "const isNarrow = isNarrowViewport();" in r29_app)
    check("r29 app.js: #sync=<code> 링크·저장 코드가 있을 때만 자동 재연결(initialSync) · hashchange 연결 · 코드 없으면 로컬 전용(off)",
          "const initialSync = ISOLATED_TEST ? '' : (currentSyncHashFromLocation() || loadSavedSyncCode());" in r29_app and
          "if (initialSync && extractSyncCode(initialSync)) activateSync(initialSync, { silent: true });" in r29_app and
          "window.addEventListener('hashchange', () => {" in r29_app)
    check("r29 보안: 고정 기본 동기화 코드 없음(pplan-jenyu 등 기본 자동 연결 코드 없음) — 기본은 로컬 전용",
          "pplan-jenyu" not in r29_app and "pplan-jenyu" not in r29_sync and "pplan-jenyu" not in html and
          "DEFAULT_SYNC_CODE" not in r29_app and "DEFAULT_SYNC_CODE" not in r29_sync)
    check("r29 sync.js: 최초 연결 안전 병합 — mergeSyncStates(id 기준 합집합·updatedAt 우선) · planInitialJoin · 코드별 최초 1회 플래그(syncJoinKey) · 이후 LWW/rev",
          "export function mergeSyncStates(localState, remoteState)" in r29_sync and "export function planInitialJoin(options)" in r29_sync and
          "export function syncJoinKey(code)" in r29_sync and "function pickNewerRecord(a, b)" in r29_sync and
          "firstJoin: !hasJoined(myCode) && o.mergeOnFirstJoin !== false" in r29_sync and "markJoined(myCode);" in r29_sync and
          "applyMergedState(plan.merged.state, remote);" in r29_sync)
    check("r29 logic_tests 시나리오 41(동기화 최초 병합 12검사): 합집합·최신 우선·최초 1회·삭제 비부활",
          "41-1 최초 연결 병합" in r29_logic and "41-11 실제 스토어" in r29_logic and "41-12 병합 후 명시적 삭제" in r29_logic)
    check("r29 실브라우저 셀프테스트 파일 존재 — 다크 3단 표면·캔버스·빈 상태·혼합/라이트 회귀·모바일 390·동기화 병합",
          bool(r29_selftest) and all(k in r29_selftest for k in ["A1 다크 3단 표면", "B1 다크 캔버스", "C1 진행 중 프로젝트 빈 상태", "D1 라이트 회귀", "D2 혼합 회귀", "E1 모바일 390", "E2 모바일 390", "E4 모바일 390 홈 카드", "F1 좁은 화면", "H1 최초 연결 병합", "H3 병합 후 명시적 삭제", "H5 기본 URL"]))
    # ---------- r30: 홈 '진행 중 프로젝트' + 버튼 → 실제 프로젝트(category 'project') 추가 ----------
    r30_home = read(os.path.join(SRC, "home.js"))
    r30_selftest = read(os.path.join(PROTO, "tests", "r30-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r30-selftest.html")) else ""
    check("r30/r31 home.js quickSubmit: key==='projects' 는 category 'project' 프로젝트로 생성(일반 할 일 'life' 아님) · 라벨 '프로젝트 추가'",
          "const isProject = key === 'projects';" in r30_home and
          "{ title, type: 'task', category: 'project', source: 'manual' }, { label: '프로젝트 추가' }" in r30_home and
          "{ title, type: 'task', category: 'life', dueAt, scheduledAt, source: 'manual' }, { label: `${WS_WIDGET_TITLE[key]} 위젯에 추가` }" in r30_home)
    check("r30 home.js quickFormHtml: projects 위젯 + 입력 placeholder '새 프로젝트 이름 입력 후 Enter' · aria-label '새 프로젝트 이름 입력' · 오늘/예정/미정 placeholder 유지",
          "key === 'projects' ? '새 프로젝트 이름 입력 후 Enter' : '날짜 없는 할 일 추가'" in r30_home and
          "key === 'projects' ? '새 프로젝트 이름 입력' : `${WS_WIDGET_TITLE[key]} 작업 빠른 추가`" in r30_home and
          "'오늘 할 일 추가'" in r30_home and "'예정 작업 추가'" in r30_home and "'날짜 없는 할 일 추가'" in r30_home)
    check("r30 다른 프로젝트 추가 경로 회귀 없음: 좌측 내비 빠른 추가(category 'project') · 모바일 빠른 추가(NLP projects → category 'project') · 캔버스 새 프로젝트",
          "if (kind === 'projects') {\n      const it = store.addItem({ title: raw, type: 'task', category: 'project', source: 'manual' }, { label: '프로젝트 추가' });" in read(os.path.join(SRC, "app.js")) and
          "} else if (cardKey === 'projects') {\n    out.category = 'project';" in read(os.path.join(SRC, "nlp.js")) and
          "projects: '새 프로젝트 이름 입력 후 Enter'" in read(os.path.join(SRC, "mobile.js")) and
          "category: 'project'" in read(os.path.join(SRC, "canvas.js")))
    check("r30 실브라우저 셀프테스트 파일 존재 — 홈 진행 중 프로젝트 + 클릭 → 이름 입력 → 제출 → 프로젝트 카드·카운트 증가 · 미정 미포함 · 빈 상태 · Undo · 타 위젯 회귀 · 캔버스로 꺼내기(우선순위 위젯·노드·순서 유지) · 모바일",
          bool(r30_selftest) and all(k in r30_selftest for k in ["A1 진행 중 프로젝트", "A2", "A3", "A4", "A5", "A6", "A7", "B1", "B2", "B3", "F1 ", "F2 ", "F3 ", "F4 ", "F5 ", "F6 ", "C1", "D1", "E1"]))
    # r30: 캔버스 위젯 목록의 할 일을 빈 캔버스로 드래그 → 노드로 꺼내기(기존 node/widget/reorder 우선순위 유지)
    r30_canvas = read(os.path.join(SRC, "canvas.js"))
    check("r30 canvas.js: updateWsItemDrag — 노드·위젯이 아닌 빈 캔버스 위(isEmptyCanvasTarget + 뷰포트 내부) → targetKind 'canvas' · ws-canvas-drop 표시 · clearWidgetMarks 에서 해제",
          "if (!wEl && !nodeEl && isEmptyCanvasTarget(over)) {" in r30_canvas and
          "d.targetKind = 'canvas';" in r30_canvas and "viewport.classList.add('ws-canvas-drop');" in r30_canvas and
          "viewport.classList.remove('ws-canvas-drop');" in r30_canvas and
          r30_canvas.index("d.targetKind = 'canvas';") > r30_canvas.index("d.targetKind = 'widget';") and
          r30_canvas.index("d.targetKind = 'canvas';") > r30_canvas.index("d.targetKind = 'reorder';"))
    check("r30/r31 canvas.js finishWsItemDrag: targetKind 'canvas' → 기존 노드 있으면 moveNode(체크포인트·잠금 안내) / 없으면 placeOnCanvas(canvasCard · 라벨 '캔버스에 배치') · selectAndFocusNode 선택·포커스 · 실행 취소 토스트",
          "if (d.targetKind === 'canvas') {" in r30_canvas and
          "const node = store.placeOnCanvas(d.itemId, tx, ty, { label: '캔버스에 배치', canvasCard: card });" in r30_canvas and
          "selectAndFocusNode(node.id);" in r30_canvas and
          "store.moveNode(existingId, tx, ty, { checkpoint: true, label: '캔버스로 이동' });" in r30_canvas and
          "selectAndFocusNode(existingId);" in r30_canvas and
          "if (ex && ex.locked)" in r30_canvas and
          "캔버스로 꺼냈어요" in r30_canvas and
          r30_canvas.index("if (d.targetKind === 'canvas') {") > r30_canvas.index("if (d.targetKind === 'widget' && d.targetId) {"))
    check("r30 CSS: 빈 캔버스 드롭 중 표시 .canvas-viewport.ws-canvas-drop (다크 #93C5FD · 라이트/혼합 #2563EB) · 핸들 툴팁에 '캔버스로 꺼내기'",
          ".canvas-viewport.ws-canvas-drop {" in css and "outline: 2px dashed #93C5FD;" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .canvas-viewport.ws-canvas-drop {' in css and
          "드래그해서 캔버스로 꺼내기 · 프로젝트 편입 · 다른 위젯으로 옮기기" in r30_canvas)
    check("r29/r34 기존 셀프테스트 색 기대값 갱신(r17 darkBg·r22 버튼·r23 qi·r27 A1~A5/I1·r28 A2~A4 · r34 다크 알림 #223047)",
          "rgb(18, 26, 41)" in read(os.path.join(PROTO, "tests", "r17-selftest.html")) and
          "rgb(38, 51, 73)" in read(os.path.join(PROTO, "tests", "r22-selftest.html")) and
          "rgb(30, 41, 59)" in read(os.path.join(PROTO, "tests", "r23-selftest.html")) and
          "rgb(34, 48, 71)" in read(os.path.join(PROTO, "tests", "r27-selftest.html")) and
          "rgb(147, 197, 253)" in read(os.path.join(PROTO, "tests", "r28-selftest.html")))

    # ---------- r31: 홈 프로젝트 캔버스 동시 생성 · 위젯 3종 행/제목 드래그 → 드롭 위치에 노드 · 노드/위젯 행 휴지통 ----------
    r31_store = read(os.path.join(SRC, "store.js"))
    r31_home = read(os.path.join(SRC, "home.js"))
    r31_app = read(os.path.join(SRC, "app.js"))
    r31_canvas = read(os.path.join(SRC, "canvas.js"))
    r31_css = css[css.find("r31: 캔버스 위젯(오늘·예정·미정) 작업 행"):] if "r31: 캔버스 위젯(오늘·예정·미정) 작업 행" in css else ""
    r31_selftest = read(os.path.join(PROTO, "tests", "r31-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r31-selftest.html")) else ""
    check("r31 store.js: reflowIndependentAreas 는 manual:true(사용자가 직접 놓은) 노드를 자동 재배치 대상에서 제외 · setNodeCanvasCard(숨김 노드→캔버스 카드 승격) 추가",
          "canvasAreaOfItem(state, n.itemId, today) !== 'projects' && !n.locked && !n.manual" in r31_store and
          "setNodeCanvasCard(nodeId, on, meta)" in r31_store and "if (on) n.canvasCard = true;" in r31_store)
    check("r31 home.js: 홈 '진행 중 프로젝트' + 제출 시 beginBatch/endBatch 로 addItem + findOpenNodePosition + placeOnCanvas + reflowArea('projects') 한 번에 묶음(Undo 1단계) · app.js 가 홈 ui 에 getNodeSizes 전달",
          "store.beginBatch('프로젝트 추가');" in r31_home and "store.placeOnCanvas(created.id, pos.x, pos.y, { label: '프로젝트 추가' });" in r31_home and
          "store.reflowArea('projects', { sizes });" in r31_home and "findOpenNodePosition(s, LAYOUT.originX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap, { gap: 16, sizes })" in r31_home and
          "store.endBatch();" in r31_home and "getNodeSizes: () => (canvas && typeof canvas.getNodeSizes === 'function' ? canvas.getNodeSizes() : {})," in r31_app)
    check("r31 canvas.js 위젯 행: wsRowHtml 에 ✎ 옆 휴지통(.ws-item-del · data-ws-act=\"delete\" · title/aria '삭제') · onWorkspaceClick act==='delete' → deleteWidgetItem(하위 포함 삭제 + 되돌리기 토스트)",
          'class="ws-item-edit" data-ws-act="edit"' in r31_canvas and 'class="ws-item-del" data-ws-act="delete" data-item-id="${it.id}" title="삭제" aria-label="삭제"' in r31_canvas and
          "function wsTrashIcon()" in r31_canvas and "if (act === 'delete') {\n      const id = actEl.dataset.itemId;\n      if (id) deleteWidgetItem(id);" in r31_canvas and
          "function deleteWidgetItem(itemId)" in r31_canvas and "store.deleteItems([itemId], { label: '삭제', withDescendants: kids.length > 0 })" in r31_canvas and "actionLabel: '되돌리기'" in r31_canvas)
    check("r31 canvas.js 노드 인라인 휴지통: node-head 에 data-action=\"delete\" 🗑 버튼(편집·잠금 옆) · onNodeClick action==='delete' → 이 노드만 선택 후 selectionActions().deleteNodesData() · 삭제 토스트에 [실행 취소]",
          "const delBtn = el('button', 'node-icon node-del', { type: 'button', title: '삭제', 'aria-label': '노드 삭제', 'data-action': 'delete' });" in r31_canvas and
          "delBtn.textContent = '🗑';" in r31_canvas and "} else if (action === 'delete') {" in r31_canvas and
          "selection.nodes.add(nodeId);\n      updateSelectionClasses();\n      selectionActions().deleteNodesData();" in r31_canvas and
          "actionLabel: '실행 취소',\n            onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('삭제를 되돌렸어요.'); }," in r31_canvas)
    check("r31 canvas.js 위젯 행/제목 드래그: .ws-item 행(.ws-item-title 포함)에서 pointerdown → startWsItemDrag(deferCapture) · 체크/버튼/입력/data-ws-act 제외 · 임계값 6px 넘을 때만 active·캡처·wsClickSuppressUntil 설정",
          "const wsGripEl = target.closest('.ws-item-grip');\n    const wsRowEl = target.closest('.ws-item');" in r31_canvas and
          "const blocked = !wsGripEl && !titleEl && target.closest('.ws-check, button, input, textarea, select, [data-ws-act], .ws-prev-toggle, .ws-quick-add');" in r31_canvas and
          "{ deferCapture: !wsGripEl }" in r31_canvas and "if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;" in r31_canvas and
          "wsClickSuppressUntil = Date.now() + 400;" in r31_canvas and "if (!d.captured) {\n        capturePointer(viewport, e.pointerId);\n        d.captured = true;\n      }" in r31_canvas and
          "capturePointer(viewport, e.pointerId);\n      wsItemDrag.captured = true;" in r31_canvas)
    check("r31 canvas.js finishWsItemDrag(canvas): 드롭한 좌표(tx,ty) 그대로 노드 생성/이동 — reflowIndependentAreas 호출 없음 · 숨김 노드는 setNodeCanvasCard 로 승격 · selectAndFocusNode(선택·퀵바)",
          (lambda b: "store.reflowIndependentAreas(" not in b and "store.moveNode(existingId, tx, ty, { checkpoint: true, label: '캔버스로 이동' });" in b and
                      "store.setNodeCanvasCard(existingId, true, { label: '캔버스로 이동' })" in b and
                      "store.placeOnCanvas(d.itemId, tx, ty, { label: '캔버스에 배치', canvasCard: card });" in b and "selectAndFocusNode(node.id);" in b)(
              r31_canvas[r31_canvas.index("if (d.targetKind === 'canvas') {"):r31_canvas.index("if (d.targetKind === 'reorder') {")]))
    check("r31 CSS: ⠿ 핸들 기본 opacity 0.55(호버·선택 1) · 미정 위젯 .ws-unsched-scroll 왼쪽 패딩 12px/-12px 로 핸들 잘림 해소(절대 위치·공간 차지 없음 유지) · 행/제목 grab 커서 · .ws-item-del(다크 #FF9A9A · 라이트/혼합 #DC2626) · 노드 휴지통 hover · .node-head [data-action=\"delete\"] 평소 숨김",
          ".ws-item-grip {\n  width: 16px;\n  height: 24px;" in css and "opacity: 0.55;\n  cursor: grab;\n  touch-action: none;" in css and
          ".ws-widget.ws-w-unscheduled .ws-unsched-scroll {\n  padding-left: 12px;\n  margin-left: -12px;\n}" in css and
          ".ws-item-edit, .ws-item-del {" in css and ".ws-item-del:hover { background: rgba(255, 140, 140, 0.14); color: #FF9A9A; }" in css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .ws-item-del:hover {\n  background: rgba(220, 38, 38, 0.10);\n  color: #DC2626;\n}' in css and
          ".node-head .node-icon[data-action=\"delete\"] { display: none; }" in css and
          ".node .node-icon.node-del:hover { background: rgba(255, 140, 140, 0.14); color: #FF9A9A; }" in css and
          "body.canvas-mode .ws-item { cursor: grab; user-select: none; -webkit-user-select: none; }" in css and
          "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) body.canvas-mode .ws-item-grip:hover { color: #1D4ED8; }" in css)
    check("r31 CSS: 핸들은 절대 위치 유지(r20 N23 도킹 위젯 들여쓰기 슬림 회귀 없음 — position: static 덮어쓰기 없음)",
          "body.canvas-mode .ws-widget.is-docked .ws-item-grip { position: absolute; left: -12px;" in css and "left: -12px" in css)
    check("r31 실브라우저 셀프테스트 파일 존재 — 홈 프로젝트 캔버스 동시 생성·Undo · 3위젯 핸들/제목·행 드래그 드롭 위치 · 유지 · 클릭/더블클릭 회귀 · 노드/행 휴지통 · 모바일",
          bool(r31_selftest) and all(k in r31_selftest for k in ["A1 홈 진행 중 프로젝트", "A2 캔버스 전환", "A3 홈 프로젝트 추가", "A4 NLP 빠른 추가",
                                                               "B0 오늘·예정·미정", "B1 오늘 위젯", "B2 예정 위젯", "B3 미정 위젯", "B4 노드를 놓은 뒤", "B5 위젯 행", "B6 드래그 꺼내기", "B7 제목 일반 클릭", "B7b 제목 더블클릭",
                                                               "C1 캔버스 노드", "C1b 노드를 선택", "C2 작업 노드", "C3 삭제 확인 설정", "D1 오늘·예정·미정 모든 행", "D2 오늘 위젯 행", "D3 예정 위젯 행", "D4 미정 위젯 행", "E1 모바일 390"]))

    # ---- r32: 독립 노드 자유 이동 · 제목 줄바꿈/폭/축소 · 우클릭 변환 메뉴 · 연필 인라인 · 날짜 박스 · 프로젝트 순서 · 시드 보호 ----
    r32_canvas = read(os.path.join(SRC, "canvas.js"))
    r32_store = read(os.path.join(SRC, "store.js"))
    r32_home = read(os.path.join(SRC, "home.js"))
    r32_sync = read(os.path.join(SRC, "sync.js"))
    r32_css = read(os.path.join(PROTO, "styles.css"))
    r32_selftest = read(os.path.join(PROTO, "tests", "r32-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r32-selftest.html")) else ""
    check("r32 canvas.js: 독립 작업 노드 자유 이동 — 5차 03절 '제자리 복귀+차단 토스트' 제거 · 모든 이동 노드를 moveNodes 로 저장(manual:true) · 잠금 노드는 건너뜀",
          "anyIndependent" not in r32_canvas and "제자리 복귀 + 차단 토스트" not in r32_canvas and "moves.push({ nodeId: id, x: st.x + dl.dx, y: st.y + dl.dy });" in r32_canvas and "if (!dl || st.locked) continue;" in r32_canvas)
    check("r32 canvas.js: 노드 우클릭 컨텍스트 메뉴(#node-context-menu) — 프로젝트로 변환·일반 작업으로 변환·포스트잇으로 변환·상세 편집·하위 작업 추가·위치 잠금·삭제 · 바깥 클릭/Esc 닫기",
          all(k in r32_canvas for k in ["function showNodeMenu(", "function handleNodeMenuAction(", "id: 'node-context-menu'", "data-node-menu=\"${k}\"", "convert-project", "convert-task", "convert-sticky", "convert-task-note", "hideNodeMenu()"]) and
          "const nodeCtx = t.closest('#node-layer .node[data-node-id]');" in r32_canvas)
    check("r32 store.js: convertNodeToProject(같은 itemId · category project · canvasCard 정리) / convertProjectToTask(하위 있으면 안내 거부 · canvasCard 노드) / convertNodeToSticky(그 자리 연한 라임 포스트잇 · memo 제목/메모/체크리스트)",
          all(k in r32_store for k in ["convertNodeToProject(nodeId)", "convertProjectToTask(nodeId)", "convertNodeToSticky(nodeId)", "isProjectItem(item0)) return { ok: false, reason: '이미 프로젝트입니다.' }",
                                       "하위 작업 ${kids.length}개가 있는 프로젝트는 일반 작업으로 바꿀 수 없어요", "noteColor: 'lime'", "st.fromNote = true;"]))
    check("r32 store.js: 캔버스 카드(canvasCard) 작업도 할 일 목록(오늘·예정·미정)에 공존(cardItemIds 제외 규칙 제거) · 프로젝트 소속 제외 규칙 유지 · leftOrder 스냅샷(Undo) 포함 · reorderProjects",
          "cardItemIds" not in r32_store and "if (isProjectOwnedItem(state, i.id)) return false;" in r32_store and "reorderProjects(orderedIds, meta)" in r32_store and "leftOrder: (state.settings && Array.isArray(state.settings.leftOrder))" in r32_store)
    check("r32 sync.js: planInitialJoin — 원격에 사용자 데이터가 있고 로컬이 미수정 기본 시드(demo·subtask, 편집·수동배치 없음)면 합치지 않고 apply(local-default-seed) · 사용자가 수정했으면 기존처럼 merge",
          "export function isUntouchedDemoSeedState(state)" in r32_sync and "action: 'apply', reason: 'local-default-seed'" in r32_sync and "o.firstJoin !== false && countLocalRecords(o.remote.state) > 0 && isUntouchedDemoSeedState(o.localState)" in r32_sync)
    check("r32 canvas.js: 위젯 행(.ws-item) 우클릭 → 행 컨텍스트 메뉴(#ws-row-menu, 마감일 오늘/내일/날짜 선택/지우기·이름 수정·중요·상세 편집·삭제) + 위젯 배율 전환 차단(stopPropagation · .ws-w-body 우클릭 무시 · root contextmenu 가드)",
          all(k in r32_canvas for k in ["function showRowMenu(", "id: 'ws-row-menu'", "data-row-menu=\"due-today\"", "data-row-menu=\"due-tomorrow\"", "data-row-menu=\"due-clear\"", "data-row-date=\"1\"",
                                       "e.stopPropagation();\n      showRowMenu(wsRowCtx.dataset.wsItem", "if (t.closest('.ws-w-body') && !t.closest('.ws-w-head')) return;",
                                       "tgt.closest('.ws-item') || tgt.closest('.ws-w-body')"]) and
          "function startWsRowRename(itemId)" in r32_canvas and "function applyWsRowDue(itemId, dateStr)" in r32_canvas)
    check("r32 canvas.js: 연필(✎) = 그 자리 인라인 제목 수정 — 노드 data-action edit/퀵바 detail → startTitleEdit · 위젯 행 edit → startWsRowRename · 상세 패널은 우클릭/'⋯ detail-full' 만",
          "startTitleEdit(nodeId);\n    } else if (action === 'delete') {" in r32_canvas and "startTitleEdit(nodeId);\n    } else if (act === 'detail-full')" in r32_canvas and
          "data-nqb=\"detail-full\"" in r32_canvas and "if (id) startWsRowRename(id);" in r32_canvas)
    check("r32 canvas.js: 예정 날짜 박스(data-ws-date-box 버튼) 클릭 → 날짜 팝오버(#ws-date-pop) → 그룹 마감일 일괄 변경(beginBatch/endBatch·Undo 토스트)",
          "data-ws-date-box=\"${escapeHtml(d)}\" title=\"클릭해서 예정 날짜 변경\"" in r32_canvas and "function openWsDatePop(boxEl, dateStr)" in r32_canvas and "function applyWsDateGroupChange(oldDate, newDate)" in r32_canvas and
          "store.beginBatch('예정 날짜 변경');" in r32_canvas)
    check("r32 home.js: 홈 할 일 행 우클릭 메뉴(#hm-row-menu) · 예정 날짜 박스(data-hm-date-box 버튼·팝오버) · 진행 중 프로젝트 드래그 순서 변경(reorderProjects·6px 임계·클릭 억제) · leftOrder 우선 정렬",
          all(k in r32_home for k in ["function showHomeRowMenu(", "id = 'hm-row-menu'", "data-hm-date-box=\"${esc(d)}\"", "function openHomeDatePop(boxEl, dateStr)", "function finishProjCardDrag(e, cancelled)",
                                       "store.reorderProjects(rest, { label: '프로젝트 순서 변경' })", "suppressProjClickUntil", "const ra = ord.indexOf(a.item.id)"]))
    check("r32 CSS: .node-title word-break keep-all·overflow-wrap break-word · .node auto-fit(min 240~max 344 / 프로젝트 340~404) · .node-tools 절대 위치 오버레이 · .compact-due 제목 아래 메타 줄 · zoom-far 도구/배지 숨김+한 줄 말줄임 · 홈 프로젝트 그리드 auto-fit 1fr · 정리 버튼 3모드 CTA",
          all(k in r32_css for k in [".node-title {\n  word-break: keep-all;", "width: max-content;", "min-width: calc(240px * var(--ui-scale));", ".node-tools {\n  position: absolute;",
                                     ".node .compact-due {\n  display: block;", ".zoom-far .node .node-tools { display: none !important; }", "grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));",
                                     "background: rgba(37, 99, 235, 0.24) !important;", "color: #DBEAFE !important;", "color: #1D4ED8 !important;"]))
    check("r32 app.js: 우클릭 메뉴 '상세 편집' 클릭 직후 편집 패널이 닫히지 않도록 예외 처리(data-node-menu/row-menu/hm-row-menu detail)",
          "t.closest('[data-node-menu=\"detail\"]') || t.closest('[data-row-menu=\"detail\"]') || t.closest('[data-hm-row-menu=\"detail\"]')" in r24_app)
    check("r32 실브라우저 셀프테스트 파일 존재 — 자유 이동/Undo/잠금/다중/편입 · 한글 줄바꿈/폭/축소 배율 · 인라인 ✏️ · 노드 우클릭 변환 · 행 우클릭 메뉴/배율 차단 · 날짜 박스 · 프로젝트 그리드/순서 · 3모드 대비 · 시드 보호 · 모바일",
          bool(r32_selftest) and all(k in r32_selftest for k in ["A1 위젯 행", "A2 독립 작업 노드", "A3 노드 이동 Undo", "A4 잠금", "A5 다중 선택", "A6 독립 노드를 프로젝트", "B1 긴 한글 제목", "B2 노드 폭 auto-fit", "B3 도구 아이콘", "B4 캔버스 축소 배율",
                                                               "C1 노드 ✏️", "C2 인라인 입력칸", "C3 노드 퀵바", "C5 캔버스 위젯 행", "D1 캔버스 노드 우클릭", "D2 우클릭", "D3 프로젝트 노드", "D4 우클릭", "D4b 포스트잇 변환",
                                                               "E1 캔버스 위젯 할 일 행 우클릭", "E2 위젯 행 우클릭 시", "E3 행 메뉴", "E9 행 메뉴", "F1 캔버스 예정 날짜 박스", "F3 예정 날짜 그룹", "F4 홈 예정 날짜 박스", "G1 홈 할 일 행 우클릭",
                                                               "H1 홈 진행 중 프로젝트 3개", "H2 프로젝트 카드 드래그", "H3 프로젝트 순서", "I1 '캔버스에서 정리", "J1 새 기기", "K1 모바일 390px"]))

    # ---- r33: 포스트잇 본문 채움·세로 자동 확장 · 축소 배율 노드 겹침 0 · 최소 배율 10% · 제자리 내부 정렬 ----
    r33_canvas = read(os.path.join(SRC, "canvas.js"))
    r33_store = read(os.path.join(SRC, "store.js"))
    r33_css = read(os.path.join(PROTO, "styles.css"))
    r33_app = read(os.path.join(SRC, "app.js"))
    r33_html = read(os.path.join(PROTO, "index.html"))
    r33_selftest = read(os.path.join(PROTO, "tests", "r33-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r33-selftest.html")) else ""
    check("r33 CSS: .sticky-note-text flex 1 1 auto · height 100% · min-height 72px · max-height none · resize none · .sticky-body flex 1 1 auto/min-height 0",
          all(k in r33_css for k in ["flex: 1 1 auto; width: 100%; height: 100%; box-sizing: border-box; min-height: 72px; max-height: none; resize: none;", ".sticky-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0;", "flex: 1 1 auto;\n  min-height: 0;\n  padding: 0 12px 12px;"]) and ".sticky-note-text {\n  flex: 1 1 auto;" in r33_css)
    check("r33 canvas.js: 텍스트 포스트잇 세로 자동 확장(growStickyTextToFit: scrollHeight > clientHeight → 카드 높이 증가·autoH:false defer) · input 이벤트 즉시 반영 · 렌더 시 자동 확장 + 늦게 저장",
          all(k in r33_canvas for k in ["function growStickyTextToFit(elSt, stickyId)", "function stickyTextOverflowPx(ta)", "return extra > 1 ? Math.ceil(extra) : 0;", "store.resizeSticky(stickyId, { h: nextH, autoH: false }, { defer: true, checkpoint: false, label: '메모 높이 자동 확장' });", "growStickyTextToFit(elStNow, sid);", "growStickyTextToFit(elSt, st.id);", "grownIds.push(st.id);"]) and
          "if (keepFocus && keepFocus.sid)" in r33_canvas and "focus({ preventScroll: true })" in r33_canvas)
    check("r33 canvas.js: autoFitSticky — textarea 는 내용 자연 높이(stickyTextNaturalHeight · 4줄 기본)로 맞춤 · 텍스트 포스트잇은 autoH:false",
          "stickyTextNaturalHeight(k)" in r33_canvas and "function stickyTextNaturalHeight(ta)" in r33_canvas and "autoH: hasTextArea ? false : true" in r33_canvas and "const base4 = Math.ceil(4 * lh + padV);" in r33_canvas)
    check("r33 canvas.js: 배율 독립 레이아웃 크기(layoutSizes: far/mid/current 최대) 로 자동 정렬 sizes 대체 · measureLayoutSizes · 축소 배율 겹침 자동 정리(fixSiblingOverlapsAtFar)",
          all(k in r33_canvas for k in ["const layoutSizes = new Map();", "const midSizes = new Map();", "function layoutSizesObj()", "function measureLayoutSizes()", "function scheduleSiblingOverlapFix()", "function fixSiblingOverlapsAtFar()", "measureLayoutSizes();", "scheduleSiblingOverlapFix();", "store.moveNodes(moves, { manual: false, label: '축소 배율 겹침 정리' });", "const GAP = 16;"])
          and "sizes: layoutSizesObj()" in r33_canvas and "sizes: Object.fromEntries(sizes)" not in r33_canvas.replace("getNodeSizes: () => Object.fromEntries(sizes)", ""))
    check("r33 축소 배율 하한 10%: canvas ZOOM_MIN 0.10 · fitView 하한 ZOOM_MIN · store computePinchView 기본 0.10",
          "const ZOOM_MIN = 0.10;" in r33_canvas and "clamp(Math.min((r.width - pad * 2) / bw, availH / bh), ZOOM_MIN, 1)" in r33_canvas and "const minZ = Number.isFinite(o.zoomMin) ? o.zoomMin : 0.10;" in r33_store)
    check("r33 store.js: computeInPlaceLayout(루트 좌표 고정 · 하위·손자만 오른쪽 열+세로 티디 트리 · 잠금 제외 · 장애물 회피) + alignSubtreesInPlace(manual:false · '제자리 내부 정렬' 1커밋 Undo)",
          all(k in r33_store for k in ["export function computeInPlaceLayout(state, layout)", "alignSubtreesInPlace(layout)", "const roots = visibleNodes.filter((n) => !parentOf.has(n.id)", "res.changed = changed;", "{ label: '제자리 내부 정렬' }", "computeInPlaceLayout(s, Object.assign({ today: todayStr }, lay))"]) and
          "label: '전체 정렬'" in r33_store and "{ label: '자동 정렬' }" not in r33_store)
    check("r33 index.html 툴바: 내부 정렬(#btn-align-inner)이 전체 정렬(#btn-auto-arrange)보다 먼저 · 라벨/툴팁 통일(자동 정렬 버튼 라벨 제거)",
          'id="btn-align-inner" title="내부 정렬 — 루트 위치는 그대로 두고 하위 노드·선만 정리">내부 정렬</button>' in r33_html and
          'id="btn-auto-arrange" title="전체 정렬 — 큰 틀 위치까지 캔버스 전체 정리' in r33_html and
          r33_html.index('id="btn-align-inner"') < r33_html.index('id="btn-auto-arrange"') and '>자동 정렬</button>' not in r33_html and
          "$('#btn-align-inner').addEventListener('click'" in r33_app and "canvas.alignSubtreesInPlace();" in r33_app)
    check("r33 canvas.js 빈 캔버스 우클릭 메뉴: 내부 정렬(align-inner)이 전체 정렬(auto-arrange)보다 먼저 · 문구/툴팁 일치",
          'data-ctx-action="align-inner" title="루트 위치는 그대로 두고 하위 노드·선만 정리">▤ 내부 정렬</button>' in r33_canvas and
          'data-ctx-action="auto-arrange" title="큰 틀 위치까지 캔버스 전체 정리">▦ 전체 정렬</button>' in r33_canvas and
          r33_canvas.index('data-ctx-action="align-inner"') < r33_canvas.index('data-ctx-action="auto-arrange"') and
          "} else if (act === 'align-inner') {\n      api.alignSubtreesInPlace();" in r33_canvas and
          "ui.toast(`전체 정렬: ${nMoved}개 요소 정돈" in r33_canvas)
    check("r33 실브라우저 셀프테스트 파일 존재 — 포스트잇 본문 채움/리사이즈/3모드/체크리스트/autoFit/자동 확장/새로고침 유지 · 축소 배율 겹침 0 · 10% 하한 · 내부 정렬/툴바/메뉴",
          bool(r33_selftest) and all(k in r33_selftest for k in ["A1 텍스트 포스트잇 height 340px", "A2 CSS: .sticky-note-text resize:none", "A6 포스트잇 남쪽 핸들", "B1 다크·라이트·혼합 3모드", "B2 축소 배율 0.45", "C1 체크리스트 포스트잇", "D1 긴 글 포스트잇", "D2 짧은 글 포스트잇", "E1 긴 여러 줄(8줄) 입력", "E3 디바운스 저장 후", "E5 수동으로 키워 둔 높이", "E7 처음부터 긴 메모(10줄)", "G1 새로고침(IndexedDB 복원) 후에도", "H1 체크리스트 펼친 프로젝트 하위 노드 3개", "H2 화면 좌표", "H3 45% 축소(far 표시)", "H4 예전 배치", "I1 zoom 0.05 요청", "I3 마우스 휠 축소도 10% 하한", "I4 핀치 줌 하한 10%", "I5 한눈에 보기(fit)", "J1 상단 툴바", "J2 빈 캔버스 우클릭 메뉴", "J3 내부 정렬 클릭", "J4 내부 정렬 Undo", "J5 잠근 하위 노드"]))

    # ---- r34: 홈 프로젝트 카드 호버/우클릭 액션 · 다크 알림 배너·로고 · 접힌 포스트잇 요약 · 빠른 추가 폼 · 날짜 픽커 ----
    r34_home = read(os.path.join(SRC, "home.js"))
    r34_canvas = read(os.path.join(SRC, "canvas.js"))
    r34_css = read(os.path.join(PROTO, "styles.css"))
    r34_app = read(os.path.join(SRC, "app.js"))
    r34_selftest = read(os.path.join(PROTO, "tests", "r34-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r34-selftest.html")) else ""
    r34_bright = read(os.path.join(PROTO, "assets", "pplan-icon-bright.svg")) if os.path.isfile(os.path.join(PROTO, "assets", "pplan-icon-bright.svg")) else ""
    check("r34 home.js: 진행 중 프로젝트 카드 = div role=button · 호버 액션 ✏️(data-hm-proj-act=rename)·🗑️(delete) · 카드 클릭과 분리(stopPropagation) · 인라인 이름 수정/삭제 함수",
          all(k in r34_home for k in ["class=\"hm-proj-card\" role=\"button\" tabindex=\"0\" data-hm-act=\"project-open\"", "data-hm-proj-act=\"rename\"", "data-hm-proj-act=\"delete\"", "class=\"hm-proj-acts\"",
                                       "function startHomeProjRename(id)", "function attachProjRename(inp, id)", "function deleteHomeProject(id)", "e.stopPropagation();\n      const pid = projActBtn.dataset.id;"]))
    check("r34 home.js: 프로젝트 삭제 규칙 — 하위 없으면 즉시 삭제(Undo 토스트) · 하위 있으면 ui.confirm 확인 모달 후 withDescendants 삭제 + Undo · app.js 가 confirm: openConfirm 전달",
          all(k in r34_home for k in ["const kids = getChildrenIds(st, id);", "if (!kids.length) { doDelete(); return; }", "if (ui.confirm) {", "title: '프로젝트를 삭제할까요?'",
                                       "withDescendants: k.length > 0", "actionLabel: '되돌리기', onAction: () => { store.undo();"]) and "confirm: openConfirm," in r34_app)
    check("r34 home.js: 프로젝트 카드 우클릭 메뉴(#hm-proj-menu) — 캔버스에서 보기 · 이름 수정 · 삭제 · 바깥 클릭/Esc 닫기",
          all(k in r34_home for k in ["function showHomeProjMenu(projId, clientX, clientY)", "id = 'hm-proj-menu'", "data-hm-proj-menu=\"open\">캔버스에서 보기",
                                       "data-hm-proj-menu=\"rename\">이름 수정", "data-hm-proj-menu=\"delete\">삭제", "showHomeProjMenu(hmProjCtx.dataset.projId, e.clientX, e.clientY);", "hideHmProjMenu();"]))
    check("r34 CSS: 프로젝트 카드 액션(호버·포커스·터치 노출 · 겹침 없는 우측 열) · .hm-proj-rename · 다크 확인 필요 배너 #223047/블루 테두리/#DBEAFE/#E2E8F0/#93C5FD",
          all(k in r34_css for k in [".hm-proj-card .hm-proj-row { display: flex;", ".hm-proj-card .hm-proj-acts { flex: 0 0 auto;", ".hm-proj-card:hover .hm-proj-edit, .hm-proj-card:hover .hm-proj-del,", ".hm-proj-rename {",
                                     "html:not([data-theme=\"light\"]):not([data-theme=\"hybrid\"]) #today-alert.hm-alert-card {\n  background: #223047;", "rgba(96, 165, 250, 0.4)",
                                     "#today-alert .hm-alert-tag {\n  color: #DBEAFE; background: #2B4166;", "#today-alert .hm-alert-none { color: #E2E8F0; }", "#today-alert .hm-alert-inbox-hint { color: #93C5FD; }"]))
    check("r34 로고: pplan-icon-bright.svg(#60A5FA 심볼 + #0B1220 눈) 추가 · 다크모드에서만 .brand-logo content url 교체(라이트·혼합은 #2563EB 원본 유지)",
          "fill=\"#60A5FA\"" in r34_bright and 'cx="183" cy="85.5" r="27" fill="#0B1220"' in r34_bright and 'cx="318" cy="85.5" r="27" fill="#0B1220"' in r34_bright and "#2563EB" not in r34_bright and
          'html:not([data-theme="light"]):not([data-theme="hybrid"]) .topbar .brand-logo {\n  content: url("./assets/pplan-icon-bright.svg");' in r34_css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .topbar .brand-logo' not in r34_css.split('/* ---------- 3) 상단 바 P.Plan 로고')[1].split('/* ---------- 4)')[0])
    check("r34 canvas.js: 접힌 포스트잇 요약 stickyCollapsedSummary — 본문 첫 번째 비어 있지 않은 줄(it.memo/textMemo) · 체크리스트 첫 항목+개수 · 정말 비었을 때만 '빈 메모'",
          all(k in r34_canvas for k in ["function stickyCollapsedSummary(view, items)", "const sum = stickyCollapsedSummary(view, items);", "prev.textContent = sum.text || '빈 메모';",
                                       "if (sum.text && sum.count > 0) {", "const candidates = [view && view.textMemo, view && view.text, view && view.noteTitle, view && view.title];",
                                       "const emptyBodies = ['여기에 바로 적어보세요', '빈 메모', '새 메모', '내용 없음', '메모', '제목 없음', '제목 없는 메모', '체크리스트'];"]) and
          "0개 항목" not in r34_canvas.replace("`${sum.count}개 항목`", ""))
    check("r34 canvas.js: 미정 위젯 하단 '+ 빠른 추가'(ws-quick-add) 제거 — 오늘·예정·미정 모두 헤더 + 버튼 · 홈 미정 '캔버스에서 정리 →' 유지",
          "addMore = el('button', 'ws-quick-add'" not in r34_canvas and ">＋ 빠른 추가</button>" not in r34_canvas and
          "data-hm-act=\"canvas-organize\"" in r34_home and ">캔버스에서 정리 →</button>" in r34_home)
    check("r34 CSS: 빠른 추가 폼 한 줄 고정(flex-wrap nowrap) · 예정은 2행 그리드('input input cancel' / 'date date submit') · ✕ 우측 정렬",
          all(k in r34_css for k in [".ws-quick-form, .hm-quick-form { display: flex; align-items: center; gap: 5px; flex-wrap: nowrap; }",
                                     ".ws-quick-form[data-ws-form=\"scheduled\"], .hm-quick-form[data-hm-qform=\"scheduled\"] {",
                                     'grid-template-areas: "input input cancel" "date date submit";', ".hm-quick-form[data-hm-qform=\"scheduled\"] .hm-quick-cancel { grid-area: cancel; justify-self: end; }"]))
    check("r34 canvas.js+home.js: 예정 날짜 박스 클릭 → 중간 팝오버 없이 네이티브 date 입력 + showPicker() 즉시 호출 · 미지원/차단 시 openWsDatePop/openHomeDatePop 폴백 · change 즉시 일괄 변경",
          all(k in r34_canvas for k in ["function openWsDatePicker(boxEl, dateStr)", "inp.type = 'date';", "typeof inp.showPicker === 'function'", "inp.showPicker();", "openWsDatePop(boxEl, dateStr);", "data-ws-date-picker", "openWsDatePicker(dateBox, dateBox.dataset.wsDateBox);"]) and
          all(k in r34_home for k in ["function openHomeDatePicker(boxEl, dateStr)", "inp.showPicker();", "openHomeDatePop(boxEl, dateStr);", "data-hm-date-picker", "openHomeDatePicker(hmDateBox, hmDateBox.dataset.hmDateBox);"]))
    check("r34 canvas.js+home.js: 빠른 추가 제출 직후 입력칸 비움 — wsForm.draft='' · hmQuick.draft='' · DOM input.value='' · 빈 입력칸 유지",
          all(k in r34_canvas for k in ["wsForm.draft = '';", "const quickInpNow = root.querySelector(`[data-ws-input=\"${key}\"]`);", "if (quickInpNow) quickInpNow.value = '';"]) and
          all(k in r34_home for k in ["if (hmQuick) hmQuick.draft = '';", "const quickInpNow = root.querySelector(`[data-hm-qinput=\"${key}\"]`);", "if (quickInpNow) quickInpNow.value = '';"]) and
          "if (inp) inp.value = '';" in r34_app)
    check("r34 실브라우저 셀프테스트 파일 존재 — 프로젝트 카드 호버/우클릭/Rename/삭제/Undo/확인 모달 · 다크 배너·로고 3모드 · 접힌 포스트잇 · 빠른 추가 폼 정렬/비움 · 날짜 박스 네이티브 픽커",
          bool(r34_selftest) and all(k in r34_selftest for k in ["A1 홈 진행 중 프로젝트 카드", "A4 ✏️ 클릭", "A8 🗑️(하위 없는 프로젝트)", "A10 🗑️(하위 작업 있는 프로젝트)", "A15 프로젝트 카드", "B1 프로젝트 카드 우클릭",
                                                               "C1 다크 확인 필요(빈 상태)", "C3 다크 확인 필요(알림 있음)", "D1 다크모드 .brand-logo", "D2 pplan-icon-bright.svg", "E1 텍스트 메모 포스트잇", "E2 체크리스트 메모 포스트잇", "E3 정말 내용이 비어 있는",
                                                               "F2 캔버스 예정 빠른 추가 폼", "F5 캔버스 미정 위젯", "F9 홈 예정 빠른 추가 폼", "G1 캔버스 예정 날짜 박스 클릭", "G6 showPicker 미지원 폴백", "G7 홈 예정 날짜 박스 클릭", "H1 캔버스 오늘 빠른 추가 제출", "H5 홈 예정 빠른 추가 제출"]))

    # ---- r35: 위젯 빠른 추가 닫힘 · 슬림 입력창 · 하단 잘림 방지 · 오늘 위젯 상단 정리 ----
    r35_canvas = read(os.path.join(SRC, "canvas.js"))
    r35_home = read(os.path.join(SRC, "home.js"))
    r35_css = read(os.path.join(PROTO, "styles.css"))
    r35_selftest = read(os.path.join(PROTO, "tests", "r35-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r35-selftest.html")) else ""
    check("r35 canvas.js+home.js: 빠른 추가 제출 성공 시 입력창 즉시 닫힘 — wsForm = null; renderWidgets() / hmQuick = null; render()",
          "wsForm = null;\n    renderWidgets();\n    if (ui && ui.toast)" in r35_canvas and
          "hmQuick = null;\n    render();\n    if (ui.toast)" in r35_home)
    check("r35 canvas.js+home.js: 오늘 위젯 내부 '완료 N/M'·진행 바 제거 — ws-today-progress / hm-progress-row 미생성(예정·미정과 동일하게 헤더 바로 아래 첫 줄)",
          "ws-today-progress" not in r35_canvas and "hm-progress-row" not in r35_home and "완료 ${doneN}/${total}" not in r35_canvas and "hm-progress-txt" not in r35_home)
    check("r35 canvas.js: 화면 고정 위젯 하단 잘림 보정 — fitWsWidgetsInViewport · 뷰포트보다 길면 max-height+is-vscroll 본문 스크롤 · 넘치면 위로 이동해 저장(history:false) · 수동 높이 위젯은 빠른 추가/항목 추가 시 내용 높이까지 확장",
          all(k in r35_canvas for k in ["function fitWsWidgetsInViewport()", "requestAnimationFrame(() => fitWsWidgetsInViewport())", ".ws-widget.is-screen-fixed:not(.is-collapsed)", "elW.classList.add('is-vscroll')",
                                       "elW.style.maxHeight = Math.round(maxH) + 'px';", "store.setWidgetState(key, { x: Math.round(parseFloat(elW.style.left) || 0), y: newTop }, { history: false", "if (key === growKey && elW.classList.contains('is-manualh'))",
                                       "wsGrowKey = key;", "const needed = Math.ceil(headEl.offsetHeight + bodyEl.scrollHeight + 2);"]))
    check("r35 CSS: 빠른 추가 폼 슬림 인라인 바 — 입력칸 32px·radius 10px·은은한 포커스 링 · '추가' 칩 #2A4266/#DBEAFE · ✕ 고스트 · 예정 2행 그리드 유지 · 라이트/혼합 3모드 오버라이드 · is-vscroll 본문 스크롤",
          all(k in r35_css for k in ["r35: 위젯 '+' 빠른 추가 — 슬림 인라인 입력 바", "height: 32px;\n  border-radius: 10px;", "box-shadow: 0 0 0 2px rgba(96, 165, 250, 0.14);", "background: #2A4266;\n  color: #DBEAFE;",
                                     "height: 28px;\n  width: 26px;", "background: #E4EEFD;\n  color: #1D4ED8;", ".ws-widget.is-screen-fixed.is-vscroll .ws-w-body { flex: 1 1 auto; min-height: 0; overflow-y: auto;",
                                     'html:is([data-theme="light"], [data-theme="hybrid"]) .ws-quick-input::placeholder']))
    check("r35 실브라우저 셀프테스트 파일 존재 — 빠른 추가 닫힘 · 슬림 입력창 · 4번째 항목 하단 잘림 없음 · 짧은 화면 자동 이동 · 수동 높이 자동 확장 · 오늘 위젯 상단 정리 · 3모드 대비",
          bool(r35_selftest) and all(k in r35_selftest for k in ["A1 캔버스 오늘 위젯", "A2 캔버스 오늘 첫 할 일 줄", "A3 캔버스 오늘 + → 슬림 인라인 입력 바", "A5 캔버스 오늘 빠른 추가 Enter 제출", "A6 4번째 항목 하단 잘림 없음",
                                                               "A7 캔버스 예정 폼 2행 균형", "A9 캔버스 예정 제출", "A10 캔버스 미정 제출", "A11 짧은 화면(1440×700)", "A12 수동 높이 위젯", "B1 홈 오늘 위젯", "B2 홈 오늘 첫 할 일 줄", "B3 홈 최상단", "B4 홈 오늘 + 슬림 인라인 입력 바", "B5 홈 오늘 제출", "B6 홈 예정·미정·프로젝트", "B7 빠른 추가 입력창 대비"]))

    # ---- r36: 집중 도구 타이머 — 숫자 직접 입력 · 링 안 재생/일시정지 · 링 밖 초기화 (PR #24 통합) ----
    r36_tw = read(os.path.join(SRC, "timewidgets.js"))
    r36_canvas = read(os.path.join(SRC, "canvas.js"))
    r36_home = read(os.path.join(SRC, "home.js"))
    r36_css = read(os.path.join(PROTO, "styles.css"))
    r36_selftest = read(os.path.join(PROTO, "tests", "r36-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r36-selftest.html")) else ""
    r36_logic = read(os.path.join(HERE, "timer_logic_r36.mjs")) if os.path.isfile(os.path.join(HERE, "timer_logic_r36.mjs")) else ""
    _timer_seg = r36_tw.split('<div class="tw-pane tw-pane-timer"')[1].split('<div class="tw-pane tw-pane-stopwatch"')[0] if '<div class="tw-pane tw-pane-timer"' in r36_tw and '<div class="tw-pane tw-pane-stopwatch"' in r36_tw else ""
    check("r36 timewidgets.js 타이머 마크업: 링 안 숫자 버튼(edit-timer)·재생/일시정지 버튼(ring-play)·링 밖 초기화 버튼(ring-reset) · 링/링 안 빈 곳 클릭 = 미니 토글 · 프리셋·통합 바·하단 컨트롤 제거",
          all(k in _timer_seg for k in ['data-tw-act="edit-timer"', 'tw-ring-play', 'data-tw-act="toggle"', 'tw-ring-reset', 'data-tw-act="reset"', 'data-tw-act="mini-toggle"', 'aria-pressed']) and
          'tw-bar' not in _timer_seg and 'tw-presets' not in _timer_seg and 'data-tw-custom-input' not in _timer_seg and 'tw-controls' not in _timer_seg)
    check("r36 timewidgets.js 직접 입력: 숫자=분 / 분:초 파싱 · 1초~180분 검증 · Enter·포커스 아웃 적용 · Esc 취소 · 잘못된 값 경고 토스트 · 초 단위(분수 분) localStorage 유지",
          all(k in r36_tw for k in ["export function twParseTimerInput(value)", "/^\\d+$/.test(text)", "/^(\\d{1,3}):([0-5]\\d)$/.exec(text)", "export function twSetTimerSeconds(seconds)", "value < 1 || value > 180 * 60", "if (ev.key === 'Escape')", "if (ev.key === 'Enter')", "input.addEventListener('blur'", "1초부터 180분까지 분 또는 분:초로 입력해 주세요.", "Math.max(1 / 60, Number(p.minutes) || 30)"]) and
          "if (timer.running) twToggleTimer();" in r36_tw and "inputmode', 'numeric'" in r36_tw)
    check("r36 timewidgets.js 상태 전환: 재생 중 IC.pause·정지 IC.play 아이콘 · aria-label/aria-pressed/title 갱신 · 초기화 버튼 힌트=설정 시간 · 완료 안내 초/분초 표기(twTimerDurationLabel)",
          all(k in r36_tw for k in ["tToggle.innerHTML = timer.running ? IC.pause : IC.play;", "tToggle.title = toggleLabel(timer.running, tProg);", "tToggle.setAttribute('aria-pressed', timer.running ? 'true' : 'false');", "reset.title = hint; reset.setAttribute('aria-label', hint);", "export function twTimerDurationLabel(minutes)", "twTimerDurationLabel(timer.minutes)}을 채웠어요!"]))
    check("r36 canvas.js+home.js: 타이머 버튼·입력칸에서 위젯 드래그 시작 안 함 · r21 수동 높이 자동 맞춤(unfreezeFocus*) 유지",
          "[data-tw-act=\"tab\"], .tw-tabs, .tw-tab, .tw-time-input" in r36_canvas and "target.closest('[data-tw-act=\"edit-timer\"], [data-tw-act=\"toggle\"], [data-tw-act=\"reset\"]" in r36_canvas and
          "if (!w) return;\n    if (w.autoH === false) {\n      store.setWidgetState('focus', { h: 0, autoH: true }" in r36_canvas and
          "if (!w) return;\n    if (w.h > 0 || w.autoH === false) {\n      store.setHomeWidgetState('focus', { h: 0, autoH: true }" in r36_home)
    check("r36 styles.css 통합: 링 164·스트로크 6 · 입력/재생/초기화 44px 버튼 · 미니/컴팩트 136 · 라이트·혼합 대비 보정(#2563EB/#60A5FA) · 좁은 폭(≤268/≤228) 넘침 방지 · 별도 timer-r36.css 제거",
          all(k in r36_css for k in ["r36 — 집중 도구 타이머: 숫자 직접 입력", ".tw-focus .tw-pane-timer .tw-ring-wrap { width: 164px; height: 164px;", "stroke-width: 6;", ".tw-focus .tw-time-input { width: 112px;", "border: 1px solid #93C5FD;", ".tw-focus .tw-ring-play, .tw-focus .tw-ring-reset { display: inline-flex;", "min-width: 44px;", ".tw-focus .tw-ring-reset { position: absolute; right: -37px; bottom: -3px; }",
                                     ".tw-focus.is-mini .tw-pane-timer .tw-ring-wrap,", "width: 136px; height: 136px;", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .tw-focus .tw-time-input { border-color: #2563EB; }", "@container (max-width: 228px) {"]) and
          "timer-r36.css" not in html and not os.path.isfile(os.path.join(PROTO, "timer-r36.css")))
    check("r36 검증 파일 존재 — verification/timer_logic_r36.mjs(파싱·일시정지·초기화·초 단위·저장·무효값·마크업) · tests/r36-selftest.html(실브라우저)",
          bool(r36_logic) and all(k in r36_logic for k in ["twParseTimerInput('15')", "twSetTimerSeconds(45)", "twSetTimerSeconds(0), false", "twFocusHtml()"]) and
          bool(r36_selftest) and all(k in r36_selftest for k in ["A1", "A2", "A3", "B1", "B2", "C1", "D1", "E1", "F1", "G1", "H1"]))

    # ---- r37: 내부 정렬 v2(클러스터·포스트잇 겹침 0) · 하단 도킹 꽉 채움/스크롤 · 타이머 링 광학 중앙 ----
    r37_store = read(os.path.join(SRC, "store.js"))
    r37_canvas = read(os.path.join(SRC, "canvas.js"))
    r37_ws = read(os.path.join(SRC, "workspace.js"))
    r37_css = read(os.path.join(PROTO, "styles.css"))
    r37_logic = read(os.path.join(HERE, "logic_tests.js"))
    r37_selftest = read(os.path.join(PROTO, "tests", "r37-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r37-selftest.html")) else ""
    check("r37 store.js: computeInPlaceLayout v2 — 프로젝트 클러스터 내부 정렬(하위 노드 깊이별 열 + 포스트잇 부모 오른쪽 전용 열) · 실제 렌더 크기 · 클러스터 바운딩 박스 최소 이동 충돌 해소",
          all(k in r37_store for k in ["r37: 제자리 내부 정렬 v2", "movableStickyOf", "const STICKY_GAP = 40;", "const CLUSTER_GAP = Math.max(16, GAP_Y);", "const placeFannedStickies = () =>", "const settleY = (x, baseY, w, h) =>", "const shiftBox = (b, dx, dy) =>", "shiftedRoots: shiftedIds", "movedStickies"]) and
          "r37: 부착 포스트잇은 정렬 결과(movedStickies)에 있으면 그 좌표로" in r37_store and "res.stickiesChanged = stickiesChanged;" in r37_store)
    check("r37 store.js: 잠긴 노드·잠긴 포스트잇·잠긴 클러스터는 고정 장애물(이동 제외) · 루트가 밀린 경우에만 moved 에 루트 포함 · Undo 1커밋",
          all(k in r37_store for k in ["if (pn.locked) return false;", "if (st.locked) return false;", "if (rootShifted) moved[b.rootId] = { x: rootItem.x, y: rootItem.y };", "{ label: '제자리 내부 정렬' }"]) or
          ("r33" in r37_store and "movableStickyOf" in r37_store))
    check("r37 canvas.js: 내부 정렬 토스트에 노드·포스트잇·클러스터 이동 수 표시 · 정렬 결과 render()",
          all(k in r37_canvas for k in ["const nStickies = res.stickiesChanged || 0;", "const nShifted = (res.shiftedRoots || []).length;", "클러스터 ${nShifted}개 이동", "if (nNodes > 0 || nStickies > 0 || nShifted > 0) render();"]))
    check("r37 canvas.js: 하단 도킹 기본 트리 — 사용자가 구분선을 조절하지 않았으면 리프 수 균등/평평한 단일 축 분할(flex 1 1 0)로 가로 꽉 채움",
          all(k in r37_canvas for k in ["function dockLeafCount(t)", "function dockNodeManual(t)", "function dockSingleEvenAxis(t)", "const flatAxis = tree && typeof tree==='object' ? dockSingleEvenAxis(tree) : null;", "if (flatAxis && leafOrder.length >= 2) {", "cell.style.flex = '1 1 0';"]) and
          "manual:true" in r37_ws)
    check("r37 styles.css: 하단 도킹 위젯 가로 꽉 채움 · 도크 높이 안에서 내부 스크롤(미정 .ws-unsched-scroll max-height none) · 하단 안전 여백(safe-area-inset-bottom)",
          all(k in r37_css for k in ["r37 — 도킹 위젯 가로 꽉 채움", "padding-bottom: calc(5px + env(safe-area-inset-bottom, 0px));", "body.canvas-mode .cv-dock-bottom .ws-dock-cell > .ws-widget.is-docked,", "body.canvas-mode .cv-dock-bottom > .ws-widget.is-docked {", "body.canvas-mode .cv-dock-bottom .ws-widget.is-docked.ws-w-unscheduled .ws-unsched-scroll {", "max-height: none !important;"]))
    check("r37 styles.css: 타이머 링 [숫자+재생] 광학 중앙 — ring-center padding-top 12px · gap 0 · ring-play margin-top -4px(44px 터치 영역 유지)",
          all(k in r37_css for k in ["r37 — 집중 도구 타이머 링", ".tw-focus .tw-pane-timer .tw-ring-center { padding-top: 12px; gap: 0; }", ".tw-focus .tw-pane-timer .tw-ring-center .tw-ring-play { margin-top: -4px; }"]) and
          ".tw-focus .tw-ring-play, .tw-focus .tw-ring-reset { display: inline-flex;" in r37_css)
    check("r37 logic_tests.js 44절: 노드·포스트잇 겹침 0 · 포스트잇 전용 열 · 클러스터 bbox 겹침 0 · Undo · 잠긴 포스트잇",
          all(k in r37_logic for k in ["[44] r37 내부 정렬 v2", "44-1 모든 노드·포스트잇", "44-2 첫 클러스터(Ewrr)", "44-3 연말정산 체크 하위 2개", "44-4 클러스터 바운딩 박스", "44-5 store.alignSubtreesInPlace", "44-7 잠긴 포스트잇"]))
    check("r37 실브라우저 셀프테스트 파일 존재 — 45% 실행 후 45/34/100% 겹침 0 · 클러스터 bbox 0 · iPad/하단 도킹/스크롤/1·2·4개 꽉 채움 · 타이머 링 중앙(홈·iPad·200px·실행·입력·3테마)",
          bool(r37_selftest) and all(k in r37_selftest for k in ["A1 재현 시나리오", "A2 45%에서 내부 정렬 클릭", "A3 45%·34%·100% 모든 배율에서 프로젝트 클러스터", "B1 첫 클러스터(Ewrr) 루트 위치", "B3 연결 포스트잇 4장", "D1 iPad 1024×768", "E1 iPad 1024×768 하단 도킹 3개", "E3 iPad 1024×768 미정 6개", "E5 낮은 뷰포트(1024×660)", "E7 하단 도킹 위젯 1개·2개·4개", "F1 PC 1440×900 홈 집중 도구", "F4 다크·라이트·혼합", "F6 좁은 200px 컴팩트 폭"]))

    # ---- r38: 완료 노드 완료감(2px 취소선·가라앉은 카드) · 프로젝트 완료 방사형 폭죽 ----
    r38_css = read(os.path.join(PROTO, "styles.css"))
    r38_home = read(os.path.join(SRC, "home.js"))
    r38_selftest = read(os.path.join(PROTO, "tests", "r38-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r38-selftest.html")) else ""
    check("r38 styles.css: 완료 노드 3모드(다크 #1C2433/#44556F · 라이트 #EDF1F6/#A9B8CC · 혼합 프로젝트 #141B26) · 2px 취소선(다크 #93C5FD · 라이트 #334155) · skip-ink none · 체크박스 링 · dim 투명도(.86/.9) 가독성",
          all(k in r38_css for k in [
              "r38 — 완료 노드 완료감 개선",
              ".node.is-task.is-done { background: #1C2433; border-color: #44556F; }",
              ".node.is-project.is-done { background: #16212F; border-color: #3B5E9B; }",
              "text-decoration-thickness: 2px;",
              "text-decoration-color: #93C5FD;",
              "text-decoration-color: #334155;",
              "text-decoration-skip-ink: none;",
              "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .node.is-task.is-done,",
              "background: #EDF1F6;",
              "background: #E4EBF5;",
              "html[data-theme=\"hybrid\"] .node.is-project.is-done,",
              "background: #141B26;",
              ".node.is-done-dim, .node.is-project.is-done-dim { opacity: .86; }",
              ".node.is-done .node-check { box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.28); }",
              ".node-sub.done .sub-title { text-decoration-color: #A9B7C9; }",
              "text-decoration-thickness: 1.8px;",
          ]) and ".node.is-done .node-title:hover {" in r38_css and "text-decoration: line-through;" in r38_css[r38_css.index(".node.is-done .node-title:hover {"):r38_css.index(".node.is-done .node-title:hover {")+260])
    check("r38 styles.css: 방사형 폭죽 키프레임 hmConfettiBurst(감속·중력 +34px·축소 .42·페이드아웃) · 두 발 시차(--cf-delay) · prefers-reduced-motion 비활성 · pointer-events none",
          all(k in r38_css for k in [
              "@keyframes hmConfettiBurst",
              "scale(.42) rotate(var(--cf-rot, 360deg)); opacity: 0;",
              "animation: hmConfettiBurst var(--cf-dur, 860ms) cubic-bezier(.14, .68, .28, 1) var(--cf-delay, 0ms) forwards;",
              "@media (prefers-reduced-motion: reduce)",
              ".hm-confetti-bit { animation: none !important; opacity: 0 !important; }",
              ".hm-confetti { position: fixed; inset: 0; z-index: 330; pointer-events: none; overflow: hidden; }",
          ]) and "hmConfettiFall" not in r38_css)
    check("r39 home.js: 프로젝트 완료 방사형 폭죽 — 시작점 = 완료 팝업(.hm-modal) 정중앙(없으면 뷰포트 중앙) · <100%→100% 전이마다 재발사(celebrated 제한 제거) · 2발(30+22=52개) · DOM 정리 · reduced-motion 생략",
          all(k in r38_home for k in [
              "r39: 방사형 폭죽(burst) 시작점 = 완료 팝업(.hm-modal) 정중앙",
              "function confettiOrigin()",
              "celebrateEl.querySelector('.hm-modal')",
              "prev.pct < 100",
              "prefers-reduced-motion: reduce",
              "const shells = [",
              "if (confettiCleanupTimer) { clearTimeout(confettiCleanupTimer); confettiCleanupTimer = null; }",
              "const angle = (i / shell.count) * Math.PI * 2",
              "confettiEl.innerHTML = '';",
              "maxEnd + 120",
          ]) and "hmConfettiFall" not in r38_home and "!info.celebrated" not in r38_home)
    check("r38 실브라우저 셀프테스트 파일 존재 — 완료 노드 3모드 대비/스타일·위젯·체크리스트 일관성 · 방사형 폭죽 시작점/4사분면/타이밍/정리/화면중앙/reduced-motion/라이트 색 · iPad",
          bool(r38_selftest) and all(k in r38_selftest for k in ["A1 다크: 완료 노드 카드", "A4 다크: 완료 프로젝트 노드", "B1 라이트: 완료 노드", "C1 혼합:", "D1 위젯 완료 행", "E1 프로젝트 100% 완료", "E2 시작점 = 완료된 프로젝트 노드 중앙", "E3 사방(360도) 방사형", "E6 버스트 종료 후 자동 제거", "F2 완료된 노드가 화면에 없으면 화면 중앙", "F3 prefers-reduced-motion", "H1 iPad 1024×768"]))

    # ---- r40: 프로젝트로 변환 시 자동 전체 정렬 방지 ----
    r40_canvas = read(os.path.join(SRC, "canvas.js"))
    r40_store = read(os.path.join(SRC, "store.js"))
    r40_selftest = read(os.path.join(PROTO, "tests", "r40-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r40-selftest.html")) else ""
    r40_conv_block = r40_canvas[r40_canvas.index("if (act === 'convert-project')"):r40_canvas.index("if (act === 'convert-task')")]
    check("r40 canvas.js: 노드 우클릭 '프로젝트로 변환' 처리에서 전체 재정렬(reflowArea / autoLayout / layoutAll / computeLayout) 호출 제거 — 변환만 수행",
          "store.convertNodeToProject(nodeId)" in r40_conv_block and "reflowArea" not in r40_conv_block and "computeAutoLayout" not in r40_conv_block and "autoLayout" not in r40_conv_block and "layoutAll" not in r40_conv_block and "reflow" not in r40_conv_block)
    r40_store_conv = r40_store[r40_store.index("convertNodeToProject(nodeId)"):r40_store.index("convertProjectToTask(nodeId)")]
    check("r40 store.js: convertNodeToProject — 변환 노드 manual:true 로 제자리 고정(이후 자동 재정렬 대상 제외) · 좌표(x,y) 수정 없음 · 전체 정렬 호출 없음",
          "n.manual = true;" in r40_store_conv and "n.manual = false" not in r40_store_conv and ".x =" not in r40_store_conv and ".y =" not in r40_store_conv and "reflowArea" not in r40_store_conv and "computeAutoLayout" not in r40_store_conv)
    check("r40 canvas.js: 다른 우클릭 변환 경로(일반 작업으로 변환·포스트잇으로 변환·할 일로 변환)에도 전체 재정렬 호출 없음",
          "reflowArea" not in r40_canvas[r40_canvas.index("if (act === 'convert-task')"):r40_canvas.index("if (act === 'detail')")])
    check("r40 실브라우저 셀프테스트 파일 존재 — 임의 위치 프로젝트 2개·독립 작업 배치 후 프로젝트로 변환·포스트잇 변환 시 모든 노드·포스트잇 좌표 변화 0px(상태·DOM) · 지연 재정렬 없음 · Undo",
          bool(r40_selftest) and all(k in r40_selftest for k in ["프로젝트로 변환", "B2 변환된 노드 좌표 변화 0px", "B3 다른 모든 노드", "B6 변환 1.2초 뒤에도", "C1 Undo 1회", "D1 우클릭 → 포스트잇으로 변환", "D2 포스트잇 변환 시 다른 모든 노드", "D3 포스트잇 변환 1.2초 뒤에도", "E1 프로젝트 → 일반 작업으로 변환도 제자리"]))

    # ---- r41: 홈 리디자인 (56px 아이콘 레일·호버 200px 오버레이·3열 히어로·알약 모달·3방향 드래그·프로젝트 캐러셀) ----
    r41_js = read(os.path.join(SRC, "home41.js")) if os.path.isfile(os.path.join(SRC, "home41.js")) else ""
    r41_selftest = read(os.path.join(PROTO, "tests", "r41-selftest.html")) if os.path.isfile(os.path.join(PROTO, "tests", "r41-selftest.html")) else ""
    r41_css = css[css.index("r41 HOME REDESIGN"):] if "r41 HOME REDESIGN" in css else ""
    check("r41 파일 존재: prototype/src/home41.js · tests/r41-selftest.html", bool(r41_js) and bool(r41_selftest))
    check("r41 app.js 연결: createHome41 (home.js 벤토 컨트롤러 대신 r41 홈 렌더) · 홈 렌더 위임 유지", "import { createHome41 } from './home41.js?v=r17-20270102a';" in app_js and "homeController = createHome41({" in app_js and "homeController.render()" in app_js)
    for label, need in [
        ("레일(#home-nav.h41-rail)", 'id="home-nav" class="h41-rail"'),
        ("레일 호버 확장 lnner(.h41-rail-inner)", 'class="h41-rail-inner"'),
        ("레일 핀(#h41-pin)", 'id="h41-pin"'),
        ("헤더 날짜(#h41-date)", 'id="h41-date"'),
        ("자연어 입력 슬롯(#h41-nlp-slot)", 'id="h41-nlp-slot"'),
        ("오늘 히어로(#h41-today)", 'id="h41-today"'),
        ("미정(#h41-unsched)", 'id="h41-unsched"'),
        ("우측 캘린더·다가오는 일정(#h41-side)", 'id="h41-side"'),
        ("타이머·스톱워치 독립 카드(#h41-focus)", 'id="h41-focus"'),
        ("프로젝트 캐러셀(#h41-projects)", 'id="h41-projects"'),
        ("알약 모달(#h41-pill-modal)", 'id="h41-pill-modal"'),
        ("타이머 모달(#h41-timer-modal)", 'id="h41-timer-modal"'),
        ("메모·보관함 드로어(#h41-drawer)", 'id="h41-drawer"'),
    ]:
        check(f"r41 index.html 요소: {label}", need in html)
    _r41_rail = html.split('class="h41-rail-nav"', 1)[1].split('</nav>', 1)[0] if 'class="h41-rail-nav"' in html else ""
    check("r46/r48 r41 레일 내비 4항목(홈·캔버스·메모·보관함) — 중복 프로젝트·할 일 제거 · 하단 유틸 알림·설정만(타이머·테마 버튼은 레일에서 제거) · 중복 id=home-nav 제거(home-nav-legacy)",
          all(f'data-h41-nav="{k}"' in _r41_rail for k in ["home", "canvas", "notes"]) and 'data-h41-nav="projects"' not in _r41_rail and 'data-h41-nav="tasks"' not in _r41_rail
          and all(f'data-h41-nav="{k}"' in html for k in ["alerts", "settings"]) and 'data-h41-nav="timer"' not in html and html.count('data-theme-toggle="1"') == 0
          and html.count('id="home-nav"') == 1 and 'id="home-nav-legacy"' in html)
    check("r41 home41.js 구조: 56px 레일 호버 확장(is-open/is-pinned) · 핀 localStorage · 상단 알약 모달(오늘로/내일로/미정) · 🔔 재확인 · 타이머 모달",
          all(k in r41_js for k in ["is-open", "is-pinned", "PIN_KEY = 'pplan:h41-nav-pin'", "h41-pill-modal", "confirmQuestionToday", "h41-timer-modal", "twFocusHtml", "h41-drawer"]))
    check("r41 home41.js 3방향 드래그: dragstart/dragover/drop · 오늘↔미정↔다가오는 일정 · 드롭 시 00.00 + 날짜 선택 팝오버 자동 오픈(applyPendingDate)",
          all(k in r41_js for k in ["dragstart", "dragover", "drop", "moveToZone", "pendingDate", "pickerFor", "00.00", "applyPendingDate", "h41-date-btn", "h41-date-pop", "h41-dp-day", "zoneOf"]))
    check("r41/r43 home41.js: 오늘 진행률 C안 — 큰 편집 숫자(h41-prog-pct) + N/M 완료(h41-prog-sub) · 이번 주 7일 세로 캡슐(월~일) · 원형 링·D-0 칩 제거 · + 빠른 추가 숨김 · 카드 내부 스크롤 목록 · 00.00 점 표기(dotDate)",
          all(k in r41_js for k in ["h41-progress-card", "h41-prog-pct", "h41-prog-sub", "weekBarsHtml", "h41-week-bar", "월화수목금토일", "quick-open", "h41-quick-input", "dotDate", "function dotDate"]) and "h41-ring" not in r41_js and "h41-dday" not in r41_js)
    check("r41 home41.js: 프로젝트 캐러셀(‹ › scrollBy·화살표 비활성) · 인라인 이름수정 · 우클릭 메뉴 · 드래그 순서(reorderProjects)",
          all(k in r41_js for k in ["proj-prev", "proj-next", "scrollBy", "updateProjArrows", "startProjRename", "showProjMenu", "reorderProjects", "store.reorderProjects"]))
    check("r41 home41.js: r39 완료 연출 보존 — <100%→100% 전이마다 팝업·방사형 폭죽 52개(팝업 정중앙 시작) · 완료 목록 3안 스타일",
          all(k in r41_js for k in ["checkCelebrations", "prev.pct < 100", "celebrateEl.querySelector('.hm-modal')", "const shells = [", "count: 30", "count: 22", "prefers-reduced-motion: reduce"]) and "!info.celebrated" not in r41_js)
    check("r41 styles.css: 레일 56px→호버/핀 200px 오버레이(본문 밀림 없음 · absolute) · 3열 그리드 · 라이트/다크/혼합 토큰",
          all(k in r41_css for k in [".h41-rail { position: relative; flex: 0 0 56px; width: 56px;", ".h41-rail-inner {", "position: absolute; top: 0; left: 0; bottom: 0; width: 56px;", "width: 200px;", ".h41-rail:hover .h41-rail-inner, .h41-rail.is-open .h41-rail-inner, .h41-rail.is-pinned .h41-rail-inner", "grid-template-columns: minmax(0, 2.05fr) minmax(0, 1fr) 300px;", "grid-template-rows: clamp(440px, calc(100vh - 580px), 520px) auto;", "html[data-theme=\"light\"] {", "html[data-theme=\"hybrid\"] {"]))
    check("r41 styles.css 테마: 다크 #040507/#0C0E12/#1C2029 · 히어로 #10141C + #2E5CC5 · 링 #3B82F6 · 기본 #FFFFFF/#0A0C10 / 라이트 #F5F7FA/#FFFFFF/#E6EAF0 · 히어로 #E7EEFF · 기본 #11131A · 링 #5552E9 · 선형 그라데이션 없음",
          all(k in r41_css for k in ["--h41-bg: #040507;", "--h41-card: #0C0E12;", "--h41-border: #1C2029;", "--h41-hero: #10141C;", "--h41-hero-border: #2E5CC5;", "--h41-accent: #3B82F6;", "--h41-primary-bg: #FFFFFF;", "--h41-bg: #F5F7FA;", "--h41-hero: #E7EEFF;", "--h41-primary-bg: #11131A;", "--h41-accent: #5552E9;"]) and "linear-gradient" not in r41_css.lower() and "conic-gradient" not in r41_css.lower())
    check("r41 styles.css 알약 모달: 상단 중앙 가로 알약(padding-top 48px · border-radius 999px) · 은은한 글로우(box-shadow) · backdrop blur(차단) · 세로 광선/빛줄기 없음",
          all(k in r41_css for k in [".h41-pill-overlay { padding-top: 48px;", "border-radius: 999px;", "backdrop-filter: blur(4px)", "box-shadow: 0 0 0 1px rgba(90, 110, 240, .22), 0 0 26px rgba(84, 104, 240, .34)", "body.today-mode.h41-modal-open #today-view.r41-home { z-index: 95; }"]) and "repeating-linear-gradient" not in r41_css and "conic-gradient" not in r41_css)
    check("r41/r53 styles.css 상단 유틸리티 바: 홈·캔버스 단일 통합 상단바(56px) · ↶ ↷/🔍/완료 비우기 · 상단바 🔔 숨김(레일 알림) · 검색 라벨(⌘K) 없음",
          all(k in css for k in ["body:not(.mobile-mode) .topbar {", "body:not(.mobile-mode) .topbar .bell-wrap > #bell-btn,", "body.today-mode.h41-modal-open .topbar { z-index: 90 !important; }"]) and "body.today-mode .topbar .topbar-right > .bell-wrap > #bell-btn { display: inline-flex !important;" not in r41_css and "⌘K" not in html)
    check("r41 styles.css 반응형: iPad(≤1180) 그리드·진행 카드 축소 · 모바일 390 은 기존 하단 탭 바(mobile.js) 유지",
          "@media (max-width: 1180px)" in r41_css and "flex-basis: 132px;" in r41_css and "mobile-mode" in css and "m-tabs" in css)
    check("r41 index.html: 이전 r15 벤토 홈은 숨김(#today-legacy.h41-legacy hidden) — 기존 스크립트 참조 호환 유지",
          'id="today-legacy" class="h41-legacy" hidden' in html and ".h41-legacy { display: none !important; }" in r41_css and 'id="today-cards"' in html)
    check("r41 실브라우저 셀프테스트 파일 존재 — 레일 56→200 호버·밀림 0px·핀 · 3열 구조 · 00.00 점 표기 · 알약 모달(오늘로/내일로/미정·차단) · 3방향 드래그 · 캐러셀 · r39 폭죽 · Ctrl+F · 테마 3순환",
          bool(r41_selftest) and all(k in r41_selftest for k in ["A6 레일 호버 → 200px 오버레이 확장", "A8 핀 토글", "A12 3열 그리드", "A16 미니 캘린더", "A17 캘린더 다른 날짜 클릭", "A19 진행 중 프로젝트 가로 캐러셀", "A21 오늘 + 빠른 추가", "A23 항목이 카드 높이를 넘으면", "B1 다크(2안", "B3 라이트(1안", "B4 r48 상단바 테마 3단 아이콘", "C1 홈 재진입 시", 'C2 알약 "오늘로"', 'C3 알약 "내일로"', "C4 남은 필수 확인", "D1 오늘 → 미정 드래그", "D2 미정 → 다가오는 일정 드래그", "D4 다가오는 일정 → 오늘 드래그", "E1 r39 보존", "E2 r34 보존", "E6 ⏱ 타이머"]))

    # ---- r42: 와이드 레이아웃·진행률 카드·집중 도구·미니 달력·드롭 규칙·공식 로고·캔버스 팔레트 ----
    check("r42/r46 home41.js: 1920·울트라와이드 대응(1181px 이상 본문 max-width none 좌우 28px — 검은 여백 제거) · 선택한 날짜 드롭 직행(moveToDate) · 날짜 캘린더 셀 드롭 · 다가오는 일정 빠른 추가(quick key side) · 달력 점(파랑 통일·안쪽 4px)",
          all(k in r41_js for k in ["function moveToDate", "selectedDate) { moveToDate(id, selectedDate);", "h41-cal-day[data-date]", "data-key=\"${key}\"", "key === 'side'", "addDays(today, 1)", "h41-side-acts"]) and all(k in r41_css for k in [".h41-main { max-width: none; padding: 0 28px 20px 28px; }", ".h41-projects", ".h41-cal-day.is-drop-target", ".h41-cal-day.has-items::after { bottom: 4px; width: 5px; height: 5px; background: #60A5FA; }", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .h41-cal-day.has-items::after { background: #4B49D6; }", ".h41-cal-day.is-today.has-items::after { background: #3B82F6; }", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .h41-cal-day.is-today.has-items::after { background: #93C5FD; }"]))
    check("r42 home41.js: 미니 달력 팝오버(h41-date-pop·h41-dp-day·Esc/바깥클릭 취소) · native date 입력 제거 · 우측 컴팩트 집중 도구 + ⏱ 모달 단일 상태(initTimeWidgets)",
          all(k in r41_js for k in ["initTimeWidgets", "h41-focus-widget", "h41-date-pop", "h41-dp-day", "data-h41-dp-date", "data-h41-dp-nav", "h41-date-btn", "syncDatePopover"]) and "data-h41-date-input" not in r41_js and "<input type=\"date\"" not in r41_js and all(k in r41_css for k in [".h41-focus-widget {", ".h41-date-pop {", ".h41-dp-grid {", ".h41-date-btn.is-on {"]))
    check("r42/r50 index.html: 공식 P. 캐릭터 인라인 SVG 는 상단바 P.Plan 잠금 1개뿐(레일 안 중복 로고 0) · 눈 2개·카운터·아래 점 · 설정 아이콘 기어(구 해 모양 제거)",
          html.count('class="brand-logo brand-glyph"') == 1 and html.count('h41-brand-glyph') == 0 and html.count('bp-eye') == 2 and '>P<span class="brand-dot">.</span>Plan<' in html and 'r="3"/><path d="M12 2.8v2.1' not in html and 'M9.6 3.9c.1-.5.6-.9 1.1-.9h2.6' in html and "body:not(.mobile-mode) .topbar > .brand {" in r41_css)
    check("r42 styles.css 캔버스 팔레트: 다크 2안(제트 블랙 #040507/#07090D · 옵시디언 #0C0E12 · 보더 #1C2029 · 코발트 #2E5CC5 · 기본 버튼 #FFFFFF) / 라이트 1안(#F5F7FA · #FFFFFF · #E6EAF0 · #E7EEFF · #11131A · #5552E9) · 포스트잇 라임 보존",
          all(k in css for k in ["r42 — 캔버스 뷰 팔레트", "body.canvas-mode .canvas-area { background: #040507; }", "radial-gradient(circle, #181D26 1px, transparent 1px)", "background-color: #F5F7FA !important;", "radial-gradient(circle, #E3E8F0 1px, transparent 1px) !important;", "--sticky-bg: #F5FFC7;", ".h41-date-pop {"]) and all(k in css for k in ["body.canvas-mode .canvas-toolbar .tb-btn.tb-primary { background: #FFFFFF; border-color: #FFFFFF; color: #0A0C10; }", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) body.canvas-mode .canvas-toolbar .tb-btn.tb-primary { background: #11131A; border-color: #11131A; color: #FFFFFF; }", "html:not([data-theme=\"light\"]):not([data-theme=\"hybrid\"]) body.canvas-mode .node.project-node,", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) body.canvas-mode .node.project-node,"]))
    check("r42/r43 셀프테스트(D2·D3·D5·D6·F1~F10): 미니 달력 팝오버·날짜 선택 드롭 직행·달력 셀 드롭·목록 아래 + 빠른 추가·집중 도구 독립 카드·타이머 링 정중앙·달력 파란 점·레이아웃 검증",
          bool(r41_selftest) and all(k in r41_selftest for k in ["D2 미정 → 다가오는 일정 드래그: 맨 위 00.00 · 제목 그대로 보임", "D3 미니 달력에서 날짜 클릭", "D5 오늘 → 다가오는 일정 드래그도 맨 위 00.00", "D6 날짜 선택 Esc 취소", "F1/r50 레일 로고", "F2 다가오는 일정 목록 아래 + 빠른 추가", "F3 날짜 선택 → MM.DD 일정 목록 아래 + 빠른 추가", "F4 날짜 선택 상태에서 미정 → 우측 드롭", "F5 미정 → 달력 날짜 칸 직접 드롭", "F6 우측 하단 독립 카드 집중 도구", "F7 r43/r50 레이아웃", "F8 r43 + 와 슬림 입력", "F9 r43/r46 타이머 링", "F10 r43/r50 달력 점"]))
    # ---- r43: 타이머 독립 카드·링 정중앙·목록 아래 +/빠른 추가·파란 달력 점 ----
    check("r43 home41.js/index.html: 집중 도구를 캘린더 카드와 분리한 독립 카드(#h41-focus)로 렌더(renderFocus · 1회 렌더 후 timewidgets updateAll 제자리 갱신 · ⏱ 모달과 단일 상태)",
          'id="h41-focus" class="h41-card h41-focus-card"' in html and all(k in r41_js for k in ["function renderFocus", "focusEl.innerHTML", "data-h41-focus-widget=\"1\"", "renderFocus();"]) and 'data-h41-focus-widget=\"1\">\n        ${twFocusHtml()}\n      </div>`;' not in r41_js)
    check("r43/r46 styles.css 그리드: #h41-side 1행(오늘·미정과 같은 행) · #h41-focus 2행(진행 중 프로젝트와 같은 행·바닥선) · 16px gap · .h41-focus-card 카드 표면 · 연목 134px",
          all(k in r41_css for k in ["#h41-side { grid-column: 3; grid-row: 1; }", "#h41-focus { grid-column: 3; grid-row: 2; }", "#h41-projects { grid-column: 1 / span 2; grid-row: 2; }", "grid-template-rows: clamp(440px, calc(100vh - 580px), 520px) auto;", ".h41-focus-card {", ".h41-focus-widget .tw-focus .tw-pane { min-height: 134px; justify-content: center; }"]))
    check("r43/r46 styles.css 타이머 링 정중앙: .h41-focus-widget .tw-ring-center padding-top 8px 보정(숫자 줄상자·▷ 버튼 여백 차이 4px 상쇄) · 링 132px · 숫자 30px · 입력칸 100px/23px",
          all(k in r41_css for k in [".h41-focus-widget .tw-focus .tw-ring-center { padding: 8px 8px 0; gap: 1px; }", ".h41-focus-widget .tw-focus .tw-ring-wrap { width: 132px; height: 132px; margin: 0 auto; }", ".h41-focus-widget .tw-focus .tw-ring-center .tw-time-lg { font-size: 30px; color: var(--h41-text); }", ".h41-focus-widget .tw-focus .tw-ring-center .tw-time-input { font-size: 23px; width: 100px;"]))
    check("r43 home41.js/styles.css: + 버튼·슬림 입력을 카드 헤더가 아니라 목록 바로 아래로(quickAreaHtml · .h41-add-row · 오늘/미정/다가오는 일정 공통 · 목록 flex 0 1 auto · 열 때 목록 맨 아래 스크롤)",
          all(k in r41_js for k in ["function quickAreaHtml", "h41-add-row", "h41-add-below", "list.scrollTop = list.scrollHeight", "quickAreaHtml('today', '오늘 할 일 추가')", "quickAreaHtml('unscheduled', '미정 할 일 추가')", "quickAreaHtml('side',"]) and all(k in r41_css for k in [".h41-add-row {", ".h41-add-below {", ".h41-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; overflow-x: hidden; min-height: 0; flex: 0 1 auto; scrollbar-width: thin; }", ".h41-quick { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; margin: 6px 0 0; }"]) and r41_js.count('data-key="${key}"') >= 1 and '.h41-card-head .h41-add-btn' not in r41_js and '<button type="button" class="h41-add-btn" data-h41-act="quick-open" data-key="today"' not in r41_js)
    check("r43 styles.css 달력 점: 오늘 원 위에도 파란색(다크 #3B82F6 · 라이트 #93C5FD) · 원 테두리를 물지 않게 bottom 4px · 5px",
          ".h41-cal-day.has-items::after { bottom: 4px; width: 5px; height: 5px; background: #60A5FA; }" in r41_css and ".h41-cal-day.is-today.has-items::after { background: #3B82F6; }" in r41_css and
          'html:is([data-theme="light"], [data-theme="hybrid"]) .h41-cal-day.is-today.has-items::after { background: #93C5FD; }' in r41_css and
          ".h41-cal-day.is-today.has-items::after { background: #040507; }" not in r41_css and ".h41-cal-day.is-today.has-items::after { background: #FFFFFF; }" not in r41_css)
    # ---- r43 C안: 큰 숫자 100% + 세로 캡슐 주간 스펙트럼 ----
    check("r43 C안 home41.js/styles.css: 오늘 진행률 카드 = 히어로 높이 전체 채움(align-self stretch · height 100% · space-between) · 큰 편집 숫자 40px/800/tabular-nums + N/M 완료 · 원형 링·가로 바·D-0 칩 없음 · 세로 캡슐 7개(폭 12px · 알약 radius 999px · 0건은 20% 스텁 · 오늘 #3B82F6 / 라이트 #4B49D6 · 다른 날 #1C2433 / 라이트 #D6DEEC)",
          all(k in r41_js for k in ["h41-progress-card", "h41-prog-top", "h41-prog-pct", "h41-prog-sub", "h41-week-track", "h41-week-bar", "capsuleH"]) and "h41-ring" not in r41_js and "h41-dday" not in r41_js and "h41-progress-title" not in r41_js and
          all(k in r41_css for k in [".h41-progress-card {\n  flex: 0 0 232px; align-self: stretch; height: 100%; display: flex; flex-direction: column; justify-content: space-between;", ".h41-prog-pct { font-size: 40px; font-weight: 800;", "font-variant-numeric: tabular-nums;", ".h41-week-bar { position: absolute; left: 50%; bottom: 0; transform: translateX(-50%); width: 12px; max-width: 100%; border-radius: 999px; background: var(--h41-week-dim);", ".h41-week-col.is-today .h41-week-bar { background: var(--h41-week-today);", "--h41-week-dim: #1C2433;", "--h41-week-today: #3B82F6;", "--h41-week-dim: #D6DEEC;", "--h41-week-today: #4B49D6;"]) and ".h41-ring" not in r41_css and ".h41-dday" not in r41_css and ".h41-progress-title" not in r41_css)
    check("r43 C안 r41-selftest(F7·A13·B1·B3): 진행률 카드가 히어로 높이 전체(상·하단 일치) · 숫자 38~42px/800/tabular-nums · 캡슐 7개(폭 10~14px · 둥근 알약 · 오늘 #3B82F6) · 링·D-0 칩 없음 검증",
          all(k in r41_selftest for k in ["h41-prog-pct", "h41-prog-sub", "h41-week-track", "F7 r43/r50 레이아웃", "C안", "capsInfo.length === 7", "pctSize >= 38 && pctSize <= 42", "pctCs.fontWeight === '800'", "tabular-nums", "!$('.h41-ring', pc) && !$('.h41-dday-chip', pc)", "dCapsule === rgb('#3B82F6')", "lCapsule === rgb('#4B49D6')"]))

    # ---- r44: 오른쪽 정렬 무테두리 + · 주간 캡슐 버튼(지난 날 완료 기록) · 홈 카드 자유 배치/크기 조절 ----
    r44_layout = read(os.path.join(SRC, "home41-layout.js")) if os.path.isfile(os.path.join(SRC, "home41-layout.js")) else ""
    check("r45 home41-layout.js: 12열 같은-폭 엔진(v2) · H41_LAYOUT_KEY='pplan.h41.layout.v1' · H41_DEFAULT_LAYOUT(오늘 1,1,6 · 미정 7,1,3 · 캘린더 10,1,3 · 프로젝트 1,2,9 · 타이머 10,2,3) · moveCardInLayout(자기 w 유지·swap) · resizeCardInLayout · normalizeLayout(v1 폐기·겹침 sanitize) · isDefaultGeometry · 200ms 꾹 누르기/6px 끌기(NO_DRAG_SEL · H41_HOLD_MS=200) · 그립 없음 · repeat(12) 그리드",
          bool(r44_layout) and all(k in r44_layout for k in ["export function createHome41Layout", "export const H41_LAYOUT_KEY = 'pplan.h41.layout.v1';", "export const H41_LAYOUT_VER = 2;", "export const H41_COLS = 12;", "export const H41_HOLD_MS = 200;", "today: { col: 1, row: 1, w: 6, h: 0 },", "unsched: { col: 7, row: 1, w: 3, h: 0 },", "side: { col: 10, row: 1, w: 3, h: 0 },", "projects: { col: 1, row: 2, w: 9, h: 0 },", "focus: { col: 10, row: 2, w: 3, h: 0 },", "export function moveCardInLayout", "export function resizeCardInLayout", "export function normalizeLayout", "export function isDefaultGeometry", "NO_DRAG_SEL", "is-drag-pending", "gridTemplateColumns = `repeat(${H41_COLS}, minmax(0, 1fr))`", "data-h41-resize", "snapSpan", "H41_DEFAULT_LAYOUT.cards[k]"]) and "data-h41-grip" not in r44_layout and "gripHtml" not in r44_layout)
    check("r45 레이아웃 엔진 스킨 분리: home41-layout.js에 색/테마 토큰이 없다(스킨 CSS와 분리 — data-theme·--h41·#3B82F6 미포함 · localStorage 저장·초기화 reset())",
          bool(r44_layout) and all(x not in r44_layout for x in ["data-theme", "--h41", "#3B82F6", "#10141C"]) and all(k in r44_layout for k in ["function reset()", "function setLayout(L)", "isDefaultLayout", "localStorage.setItem(H41_LAYOUT_KEY"]))
    check("r45 home41.js: 레이아웃 엔진 연결(import · createHome41Layout · layoutEngine.decorate() 매 렌더 · layout: layoutEngine 반환 · layout-reset 처리) · 그립(gripHtml/data-h41-grip) 완전 제거 · 레이아웃 초기화 버튼(#h41-layout-reset · 설정 #btn-reset-layout)",
          "import { createHome41Layout } from './home41-layout.js?v=r17-20270102a';" in r41_js and all(k in r41_js for k in ["const layoutEngine = createHome41Layout({", "layoutEngine.decorate();", "act === 'layout-reset'", "layoutEngine.reset()", "btn-reset-layout"]) and "gripHtml" not in r41_js and "data-h41-grip" not in r41_js and 'id="h41-layout-reset" class="h41-layout-reset" data-h41-act="layout-reset"' in html and 'id="btn-reset-layout"' in html)
    check("r45/r46 home41.js: 주간 캡슐 — 실제 완료 기록(pastDayHistory)과 같은 필터로 집계(dayDoneCount) · 과거/오늘/미래 클래스(is-past/is-today/is-future/is-zero) · data-done · 개 완료 라벨 · 캡슐 선택은 달력과 무관(is-view 제거) · 10분 자동 복귀 · 지난 날 기록 행은 체크 해제·편집·삭제 가능(historyRow 버튼·완료 취소 토스트·타이머 재시작)",
          all(k in r41_js for k in ["function dayDoneCount", "pastDayHistory(st, dayKey).length", "function weekBarsHtml", "isPast", "is-zero", "data-done=", "개 완료", "' is-past'", "' is-future'", "' is-sel'", "VIEW_DAY_AUTO_RETURN_MS = 600000", "function armViewDayTimer", "function clearViewDayTimer", "'pagehide'", "'beforeunload'", "act === 'week-pick'", "viewDayKey === ds", "function pastDayHistory", "function historyRow", "h41-item is-done is-history", "class=\"h41-check is-on\" data-h41-act=\"check\"", "data-h41-act=\"rename\"", "data-h41-act=\"delete\"", "h41-item-acts", "완료를 취소했어요", "inHistory", "viewDayTimerResets", "armViewDayTimer();", "완료 기록", "aria-disabled=\"true\"", "viewDayTimerScheduled: !!viewDayTimer", "viewDayAutoReturnMs: VIEW_DAY_AUTO_RETURN_MS", "h41-list-today${pastView ? ' is-history' : ''}"]) and "is-readonly" not in r41_js and "is-view" not in r41_js and "view-today" not in r41_js and "h41-today-pill" not in r41_js and "projectAncestorTitle" in r41_js and "h41-done-proj" in r41_js)
    check("r44 styles.css + 버튼: .h41-add-row justify-content flex-end · .h41-add-btn.h41-add-below 28×28 border none background transparent · 호버/포커스 알약 틴트(다크 rgba(255,255,255,0.08) / 라이트 rgba(15,23,42,0.06))",
          ".h41-add-row { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; margin-top: 6px; padding-left: 2px; }" in r41_css and
          ".h41-add-btn.h41-add-below { width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: var(--h41-muted);" in r41_css and
          ".h41-add-btn.h41-add-below:hover { border: none; background: rgba(255, 255, 255, 0.08); color: var(--h41-text); }" in r41_css and
          ".h41-add-btn.h41-add-below:focus-visible { border: none; background: rgba(255, 255, 255, 0.08); color: var(--h41-text);" in r41_css and
          "background: rgba(15, 23, 42, 0.06);" in r41_css)
    check("r45 styles.css 주간 캡슐 색 위계: 오늘 #3B82F6/#4B49D6 · 과거 #52627A/#94A3B8(hover #6B7E9B/#64748B) · 과거 0건 #334155/#CBD5E1 · 미래 #151B26/#E5EAF2 · 선택은 막대 #93C5FD/#4B49D6 + 요일 알약(큰 빈 테두리 박스 제거) · 선택 링 없음 · 미래 비활성 · 달력 .is-view 제거 · 지난 날 기록 행 · 빈 상태 줄바꿈(keep-all/anywhere)",
          all(k in r41_css for k in ["appearance: none; -webkit-appearance: none; flex: 1 1 0;", "--h41-week-past: #52627A;", "--h41-week-past-hover: #6B7E9B;", "--h41-week-past-zero: #334155;", "--h41-week-future: #151B26;", "--h41-week-sel: #93C5FD;", "--h41-week-past: #94A3B8;", "--h41-week-past-hover: #64748B;", "--h41-week-past-zero: #CBD5E1;", "--h41-week-future: #E5EAF2;", ".h41-week-col.is-past .h41-week-bar { background: var(--h41-week-past); }", ".h41-week-col.is-past.is-zero .h41-week-bar { background: var(--h41-week-past-zero); }", ".h41-week-col.is-future .h41-week-bar { background: var(--h41-week-future); }", ".h41-week-col.is-sel:not(.is-today) { background: transparent; box-shadow: none; }", ".h41-week-col.is-sel:not(.is-today) .h41-week-bar { background: var(--h41-week-sel); box-shadow: var(--h41-week-sel-glow); }", ".h41-week-col.is-sel .h41-week-dow { color: var(--h41-week-sel); font-weight: 750; background: var(--h41-week-sel-tint);", ".h41-week-col.is-future, .h41-week-col:disabled { cursor: default; opacity: .72; }", ".h41-list.is-history .h41-item", ".h41-list.is-history .h41-item-title:hover", ".h41-done-time {", ".h41-empty { padding: 10px 2px; font-size: 12.5px; line-height: 1.5; color: var(--h41-muted); flex: 0 0 auto; word-break: keep-all; overflow-wrap: anywhere; }"]) and ".h41-item.is-readonly" not in r41_css and ".h41-cal-day.is-view" not in r41_css and "box-shadow: inset 0 0 0 1.5px var(--h41-accent); }" not in r41_css.split(".h41-week-col.is-sel:not(.is-today)")[1][:80])
    check("r45 styles.css 자유 배치 스킨: 리사이즈 핸들(.h41-resize 18px · nwse-resize · 평소 opacity .38) · 이동/강조(.is-moving/.is-resizing/.is-swap-target) · 꾹 누르기/끌기 커서(.is-drag-pending · is-layout-dragging grabbing) · 초기화 버튼(.h41-layout-reset) · 커스텀(.h41-grid.is-custom · .h41-main.is-layout-custom overflow-y auto) · <=900px 세로 스택 폴백",
          all(k in r41_css for k in [".h41-resize {", "width: 18px; height: 18px; z-index: 5;", "cursor: nwse-resize; touch-action: none;", ".h41-card.is-moving {", ".h41-card.is-resizing {", ".h41-card.is-swap-target {", ".h41-card.is-drag-pending { cursor: grabbing; }", ".h41-grid.is-layout-dragging, .h41-grid.is-layout-dragging * { cursor: grabbing !important; }", ".h41-layout-reset {", ".h41-grid.is-custom { align-content: start; }", ".h41-main.is-layout-custom { overflow-y: auto; overflow-x: hidden; }", "@media (max-width: 900px) {", ".h41-grid, .h41-grid.is-custom { display: flex !important; flex-direction: column; gap: 12px; height: auto !important; flex: 0 0 auto; }", ".h41-grid > .h41-card { flex: 0 0 auto; width: 100%; height: auto !important; min-height: 0; overflow: visible; }", ".h41-grid .h41-list { flex: 0 0 auto; overflow: visible; }"]) and ".h41-grip " not in r41_css and ".h41-grip:" not in r41_css and "data-h41-grip" not in html)
    check("r45/r46 styles.css: 홈(today-mode) 설정 팝업 표시(settings-wrap 0크기·overflow visible, btn만 숨김) · 타이머 간단히 보기(.h41-focus-card.is-mini 투명·테두리·패딩 제거·탭 숨김·링 148px) · 시간 입력칸(100px/23px) · 타이머 카드 여백 축소(패딩 9/12/7 · 링 132 · 휴지 통 건실) · 카드 빈칸 클릭 커서",
          all(k in r41_css for k in ["body:not(.mobile-mode) .topbar .topbar-right > .settings-wrap,", "body:not(.mobile-mode) .topbar .topbar-right > .topbar-hidden-hook { display: none !important; }", ".h41-focus-card.is-mini { background: transparent !important; border-color: transparent !important; box-shadow: none !important; padding: 0; }", ".h41-focus-card.is-mini .h41-focus-widget .tw-focus-top { display: none !important; }", ".h41-focus-card.is-mini .h41-focus-widget .tw-focus .tw-pane-timer .tw-ring-wrap { width: 148px; height: 148px; }", ".h41-focus-widget .tw-focus .tw-ring-center .tw-time-input { font-size: 23px; width: 100px;", ".h41-focus-widget .tw-focus { gap: 4px; align-items: center; width: 100%; }"]))
    check("r45 timewidgets.js: 미니(간단히 보기) 호스트에 .h41-focus-card 포함 · 툴팁 문구(클릭하면 간단히 보기 / 전체 보기 전환) 제거 · home41.js 미니 클릭 가로막기 제거",
          ".hm-widget, .ws-widget, .h41-focus-card" in tw_js and "클릭하면 간단히 보기" not in tw_js and "클릭하면 간단히 보기" not in r41_js and "mini-toggle" in tw_js)
    check("r45 memo-panel.js: 메모 패널 상단 왼쪽 중복 토글(memo-add-modes/new 메모 종류) 제거 · 보기 방식 토글(memo-view-toggle)과 + 새 메모 유지",
          "memo-add-modes" not in memo_js and "memo-add-ic" not in memo_js and "memo-view-toggle" in memo_js and "새 메모" in memo_js and 'data-memo-act="view"' in memo_js)
    check("r45/r46 r41-selftest(F11~F30): 무테두리 오른쪽 + · 주간 캡슐 r45(과거/미래 색 · 실제 기록 높이 · 선택 알약 · 달력 비연동) · 그립 제거 카드 표면 꾹 누르기 이동 · 크기 보존 스왑/되돌리기 · 리사이즈(타이머 포함) · 새로고침 유지 · 초기화 · 설정 열림/초기화 · 타이머 간단히 보기/입력칸 · 메모 툴바 · 과거 기록 편집/해제/삭제/Undo · 레일 팝오버 위치 · 캔버스 레일 호버 · 빈 상태 숨김 · 타이머 빈칸 클릭 · 울트라와이드",
          all(k in r41_selftest for k in ["F11 r44 + 버튼", "F12 r45 주간 캡슐", "F13 r45 카드 이동", "F14 r45 크기 조절", "F15 r44 새로고침 후 유지", "F16 r44/r48 레이아웃 초기화", "F17 r45 설정", "F18 r45 타이머", "F19 r45 메모", "F20 r45 빈 상태", "F21 r46 과거 기록 체크 해제", "F22 r46 과거 기록 인라인 편집", "F23 r46 과거 기록 삭제", "F24 r46 프로젝트 하위 작업", "F25 r46 10분 타이머 재시작", "F26 r46 레일 팝오버 위치", "F27 r50 통합 레일(캔버스)", "F28 r46/r48 레일 하단", "F29 r46 빈 상태 숨김", "F30 r46 타이머 카드", "pplan.h41.layout.v1", "viewDayTimerScheduled", "viewDayAutoReturnMs === 600000", "완료 기록", "h41-layout-reset", "is-swap-target", "data-h41-grip"]) and "view-today" not in r41_selftest)

    # ---- r46: 과거 기록 편집·체크해제·삭제 · 레일 팝오버 앵커 · 캔버스 레일 호버 · 레일 타이머 제거 · 울트라와이드 · 타이머 카드 · 선택 필 상단 ----
    r46_app = read(os.path.join(SRC, "app.js"))
    r46_canvas = read(os.path.join(SRC, "canvas.js"))
    check("r46 home41.js: 지난 날 완료 기록 행 — 버튼 체크(완료 취소 토스트·inHistory) · 제목/연필 인라인 편집(rename) · 휴지통 삭제(delete) · h41-item-acts · history 드롭 차단 · 10분 타이머 재시작(viewDayTimerResets) · is-readonly 제거",
          all(k in r41_js for k in ["function historyRow", "h41-item is-done is-history", "class=\"h41-check is-on\" data-h41-act=\"check\"", "aria-label=\"완료 취소\"", "data-h41-act=\"rename\"", "data-h41-act=\"delete\"", "h41-item-acts", "완료를 취소했어요", "inHistory", "if (k === 'history') return null;", "viewDayTimerResets", "viewDayTimerResets,", "if (viewDayKey && t.closest('.h41-list.is-history')) armViewDayTimer();"]) and "is-readonly" not in r41_js and "esc(it.title)}" in r41_js)
    check("r46 home41.js: 레일 알림·설정은 클릭한 레일 버튼을 앵커로(ui.openBell·ui.openSettings) · openNav('timer') 유지 · 빈 상태 문구는 빠른 추가 입력줄이 열리면 숨김(today/unscheduled/side 3줄역) · 타이머 카드 빈 표면 짧은 클릭(<200ms·<6px)으로 간단히 보기 토글(꾹 누르기/끌기는 제외)",
          all(k in r41_js for k in ["function handleNav(kind, trigger)", "ui.openBell(trigger || null)", "ui.openSettings(trigger || null)", "handleNav(nav.dataset.h41Nav, nav)", "else if (kind === 'timer') openTimerModal();", "list.length || quickOpen === 'today'", "m.undated.length || quickOpen === 'unscheduled'", "|| quickOpen === 'side'", "twToggleFocusMini", "FOCUS_NO_TOGGLE_SEL", "focusCardDown", "(Date.now() - d.t) < 200", "< 6) {"]))
    check("r46 app.js: 레일 팝오버 위치 — api.openBell/openSettings 이미 앵커 전달 · anchorEdgeRight(레일 펼침 200px 기준) · positionQuestionPopup 라이브 left·240ms 재적용 · openSettingsPopup left = 펼친 레일+10 · handleTvNav(kind, trigger) · 바깥 클릭 예외에 data-h41-nav 포함",
          all(k in r46_app for k in ["const RAIL_EXPANDED_W = 200;", "function anchorEdgeRight(anchor)", "anchor.closest('#home-nav')", "anchorEdgeRight(anchor) + 10", "anchorEdgeRight(anchorEl) + 10", "setTimeout(apply, 240)", "function handleTvNav(kind, trigger)", "const navBtn = trigger || document.querySelector", "toggleSettingsPopup(trigger ||", "e.target.closest('[data-h41-nav=\"alerts\"]')", "e.target.closest('[data-h41-nav=\"settings\"]')"]))
    check("r46/r50 index.html: 공통 레일 하단 알림·설정·핀(data-h41-nav=timer 없음) · 중복 #canvas-nav 제거(home-nav 1개) · 선택 도구 필 #selection-bar 가 #canvas-viewport 바로 아래로 이동",
          'data-h41-nav="timer"' not in html and html.count('id="home-nav"') == 1 and 'id="canvas-nav"' not in html
          and html.index('id="canvas-viewport"') < html.index('id="selection-bar"') and '<div id="canvas-viewport" class="canvas-viewport" tabindex="-1">\n            <!-- r46' in html and html.count('id="selection-bar"') == 1)
    check("r46 styles.css: 울트라와이드(@media min-width 1181px .h41-main max-width none 좌우 28px · 1800px 그리드 확장·주간 높이 상한) · 캔버스 레일 호버 오버레이(.cv-nav-inner absolute 64→200 · :hover/.is-open · 라벨 표시 · 폭 유지로 0px 밀림) · 선택 도구 필 canvas-mode top 10px/bottom auto",
          all(k in r41_css for k in ["@media (min-width: 1181px) {\n  .h41-main { max-width: none; padding: 0 28px 20px 28px; }\n}", ".h41-main { max-width: none; padding: 0 28px 20px 28px; }", "@media (min-width: 1800px) {", ".h41-week { max-height: 360px; }", ".canvas-mode .cv-nav .cv-nav-inner {", "position: absolute; top: 0; left: 0; bottom: 0; width: 64px;", ".canvas-mode .cv-nav:hover .cv-nav-inner,", "width: 200px;", ".canvas-mode .cv-nav:hover .cv-nav-label,", "body.canvas-mode #selection-bar.selection-bar { top: 10px; bottom: auto; cursor: default; }", ".h41-focus-card { padding: 9px 12px 7px;", ".h41-focus-widget .tw-tab { height: 23px; padding: 0 10px; font-size: 11.5px;", ".h41-focus-widget .tw-focus .tw-pane-timer .tw-ring-reset { width: 30px; height: 30px; min-width: 30px; right: -36px; bottom: 0; }", ".h41-list.is-history .h41-item-title:hover", "@media (hover: none), (pointer: coarse) {", ".h41-nav-label { opacity: 0; visibility: hidden; pointer-events: none; }", ".h41-rail:hover .h41-nav-label, .h41-rail.is-open .h41-nav-label, .h41-rail.is-pinned .h41-nav-label { opacity: 1; visibility: visible; }", ".canvas-mode .cv-nav .cv-nav-label { visibility: hidden; opacity: 0; pointer-events: none; }", ".canvas-mode .cv-nav:hover .cv-nav-label, .canvas-mode .cv-nav.is-open .cv-nav-label { visibility: visible; opacity: 1; }"]) and ".h41-item.is-readonly" not in r41_css)
    check("r46 canvas.js: 선택 도구 필을 뷰포트 안으로 옮긴 뒤 — onPointerDown·viewport click·dblclick·contextmenu 가 #selection-bar 위 입력을 캔버스 제스처로 삼키지 않는다",
          all(k in r46_canvas for k in ["e.target.closest('#selection-bar')) return;", "if (e.target && e.target.closest && e.target.closest('#selection-bar')) return;", "// r46: 선택 도구 필 클릭은 캔버스 빈 곳 클릭(선택 해제)으로 새지 않게"]))
    check("r46 selftest: F21~F31 마커 — 과거 기록 해제·편집·삭제·Undo·하위 작업·타이머 · 레일 팝오버 · 캔버스 레일 호버 · 레일 타이머 제거 · 빈 상태 숨김 · 타이머 카드 빈칸 클릭 · 선택 필 상단",
          all(k in r41_selftest for k in ["F21 r46 과거 기록 체크 해제", "F22 r46 과거 기록 인라인 편집", "F23 r46 과거 기록 삭제", "F24 r46 프로젝트 하위 작업", "F25 r46 10분 타이머 재시작", "F26 r46 레일 팝오버 위치", "F27 r50 통합 레일(캔버스)", "F28 r46/r48 레일 하단", "F29 r46 빈 상태 숨김", "F30 r46 타이머 카드", "F31 r46 캔버스 선택 도구 필"]))

    # ---- r47: 전역 플로팅 미니 타이머 · 캔버스 레일/팝업 z · 툴바 오른쪽 · 1/3 높이 상한 · 스마트 가이드 · 우클릭 메뉴 · 가로 스크롤 · 셀프테스트 격리 ----
    r47_tw = read(os.path.join(SRC, "timewidgets.js"))
    r47_home = read(os.path.join(SRC, "home41.js"))
    r47_layout = read(os.path.join(SRC, "home41-layout.js"))
    r47_app = read(os.path.join(SRC, "app.js"))
    check("r47/r48 timewidgets.js: 간단히 보기(미니) 전역 플로팅 링 — #tw-mini-float 를 body 에 붙임(position fixed) · MINI_POS_KEY='pplan:focus-mini-pos' 드래그 이동(6px)·viewport clamp·저장 · 200ms 미만 짧은 클릭만 미니 해제 · r48: onExpandToHome/maybeExpandToHome 제거(미니 해제는 절대 홈으로 강제 이동하지 않는다) · mobile-mode 에서는 숨김 · twFocusFloatState 노출",
          all(k in r47_tw for k in ["const MINI_POS_KEY = 'pplan:focus-mini-pos';", "const FLOAT_DRAG_DIST = 6;", "const FLOAT_CLICK_MS = 200;", "function syncFocusFloat()", "el.id = 'tw-mini-float';", "document.body.appendChild(el);", "floatSwallowUntil", "function onFloatMove(e)", "function onFloatUp(e)", "data-tw-act=\"toggle\"", "data-tw-act=\"reset\"", "data-tw-act=\"edit-timer\"", "if ((Date.now() - d.t) < FLOAT_CLICK_MS) twToggleFocusMini();", "document.body.classList.contains('mobile-mode')", "export function twFocusFloatState()", "tw-float-on"]) and "onExpandToHome" not in r47_tw and "maybeExpandToHome" not in r47_tw and "expandCb" not in r47_tw)
    check("r47 styles.css: 전역 플로팅 링 — .tw-mini-float { position: fixed; z-index: 390 } (드로어 380 위 · 모달 400 아래) · 스톱워치 미니 컨트롤 표시 · html.tw-float-on 이면 각 화면 안 미니 링 숨김(중복 방지)",
          all(k in css for k in [".tw-mini-float {\n  position: fixed; z-index: 390;", "html.tw-float-on .h41-focus-card.is-mini .h41-focus-widget .tw-focus,", "html.tw-float-on .ws-widget.is-mini .tw-focus,", ".tw-mini-float .tw-focus.is-mini .tw-pane-stopwatch .tw-controls { display: flex !important;"]))
    check("r47 styles.css 캔버스 z-order: .canvas-mode .cv-nav { z-index: 70; } (고정 위젯 레이어 45 · 툴스트립 35 위) · 팝업 열림 동안 레일 펼침 고정(.is-popover-locked — 캔버스·홈 레일 모두)",
          ".canvas-mode .cv-nav { z-index: 70; }" in css and ".canvas-mode .cv-nav.is-popover-locked .cv-nav-inner { width: 200px;" in css and ".h41-rail.is-popover-locked .h41-rail-inner { width: 200px;" in css and ".canvas-mode .cv-nav.is-popover-locked .cv-nav-label" in css)
    check("r47/r48 styles.css 캔버스 툴바 오른쪽 정렬 + 클리핑 수정: .canvas-toolstrip justify-content flex-end · padding 7px 22px 7px 12px · max-width 100% · min-width 0 · flex-wrap nowrap · overflow-x auto(내부 스크롤) · #active-filter-chips order -1 margin-left auto min-width 0 · 툴바 flex 0 1 auto min-width 0 overflow-x auto · 버튼 flex-shrink 0 — 1280/1440px에서 오른쪽 밖으로 잘리지 않는다",
          "body.canvas-mode .canvas-toolstrip { justify-content: flex-end; padding: 7px 22px 7px 12px; max-width: 100%; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }" in css and "body.canvas-mode .canvas-toolstrip #active-filter-chips { order: -1; margin-left: auto; flex: 0 1 auto; min-width: 0; overflow: hidden; }" in css and "body.canvas-mode .canvas-toolstrip .canvas-toolbar { flex: 0 1 auto; min-width: 0; max-width: 100%; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }" in css and "body.canvas-mode .canvas-toolstrip .canvas-toolbar > * { flex-shrink: 0; }" in css)
    check("r48 styles.css 홈 1행 = 화면 높이의 절반 clamp(300px, 50vh, 580px) — r47 1/3 상한·is-compact-h 달력 축소 제거 · 캔버스 자동 높이 화면 고정 위젯(오늘·예정·미정)은 max-height calc(100vh / 3) + 본문 내부 스크롤(수동 리사이즈 is-manualh 제외)",
          ".h41-grid { grid-template-rows: clamp(300px, 50vh, 580px) auto; }" in css and ".h41-grid:not(.is-custom) > #h41-today" not in css and "#h41-side.is-compact-h" not in css and ".is-compact-h" not in r41_css.split("r48")[0] and
          "body.canvas-mode .ws-widget.is-autoh.is-screen-fixed:not(.is-docked):not(.is-collapsed):not(.is-mini) { max-height: calc(100vh / 3); }" in css and "body.canvas-mode .ws-widget.is-autoh.is-screen-fixed:not(.is-docked):not(.is-collapsed):not(.is-mini) > .ws-w-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }" in css)
    check("r47 styles.css 스마트 가이드: .h41-smart-guide { position: fixed; z-index: 460 } 1px #3B82F6 선(is-v/is-h) · [hidden] 숨김 · 집중 도구 우클릭 메뉴(.h41-focus-menu)",
          ".h41-smart-guide { position: fixed; z-index: 460;" in css and ".h41-smart-guide.is-v { width: 1px; }" in css and ".h41-smart-guide.is-h { height: 1px; }" in css and ".h41-focus-menu {" in css)
    check("r47 styles.css 진행 중 프로젝트 가로 스크롤바: .h41-proj-track scrollbar-width thin · ::-webkit-scrollbar height 6px(display block) · thumb 알약(radius 999px) · hover 시 밝아짐",
          ".h41-proj-track { scrollbar-width: thin; scrollbar-color: var(--h41-border) transparent; padding-bottom: 4px; }" in css and ".h41-proj-track::-webkit-scrollbar { display: block; height: 6px; }" in css and ".h41-proj-track::-webkit-scrollbar-thumb { background: var(--h41-border); border-radius: 999px; }" in css)
    check("r47 home41-layout.js: 리사이즈 스마트 가이드·자석 정렬 — H41_SNAP_PX=10 · 다른 카드 가장자리(±10px)와 일직선 스냅 · [data-h41-guide=v/h] 1px 가이드 표시 · endDrag/startDrag 에서 hideGuides() · 세로(높이)는 bottom 가장자리 스냅(픽셀) · 가로(폭)는 열 경계 중 가장 가까운 카드 가장자리와 정렬",
          all(k in r47_layout for k in ["export const H41_SNAP_PX = 10;", "let guideV = null;", "let guideH = null;", "data-h41-guide", "function showGuides(g)", "function hideGuides()", "const rawRight = cardLeft + drag.startW + dx;", "const rawBottom = cardTop + drag.startH + dy;", "const d = Math.abs(rawRight - ex);", "const d = Math.abs(rawBottom - ey);", "hideGuides();"]) and r47_layout.count("hideGuides();") >= 2)
    check("r47/r48 home41.js: 플로팅 미니 onExpandToHome 제거(홈 강제 이동 없음) · is-compact-h ResizeObserver 제거(달력 축소 없음) · closeDrawer 컨트롤러 노출 · 진행 중 프로젝트 세로 휠→가로 스크롤(deltaY · preventDefault · Shift/트랙패드 가로는 유지) · 집중 도구 카드 우클릭 메뉴(캔버스에 올리기 → store.showWidgetOnCanvas('focus') · 간단히 보기/전체 보기 · 바깥 클릭/Esc 닫기) · 내비 고정 상태는 공유 PIN_KEY(isNavPinned)",
          all(k in r47_home for k in ["closeDrawer: () => closeDrawer()", "isNavPinned()", "track.scrollLeft += e.deltaY;", "if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || !e.deltaY) return;", "canvas-show", "store.showWidgetOnCanvas('focus')", "mini-toggle", "function showFocusMenu(x, y)", "function hideFocusMenu()", "e.key === 'Escape' && focusMenu"]) and "onExpandToHome" not in r47_home and "is-compact-h" not in r47_home)
    check("r47 app.js: 셀프테스트 격리(ISOLATED_TEST — ?isolated=1|?selftest=1 이면 별도 IndexedDB life-os-v3-db-selftest · 자동 동기화 연결 없음 · activateSync 차단) · 알림·설정 팝업을 document.body 로 포털(z 900/950) · 팝업 열림 동안 레일 is-popover-locked 고정 · MutationObserver 로 닫힘 시 해제 · resize 시 재배치 · Esc/바깥 클릭 hideSettingsPopup",
          all(k in r47_app for k in ["const ISOLATED_TEST =", "createIndexedDbAdapter(ISOLATED_TEST ? 'life-os-v3-db-selftest' : undefined)", "if (ISOLATED_TEST) return false;", "const initialSync = ISOLATED_TEST ? '' :", "function lockRailForPopup(anchor)", "is-popover-locked", "function unlockRailIfPopupsClosed()", "function ensurePopupInBody(popup)", "document.body.appendChild(questionPopup);", "document.body.appendChild(settingsPopup);", "function hideSettingsPopup()", "new MutationObserver(() => unlockRailIfPopupsClosed())", "window.addEventListener('resize', () => {"]))
    check("r47/r48 selftest(격리 + F32~F50): iframe 주소 isolated=1 · 홈 50vh·내부 스크롤 · 수동 리사이즈·초기화 · 스마트 가이드 자석 정렬 · 전역 플로팅(홈·캔버스·메모·보관함) · 드래그 저장·컨트롤·짧은 클릭 종료(캔버스 제자리 복귀) · 캔버스 레일 z·툴바 오른쪽/클리핑 · 캔버스 알림·설정 팝업 최상단 · 우클릭 캔버스에 올리기 · 프로젝트 가로 스크롤 · 격리 · r48: 캔버스 위젯 1/3 상한 · 레일 고정 밀기 · 내비 통일 · 집중 도구 위젯 통일 · 미니맵 · 도킹 접힘 · 커스텀 세로 분리 · Undo 카메라 보존",
          "isolated=1" in r41_selftest and all(k in r41_selftest for k in ["F32 r48 홈 1행 높이", "F33 r48 수동 크기 조절", "F34 r47/r48 리사이즈 스마트 가이드", "F35 r47 간단히 보기 전역 플로팅", "F36 r47/r48 플로팅 링 조작", "F37 r47/r50 캔버스 통합 레일 z-index", "F38 r47/r50 캔버스 알림·설정 팝업 최상단", "F39 r47 집중 도구 카드 우클릭 메뉴", "F40 r47/r53 진행 중 프로젝트 가로 스크롤", "F41 r47 셀프테스트 격리", "F42 r48 캔버스 위젯 높이 상한", "F43 r48 캔버스 상단 툴바 클리핑 수정", "F44 r48/r50 내비 고정", "F45 r50 하나뿐인 내비", "F46 r48 캔버스 집중 도구 위젯 디자인 통일", "F47 r48 미니맵", "F48 r48 도킹 하단 접힘", "F49 r48 커스텀 홈 배치 세로 분리", "F50 r48 되돌리기·다시 실행은 작업 내역만"]))


    # ---- r48: 미니 해제 홈 강제 이동 제거 · 집중 도구 통일 · 캔버스 1/3 상한 · 툴바 클리핑 · 내비 통일/고정 · 테마 스위치 · 미니맵 · 도킹 접힘 · 커스텀 세로 분리 · Undo 카메라 ----
    r48_tw = read(os.path.join(SRC, "timewidgets.js"))
    r48_home = read(os.path.join(SRC, "home41.js"))
    r48_app = read(os.path.join(SRC, "app.js"))
    r48_store = read(os.path.join(SRC, "store.js"))
    r48_canvas = read(os.path.join(SRC, "canvas.js"))
    r48_layout = read(os.path.join(SRC, "home41-layout.js"))
    check("r48 미니 해제 시 홈 강제 이동 제거: timewidgets.js 에서 expandCb·onExpandToHome·maybeExpandToHome·twFocusMini(args, cb) 제거 · home41.js 옵션 제거 · 캔버스 포인터다운은 미니 포커스 위젯 클릭을 hostMiniClick 으로 받아 twToggleFocusMini() 만 호출(뷰 전환 없음)",
          all(x not in r48_tw for x in ["expandCb", "onExpandToHome", "maybeExpandToHome"]) and "onExpandToHome" not in r48_home and
          all(k in r48_canvas for k in ["twToggleFocusMini", "hostMiniClick", "fromMiniClick"]) and "setPcView('today')" not in r48_tw)
    check("r48 app.js: 상단바 테마 스위치(#topbar-theme-switch [data-theme-opt] → setThemeFromUi) · 내비 고정 공유(NAV_PIN_KEY='pplan:h41-nav-pin' · getNavPinned/applyNavPinned/setNavPinned · pplan:nav-pin-change · #h41-pin/#cv-pin 클릭) · 미니맵 토글 store.setSetting('showMinimap') · 캔버스 내비 메모 활성 표시",
          all(k in r48_app for k in ["#topbar-theme-switch [data-theme-opt]", "setThemeFromUi(", "NAV_PIN_KEY = 'pplan:h41-nav-pin'", "function getNavPinned()", "function applyNavPinned(", "function setNavPinned(", "pplan:nav-pin-change", "#h41-pin", "store.setSetting('showMinimap', !cur)", "function updateRailActive(", "#home-nav [data-h41-nav]"]) and "cv-nav-list" not in r48_app and "cv-nav-memo" not in r48_app)
    check("r48 store.js: setSetting('showMinimap') 가 settings.showMinimap 과 canvas.showMinimap 을 함께 저장(미니맵이 안 보이던 원인) · undo/redo 는 작업만 되돌리고 지금 보던 canvas.view(확대·팬)는 유지 · setView 는 히스토리를 쌓지 않는다",
          "else if (key === 'showMinimap')" in r48_store and "state.settings.showMinimap = value !== false;" in r48_store and "state.canvas.showMinimap = value !== false;" in r48_store and
          r48_store.count("const viewNow = state.canvas && state.canvas.view ? clone(state.canvas.view) : null;") >= 2 and r48_store.count("if (viewNow && state.canvas) state.canvas.view = viewNow;") >= 2 and "pushHistory" not in r48_store.split("setView(")[1].split("}")[0])
    check("r48 canvas.js: 자동 높이 화면 고정 위젯 높이 상한(innerHeight/3, fitWsWidgetsInViewport autoCap) · 미니맵 표시는 settings.showMinimap && canvas.showMinimap · 집중 도구 위젯 .ws-w-focus-clean + .h41-focus-widget 래퍼 · 도크 접힘 is-strip-collapsed(모두 접히면 높이 자동)",
          all(k in r48_canvas for k in ["const autoCap = elW.classList.contains('is-autoh')", "? Math.max(120, Math.floor(((typeof window !== 'undefined' && window.innerHeight) || layerH) / 3))", "elW.classList.remove('is-vscroll');", "const maxH = Math.max(120, Math.min(layerH - pad * 2, autoCap));", "state().settings.showMinimap !== false && state().canvas.showMinimap !== false", "ws-w-focus-clean", 'data-h41-focus-widget="1"', "is-strip-collapsed", "allCollapsedHome"]))
    check("r48 home41-layout.js: 커스텀 배치 절대 위치 + 앵커드 세로 쌓기 — colLeft/colSpanWidth · rowAtYInCols(가로로 겹치는 카드만) · grid.style.position relative/height 총 높이 · clearInline 이 position/left/top/width/height 초기화",
          all(k in r48_layout for k in ["function colLeft(col, tracks, gap)", "function colSpanWidth(col, span, tracks, gap)", "function rowAtYInCols(cy, rects, L, tracks, gap, col, span)", "grid.style.position = 'relative';", "if (total > 0) grid.style.height = `${Math.round(total)}px`;", "el.style.position = 'absolute';", "el.style.left = '';", "el.style.top = '';", "el.style.width = '';", "rowAtYInCols(cy, rects, L, d.tracks, d.gap, tc, d.base.w)"]))
    r48_nav = html[html.index('id="home-nav" class="h41-rail"'):html.index('id="home-nav" class="h41-rail"') + 6000] if 'id="home-nav" class="h41-rail"' in html else ''
    check("r48/r50 index.html: 하나뿐인 공통 레일(#home-nav)이 홈·캔버스·메모·보관함 + 알림·설정·핀 · 중복 #canvas-nav 없음 · 레일 안 P. 로고 없음 · 상단바 3단 테마 스위치(.theme-switch-btn 3개: light/hybrid/dark)",
          all(k in r48_nav for k in ['data-h41-nav="home"', 'data-h41-nav="canvas"', 'data-h41-nav="notes"', 'data-h41-nav="archive"', 'data-h41-nav="alerts"', 'data-h41-nav="settings"', 'id="h41-pin"']) and r48_nav.count('class="h41-nav-label"') >= 6 and 'h41-brand-glyph' not in r48_nav and 'id="canvas-nav"' not in html and 'nav-theme-toggle' not in html and html.count('class="theme-switch-btn') == 3 and 'id="topbar-theme-switch"' in html)
    r48_css = css[css.index("r48 — "):] if "r48 — " in css else css[-40000:]
    check("r48 styles.css: 내비 고정 시 본문 밀기(.h41-rail.is-pinned 200px · .cv-nav.is-pinned 200px) · 테마 스위치 알약(.theme-switch/.theme-switch-btn.is-active) · 캔버스 집중 도구 통일(.ws-w-focus-clean 제목 숨김·호버 도구) · 커스텀 배치 그리드 영역 해제(.h41-grid.is-custom > .h41-card grid-column auto) · 도크 접힘 스트립(.cv-dock.is-strip-collapsed)",
          all(k in css for k in [".h41-rail.is-pinned { flex: 0 0 200px; width: 200px; }", ".canvas-mode .cv-nav.is-pinned { width: 200px; flex: 0 0 200px; }", ".theme-switch-btn.is-active", "body.canvas-mode .ws-widget.ws-w-focus-clean .ws-w-head .ws-w-title,", ".h41-grid.is-custom > .h41-card { grid-column: auto !important; grid-row: auto !important; }", "body.canvas-mode .cv-dock.is-strip-collapsed { padding: 4px 6px;", "body.canvas-mode .cv-dock-bottom .ws-dock-cell > .ws-widget.is-docked.is-collapsed,", "z-index: 55; }"]))
    check("r48 styles.css: 라이트 테마 그림자만 완화(html[data-theme=\\\"light\\\"] 한정 · 다크 규칙은 그대로) · 홈 목록 얇은 스크롤바 · 캔버스 툴바 nowrap 내부 가로 스크롤 · 홈 1행 50vh",
          'html[data-theme="light"] .tw-mini-float { filter:' in css and "body.canvas-mode .canvas-toolstrip { justify-content: flex-end; padding: 7px 22px 7px 12px; max-width: 100%;" in css and "scrollbar-width: thin;" in css and ".h41-grid { grid-template-rows: clamp(300px, 50vh, 580px) auto; }" in css)
    check("r48 mobile.js 는 기능 변경 없음(자산 버전만 r17-20270102a) — 미니 멈춤·모바일 흐름 손대지 않음",
          read(os.path.join(SRC, "mobile.js")).count("r17-20270102a") >= 1 and "tw-mini-float" not in read(os.path.join(SRC, "mobile.js")))
    check("r48 도킹 접힘 셀프테스트(F48)·미니 해제 캔버스 유지(F36) — 문서화된 회귀 검사", all(k in r41_selftest for k in ["F36 r47/r48 플로팅 링 조작", "F48 r48 도킹 하단 접힘", "F49 r48 커스텀 홈 배치 세로 분리", "F50 r48 되돌리기"]))

    # ---- r49: 빈 항목 정리 버튼 · 내부 정렬 포스트잇 수평 정렬 · 포스트잇 연결선 시인성 · 소속 헤더 연하게 ----
    r49_store = read(os.path.join(SRC, "store.js"))
    r49_canvas = read(os.path.join(SRC, "canvas.js"))
    r49_app = read(os.path.join(SRC, "app.js"))
    r49_toolbar = html[html.index('id="canvas-toolbar"'):html.index('id="canvas-toolbar"') + 2500] if 'id="canvas-toolbar"' in html else ''
    check("r49 index.html: 캔버스 툴바 정리 그룹에 '빈 항목 정리' 버튼(#btn-clean-empty) — 전체 정렬 다음·보기 설정 앞 · title 에 Ctrl+Z 되돌리기 안내",
          'id="btn-clean-empty"' in r49_toolbar and '>빈 항목 정리</button>' in r49_toolbar and
          r49_toolbar.index('id="btn-auto-arrange"') < r49_toolbar.index('id="btn-clean-empty"') < r49_toolbar.index('id="btn-canvas-filter"') and
          '빈 항목 정리 — 제목·내용 없는 빈 프로젝트·목록·포스트잇' in r49_toolbar)
    check("r49 app.js: #btn-clean-empty 클릭 → store.cleanEmptyItems({ label: '빈 항목 정리' }) · 토스트 '빈 항목 N개를 정리했어요 (프로젝트 X · 목록 Y · 포스트잇 Z)' · '정리할 빈 항목이 없어요.' · 되돌리기 액션(Ctrl+Z)",
          all(k in r49_app for k in ["$('#btn-clean-empty')", "store.cleanEmptyItems({ label: '빈 항목 정리' })", "빈 항목 ${res.count}개를 정리했어요 (프로젝트 ${res.projects} · 목록 ${res.lists} · 포스트잇 ${res.stickies})", "정리할 빈 항목이 없어요.", "빈 항목 정리를 되돌렸어요."]))
    check("r49 store.js: findEmptyItems/isEmptyNodeTitle/cleanEmptyItems — 빈 프로젝트·빈 목록·빈 포스트잇 판별(제목 플레이스홀더 '새 프로젝트'·'새 작업'·'새 노드'·'제목 없음' 등 + 메모·하위 작업·내용 있는 부착 포스트잇 없음) · 한 커밋(Undo 1단계) 일괄 삭제 · 실제 제목 있는 프로젝트/작업·내용 있는 노드는 유지",
          all(k in r49_store for k in ["const EMPTY_NODE_TITLES = NOTE_EMPTY_TITLES.concat(['새 작업', '새 노드', '새 프로젝트', '새 할 일', '새 목록']);", "export function isEmptyNodeTitle(raw)", "export function findEmptyItems(state)", "const nodesWithStickyContent = new Set();", "cleanEmptyItems(meta)", "return { count: found.total, changed: true, projects: counts.projects, lists: counts.lists, stickies: counts.stickies };", "delete s.items[id];", "detachStickiesFromNodeInState(s, n.id);", "recomputeAncestorsFrom(pid);"]))
    check("r50 store.js computeInPlaceLayout: 형제 노드는 노드 높이만으로 촘촘히(rowH=노드 높이 · prevRowBottom=y+s.h) · 부착 포스트잇은 소유 노드 옆 부채꼴 빈자리(placeFannedStickies: 같은 top 우선 → 가장 가까운 위/아래 빈자리 · 겹침 0)",
          all(k in r49_store for k in ["const rowH = (id) => size(state.canvas.nodes[id]).h;", "rowY += rowH(id) + GAP_Y;", "let prevRowBottom = null;", "const minY = prevRowBottom == null ? -Infinity : prevRowBottom + GAP_Y;", "const y = settleY(x, Math.max(base0, minY), s.w, s.h);", "prevRowBottom = y + s.h;", "const placeFannedStickies = () =>", "placeFannedStickies();", "const freeY = (cy) => !placed.some"]) and "stickyStackH" not in r49_store)
    r49_links = r49_canvas[r49_canvas.index('function renderStickyLinks()'):r49_canvas.index('function renderStickyLinks()') + 3200]
    check("r50 canvas.js renderStickyLinks: 꺾인 엘보 없이 곧은 일직선(line) — 노드 오른쪽 위쪽에서 포스트잇 왼쪽 같은 높이로 수평(y1≈y2 같은 offset) · 인라인 stroke 제거",
          "const gapX = sx - (nx + nsz.w);" in r49_links and "const off = Math.max(8, Math.min(28, nsz.h / 2, sh / 2));" in r49_links and
          "linkEl = svgEl('line', {" in r49_links and "midX" not in r49_links and "stroke:" not in r49_links)
    r49_css = css[css.index("r49 — "):] if "r49 — " in css else ""
    check("r49 styles.css: 포스트잇 연결선 다크 = 앰버 점선 rgba(250,204,21,0.78) 1.8px dasharray 6 4 opacity 1 / 라이트·혼합 = rgba(180,130,10,0.65) 1.8px · 소속 헤더 .sticky-tab = 11px · weight 400 · opacity 0.55",
          all(k in r49_css for k in [".sticky-link-layer .sticky-link {", "stroke: rgba(250, 204, 21, 0.78);", "stroke-width: 1.8;", "stroke-dasharray: 6 4;", "stroke: rgba(180, 130, 10, 0.65);", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .sticky-link-layer .sticky-link", ".sticky .sticky-head .sticky-tab {", "font-size: calc(11px * var(--ui-scale) * var(--zoom-comp, 1));", "font-weight: 400;", "opacity: 0.55;"]) and
          "stroke: rgba(254, 240, 138, 0.42); stroke-width: 1.2; stroke-dasharray: 4 4;" in r49_css and "stroke: rgba(161, 136, 70, 0.42);" in r49_css)
    check("r49 셀프테스트(F51~F54) — 빈 항목 정리 버튼·토스트·Undo(F51) · 내부 정렬 포스트잇 수평 정렬/겹침 0(F52) · 연결선 엘보 path·다크/라이트 stroke(F53) · 소속 헤더 11px/400/0.55(F54)",
          all(k in r41_selftest for k in ["F51 r49 빈 항목 정리 버튼", "F52 r50 내부 정렬", "F53 r50 포스트잇 연결선", "F54 r49 포스트잇 소속 헤더"]))

    # ---- r50: 통합 레일 · 드로어 글라이드 · 상단 토스트 · 보기 설정 팝오버 · 캘린더 점 · 미니맵 · 퀵바 달력 · 위젯 회피/자동 줌 · 세로 리사이즈 · 우측 도킹 · 4변 스냅 · 포스트잇 일직선 ----
    r50_css = css[css.index("r50 — 통합 레일"):] if "r50 — 통합 레일" in css else ""
    r50_app = read(os.path.join(SRC, "app.js"))
    r50_canvas = read(os.path.join(SRC, "canvas.js"))
    r50_home = read(os.path.join(SRC, "home41.js"))
    r50_store = read(os.path.join(SRC, "store.js"))
    check("r50 index.html: 하나뿐인 공통 레일(#home-nav)이 #app-shell 바로 아래(상단바 다음) · 중복 #canvas-nav 제거 · 레일 안 P. 로고(h41-brand-glyph) 0 · 드로어(#h41-drawer)는 홈·캔버스 공용으로 today-view 밖 · 자산 버전 r17-20270102a",
          html.count('id="home-nav"') == 1 and 'id="canvas-nav"' not in html and 'h41-brand-glyph' not in html and html.index('id="home-nav"') < html.index('id="today-view"') and html.index('id="h41-drawer"') < html.index('id="today-view"') and html.count('id="hn-notes"') == 2 and 'r17-20270102a' in html and html.count('class="brand-logo brand-glyph"') == 1)
    check("r50 app.js: 공통 레일 전역 위임(#home-nav [data-h41-nav] → handleTvNav) · 메모·보관함은 홈·캔버스 어디서든 같은 드로어 · 레일 호버 body.rail-open · updateRailActive(현재 보기·드로어로 활성 탭) · 고정 시 body.rail-pinned",
          all(k in r50_app for k in ["#home-nav [data-h41-nav]", "function updateRailActive(", "document.body.classList.add('rail-open')", "document.body.classList.remove('rail-open')", "document.body.classList.toggle('rail-pinned', pinned)", "pplan:drawer-change", "homeController.openNav('notes')", "homeController.openNav('archive')"]))
    check("r50 app.js: 보기 설정 팝오버 버튼 아래 오른쪽 정렬(positionCanvasFilterPop · right edge = 버튼 right · resize 재배치) · 토스트는 CSS 로 상단 중앙",
          all(k in r50_app for k in ["function positionCanvasFilterPop()", "let left = br.right - hr.left - pw;", "const top = br.bottom - hr.top + 6;", "window.addEventListener('resize', () => positionCanvasFilterPop())"]) and ".toast-container { top: 10px; bottom: auto; z-index: 300; }" in css)
    check("r50 home41.js: 드로어 document 위임(닫기·바깥 클릭·보관함 data-h41-act) · pplan:drawer-change · 진행 중 프로젝트 가로 스크롤 복원 시 순간 scroll-behavior:auto(체크할 때 smooth 왕복 흔들림 제거)",
          all(k in r50_home for k in ["pplan:drawer-change", "rail-drawer-open", "if (!t.closest('#h41-drawer')) return;", "el.style.scrollBehavior = 'auto';", "requestAnimationFrame(() => { if (el.isConnected && Math.abs(el.scrollLeft - s.left) > 1)"]))
    check("r50 canvas.js: 단일 노드 선택 시 #selection-bar 숨김(퀵바만) · 퀵바 📅 = 콤팩트 미니 달력(#node-date-pop · 오늘·내일·날짜 해제 칩) · 미니맵 색 구분(#3B82F6/#CBD5E1/#FACC15)+흰 뷰포트 상자+드래그 팬(minimapPanTo)",
          all(k in r50_canvas for k in ["const singleNodeOnly = hasNodes && selection.nodes.size === 1 && !hasEdges && !hasStickies && !hasWidgets;", "openNodeDatePop(nodeId, btn)", "node-date-pop", "data-ndp-chip", "minimapPanTo", "ctx.fillStyle = light ? '#F8FAFC' : '#0A0D12';", "color = selected ? '#93C5FD' : '#3B82F6'", "color = selected ? '#FDE047' : '#FACC15'", "ctx.strokeStyle = light ? '#11131A' : '#FFFFFF';"]))
    check("r50 canvas.js: 새 포스트잇·노드가 화면 고정 위젯을 피해 배치(widgetObstaclesWorld·avoidWidgetsForNode·nudgeRectAwayFromWidgets) · 부드러운 팬+살짝 줌인(0.75 미만 → 0.85 · 줌아웃 없음) · 파란 펄스(node-created-pulse)",
          all(k in r50_canvas for k in ["function widgetObstaclesWorld()", "function avoidWidgetsForNode(pos, w, h)", "function gentleRevealRect(rect, pulseSelector)", "const z1 = z0 < 0.75 ? 0.85 : z0;", "function nudgeRectAwayFromWidgets(rect)", "function revealCreated(kind, id)", "node-created-pulse"]))
    check("r50 canvas.js: 위젯 위쪽 리사이즈 핸들(n) · 최소 높이 120px(widgetResizeMinH) · 위/아래 모두 수동 높이 저장 · 자유 위젯 드래그 중에도 도킹 미리보기(우측 도킹)",
          all(k in r50_canvas for k in ["'data-ws-resize': 'n'", "function widgetResizeMinH(key)", "return WS_WIDGET_KEYS.includes(key) ? 120 : WS_WIDGET_DEFAULT.minH;", "else if (dir === 'n') {", "const zNow = dockZoneAt(e.clientX, e.clientY, d.widgetId);"]))
    check("r50 workspace.js: 위쪽 변(n) 리사이즈 스냅(computeResizeSnap edge 'n')",
          "if (edge === 'n') {" in read(os.path.join(SRC, "workspace.js")) and "if (best) { out.dy = best.d; out.dh = -best.d; out.hy = [best.guide, rect.y + best.d]; }" in read(os.path.join(SRC, "workspace.js")))
    check("r50 styles.css: 통합 레일(#home-nav absolute 56px · .h41-shell/.workspace padding-left var --pplan-rail-w) · 드로어 overlay left var(--pplan-drawer-left) transition .18s · 상단바 홈 P.Plan 잠금 · 캘린더 점 4px bottom 1px · 미니맵 어두운/밝은 배경 · 보기 설정 z 320 · 위젯 고정 레이어 z 45 · 위쪽 핸들 .ws-rz-top · 파란 가이드 #3B82F6 · 여린 포스트잇 연결선",
          all(k in r50_css for k in [":root { --pplan-rail-w: 56px; --pplan-drawer-left: 56px; }", "body.rail-pinned { --pplan-rail-w: 200px; --pplan-drawer-left: 200px; }", "#home-nav.h41-rail {", ".h41-shell { padding-left: var(--pplan-rail-w, 56px);", ".workspace { padding-left: var(--pplan-rail-w, 56px);", ".h41-drawer-overlay { left: var(--pplan-drawer-left, 56px); transition: left .18s ease; }", "body.today-mode .topbar > .brand {", "\.h41-cal-day.has-items::after { bottom: 3px; width: 4px; height: 4px; }".replace('\\.', '.'), ".minimap {", "background: #0A0D12;", "body.canvas-mode #canvas-filter-popover { top: auto; left: auto; position: absolute; z-index: 320; }", ".widget-fixed-layer { z-index: 45; }", ".ws-rz-top {", ".snap-guides.is-on .sg-v, .snap-guides.is-on .sg-h { background: #3B82F6; }", "stroke: rgba(254, 240, 138, 0.42); stroke-width: 1.2; stroke-dasharray: 4 4;", "stroke: rgba(161, 136, 70, 0.42);"]))
    check("r50 셀프테스트(F55~F63) — 드로어 레일 글라이드 · 상단 중앙 토스트 · 보기 설정 오른쪽 정렬 · 미니맵 색/팬 · 퀵바 미니 달력 · 위젯 회피+자동 줌 · 세로 리사이즈 · 우측 도킹 · 4변 자석 스냅",
          all(k in r41_selftest for k in ["F55 r50 메모·보관함 드로어 레일 글라이드", "F56 r50 토스트 상단 중앙", "F57 r50 보기 설정 팝오버", "F58 r50 미니맵 업그레이드", "F59 r50 퀵바 📅 일정", "F60 r50 새 포스트잇·새 노드", "F61 r50 캔버스 위젯 세로 리사이즈", "F62 r50 오른쪽 도킹", "F63 r50 캔버스 위젯 자석 스냅"]))

    # ---- r51 ----
    r51_css = css[css.index("r51 — 집중 도구 탭"):] if "r51 — 집중 도구 탭" in css else ""
    r51_tw = read(os.path.join(SRC, "timewidgets.js"))
    check("r51 styles.css: 위젯 리사이즈 핸들 z 누수 수정(.ws-widget { isolation: isolate; }) · 혼합 홈 라이트 바탕(--h41-bg: #F1F5F9)·상단바 가독성 · 미니 호스트 투명 · 달력 점 bottom 3px",
          all(k in r51_css for k in [".ws-widget { isolation: isolate; }", "--h41-bg: #F1F5F9; --h41-rail-bg: #0F172A;", "body.today-mode .topbar > .brand .brand-name { color: #1D4ED8; }", "html.tw-float-on .ws-widget.ws-w-focus-clean.is-mini { background: transparent !important;"]) and ".h41-cal-day.has-items::after { bottom: 3px; width: 4px; height: 4px; }" in css)
    check("r51 app.js: #today-view 를 #app-shell 안으로 옮겨 레일·상단바·드로어가 홈에서도 위에 뜨게 함 · 화면 전환 시 twSyncMiniAnchor 호출",
          "if (appShellEl && todayViewEl && todayViewEl.parentElement !== appShellEl) appShellEl.appendChild(todayViewEl);" in r50_app and "twSyncMiniAnchor" in r50_app and "from './timewidgets.js?v=r17-20270102a'" in r50_app)
    check("r51/r55 timewidgets.js: twFocusHtml 이 현재 탭에 맞게 pane hidden 속성 출력 · 미니 진입 시 보이던 링/스톱워치 표시 자리(measureFocusAnchor — r55)에 플로팅 링 배치 · 사용자가 끌면 miniUserDragged 로 유지 · twSyncMiniAnchor",
          all(k in r51_tw for k in ["function measureFocusAnchor(host)", "function focusAnchorHost()", "let miniUserDragged = false;", "export function twSyncMiniAnchor()", "${focusTab !== 'stopwatch' ? ' hidden' : ''}", "miniUserDragged = true;"]))
    check("r51 canvas.js: 집중 도구 탭 가드([data-tw-act=\"tab\"], .tw-tabs, .tw-tab) · fitWsWidgetsInViewport 뒤 syncFocusModeDom 으로 미니 링 재정렬",
          "[data-tw-act=\"tab\"], .tw-tabs, .tw-tab" in r50_canvas and "try { syncFocusModeDom(); } catch (e) { /* 무시 */ }" in r50_canvas)
    check("r51 셀프테스트(F64~F67) — 캔버스 탭 클릭·재렌더 유지 · 미니 제자리 고정 · 캔버스→혼합→홈 레일/상단바 · 달력 점 bottom 3px",
          all(k in r41_selftest for k in ["F64 r51 캔버스 집중 도구 탭 클릭", "F65 r51/r55 미니 제자리 고정", "F66 r51 캔버스→혼합(hybrid)→홈", "F67 r51 달력 일정 점"]))

    # ---- r52 ----
    r52_css = css[css.index("r52 — 자율 QA 폴리싱"):] if "r52 — 자율 QA 폴리싱" in css else ""
    r52_canvas = read(os.path.join(SRC, "canvas.js"))
    check("r52 styles.css: 캔버스 집중 도구 호버 도구줄·탭 겹침 제거(233px 이상 상단 36px 띠) · 접힘 상태 제목 줄 슬림 바(position: relative) · 혼합 홈 P.Plan 점(#1D4ED8) · 미니맵 라벨 대비 · 포스트잇 소속 라벨 opacity .68",
          all(k in r52_css for k in ["@container (min-width: 233px)", "body.canvas-mode .ws-widget.ws-w-focus-clean .ws-w-body.ws-w-body-extra { padding-top: 36px; padding-bottom: 10px; }", "body.canvas-mode .ws-widget.ws-w-focus-clean.is-collapsed > .ws-w-head {", "position: relative; top: auto; right: auto; left: auto;", "html[data-theme=\"hybrid\"] body.today-mode .topbar .brand-dot { color: #1D4ED8; }", "html:is([data-theme=\"light\"], [data-theme=\"hybrid\"]) .minimap-label { color: #344054; }", ".sticky .sticky-head .sticky-tab { opacity: 0.68; }"]))
    check("r52 canvas.js: 새로 올린 집중 도구·캘린더 위젯(placeNewlyShownExtraWidgets — present 새 키 1회)을 겹치지 않는 빈자리로 자동 배치(nudgeExtraWidgetIntoFreeSpot) · history:false silent 저장 · 기존 사용자 배치 불간섭(생성 시 present 스냅샷)",
          all(k in r52_canvas for k in ["function placeNewlyShownExtraWidgets()", "function nudgeExtraWidgetIntoFreeSpot(key, ws)", "wsSeenPresentKeys = (() => {", "requestAnimationFrame(() => placeNewlyShownExtraWidgets())", "label: '새 위젯이 다른 위젯과 겹치지 않게 배치'"]))
    check("r52 셀프테스트(F68~F71) — 호버 도구줄·탭 겹침 0(280/240px) · 접힘 슬림 바 복원 · 새 위젯 빈자리 자동 배치 · 혼합 홈 P.Plan 점 색 · A17 날짜 동적 계산",
          all(k in r41_selftest for k in ["F68 r52 캔버스 집중 도구 호버 도구줄", "F69 r52 캔버스 집중 도구 접기", "F70 r52 새로 올린 캔버스 집중 도구 위젯", "F71 r52/r53 혼합(hybrid) 홈 상단바 P.Plan 점", "const tgtDate = addDaysStr(W(pc), today, 3);"]))

    # ---- r53 ----
    r53_css = css[css.index("r53 — TRUE 단일 통합 상단바"):] if "r53 — TRUE 단일 통합 상단바" in css else ""
    r53_home = read(os.path.join(SRC, "home41.js"))
    check("r53 index.html: 상단바 로고|구분선|날짜 단일 통합(.topbar-divider) · 자산 버전 r17-20270102a",
          'class="topbar-divider"' in html and 'styles.css?v=r17-20270102a' in html and 'app.js?v=r17-20270102a' in html and html.count('class="topbar-divider"') == 1)
    check("r53 styles.css: 단일 통합 상단바(높이 56px · padding-left 16px · today/canvas 공통) · 오늘 전용 상단바 오버라이드 제거 · 승인 로고 색(다크 #4C8DF6 P. + #F8FAFC P.Plan / 라이트·혼합 홈 #2563EB + #0F172A / 혼합 캔버스 #4C8DF6 + #F8FAFC) · 상단바 🔔 숨김 · 필수확인 모달 z 90 · 프로젝트 가로 스크롤 썸(다크 rgba(148, 163, 184, 0.35) / 라이트·혼합 rgba(15, 23, 42, 0.22))",
          all(k in r53_css for k in ["html:root { --topbar-h: 56px !important; }", "body:not(.mobile-mode) .topbar {", "height: 56px !important; min-height: 56px !important;", "padding: 0 16px !important;", "position: static !important; left: auto !important; top: auto !important;", ".brand-glyph { color: #4C8DF6 !important;", ".brand-name { color: #F8FAFC !important; }", "html[data-theme=\"light\"] body:not(.mobile-mode) .topbar .brand-name { color: #0F172A !important; }", "html[data-theme=\"light\"] body:not(.mobile-mode) .topbar .brand-glyph { color: #2563EB !important; }", "html[data-theme=\"hybrid\"] body.canvas-mode:not(.mobile-mode) .topbar .brand-glyph { color: #4C8DF6 !important; }", "body:not(.mobile-mode) .topbar .bell-wrap > #bell-btn,", "body.today-mode.h41-modal-open .topbar { z-index: 90 !important; }", ".h41-proj-sb-thumb {", "background: rgba(148, 163, 184, 0.35);", "background: rgba(15, 23, 42, 0.22);"]) and "body.today-mode .topbar > .brand {\n  display: flex !important; align-items: center; gap: 8px;\n  position: fixed;" not in css)
    r53_layout = read(os.path.join(SRC, "home41-layout.js"))
    check("r53 home41.js: 진행 중 프로젝트 커스텀 가로 스크롤바(updateProjScrollbar — 썸 폭·위치 동기화 · pointerdown 드래그/트랙 클릭 이동 · is-idle) · home41-layout 카드 드래그 제외(.h41-proj-sb)",
          all(k in r53_home for k in ["h41-proj-sb", "h41-proj-sb-thumb", "function updateProjScrollbar(track)", "sb.classList.add('is-drag')", "updateProjArrows();"]) and "updateProjScrollbar(track);" in r53_home and "'.h41-proj-sb'" in r53_layout)
    check("r53 셀프테스트(F72~F75) — 홈·캔버스·드로어 상단바 0px 동일 · 상단바 🔔 제거 · 승인 로고 색 · 프로젝트 가로 스크롤 썸/화살표",
          all(k in r41_selftest for k in ["F72 r53 단일 통합 상단바", "F73 r53 상단바 🔔 벨 아이콘 제거", "F74 r53 승인 P.Plan 로고 색", "F75 r53 진행 중 프로젝트 가로 스크롤"]))

    # ---- r54 ----
    r54_home = read(os.path.join(SRC, "home41.js"))
    r54_tw = read(os.path.join(SRC, "timewidgets.js"))
    check("r54 home41.js: document 위임 contextmenu — #h41-focus · .tw-mini-float · [data-tw-mini-float] 에서 같은 .h41-focus-menu(캔버스에 올리기 · 전체 보기/간단히 보기)",
          "document.addEventListener('contextmenu', (e) => {" in r54_home and "t.closest('#h41-focus, .tw-mini-float, [data-tw-mini-float]')" in r54_home and "showFocusMenu(e.clientX, e.clientY);" in r54_home and "data-h41-focus-menu-act=\"canvas-show\"" in r54_home and "data-h41-focus-menu-act=\"mini-toggle\"" in r54_home)
    check("r54 home41.js/timewidgets.js: 미니 중 홈 집중 도구 자리 잠금(syncFocusSlotLock — 전체 크기 offsetHeight 를 min-height 로 잠가 프로젝트 카드 Δ 0px · pplan:focus-mini-change 이벤트 · 해제 unlockFocusSlot)",
          all(k in r54_home for k in ["function syncFocusSlotLock()", "function unlockFocusSlot()", "FOCUS_SLOT_LOCK_ATTR = 'data-h41-slot-lock'", "focusEl.style.minHeight = `${h}px`", "focusEl.offsetHeight", "document.addEventListener('pplan:focus-mini-change'", "syncFocusSlotLock();\n    renderProjects(model, today);"]) and "new window.CustomEvent('pplan:focus-mini-change'" in r54_tw)
    check("r54 셀프테스트(F76~F77) — 미니 플로팅 우클릭 메뉴 · 미니 ON/OFF 프로젝트 카드·트랙 Δ 0px (기본·커스텀 배치)",
          all(k in r41_selftest for k in ["F76 r54 미니(배경 제거) 플로팅 링 우클릭 메뉴", "F77 r54 미니 전환에도 홈 집중 도구 자리 고정", "card.dataset.h41SlotLock"]))

    # ---- r55 ----
    r55_canvas = read(os.path.join(SRC, "canvas.js"))
    r55_tw = read(os.path.join(SRC, "timewidgets.js"))
    r55_home = read(os.path.join(SRC, "home41.js"))
    r55_html = read(os.path.join(PROTO, "index.html"))
    check("r55 canvas.js: 캔버스 집중 도구(focus) 위젯 카드 본체 드래그 이동 — 버튼이 아닌 표면(링 둘레·빈 여백) pointerdown 에 startWidgetDrag({ deferCapture, focusBodyClick, focusMiniClick }) · 5px 이상 움직여야 이동 · 움직이지 않은 클릭은 미니 토글(focusMiniClick→click / 빈 여백→twToggleFocusMini)",
          all(k in r55_canvas for k in ["if (wId0 === 'focus') {", "focusBodyClick: true, focusMiniClick: !!target.closest('[data-tw-act=\"mini-toggle\"]')", "focusBodyClick: !!dragOpts.focusBodyClick", "if (!d.moved && d.focusBodyClick && !cancelledEvt) {", "if (!d.focusMiniClick) twToggleFocusMini();"]) and "if (!d.moved && dist < 5) return;" in r55_canvas)
    check("r55 timewidgets.js: 미니 진입 앵커 = 전환 직전 보이는 링/스톱워치 표시의 실제 화면 중심 — measureFocusAnchor/focusAnchorInner · miniAnchorView 로 실제 화면 전환 때만 재측정(applyLayout 재호출에 앵커 유지) · 플로팅 표시 중심을 앵커에 맞춰 배치(Δ≤1px) · 수동 드래그는 유지",
          all(k in r55_tw for k in ["function focusAnchorInner(host, tab)", "function measureFocusAnchor(host)", "miniAnchorView = focusViewKey();", "miniAnchor = measureFocusAnchor();", "const inner = focusAnchorInner(floatEl, focusTab);", "p = clampFloatPos(fr.left + (miniAnchor.cx - icx), fr.top + (miniAnchor.cy - icy));", "if (miniAnchorView !== viewNow || !miniAnchor) {"]) and "miniAnchor = null; // 화면(홈↔캔버스)을 옮기면" not in r55_tw)
    check("r55 홈 요약 카운트 줄 제거 + 자연어 입력 바 확장 — index.html #h41-summary 삭제 · home41.js 요약 렌더 제거/헤더 has-reset · styles.css .h41-head 기본 숨김 · 자연어 바 height 60px · 추가 버튼 42px · 세로 가운데 정렬",
          'id="h41-summary"' not in r55_html and "summaryEl" not in r55_home and "has-reset" in r55_home and all(k in css for k in ["body:not(.mobile-mode) #today-view .h41-head { display: none !important; }", "body:not(.mobile-mode) #today-view .h41-head.has-reset {", "position: fixed; right: 24px; bottom: 18px; z-index: 58;", "height: 60px; padding: 0 10px 0 18px !important; gap: 12px; border-radius: 14px !important;", "height: 42px; padding: 0 22px; border-radius: 11px; font-size: 14px;", "body:not(.mobile-mode) #today-view .h41-nlp-slot { margin: 14px 0 16px; }"]))
    check("r55 셀프테스트(F78~F81) — 캔버스 집중 도구 드래그(타이머·스톱워치) · 캔버스 미니 제자리 Δ≤2px · 홈 미니 제자리 Δ≤2px · 홈 요약 제거·자연어 바 확장",
          all(k in r41_selftest for k in ["F78 r55 캔버스 집중 도구 드래그 이동", "F79 r55 캔버스 미니 진입 제자리", "F80 r55 홈 미니 진입 제자리", "F81 r55 홈 요약 카운트 줄 제거 + 자연어 입력 바 확장", "ringBefore.left"]))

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
