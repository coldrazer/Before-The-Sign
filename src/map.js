'use strict';

function project([lng, lat]) {
  return [(lng + 122.53) * 6100, (37.822 - lat) * 7718];
}
function setupMap(onPick) {
  const svg = document.getElementById('map');
  const pins = document.getElementById('pins');
  const zoomInBtn = document.getElementById('zoomIn');
  const zoomOutBtn = document.getElementById('zoomOut');
  const resetBtn = document.getElementById('resetMap');
  const ns = 'http://www.w3.org/2000/svg';
  const validCoords = typeof isSfCoords === 'function' ? isSfCoords : p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  let groups = [];
  let selected = '';
  let zoom = 1;
  let center = [530, 438.5];
  let home = [530, 438.5];
  let baseHeight = 761;
  let userMoved = false;
  let lastWidth = 0;
  let lastHeight = 0;
  let movedAt = 0;
  const pointers = new Map();
  let drag = null;
  let pinch = null;

  function size() {
    const cw = svg.clientWidth;
    const ch = Math.max(1, svg.clientHeight);
    const ratio = cw / ch;
    const h = baseHeight / zoom;
    const w = h * ratio;
    return { w, h, cw, ch, ratio };
  }
  function node(type, attrs) {
    const el = document.createElementNS(ns, type);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }
  function computeBounds() {
    const pts = groups.filter(g => validCoords(g.coords)).map(g => project(g.coords));
    const ratio = svg.clientWidth / Math.max(svg.clientHeight, 1);
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const left = Math.min(150, ...xs);
    const right = Math.max(910, ...xs);
    const top = Math.min(112, ...ys);
    const bottom = Math.max(765, ...ys);
    home = [(left + right) / 2, (top + bottom) / 2];
    baseHeight = Math.max(bottom - top + 96, (right - left + 130) / Math.max(ratio, 0.3));
  }
  function placePins(ordered, scale) {
    const clusters = [];
    for (const g of ordered) {
      const base = project(g.coords);
      let bucket = clusters.find(c => Math.hypot(c.x - base[0], c.y - base[1]) < 1.5);
      if (!bucket) {
        bucket = { x: base[0], y: base[1], items: [] };
        clusters.push(bucket);
      }
      bucket.items.push({ g, base });
    }
    const placements = new Map();
    for (const bucket of clusters) {
      const count = bucket.items.length;
      if (count === 1) {
        const item = bucket.items[0];
        placements.set(item.g.id, { x: item.base[0], y: item.base[1], base: item.base, offset: false });
        continue;
      }
      const sorted = [...bucket.items].sort((a, b) => (a.g.id < b.g.id ? -1 : a.g.id > b.g.id ? 1 : 0));
      const radius = (count <= 3 ? 10 : 12 + count) * scale;
      sorted.forEach((item, idx) => {
        const angle = (Math.PI * 2 * idx) / count - Math.PI / 4;
        placements.set(item.g.id, {
          x: bucket.x + Math.cos(angle) * radius,
          y: bucket.y + Math.sin(angle) * radius,
          base: item.base,
          offset: true,
        });
      });
    }
    return placements;
  }
  function labelMetrics(label, small) {
    if (label.classList.contains('waterLabel')) {
      return { cw: small ? 6.2 : 8.5, above: small ? 10 : 14, below: 4 };
    }
    if (label.classList.contains('parkLabel')) {
      return { cw: small ? 4.8 : 6.7, above: small ? 9 : 12, below: 3 };
    }
    return { cw: small ? 5.2 : 7.0, above: small ? 8 : 11, below: 3 };
  }
  function setDisabledKeepFocus(btn, disabled, fallback) {
    const hadFocus = document.activeElement === btn;
    btn.disabled = disabled;
    if (disabled && hadFocus && fallback && !fallback.disabled) fallback.focus({ preventScroll: true });
  }
  function draw() {
    const { w, h, cw, ch } = size();
    if (!w || !ch) return;
    const vx = center[0] - w / 2;
    const vy = center[1] - h / 2;
    svg.setAttribute('viewBox', [vx, vy, w, h].join(' '));
    const scale = h / ch;
    const small = cw < 550;
    svg.style.setProperty('--map-type', scale * (small ? 8.2 : 10.8) + 'px');
    svg.style.setProperty('--water-type', scale * (small ? 11 : 15) + 'px');
    svg.style.setProperty('--park-type', scale * (small ? 9.3 : 13) + 'px');

    const mappable = groups.filter(g => validCoords(g.coords));
    const ordered = [...mappable.filter(g => g.id !== selected), ...mappable.filter(g => g.id === selected)];
    const placements = placePins(ordered, scale);

    const occupied = [];
    for (const g of ordered) {
      const pos = placements.get(g.id);
      const sx = (pos.x - vx) / scale;
      const sy = (pos.y - vy) / scale;
      if (g.id === selected) occupied.push([sx - 14, sy - 32, sx + 14, sy + 4]);
      else occupied.push([sx - 11, sy - 11, sx + 11, sy + 11]);
    }
    for (const label of svg.querySelectorAll('.mapLabel')) {
      const sx = (Number(label.getAttribute('x')) - vx) / scale;
      const sy = (Number(label.getAttribute('y')) - vy) / scale;
      const m = labelMetrics(label, small);
      const half = (label.textContent.length * m.cw) / 2;
      const box = [sx - half, sy - m.above, sx + half, sy + m.below];
      const outOfView = box[0] < 4 || box[2] > cw - 4 || box[1] < 4 || box[3] > ch - 4;
      const overlaps = outOfView || occupied.some(b => box[0] < b[2] + 3 && box[2] > b[0] - 3 && box[1] < b[3] + 2 && box[3] > b[1] - 2);
      label.style.visibility = overlaps ? 'hidden' : 'visible';
      if (!overlaps) occupied.push(box);
    }

    const focusedPin = pins.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const children = [];
    for (const g of ordered) {
      const pos = placements.get(g.id);
      if (pos.offset) {
        children.push(
          node('line', {
            class: 'pinTick',
            x1: pos.base[0],
            y1: pos.base[1],
            x2: pos.x,
            y2: pos.y,
            'stroke-width': 1.4 * scale,
            'aria-hidden': 'true',
          })
        );
      }
      const active = g.id === selected;
      const el = node('g', {
        class: 'marker',
        transform: 'translate(' + pos.x + ' ' + pos.y + ') scale(' + scale + ')',
        role: 'button',
        tabindex: '0',
        'data-id': g.id,
        'aria-label': 'Show ' + g.name,
        'aria-pressed': String(active),
      });
      const title = node('title', {});
      title.textContent = g.name;
      el.append(title, node('circle', active ? { cy: -16, r: 16, class: 'target' } : { r: 15, class: 'target' }));
      if (active) {
        el.append(
          node('path', {
            class: 'dot',
            d: 'M0 0C-2 -4 -11 -11 -11 -18a11 11 0 0 1 22 0C11 -11 2 -4 0 0Z',
            fill: '#c4542f',
            stroke: 'white',
            'stroke-width': 2.4,
          }),
          node('circle', { cx: 0, cy: -18, r: 3.8, fill: 'white' })
        );
      } else {
        el.append(node('circle', { r: 7.4, class: 'dot', fill: g.lead ? '#175b42' : '#716458', stroke: 'white', 'stroke-width': 2.5 }));
      }
      children.push(el);
    }
    pins.replaceChildren(...children);
    if (focusedPin) [...pins.querySelectorAll('.marker')].find(p => p.dataset.id === focusedPin)?.focus({ preventScroll: true });
    setDisabledKeepFocus(zoomOutBtn, zoom <= 0.7, zoomInBtn);
    setDisabledKeepFocus(zoomInBtn, zoom >= 6, zoomOutBtn);
  }
  function reset() {
    computeBounds();
    zoom = 1;
    center = [...home];
    userMoved = false;
    draw();
  }
  function zoomBy(k, anchor) {
    const old = zoom;
    zoom = Math.max(0.7, Math.min(6, zoom * k));
    if (anchor) center = center.map((c, i) => anchor[i] + ((c - anchor[i]) * old) / zoom);
    if (zoom !== old) userMoved = true;
    draw();
  }
  function pointFromClient(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const { w, h } = size();
    return [center[0] + ((clientX - rect.left) / Math.max(1, rect.width) - 0.5) * w, center[1] + ((clientY - rect.top) / Math.max(1, rect.height) - 0.5) * h];
  }
  function startPinch() {
    const [a, b] = [...pointers.values()];
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    pinch = {
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      zoom,
      anchor: pointFromClient(midX, midY),
    };
    drag = null;
    svg.classList.add('dragging');
  }
  zoomInBtn.onclick = () => zoomBy(1.5);
  zoomOutBtn.onclick = () => zoomBy(1 / 1.5);
  resetBtn.onclick = reset;
  svg.addEventListener(
    'wheel',
    e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, pointFromClient(e.clientX, e.clientY));
    },
    { passive: false }
  );
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.marker')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {}
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, origin: [...center], id: e.pointerId };
      pinch = null;
      svg.classList.add('dragging');
    } else if (pointers.size === 2) {
      startPinch();
    }
  });
  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const rect = svg.getBoundingClientRect();
      zoom = Math.max(0.7, Math.min(6, (pinch.zoom * dist) / pinch.dist));
      const { w, h } = size();
      center = [
        pinch.anchor[0] - ((midX - rect.left) / Math.max(1, rect.width) - 0.5) * w,
        pinch.anchor[1] - ((midY - rect.top) / Math.max(1, rect.height) - 0.5) * h,
      ];
      userMoved = true;
      movedAt = performance.now();
      draw();
      return;
    }
    if (drag?.id !== e.pointerId) return;
    const { h, ch } = size();
    const scale = h / ch;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) {
      movedAt = performance.now();
      userMoved = true;
    }
    center = [drag.origin[0] - dx * scale, drag.origin[1] - dy * scale];
    draw();
  });
  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try {
      if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    } catch {}
    if (pointers.size >= 2) {
      startPinch();
    } else if (pointers.size === 1) {
      const [[id, pos]] = [...pointers.entries()];
      drag = { x: pos.x, y: pos.y, origin: [...center], id };
      pinch = null;
    } else {
      drag = null;
      pinch = null;
      svg.classList.remove('dragging');
    }
  }
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);
  svg.addEventListener('click', e => {
    const pin = e.target.closest('.marker');
    if (pin && performance.now() - movedAt > 100) onPick(pin.dataset.id);
  });
  svg.addEventListener('keydown', e => {
    const pin = e.target.closest('.marker');
    if (pin && ['Enter', ' '].includes(e.key)) {
      e.preventDefault();
      onPick(pin.dataset.id);
      pins.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (['+', '=', '-'].includes(e.key)) {
      e.preventDefault();
      zoomBy(e.key === '-' ? 1 / 1.5 : 1.5);
      return;
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (dir) {
      e.preventDefault();
      center = center.map((c, i) => c + dir[i] * size().h * 0.12);
      userMoved = true;
      draw();
    }
  });
  new ResizeObserver(() => {
    const cw = svg.clientWidth;
    const ch = svg.clientHeight;
    if (!cw || !ch || (cw === lastWidth && ch === lastHeight)) return;
    lastWidth = cw;
    lastHeight = ch;
    if (!userMoved) {
      reset();
    } else {
      computeBounds();
      draw();
    }
  }).observe(svg);
  return function display(next, id, fit = false, reveal = false) {
    groups = next;
    selected = id;
    if (fit) {
      reset();
      return;
    }
    const active = groups.find(g => g.id === id && validCoords(g.coords));
    if (reveal && active) {
      const p = project(active.coords);
      const { w, h } = size();
      if (Math.abs(p[0] - center[0]) > w * 0.45 || Math.abs(p[1] - center[1]) > h * 0.42) center = p;
    }
    draw();
  };
}
