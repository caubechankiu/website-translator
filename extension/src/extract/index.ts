/**
 * Chuyển nội dung trang sang Markdown khi trang không có nút "Copy page".
 * Được inject vào tab (ISOLATED world) bằng chrome.scripting.executeScript({ files }) —
 * script chỉ đăng ký hàm lên globalThis, lần gọi executeScript thứ hai mới chạy nó.
 */
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { ADAPTERS, type Adapter } from "./adapters";
import {
  absolutizeUrls,
  flattenDetails,
  hasRenderedMermaid,
  inlineSvgImages,
  normalizeMermaid,
  normalizeForms,
  normalizePre,
  removeAll,
  snapshotFormState,
  text,
} from "./helpers";

export type ExtractResult = { markdown: string; adapter: string };

/** Phần tử không bao giờ là nội dung, bỏ với mọi framework. */
const ALWAYS_REMOVE = [
  "script",
  "style",
  "link",
  "noscript",
  "template",
  "svg",
  "button",
  // Checkbox trong <li> là task list — plugin GFM của Turndown chuyển thành "[x]"/"[ ]".
  "input:not(li > input[type=checkbox])",
  "select",
  "textarea",
  "iframe",
  ".sr-only",
  ".visually-hidden",
];

/** Chọn phần tử dài nhất trong các ứng viên của selector đầu tiên có kết quả. */
function findRoot(doc: Document, adapter: Adapter): Element | null {
  for (const selector of adapter.root) {
    const matches = [...doc.querySelectorAll(selector)];
    if (!matches.length) continue;
    return matches.reduce((a, b) => ((b.textContent?.length ?? 0) > (a.textContent?.length ?? 0) ? b : a));
  }
  return null;
}

function toMarkdown(html: Element): string {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    strongDelimiter: "**",
    hr: "---",
  });
  service.use(gfm);
  return service
    .turndown(html as HTMLElement)
    .replace(/​/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Mã nguồn Mermaid lấy từ HTML gốc của trang (bản server trả về, trước khi JS render diagram).
 * Trang tài liệu tĩnh nên request này thường trúng cache của trình duyệt.
 */
async function staticMermaidSources(adapter: Adapter): Promise<string[]> {
  try {
    const res = await fetch(location.href, { credentials: "same-origin", cache: "force-cache" });
    if (!res.ok) return [];
    const staticDoc = new DOMParser().parseFromString(await res.text(), "text/html");
    const root = findRoot(staticDoc, adapter);
    if (!root) return [];
    return [...root.querySelectorAll(".mermaid")]
      .filter((el) => !el.parentElement?.closest(".mermaid"))
      .map((el) => (el.textContent ?? "").trim());
  } catch {
    return [];
  }
}

async function extractMarkdown(): Promise<ExtractResult | null> {
  for (const adapter of ADAPTERS) {
    if (!adapter.detect(document)) continue;
    const original = findRoot(document, adapter);
    if (!original) continue;

    const root = original.cloneNode(true) as Element;
    snapshotFormState(original, root);
    inlineSvgImages(original, root);
    removeAll(root, adapter.remove);
    normalizeMermaid(root, hasRenderedMermaid(root) ? await staticMermaidSources(adapter) : []);
    adapter.normalize?.(root);
    normalizeForms(root);
    removeAll(root, ALWAYS_REMOVE);
    flattenDetails(root);
    normalizePre(root);
    absolutizeUrls(root);

    let markdown = toMarkdown(root);
    if (!markdown) continue;

    // Nhiều theme đặt h1 ngoài vùng nội dung — thêm lại tiêu đề cho bản dịch.
    if (!root.querySelector("h1")) {
      const title = adapter.title?.(document) ?? (text(document.querySelector("h1")) || document.title.trim());
      if (title) markdown = `# ${title}\n\n${markdown}`;
    }
    return { markdown, adapter: adapter.name };
  }
  return null;
}

(globalThis as { __websiteTranslatorExtract?: () => Promise<ExtractResult | null> }).__websiteTranslatorExtract =
  extractMarkdown;
