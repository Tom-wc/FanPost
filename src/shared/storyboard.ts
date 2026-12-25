export type MotionId = "push-in" | "pull-out" | "pan-left" | "pan-right" | "pan-up" | "pan-down" | "still";
export type TransitionId = "auto" | "fade" | "dissolve" | "slideleft" | "slideup" | "wipeleft" | "circleopen" | "smoothleft" | "none";
export type SubtitleStyleId = "bold" | "clean" | "box" | "highlight";
export type FilmKindId = "talk" | "list" | "product" | "knowledge" | "story" | "news" | "compare";

export const MOTIONS: MotionId[] = ["push-in", "pull-out", "pan-left", "pan-right", "pan-up", "pan-down", "still"];
export const MOTION_NAMES: Record<MotionId, string> = {
  "push-in": "推近",
  "pull-out": "拉远",
  "pan-left": "左移",
  "pan-right": "右移",
  "pan-up": "上移",
  "pan-down": "下移",
  still: "静止",
};

export interface FilmKind {
  id: FilmKindId;
  name: string;
  desc: string;
  structure: string;
  hook: string;
  shotSeconds: number;
  transition: TransitionId;
  subtitle: SubtitleStyleId;
  motions: MotionId[];
}

export const FILM_KINDS: FilmKind[] = [
  { id: "talk", name: "口播讲解", desc: "一个观点讲透", structure: "抛观点 → 讲原因 → 给做法 → 一句话总结 + 引导关注", hook: "第一句直接说结论或反常识的观点", shotSeconds: 4, transition: "auto", subtitle: "bold", motions: ["push-in", "still", "pull-out", "pan-right"] },
  { id: "list", name: "清单盘点", desc: "N 个方法 / N 个坑", structure: "开头报数量 → 每一条单独一个镜头，台词以「第一」「第二」开头 → 最后一句总结", hook: "第一句说清有几条、看完能得到什么", shotSeconds: 3.5, transition: "auto", subtitle: "highlight", motions: ["push-in", "pan-left", "pan-right", "pull-out"] },
  { id: "product", name: "产品种草", desc: "痛点 → 卖点 → 场景", structure: "说痛点 → 产品出场 → 三个卖点各一镜 → 使用场景 → 行动号召", hook: "第一句戳中一个具体痛点", shotSeconds: 3, transition: "slideup", subtitle: "highlight", motions: ["push-in", "pan-up", "pull-out", "pan-right"] },
  { id: "knowledge", name: "知识科普", desc: "问题 → 误区 → 正解", structure: "提问题 → 常见误区 → 正确解释 → 举一个例子 → 一句话记住", hook: "第一句提一个大家都好奇的问题", shotSeconds: 4.5, transition: "auto", subtitle: "box", motions: ["still", "push-in", "pan-right", "pull-out"] },
  { id: "story", name: "故事情感", desc: "场景 → 冲突 → 转折", structure: "交代场景 → 出现冲突 → 转折 → 结尾一句感悟", hook: "第一句把人带进一个具体场景", shotSeconds: 5, transition: "auto", subtitle: "clean", motions: ["pull-out", "pan-left", "push-in", "still"] },
  { id: "news", name: "新闻快讯", desc: "事件 → 背景 → 影响", structure: "一句话讲事件 → 背景 → 影响 → 值得关注的点", hook: "第一句讲清发生了什么", shotSeconds: 3, transition: "wipeleft", subtitle: "box", motions: ["push-in", "still", "pan-right", "pan-left"] },
  { id: "compare", name: "前后对比", desc: "之前 → 做法 → 之后", structure: "之前的样子 → 问题在哪 → 怎么改 → 之后的样子 → 对比总结", hook: "第一句把前后反差说出来", shotSeconds: 4, transition: "circleopen", subtitle: "highlight", motions: ["pan-left", "push-in", "pan-right", "pull-out"] },
];

export function filmKind(id: string): FilmKind {
  return FILM_KINDS.find((k) => k.id === id) ?? FILM_KINDS[0];
}

export interface Shot {
  line: string;
  visual: string;
  motion: MotionId;
  emphasis?: string;
  jump?: boolean;
}

export interface Storyboard {
  kind: FilmKindId;
  title: string;
  topics: string[];
  cover: string;
  look?: string;
  shots: Shot[];
}

const SENTENCE_RE = /[^。！？!?；;…\n]+[。！？!?；;…]*/gu;

export function scriptSentences(text: string): string[] {
  return (String(text ?? "").replace(/\r/g, "").match(SENTENCE_RE) ?? []).map((s) => s.trim()).filter(Boolean);
}

export interface ShotSpan {
  start: number;
  end: number;
}

export const SHOT_GAP_SECONDS = 0.25;

export function spansFromDurations(durations: number[], gap = SHOT_GAP_SECONDS): ShotSpan[] {
  let cursor = 0;
  return durations.map((d, i) => {
    const start = Math.round(cursor * 1000) / 1000;
    cursor += Math.max(0, d) + (i < durations.length - 1 ? gap : 0);
    return { start, end: Math.round(cursor * 1000) / 1000 };
  });
}
