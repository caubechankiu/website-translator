/**
 * Cắt Markdown dài thành các đoạn ≤ `maxChars` để dịch riêng lẻ rồi ghép lại.
 *
 * Ưu tiên cắt tại tiêu đề: mỗi section (từ một tiêu đề đến trước tiêu đề kế tiếp)
 * được giữ trọn trong một đoạn, nhiều section ngắn được gom chung. Chỉ khi một section
 * tự nó dài hơn `maxChars` mới cắt tiếp bên trong, tại dòng trống nằm ngoài code block,
 * nên vẫn không bao giờ cắt ngang đoạn văn, bảng, danh sách hay code block.
 * Một khối đơn lẻ dài hơn `maxChars` (vd. code block rất dài) được giữ nguyên.
 */
export function splitMarkdown(markdown: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let size = 0;

  const flush = () => {
    if (current.length) chunks.push(current.join("\n\n"));
    current = [];
    size = 0;
  };
  const add = (text: string) => {
    const extra = text.length + (current.length ? 2 : 0);
    if (current.length && size + extra > maxChars) flush();
    size += text.length + (current.length ? 2 : 0);
    current.push(text);
  };

  for (const section of splitSections(splitBlocks(markdown))) {
    const text = section.join("\n\n");
    if (text.length <= maxChars) {
      add(text); // section vừa ngưỡng: giữ trọn, không cắt bên trong
    } else {
      flush(); // section quá dài: bắt đầu đoạn mới, cắt theo khối
      for (const block of section) add(block);
      flush();
    }
  }
  flush();

  return chunks;
}

const ATX_HEADING = /^\s{0,3}#{1,6}(\s|$)/;
const SETEXT_UNDERLINE = /^\s{0,3}(=+|-+)\s*$/;

/** Khối có phải tiêu đề không (ATX `# …` hoặc setext `Tiêu đề\n===`). */
function isHeading(block: string): boolean {
  const [first, second] = block.split("\n", 2);
  return ATX_HEADING.test(first) || (second !== undefined && SETEXT_UNDERLINE.test(second) && !/^\s*[-*+]\s/.test(first));
}

/** Gom các khối thành section, mỗi section bắt đầu tại một tiêu đề. */
function splitSections(blocks: string[]): string[][] {
  const sections: string[][] = [];
  for (const block of blocks) {
    if (!sections.length || isHeading(block)) sections.push([block]);
    else sections[sections.length - 1].push(block);
  }
  return sections;
}

/** Tách thành các khối phân cách bởi dòng trống, bỏ qua dòng trống trong code block và frontmatter. */
function splitBlocks(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null; // ký tự mở fence hiện tại, vd. "```" hoặc "~~~~"
  let i = 0;

  const flush = () => {
    if (current.length) blocks.push(current.join("\n"));
    current = [];
  };

  // Frontmatter YAML/TOML ở đầu file: giữ trọn một khối.
  const fmDelim = lines[0]?.trim();
  if (fmDelim === "---" || fmDelim === "+++") {
    const end = lines.findIndex((l, idx) => idx > 0 && l.trim() === fmDelim);
    if (end > 0) {
      blocks.push(lines.slice(0, end + 1).join("\n"));
      i = end + 1;
    }
  }

  for (; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];

    if (fence) {
      current.push(line);
      // Fence đóng: cùng loại ký tự, dài ít nhất bằng fence mở, không có info string.
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
        fence = null;
      }
      continue;
    }

    if (marker) {
      fence = marker;
      current.push(line);
    } else if (line.trim() === "") {
      flush();
    } else if (ATX_HEADING.test(line)) {
      flush(); // tiêu đề luôn mở khối mới, kể cả khi dính liền đoạn văn phía trên
      current.push(line);
    } else {
      current.push(line);
    }
  }
  flush();
  return blocks;
}
