/**
 * Xem chi tiết ảnh / sơ đồ mermaid trong bản dịch: bấm để mở toàn màn hình, phóng to / thu nhỏ / kéo.
 * - Chuột: lăn để zoom quanh con trỏ, kéo để di chuyển, nhấp đúp để chuyển vừa khung ↔ 100% (hoặc 2×).
 * - Cảm ứng: chụm 2 ngón để zoom, 1 ngón để kéo, chạm đúp để zoom.
 * - Phím: Esc đóng, + / − zoom, 0 vừa khung.
 * Dùng chung cho side panel của extension và web (PWA).
 */

const icon = (d: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
const ICON_ZOOM_IN = icon(
  "M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z",
);
const ICON_ZOOM_OUT = icon("M2 7.75A.75.75 0 0 1 2.75 7h10.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 7.75Z");
const ICON_FIT = icon(
  "M1.75 10a.75.75 0 0 1 .75.75v2.5c0 .138.112.25.25.25h2.5a.75.75 0 0 1 0 1.5h-2.5A1.75 1.75 0 0 1 1 13.25v-2.5a.75.75 0 0 1 .75-.75Zm12.5 0a.75.75 0 0 1 .75.75v2.5A1.75 1.75 0 0 1 13.25 15h-2.5a.75.75 0 0 1 0-1.5h2.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 .75-.75ZM2.75 2.5a.25.25 0 0 0-.25.25v2.5a.75.75 0 0 1-1.5 0v-2.5C1 1.784 1.784 1 2.75 1h2.5a.75.75 0 0 1 0 1.5ZM10 1.75a.75.75 0 0 1 .75-.75h2.5c.966 0 1.75.784 1.75 1.75v2.5a.75.75 0 0 1-1.5 0v-2.5a.25.25 0 0 0-.25-.25h-2.5a.75.75 0 0 1-.75-.75Z",
);
const ICON_EXTERNAL = icon(
  "M3.75 2h3.5a.75.75 0 0 1 0 1.5h-3.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-3.5a.75.75 0 0 1 1.5 0v3.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm6.854-1h4.146a.25.25 0 0 1 .25.25v4.146a.25.25 0 0 1-.427.177L13.03 4.03 9.28 7.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.75-3.75-1.543-1.543A.25.25 0 0 1 10.604 1Z",
);
const ICON_CLOSE = icon(
  "M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z",
);

const MAX_SCALE = 10;
const ZOOM_STEP = 1.5;
/** Di chuyển quá ngưỡng này (px) thì coi là kéo, không phải bấm/chạm. */
const DRAG_THRESHOLD = 5;
const DOUBLE_TAP_MS = 300;
/** Chiều cao chừa cho thanh công cụ ở đáy khi canh vừa khung. */
const TOOLBAR_SPACE = 72;

type Point = { x: number; y: number };

/** Nội dung đưa vào viewer: phần tử hiển thị, kích thước gốc (px) và URL để mở tab mới (nếu có). */
type Content = { el: HTMLElement | SVGSVGElement; width: number; height: number; src?: string; vector: boolean };

function fromImage(img: HTMLImageElement): Content | undefined {
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) return; // ảnh chưa tải xong / lỗi
  const el = document.createElement("img");
  el.src = img.currentSrc || img.src;
  el.alt = img.alt;
  el.draggable = false;
  return { el, width, height, src: el.src, vector: /\.svg(?:[?#]|$)/i.test(el.src) };
}

function fromSvg(svg: SVGSVGElement): Content | undefined {
  const box = svg.viewBox.baseVal;
  const rect = svg.getBoundingClientRect();
  const width = box?.width || rect.width;
  const height = box?.height || rect.height;
  if (!width || !height) return;
  // Bản sao giữ nguyên id nên style nội tuyến của mermaid (#mermaid-N …) vẫn áp dụng.
  const el = svg.cloneNode(true) as SVGSVGElement;
  el.removeAttribute("style");
  el.setAttribute("width", String(width));
  el.setAttribute("height", String(height));
  return { el, width, height, vector: true };
}

function button(html: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.innerHTML = html;
  b.title = label;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function open(content: Content, opener: Element | null) {
  const overlay = document.createElement("div");
  overlay.className = "lightbox";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Xem ảnh");
  overlay.tabIndex = -1;

  const stage = document.createElement("div");
  stage.className = "lightbox-stage";
  stage.append(content.el);
  stage.style.width = `${content.width}px`;
  stage.style.height = `${content.height}px`;

  const toolbar = document.createElement("div");
  toolbar.className = "lightbox-toolbar";
  const level = document.createElement("button");
  level.type = "button";
  level.className = "lightbox-level";
  level.title = "Vừa khung (0)";

  let scale = 1;
  let tx = 0;
  let ty = 0;
  /** Còn ở chế độ "vừa khung" (chưa zoom/kéo) thì đổi kích thước cửa sổ sẽ canh lại. */
  let fitted = true;

  const viewport = () => ({ w: overlay.clientWidth, h: overlay.clientHeight });
  const fitScale = () => {
    const { w, h } = viewport();
    const s = Math.min((w * 0.92) / content.width, (h - TOOLBAR_SPACE - 16) / content.height);
    // Ảnh bitmap nhỏ hơn khung thì giữ 100% cho khỏi vỡ; sơ đồ/SVG thì phóng vừa khung.
    return content.vector ? s : Math.min(s, 1);
  };
  const minScale = () => Math.min(fitScale(), 1) / 4;

  const apply = () => {
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    level.textContent = `${Math.round(scale * 100)}%`;
  };

  const fit = () => {
    scale = fitScale();
    const { w, h } = viewport();
    tx = (w - content.width * scale) / 2;
    ty = Math.max(8, (h - TOOLBAR_SPACE - content.height * scale) / 2);
    fitted = true;
    apply();
  };

  /** Zoom tới `next`, giữ nguyên điểm `at` (toạ độ màn hình) dưới con trỏ / ngón tay. */
  const zoomTo = (next: number, at?: Point) => {
    const { w, h } = viewport();
    const p = at ?? { x: w / 2, y: h / 2 };
    next = Math.min(MAX_SCALE, Math.max(minScale(), next));
    tx = p.x - (p.x - tx) * (next / scale);
    ty = p.y - (p.y - ty) * (next / scale);
    scale = next;
    fitted = false;
    apply();
  };

  /** Chuyển qua lại giữa vừa khung và phóng to (100%, hoặc 2× nếu vừa khung đã ≥ 100%). */
  const toggleZoom = (at: Point) => {
    const f = fitScale();
    if (Math.abs(scale - f) > 0.01) return fit();
    zoomTo(f >= 1 ? f * 2 : 1, at);
  };

  level.addEventListener("click", (e) => {
    e.stopPropagation();
    fit();
  });
  const close = () => {
    overlay.remove();
    window.removeEventListener("resize", onResize);
    document.removeEventListener("keydown", onKey, true);
    (opener as HTMLElement | null)?.focus?.({ preventScroll: true });
  };
  const closeButton = button(ICON_CLOSE, "Đóng (Esc)", close);
  toolbar.append(
    button(ICON_ZOOM_OUT, "Thu nhỏ (−)", () => zoomTo(scale / ZOOM_STEP)),
    level,
    button(ICON_ZOOM_IN, "Phóng to (+)", () => zoomTo(scale * ZOOM_STEP)),
    button(ICON_FIT, "Vừa khung (0)", fit),
  );
  if (content.src) {
    toolbar.append(button(ICON_EXTERNAL, "Mở ảnh ở tab mới", () => window.open(content.src, "_blank", "noopener")));
  }
  toolbar.append(closeButton);
  overlay.append(stage, toolbar);

  // Lăn chuột / pinch trên touchpad (ctrlKey) để zoom quanh con trỏ.
  overlay.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomTo(scale * Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)), { x: e.clientX, y: e.clientY });
    },
    { passive: false },
  );

  // Kéo (1 con trỏ) và chụm (2 ngón) bằng Pointer Events.
  const pointers = new Map<number, Point>();
  let moved = false;
  let downAt: Point | undefined;
  let lastTap: { t: number; p: Point } | undefined;
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }, dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
  };

  overlay.addEventListener("pointerdown", (e) => {
    if (toolbar.contains(e.target as Node)) return;
    overlay.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      moved = false;
      downAt = { x: e.clientX, y: e.clientY };
    } else {
      moved = true; // đa điểm thì không tính là chạm
    }
    stage.classList.add("dragging");
  });

  overlay.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (pointers.size >= 2) {
      const before = pinch();
      pointers.set(e.pointerId, cur);
      const after = pinch();
      if (before.dist > 0) zoomTo(scale * (after.dist / before.dist), after.mid);
      tx += after.mid.x - before.mid.x;
      ty += after.mid.y - before.mid.y;
    } else {
      pointers.set(e.pointerId, cur);
      if (!moved && downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) < DRAG_THRESHOLD) return;
      moved = true;
      tx += cur.x - prev.x;
      ty += cur.y - prev.y;
    }
    fitted = false;
    apply();
  });

  const onPointerEnd = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) return;
    stage.classList.remove("dragging");
    if (moved || e.type === "pointercancel") return;
    // Chạm / bấm (không kéo): đúp vào ảnh thì zoom, bấm ra ngoài ảnh thì đóng.
    const p = { x: e.clientX, y: e.clientY };
    // Pointer capture làm e.target luôn là overlay, nên dò phần tử dưới điểm chạm.
    const onContent = !!document.elementFromPoint(p.x, p.y)?.closest(".lightbox-stage");
    const now = performance.now();
    if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.p.x, p.y - lastTap.p.y) < 30) {
      lastTap = undefined;
      toggleZoom(p);
    } else if (onContent) {
      lastTap = { t: now, p };
    } else {
      close();
    }
  };
  overlay.addEventListener("pointerup", onPointerEnd);
  overlay.addEventListener("pointercancel", onPointerEnd);

  // Nghe trên document (capture) để phím vẫn hoạt động dù focus đã rời khỏi viewer.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "+" || e.key === "=") zoomTo(scale * ZOOM_STEP);
    else if (e.key === "-" || e.key === "_") zoomTo(scale / ZOOM_STEP);
    else if (e.key === "0") fit();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener("keydown", onKey, true);

  // Không để cử chỉ trong viewer lọt ra trang (vd. vuốt ngang mở Lịch sử trên web).
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel", "click"]) {
    overlay.addEventListener(type, (e) => e.stopPropagation());
  }

  const onResize = () => (fitted ? fit() : apply());
  window.addEventListener("resize", onResize);

  document.body.append(overlay);
  fit();
  closeButton.focus({ preventScroll: true });
}

/** Phần tử có thể xem chi tiết: ảnh không nằm trong link (link thì giữ hành vi mở link) và sơ đồ mermaid. */
const TARGET = "img:not(a img), .mermaid-diagram";

const bound = new WeakSet<HTMLElement>();

/** Gắn viewer cho ảnh / sơ đồ trong `container` (event delegation, mỗi container chỉ gắn một lần). */
export function bindLightbox(container: HTMLElement) {
  if (bound.has(container)) return;
  bound.add(container);

  const openFrom = (target: Element) => {
    const svg = target.querySelector("svg");
    const content = target instanceof HTMLImageElement ? fromImage(target) : svg && fromSvg(svg);
    if (content) open(content, target);
  };
  const find = (e: Event) => {
    const el = (e.target as Element).closest?.(TARGET);
    return el && container.contains(el) ? el : null;
  };

  container.addEventListener("click", (e) => {
    const el = find(e);
    if (!el || e.button !== 0) return;
    // Đang bôi đen chữ trong sơ đồ thì không mở.
    if (getSelection()?.toString()) return;
    e.preventDefault();
    openFrom(el);
  });
  container.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = find(e);
    if (!el) return;
    e.preventDefault();
    openFrom(el);
  });
}

/** Cho phép focus bằng bàn phím vào ảnh / sơ đồ xem được (gọi sau mỗi lần render và khi sơ đồ mermaid được vẽ). */
export function markZoomable(root: HTMLElement) {
  const els = root.matches(TARGET) ? [root] : root.querySelectorAll<HTMLElement>(TARGET);
  for (const el of els) {
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    const alt = el.getAttribute("alt");
    el.setAttribute("aria-label", alt ? `Xem chi tiết ảnh: ${alt}` : "Xem chi tiết");
  }
}
