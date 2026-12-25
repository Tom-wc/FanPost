import { useEffect, useState } from "react";
import { Alert, AutoComplete, Button, Image, Input, InputNumber, Modal, Tag, Tooltip, message } from "antd";
import {
  CopyOutlined,
  DeleteOutlined,
  ImportOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  ThunderboltOutlined,
  PictureOutlined,
} from "@ant-design/icons";
import {
  DEFAULT_IMAGE_SIZE,
  IMAGE_SIZE_OPTIONS,
  IMAGE_SLOT_MAX,
  blankSlot,
  exportImageSettings,
  importImageSettings,
  normalizeSlots,
  parseImageSize,
  validateSlots,
  type ImageSlot,
} from "../../shared/image-studio";
import { HelpLink } from "./Tutorial";

interface ResultItem {
  data: string;
  prompt: string;
  size: string;
  sizeValue?: string;
  file?: string;
}

interface ImageStudioProps {
  open: boolean;
  onClose: () => void;
  onInsert?: (files: string[]) => void;
  onCover?: (file: string) => void;
  insertLabel?: string;
  initialSlots?: ImageSlot[];
}

const SIZE_OPTIONS = IMAGE_SIZE_OPTIONS.map((o) => ({ value: o.value, label: o.label }));
const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function SlotRow({
  slot,
  index,
  total,
  onChange,
  onRemove,
}: {
  slot: ImageSlot;
  index: number;
  total: number;
  onChange: (next: ImageSlot) => void;
  onRemove: () => void;
}) {
  const sizeOk = !!parseImageSize(slot.size);
  return (
    <div className="istudio-row">
      <span className="istudio-no num">{index + 1}</span>
      <Input.TextArea
        value={slot.prompt}
        onChange={(e) => onChange({ ...slot, prompt: e.target.value })}
        placeholder="这一张画什么，比如：雨夜霓虹街道，行人撑伞，电影感"
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={2000}
      />
      <div className="istudio-row-side">
        <AutoComplete
          value={slot.size}
          options={SIZE_OPTIONS}
          onChange={(v) => onChange({ ...slot, size: v })}
          placeholder="宽x高"
          status={sizeOk ? undefined : "error"}
          style={{ width: 190 }}
        />
        <Tooltip title={total <= 1 ? "至少留一张" : "删掉这一张"}>
          <Button type="text" danger disabled={total <= 1} icon={<DeleteOutlined />} aria-label="删掉这一张" onClick={onRemove} />
        </Tooltip>
      </div>
    </div>
  );
}

function ImportPane({ onApply, onClose }: { onApply: (slots: ImageSlot[]) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const apply = (raw: string) => {
    const r = importImageSettings(raw);
    if (r.error) return setError(r.error);
    setError("");
    onApply(r.slots);
  };
  const readFile = (file: File | undefined) => {
    if (!file) return;
    void file.text().then((t) => { setText(t); apply(t); }).catch((e) => setError(errText(e)));
  };
  return (
    <div className="istudio-import">
      <p className="muted">
        每行一条：<code>提示词 | 尺寸</code>，尺寸可不写（默认 {DEFAULT_IMAGE_SIZE}）；也可以直接贴 JSON：<code>{'[{"prompt":"…","size":"1024x1536"}]'}</code>。一次最多 {IMAGE_SLOT_MAX} 张。
      </p>
      <Input.TextArea
        value={text}
        onChange={(e) => { setText(e.target.value); setError(""); }}
        autoSize={{ minRows: 5, maxRows: 12 }}
        placeholder={"1. 雨夜霓虹街道，行人撑伞 | 1024x1536\n2. 咖啡馆一角，暖光 | 1280x720\n3. 900x383 | 城市天际线，清晨"}
      />
      {error && <Alert type="error" showIcon message={error} />}
      <div className="istudio-import-actions">
        <Button type="primary" icon={<ImportOutlined />} onClick={() => apply(text)}>用这份设定</Button>
        <label className="istudio-file">
          <input type="file" accept=".json,.txt,application/json,text/plain" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
          <span>从文件导入</span>
        </label>
        <Button onClick={onClose}>收起</Button>
      </div>
    </div>
  );
}

function ResultCard({ item, regenerating, disabled, onInsert, onCover, onExport, onRegenerate }: { item: ResultItem; regenerating?: boolean; disabled?: boolean; onInsert?: (file: string) => void; onCover?: (file: string) => void; onExport: (item: ResultItem) => void; onRegenerate?: () => void }) {
  const ready = !!item.file;
  return (
    <div className="istudio-card">
      <Image src={item.data} alt={item.prompt} width="100%" />
      <div className="istudio-card-meta">
        <span className="istudio-card-size num">{item.size}</span>
        <Tooltip title={item.prompt}><span className="istudio-card-prompt">{item.prompt}</span></Tooltip>
      </div>
      <div className="istudio-card-actions">
        {onInsert && <Button size="small" type="primary" icon={<PictureOutlined />} disabled={!ready} onClick={() => item.file && onInsert(item.file)}>插入正文</Button>}
        {onCover && <Button size="small" disabled={!ready} onClick={() => item.file && onCover(item.file)}>设为封面</Button>}
        {onRegenerate && <Button size="small" icon={<ReloadOutlined />} loading={regenerating} disabled={disabled} onClick={onRegenerate}>重新生成</Button>}
        <Button size="small" icon={<SaveOutlined />} disabled={!ready} onClick={() => onExport(item)}>存到本地</Button>
      </div>
    </div>
  );
}

export function ImageStudio({ open, onClose, onInsert, onCover, insertLabel = "插入正文", initialSlots }: ImageStudioProps) {
  const [slots, setSlots] = useState<ImageSlot[]>(() => normalizeSlots(initialSlots));
  const [importing, setImporting] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState<ResultItem[]>([]);
  const [failed, setFailed] = useState<Array<{ prompt: string; error: string }>>([]);
  const [regen, setRegen] = useState<number | null>(null);
  const busy = running || regen !== null;
  const initialKey = JSON.stringify(initialSlots ?? []);

  useEffect(() => {
    if (open) return;
    setImporting(false);
    setError("");
  }, [open]);

  useEffect(() => {
    if (!open || initialKey === "[]") return;
    setSlots(normalizeSlots(initialSlots));
    setResults([]);
    setFailed([]);
    setError("");
  }, [open, initialKey]);

  const resize = (n: number) => setSlots((list) => {
    const count = Math.max(1, Math.min(IMAGE_SLOT_MAX, Math.round(n) || 1));
    if (count <= list.length) return list.slice(0, count);
    return [...list, ...Array.from({ length: count - list.length }, () => blankSlot(list[list.length - 1]?.size || DEFAULT_IMAGE_SIZE))];
  });
  const update = (i: number, next: ImageSlot) => setSlots((list) => list.map((s, n) => (n === i ? next : s)));
  const remove = (i: number) => setSlots((list) => (list.length <= 1 ? list : list.filter((_, n) => n !== i)));
  const applyImport = (next: ImageSlot[]) => { setSlots(next); setImporting(false); setError(""); message.success("已导入 " + next.length + " 张的设定"); };
  const copySettings = async () => {
    try {
      await navigator.clipboard.writeText(exportImageSettings(slots));
      message.success("已复制当前设定，发给别人或存起来都行");
    } catch (e) {
      message.error("复制失败：" + errText(e));
    }
  };
  const generate = async () => {
    const bad = validateSlots(slots);
    if (bad) return setError(bad);
    setError("");
    setRunning(true);
    setFailed([]);
    setResults([]);
    setProgress("正在生成 " + slots.length + " 张…");
    try {
      const r = await window.fanpost.generateImageBatch({ slots: slots.map((s) => ({ prompt: s.prompt.trim(), size: s.size })) });
      if (r.error && !r.results.length) return setError(r.error);
      const out: ResultItem[] = [];
      const bads: Array<{ prompt: string; error: string }> = [];
      for (const one of r.results) {
        if (!one.ok || !one.images.length) {
          bads.push({ prompt: one.prompt, error: one.error || "没出图" });
          continue;
        }
        for (const data of one.images) {
          const saved = await window.fanpost.saveImageFile({ data });
          out.push({ data, prompt: one.prompt, size: one.size || "默认尺寸", ...(one.size ? { sizeValue: one.size } : {}), ...(saved.ok && saved.path ? { file: saved.path } : {}) });
        }
      }
      setResults(out);
      setFailed(bads);
      setProgress("");
      if (out.length) message.success("生成好了 " + out.length + " 张" + (bads.length ? "，" + bads.length + " 张没出来" : ""));
      else if (bads.length) setError("这次没出图：" + bads[0].error);
    } catch (e) {
      setError(errText(e));
    } finally {
      setRunning(false);
      setProgress("");
    }
  };
  const regenerate = async (index: number) => {
    const item = results[index];
    if (!item || busy) return;
    setRegen(index);
    try {
      const r = await window.fanpost.generateImageBatch({ slots: [{ prompt: item.prompt, ...(item.sizeValue ? { size: item.sizeValue } : {}) }] });
      const one = r.results[0];
      if (!one || !one.ok || !one.images.length) return message.error("重新生成失败：" + (one?.error || r.error || "没出图"));
      const data = one.images[0];
      const saved = await window.fanpost.saveImageFile({ data });
      setResults((list) => list.map((x, i) => (i === index ? { data, prompt: item.prompt, size: item.size, ...(item.sizeValue ? { sizeValue: item.sizeValue } : {}), ...(saved.ok && saved.path ? { file: saved.path } : {}) } : x)));
      if (saved.ok && saved.path) message.success("重新生成好了");
      else message.warning("新图生成好了，但没能存到本地：" + (saved.error || "未知原因"));
    } catch (e) {
      message.error("重新生成失败：" + errText(e));
    } finally {
      setRegen(null);
    }
  };
  const exportOne = async (item: ResultItem) => {
    const r = await window.fanpost.exportImage({ data: item.data, name: item.prompt.slice(0, 20) });
    if (r.canceled) return;
    if (r.ok) message.success("已存到 " + (r.path || "本地"));
    else message.error(r.error || "保存失败");
  };
  const insertAll = () => {
    if (!onInsert) return;
    const files = results.map((r) => r.file).filter((f): f is string => !!f);
    if (!files.length) return;
    onInsert(files);
  };
  const insertOne = (file: string) => {
    if (!onInsert) return;
    onInsert([file]);
    message.success(insertLabel + "了 1 张");
  };
  const coverOne = (file: string) => {
    if (!onCover) return;
    onCover(file);
    message.success("已设为封面");
  };
  return (
    <Modal
      title={<span><ThunderboltOutlined /> AI 生图 <HelpLink topic="image" label="使用说明" /></span>}
      open={open}
      onCancel={() => { if (!busy) onClose(); }}
      maskClosable={!busy}
      width={860}
      footer={null}
      destroyOnHidden
    >
      <div className="istudio">
        <div className="istudio-top">
          <label>
            <span className="muted">一次生成</span>
            <InputNumber min={1} max={IMAGE_SLOT_MAX} value={slots.length} disabled={busy} onChange={(v) => resize(Number(v))} />
            <span className="muted">张</span>
          </label>
          <div className="istudio-top-actions">
            <Button icon={<ImportOutlined />} disabled={busy} onClick={() => setImporting((v) => !v)}>导入设定</Button>
            <Button icon={<CopyOutlined />} disabled={busy} onClick={() => void copySettings()}>复制设定</Button>
          </div>
        </div>
        {importing && <ImportPane onApply={applyImport} onClose={() => setImporting(false)} />}
        <div className="istudio-slots">
          {slots.map((slot, i) => (
            <SlotRow key={i} slot={slot} index={i} total={slots.length} onChange={(next) => update(i, next)} onRemove={() => remove(i)} />
          ))}
        </div>
        <div className="istudio-run">
          <Button type="primary" size="large" icon={<ThunderboltOutlined />} loading={running} disabled={busy} onClick={() => void generate()}>开始生成</Button>
          <Button icon={<PlusOutlined />} disabled={busy || slots.length >= IMAGE_SLOT_MAX} onClick={() => resize(slots.length + 1)}>加一张</Button>
          <span className="muted">用「设置 → 功能设置 → 生图模型」里选中的模型；每张提示词和尺寸都可以不同。</span>
        </div>
        {running && <Alert type="info" showIcon message={progress || "正在生成…"} />}
        {error && <Alert type="error" showIcon message={error} />}
        {failed.length > 0 && (
          <Alert
            type="warning"
            showIcon
            message={failed.length + " 张没生成出来"}
            description={<ul className="istudio-fail">{failed.map((f, i) => <li key={i}><Tag>{f.prompt.slice(0, 24)}</Tag>{f.error}</li>)}</ul>}
          />
        )}
        {results.length > 0 && (
          <div className="istudio-results">
            <div className="istudio-results-head">
              <b>生成结果 {results.length} 张</b>
              {onInsert && <Button size="small" type="primary" onClick={insertAll}>{insertLabel}全部</Button>}
            </div>
            <div className="istudio-grid">
              {results.map((item, i) => (
                <ResultCard key={i} item={item} regenerating={regen === i} disabled={busy} onRegenerate={() => void regenerate(i)} onInsert={onInsert ? insertOne : undefined} onCover={onCover ? coverOne : undefined} onExport={(it) => void exportOne(it)} />
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
