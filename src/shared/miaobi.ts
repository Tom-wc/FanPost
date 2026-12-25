import type { ChatMessage } from "./ai.ts";
import { MP_RULES } from "./mp-rules.ts";

export type MiaobiMode = "write" | "remake" | "humanize";
export type MiaobiLength = "short" | "medium" | "long";

export const LENGTHS: Record<MiaobiLength, { label: string; min: number; max: number }> = {
  short: { label: "短文", min: 800, max: 1200 },
  medium: { label: "中等", min: 1500, max: 2000 },
  long: { label: "长文", min: 2500, max: 3500 },
};

export interface MiaobiRequest {
  mode: MiaobiMode;
  topic: string;
  length: MiaobiLength;
  style?: string;
  reference?: string;
}

export interface MiaobiStyle {
  id: string;
  name: string;
  prompt: string;
  builtin: boolean;
}

export interface MiaobiArticle {
  title: string;
  digest: string;
  body: string;
  text: string;
}

export const REFERENCE_MAX = 12000;
const STYLE_NAME_MAX = 20;
const STYLE_PROMPT_MAX = 500;
const CUSTOM_STYLES_MAX = 30;

export const BUILTIN_STYLES: MiaobiStyle[] = [
  { id: "practical", name: "干货专家", prompt: "结论先行，条理清楚；每个小标题下给能直接照做的方法和一个具体例子，少用形容词。", builtin: true },
  { id: "warm", name: "温暖治愈", prompt: "用第一人称讲真实感的小故事，细节具体，语气温柔克制，结尾留一句值得收藏的话。", builtin: true },
  { id: "sharp", name: "犀利评论", prompt: "开头直接亮出立场，用事实、对比和反问推进观点，不说正确的废话。", builtin: true },
  { id: "chat", name: "朋友聊天", prompt: "像和朋友面对面聊天，多用短句和「你」，少书面语，可以有一点幽默。", builtin: true },
];

const FORMAT_RULES =
  "输出格式（严格遵守，只输出这三部分，不要任何解释）：\n" +
  "标题：一行，不超过 " + MP_RULES.titleMax + " 字，具体、有信息量或有反差，不用「震惊」「必看」「史上最」这类标题党。\n" +
  "摘要：一行，不超过 " + MP_RULES.digestMax + " 字，说清读者能得到什么。\n" +
  "正文：从下一行开始。用「## 」开头写 3 到 6 个小标题；每段 2 到 4 句，段落之间空一行；重点句用 **加粗**，全文加粗不超过 5 处；不用表格、列表符号和表情。";

const CRAFT_RULES =
  "写法：开头三句内抛出痛点、场景或反常识的观点；内容具体，有例子、场景或可操作的步骤；不编造具体的数据出处、人名和机构；结尾给一句总结或一个互动提问。\n" +
  "去掉机器腔：不用「在当今社会」「值得注意的是」「总而言之」「综上所述」「让我们」「首先……其次……最后」这类套话，少用排比和对仗。\n" +
  "合规：遵守法律法规和公众号规范，不写医疗功效、投资收益承诺，不用「最」「第一」「100%」这类绝对化用语。";

const ROLE: Record<MiaobiMode, string> = {
  write: "你是资深公众号作者，写出可以直接发布的公众号文章。",
  remake:
    "你是资深公众号作者。用户会给一篇参考文章：先在心里拆解它为什么好读（标题句式、开头钩子、小标题结构、情绪节奏、结尾方式），再用这套结构写一篇新文章。" +
    "不能照抄原文的句子、例子和小标题，要换新的例子和说法；原文里的数据和事实不要直接搬用。",
  humanize:
    "你是公众号编辑，把用户给的文章改得更像真人写的：保留原意、事实、小标题结构和篇幅，只改说法。" +
    "删掉套话，把长句拆短，加入具体场景和口语表达，减少排比和对仗；标题可以微调得更自然。",
};

const clip = (s: string, max: number) => Array.from(s.trim()).slice(0, max).join("");

function userContent(req: MiaobiRequest): string {
  const len = LENGTHS[req.length];
  const words = "（篇幅要求：正文约 " + len.min + " 到 " + len.max + " 字，这一行不要写进文章）";
  const ref = clip(req.reference ?? "", REFERENCE_MAX);
  if (req.mode === "humanize") return "（篇幅要求：和原文接近，这一行不要写进文章）\n\n原文：\n" + ref;
  if (req.mode === "remake") {
    const topic = req.topic.trim() ? "新主题：" + req.topic.trim() + "（用参考文章的结构写这个主题）" : "主题：沿用参考文章的主题，但换角度、换例子、换说法";
    return topic + "\n" + words + "\n\n参考文章：\n" + ref;
  }
  const extra = ref ? "\n\n参考素材（可以取用其中的事实和经历，不要照抄）：\n" + ref : "";
  return "主题：" + req.topic.trim() + "\n" + words + extra;
}

export function miaobiMessages(req: MiaobiRequest): ChatMessage[] {
  const style = req.style?.trim() ? "\n\n写作风格：" + req.style.trim() : "";
  return [
    { role: "system", content: ROLE[req.mode] + "\n\n" + FORMAT_RULES + "\n\n" + CRAFT_RULES + style },
    { role: "user", content: userContent(req) },
  ];
}

const FIELD = /^(标题|摘要|正文)\s*[:：]\s*(.*)$/;
const plain = (s: string) => s.replace(/^#+\s*/gm, "").replace(/\*\*/g, "");

interface Fields {
  title: string;
  digest: string;
  body: string[];
}

function splitFields(lines: string[]): Fields {
  const out: Fields = { title: "", digest: "", body: [] };
  let inBody = false;
  let pending: "title" | "digest" | "" = "";
  for (const line of lines) {
    const m = inBody ? null : line.trim().match(FIELD);
    if (m) {
      const key = m[1] === "标题" ? "title" : m[1] === "摘要" ? "digest" : "body";
      if (key === "body") inBody = true;
      if (key === "body" && m[2]) out.body.push(m[2]);
      if (key !== "body") out[key] = m[2].trim();
      pending = key !== "body" && !m[2].trim() ? key : "";
      continue;
    }
    if (pending && line.trim()) {
      out[pending] = line.trim();
      pending = "";
      continue;
    }
    if (inBody || out.title || out.digest) out.body.push(line);
  }
  return out;
}

function firstParagraph(body: string) {
  return plain(body).split(/\n\s*\n/).map((p) => p.replace(/\s+/g, "")).find(Boolean) ?? "";
}

export function parseArticle(raw: string): MiaobiArticle {
  const cleaned = raw.replace(/^\s*```[a-z]*\s*/i, "").replace(/\s*```\s*$/, "").trim();
  if (!cleaned) throw new Error("没有写出内容，换个主题或稍后再试");
  const lines = cleaned.split(/\r?\n/);
  const fields = splitFields(lines);
  let title = fields.title;
  let body = fields.body.join("\n").trim();
  if (!title) {
    const rest = body ? body.split("\n") : lines;
    const first = rest.findIndex((l) => l.trim());
    title = plain(rest[first] ?? "").trim();
    body = rest.slice(first + 1).join("\n").trim();
  }
  if (!body) throw new Error("没有写出内容，换个主题或稍后再试");
  const digest = fields.digest || firstParagraph(body);
  return { title: clip(plain(title), MP_RULES.titleMax), digest: clip(plain(digest), MP_RULES.digestMax), body, text: plain(body) };
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const H2_STYLE = "margin:24px 0 12px;font-size:18px;font-weight:bold;line-height:1.6";
const P_STYLE = "margin:0 0 12px;font-size:16px;line-height:1.8";
const inline = (s: string) => escape(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

export function articleHtml(body: string): string {
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const heading = l.match(/^#{1,6}\s*(.+)$/);
      return heading ? '<h2 style="' + H2_STYLE + '">' + inline(heading[1]) + "</h2>" : '<p style="' + P_STYLE + '">' + inline(l) + "</p>";
    })
    .join("");
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));

export function parseStyles(raw: unknown): MiaobiStyle[] {
  const builtinIds = new Set(BUILTIN_STYLES.map((s) => s.id));
  const custom = (Array.isArray(raw) ? raw : [])
    .filter(isRecord)
    .filter((s) => typeof s.id === "string" && s.id && !builtinIds.has(s.id) && typeof s.name === "string" && s.name.trim() && typeof s.prompt === "string" && s.prompt.trim())
    .slice(0, CUSTOM_STYLES_MAX)
    .map((s) => ({ id: String(s.id), name: clip(String(s.name), STYLE_NAME_MAX), prompt: clip(String(s.prompt), STYLE_PROMPT_MAX), builtin: false }));
  return [...BUILTIN_STYLES, ...custom];
}
