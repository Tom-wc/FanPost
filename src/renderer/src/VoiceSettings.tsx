import { useEffect, useState } from "react";
import { Alert, AutoComplete, Button, Input, InputNumber, Segmented, Select, Space, Tag, message } from "antd";
import { VOICE_KINDS, kindMeta, voicePresets, type VoiceConfigView, type VoiceEngine, type VoiceKind, type VoiceProviderView } from "../../shared/tts";

interface Draft extends Omit<VoiceProviderView, "keyMask" | "hasKey"> {
  apiKey: string;
  keyMask?: string;
  hasKey?: boolean;
  reuseAiKey?: boolean;
}

type Probe = { state: "idle" | "testing" | "ok" | "fail"; text?: string };

const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const newId = () => "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const blankOf = (kind: VoiceKind): Draft => {
  const meta = kindMeta(kind);
  return { id: newId(), name: meta.name, kind, baseUrl: meta.baseUrl, apiKey: "", voice: meta.voice, model: meta.model, speed: 1 };
};

export function VoiceSettings() {
  const [view, setView] = useState<VoiceConfigView>({ engine: "system", active: "", providers: [], ready: true });
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<Probe>({ state: "idle" });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const cfg = await window.fanpost.genVoiceConfig();
      setView(cfg);
    } catch (e) {
      message.error(errText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const persist = async (next: VoiceConfigView) => {
    setBusy(true);
    try {
      const saved = await window.fanpost.genVoiceSave({ engine: next.engine, active: next.active, providers: next.providers });
      setView(saved);
      return saved;
    } finally {
      setBusy(false);
    }
  };

  const setEngine = async (engine: VoiceEngine) => {
    if (engine === "cloud" && !view.providers.length) {
      setDraft(blankOf("baidu"));
      setView((v) => ({ ...v, engine }));
      return;
    }
    await persist({ ...view, engine });
  };

  const saved = view.providers.find((p) => p.id === view.active);
  const current: Draft | undefined = draft ?? (saved ? { ...saved, apiKey: "" } : undefined);

  const patch = (part: Partial<Draft>) => {
    setProbe({ state: "idle" });
    setDraft((d) => ({ ...(d ?? current ?? blankOf("openai")), ...part }));
  };

  const openProvider = (p: VoiceProviderView) => {
    setProbe({ state: "idle" });
    setDraft({ ...p, apiKey: "" });
  };

  const saveDraft = async () => {
    if (!draft) return;
    if (!draft.voice.trim()) return message.warning("先填音色");
    if (!draft.apiKey.trim() && !draft.hasKey && !draft.reuseAiKey) return message.warning("先填 Key，或点「一键复用 AI 模型 Key」");
    if (draft.kind === "volc" && !draft.appId?.trim()) return message.warning("火山要先填 App ID");
    if (draft.kind === "baidu" && !draft.appId?.trim()) return message.warning("百度要先填 API Key");
    const meta = kindMeta(draft.kind);
    const item: VoiceProviderView = {
      id: draft.id,
      name: draft.name.trim() || meta.name,
      kind: draft.kind,
      baseUrl: draft.baseUrl.trim(),
      voice: draft.voice.trim(),
      model: draft.model.trim() || meta.model,
      speed: draft.speed,
      keyMask: draft.keyMask ?? "",
      hasKey: draft.hasKey || Boolean(draft.apiKey.trim()) || Boolean(draft.reuseAiKey),
      ...(draft.appId?.trim() ? { appId: draft.appId.trim() } : {}),
      ...(draft.cluster?.trim() ? { cluster: draft.cluster.trim() } : {}),
      ...(draft.groupId?.trim() ? { groupId: draft.groupId.trim() } : {}),
    };
    const others = view.providers.filter((p) => p.id !== item.id);
    const next = { ...view, engine: "cloud" as VoiceEngine, active: item.id, providers: [...others, item] };
    try {
      const saved = await window.fanpost.genVoiceSave({
        engine: next.engine,
        active: next.active,
        providers: next.providers.map((p) => (p.id === item.id ? { ...p, apiKey: draft.apiKey.trim() } : p)),
        ...(draft.reuseAiKey && !draft.apiKey.trim() ? { reuseAiFor: item.id } : {}),
      });
      setView(saved);
      setDraft(undefined);
      message.success("已保存，云端配音生效");
    } catch (e) {
      message.error(errText(e));
    }
  };

  const removeProvider = async (id: string) => {
    const providers = view.providers.filter((p) => p.id !== id);
    const active = view.active === id ? providers[0]?.id || "" : view.active;
    const saved = await persist({ ...view, active, providers, engine: providers.length ? view.engine : "system" });
    if (!saved.providers.length) setDraft(undefined);
  };

  const test = async () => {
    setProbe({ state: "testing" });
    try {
      const r = await window.fanpost.genVoiceTest(draft ? { provider: { ...draft, baseUrl: draft.baseUrl.trim(), speed: draft.speed }, reuseAiKey: draft.reuseAiKey } : {});
      setProbe(r.ok ? { state: "ok", text: "通了，" + ((r.seconds ?? 0) + " 秒音频，用了 " + ((r.ms ?? 0) / 1000).toFixed(1) + " 秒") } : { state: "fail", text: r.error || "失败" });
    } catch (e) {
      setProbe({ state: "fail", text: errText(e) });
    }
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Segmented
        value={view.engine}
        onChange={(v) => void setEngine(v as VoiceEngine)}
        options={[
          { label: "系统离线语音", value: "system" },
          { label: "云端配音", value: "cloud" },
        ]}
      />
      <span style={{ fontSize: 12, color: "#888" }}>
        系统离线语音用电脑自带中文音色（Windows 是 Huihui，Mac 是 Tingting），不花钱、不用联网，机器感明显，不建议用来出成片；云端配音推荐百度智能云，有免费额度，声音接近真人播音。视频生成和热点创作都用这里的选择。
      </span>

      {view.engine === "cloud" || view.providers.length ? (
        <Space wrap>
          <Select
            value={draft ? undefined : view.active}
            placeholder={view.providers.length ? "选一个配音服务" : "还没有配音服务"}
            style={{ minWidth: 240 }}
            onChange={(id) => {
              const p = view.providers.find((x) => x.id === id);
              if (p) openProvider(p);
            }}
            options={view.providers.map((p) => ({ value: p.id, label: p.name + (p.hasKey ? "" : "（缺 Key）") }))}
          />
          <Button onClick={() => setDraft(blankOf("baidu"))}>新增</Button>
          {view.providers.length ? <Tag color={view.ready ? "green" : "orange"}>{view.ready ? "云端配音可用" : "缺 Key 或音色"}</Tag> : null}
        </Space>
      ) : null}

      {current ? (
        <div style={{ display: "grid", gap: 8, border: "1px solid #f0f0f0", borderRadius: 6, padding: 10 }}>
          <Space wrap>
            <Select
              value={current.kind}
              style={{ width: 230 }}
              onChange={(k) => {
                const meta = kindMeta(k as VoiceKind);
                patch({ kind: k as VoiceKind, name: meta.name, baseUrl: meta.baseUrl, voice: meta.voice, model: meta.model });
              }}
              options={VOICE_KINDS.map((k) => ({ value: k.kind, label: k.name }))}
            />
            <Input value={current.name} onChange={(e) => patch({ name: e.target.value })} style={{ width: 180 }} placeholder="名称（自己认得出就行）" />
            {view.providers.some((p) => p.id === current.id) ? <Button danger size="small" onClick={() => void removeProvider(current.id)}>删除</Button> : null}
          </Space>
          {current.kind === "baidu" ? null : (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Input value={current.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} addonBefore="接口地址" style={{ flex: 1, minWidth: 280 }} />
              {current.kind === "openai" ? (
                <Button
                  size="small"
                  onClick={async () => {
                    const ai = await window.fanpost.getAiConfig().catch(() => undefined);
                    const p = ai?.providers.find((x) => x.id === ai.active);
                    if (!p || !p.hasKey) return message.warning("「设置 → AI 模型」里还没有已保存 Key 的模型");
                    patch({ baseUrl: p.baseUrl || current.baseUrl, name: `${p.name} · 配音`, reuseAiKey: true, hasKey: true, keyMask: p.keyMask || "复用 AI 模型 Key" });
                    message.success(`已带入「${p.name}」的接口地址与 Key，核对模型和音色后点保存即可`);
                  }}
                >
                  一键复用「AI 模型」接口与 Key
                </Button>
              ) : null}
            </div>
          )}
          <Space wrap>
            {current.kind === "baidu" ? (
              <Input value={current.appId ?? ""} onChange={(e) => patch({ appId: e.target.value })} addonBefore="API Key" style={{ width: 320 }} />
            ) : (
              <Input value={current.model} onChange={(e) => patch({ model: e.target.value })} addonBefore="模型" style={{ width: 320 }} />
            )}
            <Input
              value={current.apiKey}
              onChange={(e) => patch({ apiKey: e.target.value })}
              addonBefore={kindMeta(current.kind).keyLabel}
              placeholder={current.hasKey ? "已保存 " + (current.keyMask || "") + "，留空表示不改" : ""}
              style={{ width: 320 }}
            />
          </Space>
          <Space wrap>
            <span style={{ fontSize: 12 }}>音色</span>
            <AutoComplete
              value={current.voice}
              onChange={(v) => patch({ voice: v })}
              options={voicePresets(current.kind, current.voice).map((p) => ({ value: p.value, label: p.label }))}
              filterOption={(input, opt) =>
                String(opt?.label ?? "").toLowerCase().includes(input.toLowerCase()) || String(opt?.value ?? "").toLowerCase().includes(input.toLowerCase())
              }
              placeholder="点开从常用音色里挑，也可以直接填厂商的 voice 名"
              style={{ width: 380 }}
            />
            <span style={{ fontSize: 12 }}>语速</span>
            <InputNumber min={0.5} max={2} step={0.05} value={current.speed} onChange={(v) => patch({ speed: Number(v) || 1 })} style={{ width: 80 }} />
          </Space>
          {current.kind === "volc" ? (
            <Space wrap>
              <Input value={current.appId ?? ""} onChange={(e) => patch({ appId: e.target.value })} addonBefore="App ID" style={{ width: 280 }} />
              <Input value={current.cluster ?? ""} onChange={(e) => patch({ cluster: e.target.value })} addonBefore="cluster" placeholder="volcano_tts" style={{ width: 260 }} />
            </Space>
          ) : null}
          {current.kind === "minimax" ? (
            <Input value={current.groupId ?? ""} onChange={(e) => patch({ groupId: e.target.value })} addonBefore="GroupId（可选）" style={{ width: 320 }} />
          ) : null}
          <span style={{ fontSize: 12, color: "#888" }}>{kindMeta(current.kind).help}</span>
          <Space>
            <Button type="primary" onClick={() => void saveDraft()} loading={busy}>保存</Button>
            <Button onClick={() => void test()} loading={probe.state === "testing"}>试听（出一段测试音频）</Button>
            {draft ? <Button onClick={() => setDraft(undefined)}>取消</Button> : null}
            {probe.state === "ok" ? <Tag color="green">{probe.text}</Tag> : null}
            {probe.state === "fail" ? <Tag color="red">{probe.text}</Tag> : null}
          </Space>
        </div>
      ) : null}

      {!loading && view.engine === "cloud" && !view.ready ? (
        <Alert type="warning" showIcon message="云端配音还没配好，视频会退回系统离线语音。补齐 Key 和音色后保存即可。" />
      ) : null}
    </div>
  );
}
