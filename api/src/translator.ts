import { createRequire } from "node:module";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { splitMarkdown } from "./chunk.js";
import { config } from "./config.js";

// Trên Vercel: SDK tìm binary Claude Code qua tên package ghép động nên Vercel
// không tự đóng gói. Chỉ đường dẫn tường minh (kèm includeFiles trong vercel.json),
// và cho Claude Code ghi config vào /tmp vì thư mục home chỉ đọc.
let claudeExecutable: string | undefined;
if (process.env.VERCEL) {
  process.env.HOME = "/tmp";
  process.env.CLAUDE_CONFIG_DIR = "/tmp/.claude";
  claudeExecutable = createRequire(import.meta.url).resolve(
    "@anthropic-ai/claude-agent-sdk-linux-x64/claude",
  );
}

const SYSTEM_PROMPT = `Bạn là biên dịch viên chuyên nghiệp. Người dùng gửi nội dung một trang web dưới dạng Markdown; hãy dịch sang tiếng Việt và trả về Markdown.

Quy tắc dịch:
- Dịch tự nhiên, đúng ngữ cảnh, giữ nguyên ý nghĩa và giọng văn của bản gốc.
- Phần nào đã là tiếng Việt thì giữ nguyên.
- Giữ nguyên tên riêng, thương hiệu, email và các thuật ngữ kỹ thuật thường để nguyên trong tiếng Việt.

Giữ nguyên cấu trúc Markdown, chỉ dịch phần chữ người đọc nhìn thấy:
- Cú pháp: tiêu đề (#), danh sách, trích dẫn (>), bảng (giữ đúng số cột và dòng phân cách), đường kẻ ngang, in đậm/nghiêng, footnote, frontmatter (chỉ dịch giá trị là văn bản, không dịch key).
- Code block (\`\`\`...\`\`\`) và inline code (\`...\`): giữ nguyên hoàn toàn, kể cả comment bên trong.
- Link [chữ](url) và ảnh ![alt](url "title"): dịch phần chữ, alt và title; giữ nguyên URL. Giữ nguyên nhãn của reference link ([chữ][nhãn]) và dòng định nghĩa [nhãn]: url.
- Giữ nguyên HTML nhúng (thẻ, thuộc tính), chỉ dịch chữ hiển thị bên trong.
- Giữ nguyên dòng trống và cách xuống dòng để bố cục không đổi.

Chỉ trả về Markdown đã dịch. Không thêm lời giải thích hay ghi chú, và không bọc toàn bộ kết quả trong code block.`;

export class TranslationError extends Error {}

/** Độ dài tối đa (ký tự) của mỗi đoạn gửi đi dịch; nội dung dài hơn sẽ được cắt nhỏ. */
const MAX_CHUNK_CHARS = config.TRANSLATE_CHUNK_CHARS;
/** Số đoạn dịch song song cùng lúc. */
const CONCURRENCY = config.TRANSLATE_CONCURRENCY;

/**
 * Dịch Markdown sang tiếng Việt. Nội dung dài được cắt thành nhiều đoạn
 * (tại ranh giới khối, không cắt ngang code block/bảng), dịch song song rồi ghép lại đúng thứ tự.
 */
export async function translateToVietnamese(url: string, content: string): Promise<string> {
  const { text, restore } = protectDataUris(content);
  const chunks = splitMarkdown(text, MAX_CHUNK_CHARS);
  if (chunks.length <= 1) return restore(await translateChunk(url, text));

  const results = await mapWithConcurrency(chunks, CONCURRENCY, (chunk, i) =>
    translateChunk(url, chunk, { index: i + 1, total: chunks.length }),
  );
  return restore(results.join("\n\n"));
}

/** data: URI (vd. sơ đồ SVG inline mà extension chuyển thành ảnh). */
const DATA_URI = /data:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*(?:;base64)?,[\w+/=%.~-]+/g;

/**
 * data: URI dài hàng chục KB: tốn token và Claude dễ chép sai. Thay bằng URL ngắn trước khi dịch,
 * dịch xong thì trả lại.
 */
function protectDataUris(content: string): { text: string; restore: (translated: string) => string } {
  const uris: string[] = [];
  const text = content.replace(DATA_URI, (uri) => `https://data-uri.invalid/${uris.push(uri) - 1}`);
  const restore = (translated: string) =>
    translated.replace(/https:\/\/data-uri\.invalid\/(\d+)/g, (m, i: string) => uris[Number(i)] ?? m);
  return { text, restore };
}

async function translateChunk(
  url: string,
  content: string,
  part?: { index: number; total: number },
): Promise<string> {
  const partNote = part
    ? ` Đây là phần ${part.index}/${part.total} của trang (đã được cắt nhỏ để dịch); chỉ dịch đúng phần này, không thêm hay bỏ bớt nội dung, không tự mở/đóng code block ngoài những gì có sẵn.`
    : "";
  const prompt = `Dịch nội dung Markdown của trang ${url} bên trong thẻ <content> sang tiếng Việt.${partNote}\n\n<content>\n${content}\n</content>`;

  const stream = query({
    prompt,
    options: {
      model: config.CLAUDE_MODEL,
      systemPrompt: SYSTEM_PROMPT,
      tools: [], // chỉ cần dịch, không cho agent dùng tool nào
      maxTurns: 1,
      settingSources: [], // không đọc settings/CLAUDE.md trên máy chủ
      persistSession: false,
      pathToClaudeCodeExecutable: claudeExecutable,
    },
  });

  for await (const message of stream) {
    if (message.type !== "result") continue;
    if (message.subtype === "success" && !message.is_error) {
      return message.result.trim();
    }
    throw new TranslationError(
      `Dịch thất bại${part ? ` (phần ${part.index}/${part.total})` : ""}: ${message.subtype}`,
    );
  }
  throw new TranslationError("Agent kết thúc mà không trả kết quả");
}

/** Chạy `fn` cho từng phần tử với tối đa `limit` tác vụ đồng thời, giữ nguyên thứ tự kết quả. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
