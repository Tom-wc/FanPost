import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Alert, Button, Checkbox, Empty, Input, Modal, Popconfirm, Segmented, Select, message } from "antd";
import { CheckCircleFilled, CloseCircleFilled, FireOutlined, PictureOutlined, RobotOutlined, SendOutlined, VideoCameraOutlined } from "@ant-design/icons";
import type { AppData } from "../../shared/types";
import { platformMap } from "../../shared/platforms";
import { matrixSimilarity, type AccountProfile, type ScoredTopic } from "../../shared/hot";
import { accountLabel } from "../../shared/accounts";
import { KIND_LABEL, fitsKind, type GenKind } from "../../shared/hot-kind";
import { HelpLink } from "./Tutorial";
import { HotVideoModal } from "./HotPreview";
import { useHotLeaveGuard } from "./useHotLeaveGuard";
import type { LeaveGuard } from "./PublishComposer";
import { showError } from "./hot-error";
import { SafetyGate, readAck } from "./HotGate";
import { ProfileEditor } from "./HotProfileEditor";
import { HotRadar } from "./HotRadar";
import { HotAccountPicker } from "./HotAccountPicker";
import { HotPieceCard } from "./HotPieceCard";
import { useHotMedia, type HotPiece } from "./useHotMedia";
import { useAiStyle } from "./ai-style";
import { HOT_AI_STYLES } from "../../shared/hot-ai-image";
import { countsText, saveHotDrafts, showSavedModal } from "./hot-save";

interface GenResult {
  topic: string;
  pieces: HotPiece[];
  similar: Array<{ a: number; b: number; ratio: number }>;
}

interface HotPageProps {
  data: AppData;
  setData: (d: AppData) => void;
  active: boolean;
  guard: RefObject<LeaveGuard | undefined>;
  onGoDrafts: (type: "image_text" | "video") => void;
}

function useFlag(load: () => Promise<boolean>): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void load().then(setOn).catch(() => setOn(false));
  }, []);
  return [on, setOn];
}

export function HotPage({ data, setData, active, guard, onGoDrafts }: HotPageProps) {
  const [acked, setAcked] = useState(readAck);
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [topic, setTopic] = useState<ScoredTopic | undefined>();
  const [picked, setPicked] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GenResult | undefined>();
  const [edits, setEdits] = useState<HotPiece[]>([]);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [saving, setSaving] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const reviewRef = useRef<HTMLDivElement>(null);
  const [angle, setAngle] = useState("");
  const [kind, setKind] = useState<GenKind>("image_text");
  const [voiceOn, setVoiceOn] = useState(false);
  const [mode, setMode] = useState<"hot" | "own">("hot");
  const [material, setMaterial] = useState("");
  const [ownImages, setOwnImages] = useState<string[]>([]);
  const [ownVideo, setOwnVideo] = useState<string>();
  const [photoKey, setPhotoKey] = useFlag(() => window.fanpost.genStockKeys().then((k) => k.pixabay));
  const [imageReady, setImageReady] = useFlag(() => window.fanpost.getImageConfig().then((c) => c.ready));
  useEffect(() => {
    if (!active) return;
    void window.fanpost.genStockKeys().then((k) => setPhotoKey(k.pixabay)).catch(() => setPhotoKey(false));
    void window.fanpost.getImageConfig().then((c) => setImageReady(c.ready)).catch(() => setImageReady(false));
  }, [active]);
  const [aiStyle, changeAiStyle] = useAiStyle();
  const [voiceCloud] = useFlag(() => window.fanpost.genVoiceConfig().then((c) => c.engine === "cloud" && c.ready));
  const accounts = useMemo(() => data.accounts.filter((a) => platformMap[a.platform]),[data.accounts]);
  const online = accounts.filter((a) => a.loginStatus === "logged_in");
  const media = useHotMedia(edits, accounts, voiceOn, voiceCloud);

  useEffect(() => {
    if (!acked) return;
    void window.fanpost.hotProfiles().then(setProfiles).catch((e) => showError(e));
  }, [acked]);

  const pickTopic = (t: ScoredTopic, nextAngle: string, owner?: string) => {
    setTopic(t);
    setAngle(nextAngle);
    if (owner) setPicked([owner]);
    setResult(undefined);
  };

  const changeKind = (k: GenKind) => {
    setKind(k);
    setPicked((ids) => ids.filter((id) => { const a = accounts.find((x) => x.id === id); return !!a && fitsKind(a.platform, k); }));
  };

  const generate = async () => {
    if (mode === "hot" ? !topic : !material.trim()) return;
    setGenerating(true);
    setResult(undefined);
    try {
      const r = (await window.fanpost.hotGenerate({ ...(mode === "own" ? { topic: "", material: material.trim() } : { topic: topic!.title }), accountIds: picked, ...(angle ? { angle } : {}) })) as GenResult;
      setResult(r);
      const ok = r.pieces.filter((x) => !x.error).length;
      if (ok) message.success("生成完成：" + ok + " 篇，请在下方审核");
      else message.warning("没有生成成功的内容，看下方提示");
      setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      setEdits(r.pieces);
      media.resetMedia();
      setKeep(r.pieces.map((p) => !p.error));
    } catch (e) {
      showError(e);
    } finally {
      setGenerating(false);
    }
  };

  const blockedPairs = useMemo(() => {
    const live = edits.map((p, i) => ({ p, i })).filter(({ p, i }) => keep[i] && !p.error);
    return matrixSimilarity(live.map(({ p }) => p.title + "\n" + p.description)).map((s) => ({ a: live[s.a].i, b: live[s.b].i, ratio: s.ratio }));
  }, [edits, keep]);

  const clearAll = () => {
    setResult(undefined);
    setTopic(undefined);
    media.resetMedia();
    setMaterial("");
    setOwnImages([]);
    setOwnVideo(undefined);
  };

  const saveDrafts = async (publishNow: boolean): Promise<boolean> => {
    if (!result) return true;
    if (blockedPairs.length) {
      message.warning("有账号之间内容太像，先改写或取消其中一个再保存");
      return false;
    }
    const chosen = edits.map((p, i) => ({ p, i })).filter(({ p, i }) => keep[i] && !p.error && p.title.trim() && p.description.trim());
    if (!chosen.length) {
      message.warning("没有可保存的内容");
      return false;
    }
    setSaving(true);
    try {
      const own = mode === "own";
      const c = await saveHotDrafts({ chosen, accounts, kind, media, ownImages: own ? ownImages : [], ...(own && ownVideo ? { ownVideo } : {}) });
      await window.fanpost.hotRecord(chosen.map(({ p }) => ({ accountId: p.accountId, title: p.title.trim(), topic: result.topic }))).catch(() => 0);
      if (publishNow && c.ids.length) {
        const r = await window.fanpost.publishSaved(c.ids);
        setData(r.data);
        message.success("已排入发布队列：" + countsText(c) + "。按顺序自动填写并发布，进度见顶栏和发布记录", 8);
        if (r.failed.length) message.error("未能发布：" + r.failed.join("；"), 8);
        if (c.videoErrors.length) message.error("视频生成失败：" + c.videoErrors[0], 8);
      } else {
        setData(await window.fanpost.getData());
        showSavedModal(c, voiceOn, onGoDrafts);
      }
      clearAll();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHotLeaveGuard(guard, active, !!result && edits.some((p) => !p.error), () => saveDrafts(false));

  if (!acked) return <div className="hot-page"><SafetyGate onOk={() => setAcked(true)} /></div>;

  const profileOf = (id: string) => profiles.find((p) => p.accountId === id);
  const updateProfile = (p: AccountProfile) => setProfiles((list) => [...list.filter((x) => x.accountId !== p.accountId), p]);
  const labelOf = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? accountLabel(a) : id; };
  const editPiece = (i: number, patch: Partial<HotPiece>) => {
    setEdits((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    media.dropMedia(i);
  };

  return (
    <div className="hot-page">
      <HotVideoModal video={media.watching >= 0 ? media.videos[media.watching] : undefined} title={media.watching >= 0 ? edits[media.watching]?.title ?? "" : ""} onClose={() => media.setWatching(-1)} />
      <div className="hot-grid">
        <HotRadar accounts={accounts} profileOf={profileOf} topic={topic} onPick={pickTopic} onOpenProfile={() => setProfileOpen(true)} />

        <section className="panel hot-create">
          <div className="hot-create-head">
            <h3><RobotOutlined /> 生成</h3>
            <span className="hot-help"><HelpLink topic="hot" label="使用说明" /><HelpLink topic="ai" label="模型推荐" /><HelpLink topic="disclaimer" label="免责条款" /></span>
            <Segmented className="hot-mode" value={mode} options={[{ label: "热点选题", value: "hot" }, { label: "自己的素材", value: "own" }]} onChange={(m) => { setMode(m as "hot" | "own"); setResult(undefined); }} />
          </div>

          <div className="hot-step">
            <div className="hot-step-title"><span className="hot-step-no">1</span>{mode === "hot" ? "选题" : "素材"}</div>
            {mode === "hot" ? (
              topic ? (
                <div className="hot-picked-card">
                  <FireOutlined />
                  <b>{topic.title}</b>
                  {topic.url && <a href={topic.url} target="_blank" rel="noreferrer">原链接</a>}
                </div>
              ) : (
                <div className="hot-step-empty">从左边热榜点一个热点</div>
              )
            ) : (
              <>
                <Input.TextArea rows={5} maxLength={3000} showCount placeholder="粘贴你自己的素材：产品介绍、笔记、经验、活动信息等。AI 按每个账号的画像和平台风格分别改写，不添加素材里没有的事实。" value={material} onChange={(e) => setMaterial(e.target.value)} />
                <div className="hot-media-row">
                  <button type="button" className={"hot-media" + (ownImages.length ? " on" : "")} onClick={async () => { const f = await window.fanpost.pickFiles("images"); if (f.length) setOwnImages(f.slice(0, 9)); }}>
                    <PictureOutlined />
                    <span>{ownImages.length ? "已选 " + ownImages.length + " 张图" : "添加图片"}</span>
                    <small>{ownImages.length ? "点击重选" : "不加则自动配文字卡片"}</small>
                    {ownImages.length > 0 && <CloseCircleFilled className="hot-media-x" onClick={(e) => { e.stopPropagation(); setOwnImages([]); }} />}
                  </button>
                  <button type="button" className={"hot-media" + (ownVideo ? " on" : "")} onClick={async () => { const f = await window.fanpost.pickFiles("video"); if (f[0]) setOwnVideo(f[0]); }}>
                    <VideoCameraOutlined />
                    <span>{ownVideo ? "已选视频" : "添加视频"}</span>
                    <small>{ownVideo ? "点击重选" : "不加则自动做轮播视频"}</small>
                    {ownVideo && <CloseCircleFilled className="hot-media-x" onClick={(e) => { e.stopPropagation(); setOwnVideo(undefined); }} />}
                  </button>
                </div>
              </>
            )}
            <Input prefix={<span className="muted">{mode === "own" ? "改写要求" : "切入角度"}</span>} placeholder={mode === "own" ? "可不填，例如：口语化、突出优惠" : "可不填，留空时每个账号自动换角度"} value={angle} maxLength={60} onChange={(e) => setAngle(e.target.value)} allowClear />
          </div>

          <div className="hot-step">
            <div className="hot-step-title"><span className="hot-step-no">2</span>内容类型</div>
            <Segmented<GenKind> block value={kind} options={(["image_text", "video", "both"] as GenKind[]).map((k) => ({ label: KIND_LABEL[k], value: k }))} onChange={changeKind} />
            {kind !== "image_text" && (
              <div className="hot-voice">
                <Checkbox checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)}>视频加配音 + 字幕</Checkbox>
                <span className="muted">{voiceCloud ? "用设置里选好的云端配音，正文当口播稿，窄窄一条压在画面下方" : "用系统离线中文语音，正文当口播稿，窄窄一条压在画面下方；想更像人可以到 设置 → 配音 换云端"}</span>
              </div>
            )}
            {kind !== "video" && (
              <div className="hot-voice">
                <span className="muted">AI 生图风格</span>
                <Select size="small" value={aiStyle.id} style={{ width: 112 }} options={HOT_AI_STYLES.map((s) => ({ value: s.id, label: s.label }))} onChange={(id) => changeAiStyle({ id })} />
                {aiStyle.id === "custom" && (
                  <Input size="small" style={{ flex: 1, minWidth: 180 }} maxLength={60} placeholder="写你想要的风格，例如：水墨国风、胶片质感、赛博朋克" value={aiStyle.custom} onChange={(e) => changeAiStyle({ custom: e.target.value })} />
                )}
                <span className="muted">只用于下面卡片里的「AI 生图」</span>
              </div>
            )}
          </div>

          <HotAccountPicker online={online} kind={kind} picked={picked} setPicked={setPicked} hasProfile={(id) => !!profileOf(id)?.niche} />

          <Button className="hot-gen-btn" type="primary" size="large" icon={<RobotOutlined />} loading={generating} disabled={!picked.length || (mode === "hot" ? !topic : !material.trim())} onClick={() => void generate()}>
            {generating ? "正在为 " + picked.length + " 个账号生成…" : "用我的 AI 模型生成" + (picked.length ? "（" + picked.length + " 个账号）" : "")}
          </Button>

          {result && (
            <div className="hot-review" ref={reviewRef}>
              <div className="hot-review-head">
                <h4><CheckCircleFilled /> 生成完成，请审核</h4>
                <span className="muted">共 {edits.length} 篇，成功 {edits.filter((x) => !x.error).length} 篇。改好、勾选后分发；不勾选的丢弃。</span>
              </div>
              {blockedPairs.length > 0 && (
                <Alert type="error" showIcon message="矩阵重复度过高" description={blockedPairs.map((s) => labelOf(edits[s.a].accountId) + " 和 " + labelOf(edits[s.b].accountId) + " 相似 " + Math.round(s.ratio * 100) + "%").join("；") + "。平台会把这类内容判为同质化，改写其中一篇或取消勾选。"} />
              )}
              {edits.map((p, i) => (
                <HotPieceCard
                  key={p.accountId}
                  piece={p}
                  index={i}
                  account={accounts.find((a) => a.id === p.accountId)}
                  kind={kind}
                  kept={keep[i]}
                  showCards={!(mode === "own" && ownImages.length)}
                  photoKey={photoKey}
                  imageReady={imageReady}
                  aiStyle={aiStyle}
                  media={media}
                  onKeep={(on) => setKeep((k) => k.map((x, j) => (j === i ? on : x)))}
                  onEdit={(patch) => editPiece(i, patch)}
                />
              ))}
              <div className="hot-actions">
                <span className="muted">将发布：{KIND_LABEL[kind]} · {keep.filter((k, i) => k && !edits[i]?.error).length} 篇</span>
                <span className="grow" />
                <Button onClick={() => void generate()} loading={generating}>重新生成</Button>
                <Button loading={saving} onClick={() => void saveDrafts(false)}>存入草稿箱</Button>
                <Popconfirm title="确认后直接一键分发？" description="每个账号按顺序自动填写并发布，不进草稿箱" okText="分发" cancelText="取消" onConfirm={() => saveDrafts(true)}>
                  <Button type="primary" icon={<SendOutlined />} loading={saving}>一键分发</Button>
                </Popconfirm>
              </div>
            </div>
          )}
        </section>
      </div>

      <Modal open={profileOpen} title={<span>账号画像 <HelpLink topic="hot" label="" /></span>} width={760} footer={null} onCancel={() => setProfileOpen(false)}>
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message="画像决定推荐哪些热点、用什么语气写。可以点「从作品自动生成」，也可以直接手填。" />
        <div className="hot-profiles">
          {accounts.length ? accounts.map((a) => <ProfileEditor key={a.id} account={a} profile={profileOf(a.id)} onSaved={updateProfile} />) : <Empty description="还没有账号" />}
        </div>
      </Modal>
    </div>
  );
}
