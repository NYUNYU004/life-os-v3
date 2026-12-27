/*
 * PPLAN (피플랜) — 벤토 대시보드 카드 순서 저장 · 드래그 재배치 모션
 * ---------------------------------------------------------------------------
 * - 순서는 localStorage `pplan:bento-order` 에 4개 카드 키의 순열로 저장한다.
 *   focus(긴급·오늘 할 일) / questions(AI 확인 대기) / projects(진행 중 프로젝트) / upcoming(다가오는 일정·장보기)
 * - 드래그(포인터 이벤트 — 마우스·터치 공용):
 *     끌고 있는 카드는 살짝 기울고(rotate -1.5deg) 떠 보이며, 빈 자리에는 점선 슬롯(.bento-slot)이 남는다.
 *     놓으면 카드가 슬롯 자리로 탄성 있게 돌아가고 순서를 저장한다. Esc/pointercancel 이면 원래 자리로 되돌린다.
 * - 키보드: 그립에 포커스를 두고 ←/↑ 이전, →/↓ 다음 칸으로 이동.
 * - 순수 함수(normalizeBentoOrder / moveBentoKey)는 store.js 에 있다(로직 테스트 공용).
 */

import { normalizeBentoOrder, moveBentoKey, BENTO_CARD_KEYS } from './store.js';

export const BENTO_ORDER_STORAGE_KEY = 'pplan:bento-order';

/** 저장된 문자열(JSON) → 유효한 카드 순서(항상 4개 키) */
export function parseBentoOrder(raw) {
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch (e) {
    parsed = null;
  }
  return normalizeBentoOrder(parsed);
}

/** 카드 순서 → 저장 문자열 */
export function serializeBentoOrder(order) {
  return JSON.stringify(normalizeBentoOrder(order));
}

/** localStorage(또는 같은 모양의 storage)에서 순서를 읽는다. 접근 불가 시 기본 순서. */
export function readBentoOrder(storage, key) {
  const k = key || BENTO_ORDER_STORAGE_KEY;
  try {
    if (!storage || typeof storage.getItem !== 'function') return normalizeBentoOrder(null);
    return parseBentoOrder(storage.getItem(k));
  } catch (e) {
    return normalizeBentoOrder(null);
  }
}

/** 카드 순서를 저장한다. 저장 실패는 화면을 막지 않는다. */
export function writeBentoOrder(storage, order, key) {
  const k = key || BENTO_ORDER_STORAGE_KEY;
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(k, serializeBentoOrder(order));
    return true;
  } catch (e) {
    return false;
  }
}

/** 순서대로 카드 키를 정렬한 배열 */
export function orderedBentoKeys(order) {
  return normalizeBentoOrder(order);
}

/**
 * 컨테이너 안의 `.bento-card[data-bento]` 카드들을 포인터로 끌어 재배치한다.
 * opts: { onReorder(orderArray), onDragStart(card), onDragEnd(card) }
 * 반환: { isDragging(), destroy() }
 */
export function attachBentoDrag(container, opts) {
  if (!container || typeof container.addEventListener !== 'function' || typeof document === 'undefined') {
    return { isDragging: () => false, destroy: () => {} };
  }
  const o = opts || {};
  const onReorder = typeof o.onReorder === 'function' ? o.onReorder : function () {};
  let drag = null;
  let settling = false;

  function isCard(el) {
    return !!(el && el.classList && el.dataset && el.dataset.bento && (el.classList.contains('bento-card') || el.classList.contains('m-bento-card')));
  }
  function getCards() {
    const out = [];
    const kids = container.children || [];
    for (let i = 0; i < kids.length; i += 1) {
      if (isCard(kids[i])) out.push(kids[i]);
    }
    return out;
  }
  function orderOf() {
    return getCards().map((el) => el.dataset.bento);
  }
  function clearFixedStyles(card) {
    card.style.position = '';
    card.style.left = '';
    card.style.top = '';
    card.style.width = '';
    card.style.height = '';
    card.style.margin = '';
    card.style.transform = '';
    card.style.transition = '';
    card.style.zIndex = '';
    card.style.pointerEvents = '';
    card.style.boxShadow = '';
  }

  function restore(d) {
    if (d.slot && d.slot.parentNode === container) container.insertBefore(d.card, d.slot);
    if (d.slot && d.slot.parentNode) d.slot.parentNode.removeChild(d.slot);
    d.card.classList.remove('is-dragging');
    clearFixedStyles(d.card);
  }

  function onPointerDown(e) {
    if (drag || settling) return;
    const t = e.target;
    const handle = t && t.closest ? t.closest('[data-bento-grip]') : null;
    if (!handle || !container.contains(handle)) return;
    const card = handle.closest ? handle.closest('[data-bento]') : null;
    if (!isCard(card) || card.parentNode !== container) return;
    if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
    const rect = card.getBoundingClientRect();
    if (!rect || !rect.width) return;
    e.preventDefault();
    const slot = document.createElement('div');
    slot.className = 'bento-slot';
    slot.setAttribute('aria-hidden', 'true');
    slot.style.height = Math.round(rect.height) + 'px';
    container.insertBefore(slot, card);
    card.classList.add('is-dragging');
    card.style.position = 'fixed';
    card.style.left = rect.left + 'px';
    card.style.top = rect.top + 'px';
    card.style.width = rect.width + 'px';
    card.style.height = rect.height + 'px';
    card.style.margin = '0';
    card.style.zIndex = '200';
    card.style.transform = 'rotate(-1.5deg) scale(1.02)';
    card.style.transition = 'none';
    drag = {
      pointerId: e.pointerId,
      card,
      slot,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    try {
      if (handle.setPointerCapture && e.pointerId !== undefined) handle.setPointerCapture(e.pointerId);
    } catch (err) {
      /* 합성 이벤트·미지원 환경 무시 */
    }
    if (o.onDragStart) o.onDragStart(card);
  }

  function onPointerMove(e) {
    if (!drag || (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    drag.moved = true;
    drag.card.style.transform = `translate(${dx}px, ${dy}px) rotate(-1.5deg) scale(1.02)`;
    const others = getCards().filter((c) => c !== drag.card);
    let target = null;
    for (let i = 0; i < others.length; i += 1) {
      const r = others[i].getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        target = others[i];
        break;
      }
    }
    if (!target) {
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < others.length; i += 1) {
        const r = others[i].getBoundingClientRect();
        const d = Math.abs(e.clientX - (r.left + r.width / 2)) + Math.abs(e.clientY - (r.top + r.height / 2));
        if (d < bestD) {
          bestD = d;
          best = others[i];
        }
      }
      if (best && bestD < 280) target = best;
    }
    if (!target) return;
    const r = target.getBoundingClientRect();
    // 2열 그리드(PC)에서는 좌/우 절반, 1열(모바일)에서는 위/아래 절반으로 앞뒤 삽입 위치를 정한다
    const cr = typeof container.getBoundingClientRect === 'function' ? container.getBoundingClientRect() : null;
    const multiCol = !!(cr && cr.width > 0 && r.width < cr.width * 0.8);
    const before = multiCol ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
    if (before) {
      if (drag.slot.nextElementSibling !== target) container.insertBefore(drag.slot, target);
    } else if (drag.slot.previousElementSibling !== target) {
      container.insertBefore(drag.slot, target.nextSibling);
    }
  }

  function finish(e, cancelled) {
    if (!drag) return;
    if (e && e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    try {
      if (d.handle.releasePointerCapture && d.pointerId !== undefined) d.handle.releasePointerCapture(d.pointerId);
    } catch (err) {
      /* 무시 */
    }
    if (cancelled || !d.moved) {
      restore(d);
      if (o.onDragEnd) o.onDragEnd(d.card);
      return;
    }
    // 슬롯 자리로 탄성 있게 돌아간 뒤 DOM 순서를 확정한다
    settling = true;
    const slotRect = d.slot.getBoundingClientRect();
    const curRect = d.card.getBoundingClientRect();
    d.card.style.transition = 'transform 220ms cubic-bezier(.3, 1.5, .5, 1)';
    d.card.style.transform = `translate(${slotRect.left - curRect.left}px, ${slotRect.top - curRect.top}px) rotate(0deg) scale(1)`;
    setTimeout(() => {
      if (d.slot && d.slot.parentNode === container) container.insertBefore(d.card, d.slot);
      if (d.slot && d.slot.parentNode) d.slot.parentNode.removeChild(d.slot);
      d.card.classList.remove('is-dragging');
      clearFixedStyles(d.card);
      d.card.classList.add('is-settling');
      setTimeout(() => d.card.classList.remove('is-settling'), 320);
      settling = false;
      onReorder(orderOf());
      if (o.onDragEnd) o.onDragEnd(d.card);
    }, 200);
  }

  function onPointerUp(e) {
    finish(e, false);
  }
  function onPointerCancel(e) {
    finish(e, true);
  }
  function onKeyDown(e) {
    const t = e.target;
    const handle = t && t.closest ? t.closest('[data-bento-grip]') : null;
    if (!handle || !container.contains(handle)) return;
    const card = handle.closest('[data-bento]');
    if (!isCard(card) || card.parentNode !== container) return;
    let delta = 0;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') delta = -1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') delta = 1;
    else return;
    e.preventDefault();
    const cards = getCards();
    const i = cards.indexOf(card);
    const j = i + delta;
    if (i === -1 || j < 0 || j >= cards.length) return;
    if (delta < 0) container.insertBefore(card, cards[j]);
    else container.insertBefore(card, cards[j].nextSibling);
    card.classList.add('is-settling');
    setTimeout(() => card.classList.remove('is-settling'), 320);
    onReorder(orderOf());
  }

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerCancel);
  container.addEventListener('keydown', onKeyDown);

  return {
    isDragging: () => !!drag || settling,
    destroy: () => {
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('pointercancel', onPointerCancel);
      container.removeEventListener('keydown', onKeyDown);
    },
    _internal: { moveBentoKey: (order, key, delta) => moveBentoKey(order, key, delta), keys: BENTO_CARD_KEYS },
  };
}
