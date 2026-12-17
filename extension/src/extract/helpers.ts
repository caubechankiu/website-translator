/**
 * Các bước chuẩn hoá dùng chung: đưa component đặc thù của framework về HTML "thuần"
 * (pre>code, blockquote, p>strong…) để Turndown chuyển sang Markdown cho đúng.
 * Mọi hàm đều sửa trực tiếp trên bản clone, không đụng vào DOM thật của trang.
 */

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

export function removeAll(root: Element, selectors: string[]) {
  if (!selectors.length) return;
  for (const el of root.querySelectorAll(selectors.join(","))) el.remove();
}

/** Lấy tên ngôn ngữ từ class "language-xxx" / "lang-xxx" / "highlight-source-xxx" hoặc data-language. */
export function languageOf(...els: Array<Element | null | undefined>): string {
  for (const el of els) {
    if (!el) continue;
    const data = el.getAttribute("data-language") ?? el.getAttribute("data-lang");
    if (data && data !== "plaintext" && data !== "text") return data;
    const m = /(?:^|\s)(?:language|lang|highlight-source)-([\w+#.-]+)/.exec(el.className);
    if (m && m[1] !== "plaintext" && m[1] !== "text") return m[1];
  }
  return "";
}

/** Ghép text của từng dòng code (nhiều theme render mỗi dòng là một div, không có "\n"). */
export function codeText(container: Element, lineSelector?: string): string {
  const lines = lineSelector ? [...container.querySelectorAll(lineSelector)] : [];
  const raw = lines.length
    ? lines.map((line) => line.textContent ?? "").join("\n")
    : (container.querySelector("code") ?? container).textContent ?? "";
  return raw.replace(/​/g, "").replace(/\n+$/, "");
}

/** Tạo <pre><code class="language-xxx"> chuẩn — dạng Turndown nhận ra là fenced code block. */
export function makeCodeBlock(doc: Document, code: string, lang: string, title?: string): DocumentFragment {
  const frag = doc.createDocumentFragment();
  if (title) {
    const p = doc.createElement("p");
    const c = doc.createElement("code");
    c.textContent = title;
    p.append(c);
    frag.append(p);
  }
  const pre = doc.createElement("pre");
  const el = doc.createElement("code");
  if (lang) el.className = `language-${lang}`;
  el.textContent = code;
  pre.append(el);
  frag.append(pre);
  return frag;
}

/** Callout / admonition -> blockquote có dòng tiêu đề in đậm. */
export function makeCallout(doc: Document, title: string, content: Element | null): HTMLQuoteElement {
  const quote = doc.createElement("blockquote");
  if (title) {
    const p = doc.createElement("p");
    const strong = doc.createElement("strong");
    strong.textContent = title;
    p.append(strong);
    quote.append(p);
  }
  if (content) quote.append(...content.childNodes);
  return quote;
}

/** Tabs -> lần lượt "**Nhãn tab**" + nội dung tab (giữ cả tab đang ẩn). */
export function makeTabs(doc: Document, tabs: Array<{ label: string; panel: Element | null }>): DocumentFragment {
  const frag = doc.createDocumentFragment();
  for (const { label, panel } of tabs) {
    if (!panel) continue;
    if (label) {
      const p = doc.createElement("p");
      const strong = doc.createElement("strong");
      strong.textContent = label;
      p.append(strong);
      frag.append(p);
    }
    frag.append(...panel.childNodes);
  }
  return frag;
}

/** <details><summary>X</summary>…</details> -> "**X**" + nội dung. */
export function flattenDetails(root: Element) {
  const doc = root.ownerDocument;
  for (const details of [...root.querySelectorAll("details")].reverse()) {
    const summary = details.querySelector(":scope > summary");
    const frag = doc.createDocumentFragment();
    if (summary) {
      const p = doc.createElement("p");
      const strong = doc.createElement("strong");
      strong.textContent = text(summary);
      p.append(strong);
      frag.append(p);
      summary.remove();
    }
    frag.append(...details.childNodes);
    details.replaceWith(frag);
  }
}

/**
 * Chuẩn hoá mọi <pre> còn lại (sau khi adapter đã xử lý phần riêng):
 * lấy text thuần, gắn ngôn ngữ nếu tìm được.
 */
export function normalizePre(root: Element) {
  const doc = root.ownerDocument;
  for (const pre of root.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    const lang = languageOf(code, pre, pre.parentElement, pre.parentElement?.parentElement);
    pre.replaceWith(makeCodeBlock(doc, codeText(pre), lang));
  }
}

/**
 * Diagram Mermaid -> ```mermaid. Nhiều theme (MkDocs Material, Zensical…) render diagram vào shadow root
 * đóng rồi thay <pre class="mermaid">, nên DOM thật mất mã nguồn: khi đó `staticSources` (mã nguồn lấy từ
 * HTML gốc của trang, theo thứ tự) được dùng — chỉ khi số lượng khớp để không gán nhầm diagram.
 */
export function normalizeMermaid(root: Element, staticSources: string[] = []) {
  const doc = root.ownerDocument;
  const diagrams = [...root.querySelectorAll(".mermaid")].filter((el) => !el.parentElement?.closest(".mermaid"));
  const useStatic = staticSources.length === diagrams.length;
  diagrams.forEach((el, i) => {
    const source = (el.textContent ?? "").trim() || (useStatic ? staticSources[i] : "");
    if (source) el.replaceWith(makeCodeBlock(doc, source, "mermaid"));
  });
}

/** Diagram Mermaid trong vùng nội dung đã mất mã nguồn (render vào shadow DOM). */
export const hasRenderedMermaid = (root: Element) =>
  [...root.querySelectorAll(".mermaid")].some((el) => !(el.textContent ?? "").trim());

const FORM_CONTROLS = "select, input, textarea";
const isToggle = (el: Element): el is HTMLInputElement =>
  el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");

/**
 * Chép trạng thái hiện tại của form (checkbox đang tick, option đang chọn, chữ đã gõ) từ DOM thật sang bản clone
 * dưới dạng attribute — cloneNode không giữ lựa chọn của <select>. Gọi ngay sau khi clone, khi hai cây còn khớp nhau.
 */
export function snapshotFormState(original: Element, clone: Element) {
  const live = [...original.querySelectorAll(FORM_CONTROLS)];
  const copies = [...clone.querySelectorAll(FORM_CONTROLS)];
  if (live.length !== copies.length) return;
  live.forEach((el, i) => {
    const copy = copies[i];
    if (el instanceof HTMLSelectElement) {
      const options = [...copy.querySelectorAll("option")];
      [...el.options].forEach((option, j) => options[j]?.toggleAttribute("selected", option.selected));
    } else if (isToggle(el)) {
      copy.toggleAttribute("checked", el.checked);
    } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      copy.setAttribute("value", el.value);
    }
  });
}

/** Nhãn của một control: <label for=id> hoặc <label> bọc nó. */
function labelOf(root: Element, control: Element): Element | null {
  const id = control.getAttribute("id");
  const byFor = id ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return byFor ?? control.closest("label");
}

function strongParagraph(doc: Document, value: string): HTMLParagraphElement {
  const p = doc.createElement("p");
  const strong = doc.createElement("strong");
  strong.textContent = value;
  p.append(strong);
  return p;
}

/** Danh sách lựa chọn: "◉" là mục đang chọn, "○" là mục còn lại. */
function choiceList(doc: Document, items: Array<{ label: string; selected: boolean }>): HTMLUListElement {
  const ul = doc.createElement("ul");
  for (const { label, selected } of items) {
    const li = doc.createElement("li");
    li.textContent = `${selected ? "◉" : "○"} ${label}`;
    ul.append(li);
  }
  return ul;
}

/**
 * Form tương tác (trang "composer", "configurator"…) -> Markdown đọc được:
 * - <select>: danh sách mọi option, đánh dấu option đang chọn;
 * - checkbox: task list GFM `- [x] Nhãn` (mỗi mục một dòng thay vì các <label> inline dính nhau);
 * - radio: danh sách "◉/○ Nhãn" như <select>;
 * - ô nhập chữ: giá trị đã gõ, hoặc placeholder in nghiêng;
 * - <legend> và nhãn của control -> dòng in đậm.
 * Gọi sau `snapshotFormState`. Checkbox được giữ lại dạng `li > input` để plugin GFM của Turndown sinh "[x]".
 */
export function normalizeForms(root: Element) {
  const doc = root.ownerDocument;

  for (const legend of root.querySelectorAll("legend")) {
    const title = text(legend);
    if (title) legend.replaceWith(strongParagraph(doc, title));
    else legend.remove();
  }

  for (const select of [...root.querySelectorAll("select")]) {
    const items = [...select.querySelectorAll("option")]
      .map((option) => ({ label: text(option), selected: option.hasAttribute("selected") }))
      .filter((item) => item.label);
    if (items.length && !items.some((item) => item.selected)) items[0].selected = true;
    const label = labelOf(root, select);
    if (label && !label.contains(select)) label.replaceWith(strongParagraph(doc, text(label)));
    select.replaceWith(items.length ? choiceList(doc, items) : doc.createTextNode(""));
  }

  for (const field of [...root.querySelectorAll("input, textarea")]) {
    if (isToggle(field)) continue;
    const type = field.getAttribute("type")?.toLowerCase() ?? "text";
    if (field instanceof HTMLInputElement && !["text", "search", "email", "url", "tel", "number", ""].includes(type)) {
      continue; // hidden, submit, file… — không phải nội dung, ALWAYS_REMOVE sẽ bỏ
    }
    const value = (field.getAttribute("value") ?? field.textContent ?? "").trim();
    const placeholder = (field.getAttribute("placeholder") ?? "").trim();
    const label = labelOf(root, field);
    if (label && !label.contains(field)) label.replaceWith(strongParagraph(doc, text(label)));
    const p = doc.createElement("p");
    if (value) {
      const code = doc.createElement("code");
      code.textContent = value;
      p.append(code);
    } else if (placeholder) {
      const em = doc.createElement("em");
      em.textContent = placeholder;
      p.append(em);
    }
    field.replaceWith(p);
  }

  // Gom các checkbox/radio liền nhau (cùng cha) thành một danh sách.
  const toggles = [...root.querySelectorAll("input")].filter(isToggle);
  const groups = new Map<Element, Array<{ anchor: Element; input: HTMLInputElement; label: string }>>();
  for (const input of toggles) {
    const label = labelOf(root, input);
    const anchor = label && label.contains(input) ? label : input;
    let caption = label ? text(label) : "";
    if (!caption) {
      // <input id=x><label for=x>…</label> đứng tách nhau, hoặc chữ nằm ngay sau input.
      caption = text(input.nextElementSibling?.tagName === "LABEL" ? input.nextElementSibling : null);
      if (!caption && input.nextSibling?.nodeType === Node.TEXT_NODE) caption = (input.nextSibling.textContent ?? "").trim();
    }
    if (label && !label.contains(input)) label.remove();
    // Task list đã có sẵn (li > input): plugin GFM tự xử lý, chỉ cần giữ trạng thái.
    if (anchor === input && input.parentElement?.tagName === "LI") continue;
    const parent = anchor.parentElement;
    if (!parent) continue;
    const list = groups.get(parent) ?? [];
    list.push({ anchor, input, label: caption });
    groups.set(parent, list);
  }

  for (const items of groups.values()) {
    const radio = items.every(({ input }) => input.type === "radio");
    let list: HTMLUListElement;
    if (radio) {
      list = choiceList(doc, items.map(({ input, label }) => ({ label, selected: input.hasAttribute("checked") })));
    } else {
      list = doc.createElement("ul");
      for (const { input, label } of items) {
        const li = doc.createElement("li");
        const box = doc.createElement("input");
        box.type = "checkbox";
        box.toggleAttribute("checked", input.hasAttribute("checked"));
        li.append(box, label);
        list.append(li);
      }
    }
    items[0].anchor.replaceWith(list);
    for (const { anchor } of items.slice(1)) anchor.remove();
  }
}

/** Đường dẫn tương đối -> tuyệt đối theo trang gốc; ảnh lazy-load lấy từ data-src. */
export function absolutizeUrls(root: Element) {
  for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = a.getAttribute("href")!;
    if (!href.startsWith("#") && !/^(javascript|mailto|tel):/i.test(href)) a.setAttribute("href", a.href);
  }
  for (const img of root.querySelectorAll<HTMLImageElement>("img")) {
    const src = img.getAttribute("data-src") ?? img.getAttribute("src");
    if (src) {
      try {
        img.setAttribute("src", new URL(src, img.baseURI).href);
      } catch {
        /* giữ nguyên */
      }
    }
    img.removeAttribute("srcset");
  }
}

export { text };

/** Thuộc tính trình bày SVG được kế thừa: chỉ ghi khi khác phần tử cha. */
const SVG_INHERITED = [
  "color",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "paint-order",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "letter-spacing",
  "word-spacing",
  "text-anchor",
  "dominant-baseline",
  "visibility",
  "marker-start",
  "marker-mid",
  "marker-end",
] as const;

/** Không kế thừa: chỉ ghi khi khác giá trị mặc định. */
const SVG_OWN: Record<string, string> = { opacity: "1", display: "inline", "stop-color": "rgb(0, 0, 0)", "stop-opacity": "1" };

/** SVG nhỏ hơn ngưỡng này (px) coi là icon, không giữ. */
const MIN_SVG_SIZE = 48;

/** Kích thước SVG: kích thước đang hiển thị, hoặc width/height/viewBox khi đang bị ẩn (vd. tab chưa mở). */
function svgSize(svg: SVGSVGElement): { width: number; height: number } {
  const rect = svg.getBoundingClientRect();
  if (rect.width && rect.height) return { width: Math.round(rect.width), height: Math.round(rect.height) };
  const vb = svg.viewBox.baseVal;
  const width = Number.parseFloat(svg.getAttribute("width") ?? "") || vb?.width || 0;
  const height = Number.parseFloat(svg.getAttribute("height") ?? "") || vb?.height || 0;
  return { width: Math.round(width), height: Math.round(height) };
}

/** url("https://trang/#id") -> url(#id): trong data URI chỉ tham chiếu nội bộ mới dùng được. */
const localUrl = (value: string) => value.replace(/url\((["']?)[^#)"']*(#[^)"']+)\1\)/g, "url($2)");

/**
 * Sơ đồ SVG inline -> <img src="data:image/svg+xml…">, để Turndown giữ được dạng ảnh Markdown.
 * SVG của trang thường lấy màu/font từ CSS ngoài (class, biến CSS) nên khi tách ra sẽ mất style:
 * ghi computed style của từng phần tử (bản thật trên trang) vào thuộc tính style của bản clone.
 * Bỏ qua icon (aria-hidden, nhỏ hơn MIN_SVG_SIZE), SVG lồng nhau và diagram Mermaid (xử lý riêng).
 * Gọi ngay sau khi clone, trước mọi bước xoá phần tử, để ghép cặp được theo thứ tự.
 */
export function inlineSvgImages(original: Element, clone: Element) {
  const live = [...original.querySelectorAll("svg")];
  const copies = [...clone.querySelectorAll("svg")];
  if (live.length !== copies.length) return;
  const doc = clone.ownerDocument;

  live.forEach((svg, i) => {
    if (svg.parentElement?.closest("svg") || svg.closest(".mermaid, [aria-hidden='true']")) return;
    const { width, height } = svgSize(svg);
    if (width < MIN_SVG_SIZE || height < MIN_SVG_SIZE) return;

    const copy = copies[i];
    const liveEls = [svg, ...svg.querySelectorAll("*")];
    const copyEls = [copy, ...copy.querySelectorAll("*")];
    if (liveEls.length !== copyEls.length) return;

    const computed = new Map<Element, CSSStyleDeclaration>();
    liveEls.forEach((el, j) => {
      const style = getComputedStyle(el);
      computed.set(el, style);
      const parent = el === svg ? undefined : computed.get(el.parentElement!);
      const decls: string[] = [];
      for (const prop of SVG_INHERITED) {
        const value = style.getPropertyValue(prop);
        if (value && value !== parent?.getPropertyValue(prop)) decls.push(`${prop}:${localUrl(value)}`);
      }
      for (const [prop, initial] of Object.entries(SVG_OWN)) {
        const value = style.getPropertyValue(prop);
        if (value && value !== initial) decls.push(`${prop}:${value}`);
      }
      const target = copyEls[j];
      if (decls.length) target.setAttribute("style", decls.join(";"));
      else target.removeAttribute("style");
    });

    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", String(width));
    copy.setAttribute("height", String(height));
    copy.removeAttribute("class");
    for (const el of copy.querySelectorAll("script, foreignObject")) el.remove();

    const xml = new XMLSerializer().serializeToString(copy);
    const bytes = new TextEncoder().encode(xml);
    let binary = "";
    for (let k = 0; k < bytes.length; k += 0x8000) binary += String.fromCharCode(...bytes.subarray(k, k + 0x8000));

    const img = doc.createElement("img");
    img.setAttribute("src", `data:image/svg+xml;base64,${btoa(binary)}`);
    const alt = text(svg.querySelector(":scope > title")) || svg.getAttribute("aria-label") || "";
    img.setAttribute("alt", alt);
    copy.replaceWith(img);
  });
}
