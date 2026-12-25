import { useEffect, useMemo, useState } from "react";
import { Alert, AutoComplete, Button, Input, Modal, Popconfirm, Select, Tag, message } from "antd";
import type { ImageProviderView } from "../../shared/ai-image";
import { IMAGE_PROVIDER_TEMPLATES, IMAGE_SIZE_OPTIONS } from "../../shared/ai-image";
import { isLocalEndpoint } from "../../shared/ai";

interface Draft extends ImageProviderView {
  apiKey: string;
}

type ProbeState = {
  state: "idle" | "testing" | "ok" | "fail";
  sig?: string;
  ms?: number;
  sample?: string;
  error?: string;
  baseUrl?: string;
};

const blank = (id: string): Draft => ({ id, name: id, baseUrl: "", model: "", apiKey: "", keyMask: "", hasKey: false });
const newId = () => "img" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const fromView = (list: ImageProviderView[]): Draft[] => list.map((p) => ({ ...p, apiKey: "" }));
const signatureOf = (d: Draft) => [d.baseUrl.trim(), d.model.trim(), d.apiKey.trim(), (d.size || "").trim()].join("|");
const sizeOptions = IMAGE_SIZE_OPTIONS.map((s) => ({ value: s, label: s }));

export function ImageSettings() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [active, setActive] = useState("");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Draft>();
  const [editorOpen, setEditorOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<ProbeState>({ state: "idle" });
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const modelOptions = useMemo(() => {
    if (!models.length) return [];
    const q = (editing?.model || "").trim().toLowerCase();
    const hit = q ? models.filter((m) => m.toLowerCase().includes(q)) : models;
    return (hit.length ? hit : models).map((m) => ({ value: m, label: m }));
  }, [models, editing?.model]);

  useEffect(() => {
    void (async () => {
      try {
        const cfg = await window.fanpost.getImageConfig();
        setDrafts(fromView(cfg.providers));
        setActive(cfg.active);
        setReady(cfg.ready);
      } catch (e) {
        setError(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const persist = async (list: Draft[], nextActive: string, note: string) => {
    setBusy(true);
    try {
      const r = await window.fanpost.saveImageConfig({
        active: nextActive,
        providers: list.map((p) => ({
          id: p.id,
          name: p.name,
          baseUrl: p.baseUrl,
          model: p.model,
          ...(p.apiKey ? { apiKey: p.apiKey } : {}),
          ...(p.size ? { size: p.size } : {}),
          ...(p.headers ? { headers: p.headers } : {}),
        })),
      });
      setDrafts(fromView(r.providers));
      setActive(r.active);
      setReady(r.ready);
      if (note) message.success(note);
      return r.ready;
    } catch (e) {
      message.error(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const runProbe = async (d: Draft): Promise<ProbeState> => {
    const sig = signatureOf(d);
    setProbe({ state: "testing", sig });
    try {
      const r = await window.fanpost.probeImage({
        id: d.id,
        name: d.name,
        baseUrl: d.baseUrl.trim(),
        model: d.model.trim(),
        size: (d.size || "").trim(),
        ...(d.apiKey.trim() ? { apiKey: d.apiKey.trim() } : {}),
      });
      const next: ProbeState = r.ok
        ? { state: "ok", sig, ms: r.ms, sample: r.sample, baseUrl: r.baseUrl }
        : { state: "fail", sig, ms: r.ms, error: r.error || "调用失败" };
      setProbe(next);
      return next;
    } catch (e) {
      const next: ProbeState = { state: "fail", sig, error: errText(e) };
      setProbe(next);
      return next;
    }
  };

  const submit = async () => {
    if (!editing) return;
    const name = editing.name.trim() || editing.id;
    const baseUrl = editing.baseUrl.trim();
    const model = editing.model.trim();
    const size = (editing.size || "").trim();
    if (!/^https?:\/\//i.test(baseUrl)) {
      message.warning("接口地址要以 http:// 或 https:// 开头");
      return;
    }
    if (!model) {
      message.warning("填一个模型名，或者点「获取列表」从服务商那里拉一份");
      return;
    }
    const next: Draft = { ...editing, name, baseUrl, model, ...(size ? { size } : { size: undefined }) };
    const origin = drafts.find((p) => p.id === next.id);
    const connChanged = !origin || origin.baseUrl !== baseUrl || origin.model !== model || (origin.size || "") !== size || next.apiKey.trim() !== "";
    if (connChanged) {
      const fresh = probe.state === "ok" && probe.sig === signatureOf(next) ? probe : await runProbe(next);
      if (fresh.state !== "ok") {
        message.error("连通没通过，没保存：" + (fresh.error || "未知原因"));
        return;
      }
      if (fresh.baseUrl && fresh.baseUrl !== baseUrl) next.baseUrl = fresh.baseUrl;
    }
    const list = drafts.some((p) => p.id === next.id) ? drafts.map((p) => (p.id === next.id ? next : p)) : [...drafts, next];
    const ok = await persist(list, active || next.id, connChanged ? "已保存，连通正常" : "已保存");
    if (ok) setEditorOpen(false);
  };

  const remove = async (id: string) => {
    const list = drafts.filter((p) => p.id !== id);
    const nextActive = active === id ? list[0]?.id || "" : active;
    await persist(list, nextActive, "已删除");
  };

  const makeActive = async (id: string) => {
    if (id === active) return;
    await persist(drafts, id, "已切换默认生图模型");
  };

  const test = async (id: string) => {
    setTesting(true);
    try {
      const r = await window.fanpost.testImage(id);
      if (r.ok) message.success("出图正常 · " + (r.model || "") + " · " + ((r.ms || 0) / 1000).toFixed(1) + " 秒");
      else message.error("出图失败：" + (r.error || "未知错误"));
    } catch (e) {
      message.error(errText(e));
    } finally {
      setTesting(false);
    }
  };

  const fetchModels = async () => {
    if (!editing) return;
    if (!/^https?:\/\//i.test(editing.baseUrl.trim())) {
      message.warning("先把接口地址填上");
      return;
    }
    setLoadingModels(true);
    try {
      const r = await window.fanpost.listImageModels({
        id: editing.id,
        baseUrl: editing.baseUrl.trim(),
        ...(editing.apiKey.trim() ? { apiKey: editing.apiKey.trim() } : {}),
      });
      if (!r.ok) {
        message.warning(r.error || "拿不到模型列表");
        return;
      }
      setModels(r.models);
      if (!r.models.length) message.info("接口是通的，但这家没返回模型列表，手动填模型名就行");
      else message.success("拿到 " + r.models.length + " 个模型，在下面点一个");
    } catch (e) {
      message.error(errText(e));
    } finally {
      setLoadingModels(false);
    }
  };

  const openEditor = (d: Draft) => {
    setEditing(d);
    setEditorOpen(true);
    setProbe({ state: "idle" });
    setModels([]);
  };

  const patch = (p: Partial<Draft>) => {
    setEditing((prev) => (prev ? { ...prev, ...p } : prev));
    setProbe((prev) => (prev.state === "testing" ? prev : { state: "idle" }));
  };

  const current = drafts.find((p) => p.id === active);
  const editingSaved = drafts.some((p) => p.id === editing?.id);
  const probingLocal = isLocalEndpoint(editing?.baseUrl || current?.baseUrl || "");
  const probeText = () => {
    if (probe.state === "testing")
      return probingLocal ? "正在生成测试图，本地工具首次要加载模型，等 1–3 分钟正常…" : "正在生成测试图，最多等 3 分钟…";
    if (probe.state === "ok") return "出图正常 · " + ((probe.ms || 0) / 1000).toFixed(1) + " 秒 · 模型回了 " + probe.sample?.length + " 字节的图";
    if (probe.state === "fail") return probe.error || "出图失败";
    return probingLocal ? "还没测过。本机工具要自己算图，保存前会先出一张，通了才存" : "还没测过。保存时会先出一张图，通了才存";
  };

  if (loading) return null;

  return (
    <div className="ai-image-card">
      <div className="ai-image-head">
        <b>生图模型</b>
        <small>单独配置：地址、Key、模型都和上面说话用的分开存、分开调，走 OpenAI 兼容的 images/generations</small>
      </div>
      {error && <Alert type="error" showIcon title={error} />}
      <div className="license-row">
        <span>当前</span>
        {current ? (
          <>
            <Tag color={ready ? "success" : "warning"}>{current.name}</Tag>
            <span className="muted num">{current.model}</span>
            {current.size ? <span className="muted num">{current.size}</span> : null}
            {current.hasKey ? <span className="muted num">{current.keyMask}</span> : <Tag>无 Key</Tag>}
          </>
        ) : (
          <Tag>未配置</Tag>
        )}
        <span className="ai-settings-head">
          {current && <Button size="small" loading={testing} onClick={() => void test(current.id)}>测试连通</Button>}
          <Button size="small" type="primary" onClick={() => openEditor(blank(newId()))}>添加模型</Button>
        </span>
      </div>

      {drafts.length > 0 && (
        <div className="ai-model-list">
          {drafts.map((p) => (
            <div key={p.id} className={"ai-model-row" + (p.id === active ? " is-active" : "")}>
              <span className="ai-model-name">
                <b>{p.name}</b>
                <em className="num">{p.model}</em>
              </span>
              <span className="ai-model-key num">{p.hasKey ? p.keyMask : "无 Key"}</span>
              <span className="ai-model-ops">
                {p.id !== active && <Button size="small" type="text" disabled={busy} onClick={() => void makeActive(p.id)}>设为默认</Button>}
                {p.id === active && <Tag bordered={false} color="blue">默认</Tag>}
                <Button size="small" type="text" onClick={() => openEditor({ ...p })}>编辑</Button>
                <Popconfirm title="删除这个生图模型？" okText="删除" cancelText="取消" onConfirm={() => void remove(p.id)}>
                  <Button size="small" type="text" danger>删除</Button>
                </Popconfirm>
              </span>
            </div>
          ))}
        </div>
      )}

      {!drafts.length && !error && (
        <p className="muted ai-settings-note">
          还没添加生图模型。点「添加模型」填一个 OpenAI 兼容的生图接口 —— 本地生图工具、OpenAI、硅基流动、中转站都支持。地址、Key 和上面写文字的模型各存一份，互不影响。
        </p>
      )}
      {drafts.length > 0 && (
        <p className="muted ai-settings-note">Key 用系统加密存在本机，不上传、不进日志。生图走「默认」这个模型。</p>
      )}

      <Modal
        open={editorOpen}
        width={600}
        title={editingSaved ? "编辑生图模型" : "添加生图模型"}
        onCancel={() => setEditorOpen(false)}
        footer={
          <div className="ai-modal-footer">
            <span className="ai-modal-meta">{editing?.hasKey ? "已存 Key：" + editing.keyMask + "，留空表示不改" : ""}</span>
            <Button onClick={() => setEditorOpen(false)}>取消</Button>
            <Button type="primary" loading={busy} onClick={() => void submit()}>保存</Button>
          </div>
        }
      >
        {editing && (
          <div className="ai-provider-grid">
            <label>
              <span>名称</span>
              <Input value={editing.name} onChange={(e) => patch({ name: e.target.value })} placeholder="随便起个名" />
            </label>
            <label>
              <span>接口地址（base URL）</span>
              <Input value={editing.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} placeholder="http://127.0.0.1:18080/v1" />
            </label>
            <label className="span-2">
              <span>API Key</span>
              <Input.Password
                value={editing.apiKey}
                onChange={(e) => patch({ apiKey: e.target.value })}
                placeholder={editing.hasKey ? "已保存，留空表示不修改" : "本地工具没有可留空；云端粘贴你的 Key"}
                autoComplete="off"
              />
            </label>
            <label className="span-2">
              <span>模型名</span>
              <div className="ai-model-input">
                <AutoComplete
                  value={editing.model}
                  onChange={(v) => patch({ model: v })}
                  placeholder="填模型名，或点右边从服务商拉一份"
                  options={modelOptions}
                  showSearch={{ filterOption: false }}
                  listHeight={264}
                  onFocus={(e) => {
                    (e.target as HTMLInputElement).spellcheck = false;
                  }}
                  notFoundContent={models.length ? null : "还没拉列表，点右边「获取列表」"}
                />
                <Button loading={loadingModels} onClick={() => void fetchModels()}>获取列表</Button>
              </div>
            </label>
            {models.length > 0 && (
              <div className="span-2 ai-model-picks">
                <span className="ai-model-picks-head">服务商返回 {models.length} 个模型，点一个直接填进去</span>
                <div className="ai-model-chips">
                  {models.map((m) => (
                    <button key={m} type="button" className={"ai-model-chip" + (editing.model.trim() === m ? " is-on" : "")} onClick={() => patch({ model: m })}>
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label>
              <span>尺寸（留空用服务商默认）</span>
              <Select allowClear value={editing.size || undefined} onChange={(v) => patch({ size: v || undefined })} options={sizeOptions} placeholder="1024x1024" style={{ width: "100%" }} />
            </label>
            <label>
              <span>从模板快速填入</span>
              <Select
                value={null}
                placeholder="选一个厂商"
                options={IMAGE_PROVIDER_TEMPLATES.map((t) => ({ value: t.id, label: t.name, note: t.note }))}
                popupMatchSelectWidth={520}
                optionRender={(opt) => (
                  <div className="ai-tpl-option">
                    <span>{String(opt.data.label ?? "")}</span>
                    <small>{String(opt.data.note ?? "")}</small>
                  </div>
                )}
                onChange={(id) => {
                  const tpl = IMAGE_PROVIDER_TEMPLATES.find((t) => t.id === id);
                  if (!tpl) return;
                  patch({ baseUrl: tpl.baseUrl, model: tpl.model, name: !editing.name || editing.name === editing.id ? tpl.name : editing.name });
                }}
              />
            </label>
          </div>
        )}
        {editing && (
          <div className={"ai-probe-bar " + probe.state}>
            <span>{probeText()}</span>
            <Button size="small" loading={probe.state === "testing"} onClick={() => editing && void runProbe(editing)}>测试连接</Button>
          </div>
        )}
        {editing && probe.state === "ok" && probe.sample && (
          <div className="ai-image-preview">
            <img src={probe.sample} alt="生图样张" />
          </div>
        )}
      </Modal>
    </div>
  );
}
