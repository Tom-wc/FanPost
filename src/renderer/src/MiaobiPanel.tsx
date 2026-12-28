import { useState } from "react";
import { Alert, Button, Input, Segmented, Select, Switch, Tag, message } from "antd";
import { BulbOutlined, EditOutlined, StopOutlined } from "@ant-design/icons";
import { articleHtml, LENGTHS, type MiaobiArticle, type MiaobiLength, type MiaobiMode } from "../../shared/miaobi";
import { miaobiImageSlots } from "../../shared/miaobi-images";
import { aiStyleText, HOT_AI_STYLES } from "../../shared/hot-ai-image";
import type { ImageSlot } from "../../shared/image-studio";
import { machineTone, type ToneReport } from "../../shared/miaobi-tone";
import { BLANK_MP, type MpDraft, type MpDraftInput } from "../../shared/mp-drafts";
import type { ContentSource } from "../../shared/copy-check";
import { MiaobiIdeas } from "./MiaobiIdeas";
import { MiaobiStylePicker } from "./MiaobiStyles";
import { miaobiErrText, useMiaobiRun } from "./useMiaobiRun";
import { useAiStyle } from "./ai-style";
import { HelpLink } from "./Tutorial";

interface MiaobiPanelProps {
  drafts: MpDraft[];
  onCreated: (input: MpDraftInput, note: string, imageSlots?: ImageSlot[]) => Promise<void>;
}

const MODES: { value: MiaobiMode; label: string; tip: string }[] = [
  { value: "write", label: "一键成文", tip: "给一个主题，写出带标题、摘要和小标题的整篇文章" },
  { value: "remake", label: "爆文复刻", tip: "贴一篇爆文，学它的结构和节奏，换例子换说法写一篇新的" },
  { value: "humanize", label: "去机器味", tip: "把读起来像机器写的文章改得更像真人，原意和结构不变" },
];
const TONE_TEXT: Record<ToneReport["level"], { color: string; text: string }> = {
  low: { color: "success", text: "机器味低" },
  mid: { color: "warning", text: "机器味中" },
  high: { color: "error", text: "机器味高" },
};
const TONE_HITS_SHOWN = 5;

function ToneLine({ text }: { text: string }) {
  if (!text.trim()) return null;
  const r = machineTone(text);
  const hits = r.hits.slice(0, TONE_HITS_SHOWN).map((h) => h.phrase.replace(/，$/, "") + (h.count > 1 ? " ×" + h.count : "")).join("、");
  return <div className="miaobi-tone"><Tag color={TONE_TEXT[r.level].color}>{TONE_TEXT[r.level].text}</Tag>{hits && <span className="muted">套话：{hits}</span>}</div>;
}

function toInput(a: MiaobiArticle, source?: ContentSource): MpDraftInput {
  return { ...BLANK_MP, title: a.title, digest: a.digest, text: a.text, html: articleHtml(a.body), ...(source ? { source } : {}) };
}

export function MiaobiPanel({ drafts, onCreated }: MiaobiPanelProps) {
  const [mode, setMode] = useState<MiaobiMode>("write");
  const [topic, setTopic] = useState("");
  const [reference, setReference] = useState("");
  const [url, setUrl] = useState("");
  const [source, setSource] = useState<ContentSource>();
  const [grabbing, setGrabbing] = useState(false);
  const [length, setLength] = useState<MiaobiLength>("medium");
  const [styleId, setStyleId] = useState("");
  const [ideas, setIdeas] = useState(false);
  const [withImages, setWithImages] = useState(true);
  const [aiStyle, changeAiStyle] = useAiStyle();
  const [preparing, setPreparing] = useState(false);
  const { live, running, error, setError, run, stop } = useMiaobiRun();

  const grab = async () => {
    setGrabbing(true);
    try {
      const g = await window.fanpost.miaobiGrab(url.trim());
      setReference(g.text);
      setSource({ url: g.url, title: g.title, text: g.text });
      message.success("已取到原文「" + g.title + "」，" + Array.from(g.text).length + " 字");
    } catch (e) {
      message.error(miaobiErrText(e));
    } finally {
      setGrabbing(false);
    }
  };

  const slotsFor = async (article: MiaobiArticle): Promise<ImageSlot[]> => {
    try {
      return await window.fanpost.miaobiImageSlots({ title: article.title, body: article.body, topic, aiStyle });
    } catch {
      return miaobiImageSlots({ title: article.title, body: article.body, topic, style: aiStyleText(aiStyle.id, aiStyle.custom) });
    }
  };

  const start = async () => {
    const article = await run({ mode, topic, length, styleId, reference });
    if (!article) return;
    const tone = TONE_TEXT[machineTone(article.text).level].text;
    const note = mode === "humanize" ? "原文没动，改好的存成了新文章" : "已存成新文章";
    let slots: ImageSlot[] = [];
    if (withImages) {
      setPreparing(true);
      try {
        slots = await slotsFor(article);
      } finally {
        setPreparing(false);
      }
    }
    const imageTip = slots.length ? "，已按文章准备好 " + slots.length + " 张配图提示词" : "";
    await onCreated(toInput(article, mode === "remake" ? source : undefined), note + "（" + tone + "）" + imageTip + "，接着排版、配封面，再存到公众号", slots);
  };

  const ready = mode === "write" ? Boolean(topic.trim()) : Boolean(reference.trim());
  return (
    <section className="panel miaobi">
      <div className="miaobi-head">
        <Segmented value={mode} onChange={(v) => { setMode(v as MiaobiMode); setError(""); }} options={MODES.map((m) => ({ value: m.value, label: m.label }))} />
        <span className="muted">{MODES.find((m) => m.value === mode)?.tip}</span>
        <HelpLink topic="miaobi" label="使用说明" />
      </div>
      {mode === "write" && (
        <div className="miaobi-fields">
          <label className="miaobi-label">主题</label>
          <div className="miaobi-row">
            <Input placeholder="例如：下班后的两小时，怎么用才不虚度" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} />
            <Button icon={<BulbOutlined />} onClick={() => setIdeas(true)}>找灵感</Button>
          </div>
          <label className="miaobi-label">参考素材（可选）</label>
          <Input.TextArea placeholder="贴上你的经历、数据、笔记或想法，会优先用这些内容来写" autoSize={{ minRows: 3, maxRows: 8 }} value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      )}
      {mode === "remake" && (
        <div className="miaobi-fields">
          <label className="miaobi-label">参考文章</label>
          <Input.Search placeholder="粘贴公众号或网页文章链接" value={url} onChange={(e) => setUrl(e.target.value)} enterButton="取原文" loading={grabbing} onSearch={() => url.trim() && void grab()} />
          <Input.TextArea placeholder="取到的原文会显示在这里，也可以直接粘贴原文" autoSize={{ minRows: 3, maxRows: 8 }} value={reference} onChange={(e) => { setReference(e.target.value); if (source && e.target.value !== source.text) setSource(undefined); }} />
          <label className="miaobi-label">换个主题（可选）</label>
          <Input placeholder="不填就沿用原文主题，换角度、换例子重写" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} />
        </div>
      )}
      {mode === "humanize" && (
        <div className="miaobi-fields">
          <label className="miaobi-label">要改的文章</label>
          <Select placeholder="从文章列表里选一篇" value={undefined} onChange={(id: string) => setReference(drafts.find((d) => d.id === id)?.text ?? "")} options={drafts.filter((d) => d.text.trim()).map((d) => ({ value: d.id, label: d.title || "未命名" }))} />
          <Input.TextArea placeholder="或者直接粘贴原文" autoSize={{ minRows: 4, maxRows: 10 }} value={reference} onChange={(e) => setReference(e.target.value)} />
          <ToneLine text={reference} />
        </div>
      )}
      <div className="miaobi-options">
        <div><label className="miaobi-label">写作风格</label><MiaobiStylePicker value={styleId} onChange={setStyleId} /></div>
        {mode !== "humanize" && (
          <div><label className="miaobi-label">篇幅</label><Segmented value={length} onChange={(v) => setLength(v as MiaobiLength)} options={(Object.keys(LENGTHS) as MiaobiLength[]).map((k) => ({ value: k, label: LENGTHS[k].label + " " + LENGTHS[k].min + "–" + LENGTHS[k].max + " 字" }))} /></div>
        )}
        <div>
          <label className="miaobi-label">配图风格</label>
          <div className="miaobi-ai">
            <Select size="small" value={aiStyle.id} disabled={!withImages} style={{ width: 112 }} options={HOT_AI_STYLES.map((s) => ({ value: s.id, label: s.label }))} onChange={(id) => changeAiStyle({ id })} />
            {aiStyle.id === "custom" && <Input size="small" disabled={!withImages} style={{ width: 220 }} maxLength={60} placeholder="写你想要的风格，例如：水墨国风、胶片质感、赛博朋克" value={aiStyle.custom} onChange={(e) => changeAiStyle({ custom: e.target.value })} />}
          </div>
        </div>
      </div>
      <div className="miaobi-actions">
        {running ? <Button danger icon={<StopOutlined />} onClick={stop}>停止</Button> : <Button type="primary" size="large" icon={<EditOutlined />} loading={preparing} disabled={!ready} onClick={() => void start()}>{preparing ? "正在准备配图…" : "开始写"}</Button>}
        <span className="miaobi-image-opt"><Switch size="small" checked={withImages} onChange={setWithImages} aria-label="写完自动准备配图" /><span>写完自动准备配图（封面 + 小标题配图，按文章写好画面描述，打开编辑器后可直接生成）</span></span>
        <span className="muted">用「设置 → 模型」里选中的模型来写，写完自动存成新文章并打开编辑器。</span>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
      {(running || live) && <pre className="miaobi-live" aria-live="polite">{live || "正在构思…"}</pre>}
      <MiaobiIdeas open={ideas} onClose={() => setIdeas(false)} onPick={(t) => { setTopic(t); setIdeas(false); }} />
    </section>
  );
}
