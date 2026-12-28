p = 'prototype/src/app.js'
s = open(p, encoding='utf-8').read()

def rep(old, new, count=1):
    global s
    assert old in s, 'MISSING: ' + old[:120]
    s = s.replace(old, new, count)

rep("  document.querySelectorAll('[data-ui-scale]').forEach((b) => {", "  document.querySelectorAll('button[data-ui-scale]').forEach((b) => {")
rep("  const btn = e.target && e.target.closest ? e.target.closest('[data-ui-scale]') : null;", "  const btn = e.target && e.target.closest ? e.target.closest('button[data-ui-scale]') : null;")

# default layout: no fixed y for second row (auto stack)
old_def = """function defaultTodayLayout() {
  return {
    today: { xPct: 0, y: 0, wPct: 49, autoH: true },
    projects: { xPct: 51, y: 0, wPct: 49, autoH: true },
    upcoming: { xPct: 0, y: 340, wPct: 49, autoH: true },
    questions: { xPct: 51, y: 340, wPct: 49, autoH: true },
  };
}"""
new_def = """function defaultTodayLayout() {
  return {
    today: { xPct: 0, y: 0, wPct: 49, autoH: true },
    projects: { xPct: 51, y: 0, wPct: 49, autoH: true },
    upcoming: { xPct: 0, wPct: 49, autoH: true },
    questions: { xPct: 51, wPct: 49, autoH: true },
  };
}"""
rep(old_def, new_def)

rep("""    out[k] = {
      xPct: Number.isFinite(s.xPct) ? s.xPct : b.xPct,
      y: Number.isFinite(s.y) ? s.y : b.y,
      wPct: Number.isFinite(s.wPct) ? s.wPct : b.wPct,
      h: Number.isFinite(s.h) ? s.h : null,
      autoH: Number.isFinite(s.h) ? (s.autoH === true ? true : false) : true,
    };""",
    """    out[k] = {
      xPct: Number.isFinite(s.xPct) ? s.xPct : b.xPct,
      y: Number.isFinite(s.y) ? s.y : Number.isFinite(b.y) ? b.y : null,
      wPct: Number.isFinite(s.wPct) ? s.wPct : b.wPct,
      h: Number.isFinite(s.h) ? s.h : null,
      autoH: Number.isFinite(s.h) ? (s.autoH === true ? true : false) : true,
    };""")

old_resolve = """function resolveWidgetOverlaps(list) {
  const order = list.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x) || T_WIDGET_KEYS.indexOf(a.key) - T_WIDGET_KEYS.indexOf(b.key));
  const placed = [];
  for (const it of order) {
    for (let pass = 0; pass < 24; pass++) {"""
new_resolve = """function resolveWidgetOverlaps(list) {
  const order = list.slice().sort((a, b) => {
    const ay = Number.isFinite(a.y) ? a.y : Number.MAX_SAFE_INTEGER;
    const by = Number.isFinite(b.y) ? b.y : Number.MAX_SAFE_INTEGER;
    return (ay - by) || (a.x - b.x) || (T_WIDGET_KEYS.indexOf(a.key) - T_WIDGET_KEYS.indexOf(b.key));
  });
  const placed = [];
  let autoBottom = 0;
  for (const p of order) if (Number.isFinite(p.y)) autoBottom = Math.max(autoBottom, p.y + p.h);
  for (const it of order) {
    if (!Number.isFinite(it.y)) {
      it.y = autoBottom > 0 ? autoBottom + T_WIDGET_GAP : 0;
    }
    for (let pass = 0; pass < 24; pass++) {"""
rep(old_resolve, new_resolve)
rep("""      if (!moved) break;
    }
    placed.push(it);
  }
  return placed;
}""",
    """      if (!moved) break;
    }
    placed.push(it);
    autoBottom = Math.max(autoBottom, it.y + it.h);
  }
  return placed;
}""")

rep("    items.push({ key, x, y: Math.round(Number.isFinite(l.y) ? l.y : 0), w, h, autoH, el });",
    "    items.push({ key, x, y: Number.isFinite(l.y) ? Math.round(l.y) : null, w, h, autoH, el });")

# exclude done undated leaves in upcoming widget
rep("""  for (const it of undatedLeaves) {
    if (it.category === 'shopping') continue;
    if (undatedIds.has(it.id)) continue;""",
    """  for (const it of undatedLeaves) {
    if (it.category === 'shopping') continue;
    if (it.status === 'done') continue;
    if (undatedIds.has(it.id)) continue;""")

open(p, 'w', encoding='utf-8').write(s)

p2 = 'prototype/src/store.js'
s2 = open(p2, encoding='utf-8').read()
old_l = """export const LAYOUT = {
  nodeW: 300,
  nodeH: 140,"""
new_l = """export const LAYOUT = {
  nodeW: 332,
  nodeH: 150,"""
assert old_l in s2
s2 = s2.replace(old_l, new_l, 1)
open(p2, 'w', encoding='utf-8').write(s2)
print('fixes ok')
