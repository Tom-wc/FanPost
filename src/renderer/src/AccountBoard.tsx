import { useEffect, useMemo, useState } from "react";
import { Button, Dropdown, Modal, Segmented, message } from "antd";
import { ArrowLeftOutlined, CalendarOutlined, CheckCircleOutlined, DeleteOutlined, EditOutlined, EyeInvisibleOutlined, MoreOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import type { Account, AppData, Platform } from "../../shared/types";
import { platformMap, platforms } from "../../shared/platforms";
import { accountLabel } from "../../shared/accounts";
import { accountCards, boardAlerts, MUTE_TTL_MS, pendingByAccount, quotaSummary, visibleAlerts, type AccountCard, type AlertMutes, type BoardAlert } from "../../shared/board";
import type { LeadsView } from "../../shared/leads";
import { NO_PACING, PACING_FALLBACK, type PacingRules } from "../../shared/safety";
import { PlatformLogo } from "./PlatformLogo";
import { useAccountActions } from "./AccountActions";
import { PublishCalendar } from "./PublishCalendar";
import { PLATFORM_GLOW, PlatformPicker } from "./PlatformPicker";

const GLOW = PLATFORM_GLOW;
const brandUrl = new URL("./assets/brand.png", import.meta.url).href;
const mpLogoUrl = new URL("./assets/platforms/mp.png", import.meta.url).href;
const TASK_TEXT: Record<string, string> = { success: "已发布", failed: "失败", manual_required: "待你点发布", dismissed: "已忽略", pending: "排队中", opening: "填写中", uploading: "上传中", publishing: "填写中" };
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return Math.max(1, m) + " 分钟前";
  const h = Math.round(m / 60);
  return h < 24 ? h + " 小时前" : Math.round(h / 24) + " 天前";
};

interface PlatformGroup {
  platform: Platform;
  cards: AccountCard[];
  online: number;
  lost: number;
  waiting: number;
  running: number;
  used: number;
  limit: number;
  pending: number;
}

function Ring({ value, max }: { value: number; max: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, value / Math.max(1, max));
  return (
    <svg className="kb-ring" viewBox="0 0 120 120" aria-hidden>
      <circle cx="60" cy="60" r={r} className="kb-ring-track" />
      <circle cx="60" cy="60" r={r} className="kb-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
    </svg>
  );
}

function Ticker({ alerts, onGo }: { alerts: BoardAlert[]; onGo: (al: BoardAlert) => void }) {
  const items = alerts.filter((al) => al.tone === "bad" || al.tone === "warn").slice(0, 8);
  if (!items.length) return null;
  const run = (k: number) => (
    <span className="kb-ticker-run" key={k} aria-hidden={k > 0}>
      {items.map((al) => (
        <button key={al.key + ":" + k} type="button" className={"kb-ticker-item is-" + al.tone} title={al.text} onClick={() => onGo(al)}>
          <i />
          {al.text}
        </button>
      ))}
    </span>
  );
  return (
    <div className="kb-ticker" role="note">
      <div className="kb-ticker-track">{run(0)}{run(1)}</div>
    </div>
  );
}

const ALERT_ROW = 40;
const ALERT_VISIBLE = 5;

export function AccountBoard({  data,
  setData,
  onOpen,
  onPublish,
  onAdd,
  onAddPlatform,
  onRemoved,
  onOpenDraft,
  onOpenLeads,
}: {
  data: AppData;
  setData: (d: AppData) => void;
  onOpen: (a: Account) => void;
  onPublish: (a: Account) => void;
  onAdd: () => void;
  onAddPlatform: (p: Platform) => void;
  onRemoved: (id: string) => Promise<void>;
  onOpenDraft: (draftId: string) => void;
  onOpenLeads: () => void;
}) {
  const [view, setView] = useState<"board" | "calendar">("board");
  const [focus, setFocus] = useState<Platform>();
  const [pacing, setPacing] = useState<PacingRules>(PACING_FALLBACK);
  const [rulesOk, setRulesOk] = useState(true);
  const [leads, setLeads] = useState<LeadsView>();
  const actions = useAccountActions({ setData, onRemoved });
  useEffect(() => {
    void window.fanpost
      .getSafetyRules()
      .then((r: { rules?: { pacing?: PacingRules } | null; ok?: boolean }) => {
        setRulesOk(!!r.rules?.pacing);
        if (r.rules?.pacing) setPacing(r.rules.pacing);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const load = () => void window.fanpost.getLeads().then(setLeads).catch(() => undefined);
    load();
    return window.fanpost.onLeadsChanged(load);
  }, []);
  const cards = useMemo(() => accountCards(data, rulesOk ? pacing : NO_PACING, Date.now(), platforms.map((p) => p.id)), [data, pacing, rulesOk]);
  const mutes: AlertMutes = data.settings.alertMutes;
  const saveMutes = async (next: AlertMutes) => {
    try {
      setData(await window.fanpost.updateSettings({ alertMutes: next }));
    } catch (e) {
      message.error("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };
  const mute = (key: string) => void saveMutes({ ...mutes, [key]: Date.now() });
  const comments = leads?.comments;
  const boardData = useMemo(() => ({ ...data, comments }), [data, comments]);
  const pending = useMemo(() => pendingByAccount(boardData, cards, Date.now(), mutes), [boardData, cards, mutes]);
  const groups = useMemo<PlatformGroup[]>(() => {
    const out: PlatformGroup[] = [];
    for (const p of platforms) {
      const list = cards.filter((c) => c.account.platform === p.id);
      if (!list.length) continue;
      const live = list.filter((c) => c.account.loginStatus === "logged_in");
      out.push({
        platform: p.id,
        cards: list,
        online: live.length,
        lost: list.length - live.length,
        waiting: list.reduce((n, c) => n + c.waiting, 0),
        running: list.reduce((n, c) => n + c.running, 0),
        used: live.reduce((n, c) => n + c.used, 0),
        limit: live.reduce((n, c) => n + c.limit, 0),
        pending: list.reduce((n, c) => n + (pending.get(c.account.id) || 0), 0),
      });
    }
    return out.sort((a, b) => b.lost - a.lost || b.waiting - a.waiting);
  }, [cards, pending]);
  const quota = quotaSummary(cards);
  const used = quota.used;
  const limit = quota.limit;
  const group = focus && groups.find((g) => g.platform === focus);
  const missing = platforms.map((p) => p.id).filter((id) => !groups.some((g) => g.platform === id));

  const tile = (g: PlatformGroup, i: number) => (
    <button key={g.platform} type="button" className={"kb-shell kb-tile" + (g.lost ? " is-lost" : g.waiting ? " is-waiting" : "")} style={{ ["--c" as string]: GLOW[g.platform] || "var(--accent)", animationDelay: 60 + i * 45 + "ms" }} onClick={() => setFocus(g.platform)}>
      <span className="kb-core">
        <span className="kb-tile-head">
          <PlatformLogo platform={g.platform} />
          <span className="kb-tile-name">
            <b>{platformMap[g.platform].name}</b>
            <small>{g.cards.length} 个账号</small>
          </span>
          <span className="kb-arrow"><RightOutlined /></span>
        </span>
        <span className="kb-tile-big">
          <b className="num">{g.used}</b>
          <small className="num">/ {g.limit} 今日填写</small>
        </span>
        <span className="kb-dots">
          {g.cards.map((c) => <i key={c.account.id} className={"is-" + c.account.loginStatus} title={accountLabel(c.account)} />)}
        </span>
        <span className="kb-tile-foot">
          <span className="kb-tile-tags">
            {g.lost > 0 && <em className="kb-chip is-bad">{g.lost} 掉线</em>}
            {g.waiting > 0 && <em className="kb-chip is-warn">{g.waiting} 待点发布</em>}
            {g.running > 0 && <em className="kb-chip is-run">{g.running} 进行中</em>}
            {!g.lost && !g.waiting && !g.running && <em className="kb-chip is-ok">{g.online} 在线</em>}
          </span>
          {g.pending > 0 && <em className="kb-chip is-pending">{g.pending} 条待处理</em>}
        </span>
      </span>
    </button>
  );

  const accountCard = (c: AccountCard, i: number) => {
    const a = c.account;
    const lost = a.loginStatus === "logged_out";
    const full = c.used >= c.limit;
    return (
      <div key={a.id} className={"kb-shell kb-acc" + (lost ? " is-lost" : c.waiting ? " is-waiting" : "")} style={{ animationDelay: i * 40 + "ms" }}>
        <div className="kb-core">
          <div className="kb-acc-head">
            <span className={"kb-avatar is-" + a.loginStatus}>
              {Array.from(accountLabel(a).replace(/^@/, ""))[0]}
              {(pending.get(a.id) || 0) > 0 && <em className="kb-badge num">{pending.get(a.id)}</em>}
            </span>
            <span className="kb-tile-name">
              <b>{accountLabel(a)}</b>
              <small>{lost ? "已掉线" : "在线"}{a.remark ? " · " + a.name : ""}</small>
            </span>
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  { key: "edit", icon: <EditOutlined />, label: "备注" },
                  { key: "del", icon: <DeleteOutlined />, label: "删除账号", danger: true },
                ],
                onClick: ({ key }) => void (key === "edit" ? actions.openEdit(a) : actions.openRemove(a)),
              }}
            >
              <Button type="text" size="small" icon={<MoreOutlined />} aria-label="更多" />
            </Dropdown>
          </div>
          <div className="kb-acc-quota">
            <b className={"num" + (full ? " is-full" : "")}>{c.used}</b>
            <small className="num">/ {c.limit} 今日</small>
            <i className="kb-bar"><em className={full ? "is-full" : ""} style={{ transform: "scaleX(" + Math.min(1, c.used / Math.max(1, c.limit)) + ")" }} /></i>
          </div>
          <p className="kb-acc-last">
            {c.waiting > 0 ? <em className="kb-chip is-warn">{c.waiting} 条待你点发布</em> : c.running > 0 ? <em className="kb-chip is-run">{c.running} 条进行中</em> : c.last ? <span>最近 {TASK_TEXT[c.last.status]} · {ago(c.last.updatedAt)}</span> : <span>还没有发布记录</span>}
          </p>
          <div className="kb-acc-foot">
            {lost ? (
              <button type="button" className="kb-pill is-bad" onClick={() => onOpen(a)}>去扫码登录<span className="kb-pill-ico"><RightOutlined /></span></button>
            ) : (
              <>
                <button type="button" className="kb-pill is-ghost" onClick={() => onOpen(a)}>打开后台</button>
                <button type="button" className="kb-pill" onClick={() => onPublish(a)}>发布页<span className="kb-pill-ico"><RightOutlined /></span></button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const rawAlerts = useMemo(() => boardAlerts(boardData, cards, Date.now(), accountLabel, (p) => platformMap[p].name), [boardData, cards]);
  const alerts = useMemo(() => visibleAlerts(rawAlerts, mutes, Date.now()), [rawAlerts, mutes]);
  const mutedCount = rawAlerts.length - alerts.length;
  const [allOpen, setAllOpen] = useState(false);
  const accountOf = (id?: string) => data.accounts.find((x) => x.id === id);
  const retry = async (draftId: string) => {
    try {
      const r = await window.fanpost.retryFailedTasks(draftId);
      message.success(r.retried ? "已重新排队 " + r.retried + " 个账号，进度见顶栏" : "没有可以重试的任务");
    } catch (e) {
      message.error(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    }
  };
  const go = (al: BoardAlert) => {
    if (al.kind === "comment") return onOpenLeads();
    if (al.kind === "upcoming") return setView("calendar");
    if (al.kind === "failed" && al.draftId) return onOpenDraft(al.draftId);
    const acc = accountOf(al.accountId);
    if (!acc) return undefined;
    if (al.kind === "dormant") return onPublish(acc);
    return onOpen(acc);
  };
  const actionsOf = (al: BoardAlert) => {
    const acc = accountOf(al.accountId);
    switch (al.kind) {
      case "lost":
      case "schedule-lost":
        return acc ? [{ label: "去登录", run: () => onOpen(acc) }] : [];
      case "waiting":
        return acc ? [{ label: "去处理", run: () => onOpen(acc) }] : [];
      case "comment":
        return [{ label: "去回复", run: onOpenLeads }];
      case "failed":
        return [
          { label: "再试一次", run: () => void retry(al.draftId!) },
          { label: "看记录", run: () => onOpenDraft(al.draftId!) },
        ];
      case "upcoming":
        return [{ label: "看日历", run: () => setView("calendar") }];
      case "dormant":
        return acc ? [{ label: "去发布", run: () => onPublish(acc) }] : [];
      default:
        return [];
    }
  };
  const counts = (["bad", "warn", "info", "muted"] as const).map((t) => [t, alerts.filter((x) => x.tone === t).length] as const).filter(([, n]) => n);
  const TONE_LABEL = { bad: "紧急", warn: "待处理", info: "即将开始", muted: "提醒" } as const;

  return (
    <div className="kb">
      <div className="kb-top">
        {group ? (
          <button type="button" className="kb-back" onClick={() => setFocus(undefined)}><ArrowLeftOutlined /> 全部平台</button>
        ) : null}
        {groups.length > 0 && <Ticker alerts={alerts} onGo={go} />}
        <span className="grow" />
        {!group && groups.length > 0 && <Segmented value={view} onChange={(v) => setView(v as "board" | "calendar")} options={[{ label: "平台看板", value: "board" }, { label: <span><CalendarOutlined /> 发布日历</span>, value: "calendar" }]} />}
        {!group && groups.length > 0 && <button type="button" className="kb-pill is-ghost" onClick={onAdd}><PlusOutlined /> 添加账号</button>}
      </div>

      {view === "calendar" && !group ? (
        <PublishCalendar data={data} onOpenDraft={onOpenDraft} />
      ) : group ? (
        <div className="kb-scroll">
          <div className="kb-shell kb-hero" style={{ ["--c" as string]: GLOW[group.platform] || "var(--accent)" }}>
            <div className="kb-core">
              <PlatformLogo platform={group.platform} />
              <div className="kb-hero-text">
                <b>{platformMap[group.platform].name}</b>
                <small>{group.cards.length} 个账号 · {group.online} 在线{group.lost ? " · " + group.lost + " 掉线" : ""}</small>
              </div>
              <div className="kb-hero-num"><b className="num">{group.used}</b><small className="num">/ {group.limit} 今日填写</small></div>
            </div>
          </div>
          <div className="kb-accs">
            {group.cards.map(accountCard)}
            <button type="button" className="kb-shell kb-connect is-one" style={{ ["--c" as string]: GLOW[group.platform] || "var(--accent)" }} onClick={() => onAddPlatform(group.platform)}>
              <span className="kb-core">
                <span className="kb-connect-plus"><PlusOutlined /></span>
                <b>再添加一个{platformMap[group.platform].name}账号</b>
                <small>直接打开{platformMap[group.platform].name}官方扫码页，账号之间登录互不影响</small>
              </span>
            </button>
          </div>
        </div>
      ) : groups.length ? (
        <div className="kb-scroll">
          <div className="kb-bento">
            <div className="kb-shell kb-summary">
              <div className="kb-core">
                <div className="kb-ring-wrap">
                  <Ring value={used} max={limit} />
                  <span className="kb-ring-num"><b className="num">{used}</b><small className="num">/ {limit}</small></span>
                </div>
                <div className="kb-summary-text">
                  <span className="kb-eyebrow">今日填写额度</span>
                  <b className="kb-summary-big num">{rulesOk ? quota.available : 0}<small> 次可用</small></b>
                  {rulesOk ? (
                    <span className="kb-summary-sub">
                      {cards.length} 个账号 · {groups.length} 个平台 · {quota.online} 在线{quota.lost ? "，掉线账号不计入今日额度" : ""}
                    </span>
                  ) : (
                    <span className="kb-summary-sub">安全规则还没下载到本机，去设置里刷新授权后才有今日额度</span>
                  )}
                </div>
              </div>
            </div>
            <div className={"kb-shell kb-alerts" + (alerts.length ? "" : " is-calm")}>
              <div className="kb-core">
                <div className="kb-alerts-head">
                  <span className="kb-eyebrow">需要你处理</span>
                  <span className="kb-alerts-counts">{counts.map(([t, n]) => <em key={t} className={"kb-chip is-" + (t === "info" ? "run" : t === "muted" ? "mute" : t)}>{TONE_LABEL[t]} {n}</em>)}</span>
                  {mutedCount > 0 && <button type="button" className="kb-alerts-restore" onClick={() => void saveMutes({})}>已忽略 {mutedCount} 条 · 恢复</button>}
                </div>
                {alerts.length ? (
                  <>
                    <div className="kb-alerts-view" style={{ height: Math.min(ALERT_VISIBLE, alerts.length) * ALERT_ROW - 6 }}>
                      <div className={"kb-alerts-track" + (alerts.length > ALERT_VISIBLE ? " is-roll" : "")} style={{ animationDuration: alerts.length * 3.2 + "s" }}>
                        {[0, 1].map((k) => (
                          <ul key={k} aria-hidden={k > 0}>
                            {alerts.map((al) => (
                              <li
                                key={al.key + ":" + k}
                                className={"is-" + al.tone}
                                title={al.text}
                                role="button"
                                tabIndex={k ? -1 : 0}
                                onClick={() => go(al)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    go(al);
                                  }
                                }}
                              >
                                <i />
                                <span>{al.text}</span>
                                {actionsOf(al).slice(0, 1).map((x) => (
                                  <button key={x.label} type="button" onClick={(e) => { e.stopPropagation(); x.run(); }}>{x.label}</button>
                                ))}
                                <button type="button" className="kb-mute" title="24 小时内不再提醒这条" aria-label="忽略这条提醒" tabIndex={k ? -1 : 0} onClick={(e) => { e.stopPropagation(); mute(al.key); }}>
                                  <EyeInvisibleOutlined />
                                </button>
                              </li>
                            ))}
                          </ul>
                        ))}
                      </div>
                    </div>
                    {alerts.length > ALERT_VISIBLE && (
                      <button type="button" className="kb-alerts-more" onClick={() => setAllOpen(true)}>展开全部 {alerts.length} 条</button>
                    )}
                  </>
                ) : (
                  <div className="kb-calm"><CheckCircleOutlined /><span>{mutedCount ? "暂时没有要处理的事，" + mutedCount + " 条提醒已忽略" : "全部账号在线，没有失败、待处理或即将开始的发布"}</span>{mutedCount > 0 && <button type="button" className="kb-alerts-more" onClick={() => void saveMutes({})}>恢复忽略</button>}</div>
                )}
              </div>
            </div>
          </div>
          <div className="kb-tiles">
            {groups.map(tile)}
            <button type="button" className="kb-shell kb-connect" onClick={onAdd} style={{ animationDelay: 60 + groups.length * 45 + "ms" }}>
              <span className="kb-core">
                <span className="kb-connect-plus"><PlusOutlined /></span>
                <b>{missing.length ? "接入更多平台" : "添加账号"}</b>
                <small>{missing.length ? "还有 " + missing.length + " 个平台没接入" : "同一平台可以登录多个账号"}</small>
                {missing.length > 0 && <span className="kb-connect-logos">{missing.slice(0, 6).map((p) => <PlatformLogo key={p} platform={p} />)}</span>}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="kb-scroll">
          <div className="kb-shell kb-welcome">
            <div className="kb-core">
              <div className="kb-welcome-text">
                <span className="kb-eyebrow">GET STARTED</span>
                <h2>一次填写，<em>{platforms.length + 1} 个平台</em>同步发出</h2>
                <p>先接入你要发的平台账号。软件为每个账号开一个独立的官方后台窗口，你扫码登录一次，之后填一份内容就能发到所有平台。</p>
                <ol className="kb-steps">
                  <li><b>1</b><span>接入账号<small>选平台，手机扫码</small></span></li>
                  <li><b>2</b><span>填写内容<small>图文或视频，写一次</small></span></li>
                  <li><b>3</b><span>一键发布<small>自动填进各平台</small></span></li>
                </ol>
                <div className="kb-perks">
                  {["多账号隔离，互不串号", "自动填写，可直接发布", "定时发布，到点自动跑", "AI 改写与热点选题"].map((t) => <span key={t}><CheckCircleOutlined />{t}</span>)}
                </div>
              </div>
              <div className="orbit kb-orbit" aria-hidden>
                {platforms.map((pl, i) => (
                  <span key={pl.id} style={{ ["--i" as string]: i, ["--n" as string]: platforms.length + 1 }}>
                    <PlatformLogo platform={pl.id} />
                  </span>
                ))}
                <span style={{ ["--i" as string]: platforms.length, ["--n" as string]: platforms.length + 1 }}>
                  <i className="platform-logo"><img src={mpLogoUrl} alt="公众号" draggable={false} /></i>
                </span>
                <img className="orbit-core" src={brandUrl} alt="" />
              </div>
            </div>
          </div>
          <div className="kb-section-title"><span className="kb-eyebrow">STEP 1</span><b>选一个平台开始</b><small>可以随时回来接入更多</small></div>
          <PlatformPicker counts={{}} onPick={onAddPlatform} large />
        </div>
      )}
      <Modal open={allOpen} onCancel={() => setAllOpen(false)} footer={null} width={600} title={"需要你处理 · 共 " + alerts.length + " 条"} className="kb-modal">
        <div className="kb-modal-counts">
          {counts.map(([t, n]) => <em key={t} className={"kb-chip is-" + (t === "info" ? "run" : t === "muted" ? "mute" : t)}>{TONE_LABEL[t]} {n}</em>)}
          {mutedCount > 0 && <button type="button" className="kb-alerts-restore" onClick={() => void saveMutes({})}>已忽略 {mutedCount} 条 · 恢复</button>}
        </div>
        <ul className="kb-modal-list">
          {alerts.map((al) => {
            const first = actionsOf(al)[0];
            return (
              <li
                key={al.key}
                className={"is-" + al.tone}
                onClick={() => {
                  setAllOpen(false);
                  go(al);
                }}
              >
                <i />
                <span title={al.text}>{al.text}</span>
                <button type="button" className="kb-mute" title="24 小时内不再提醒这条" aria-label="忽略这条提醒" onClick={(e) => { e.stopPropagation(); mute(al.key); }}>
                  <EyeInvisibleOutlined />
                </button>
                {first && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAllOpen(false);
                      first.run();
                    }}
                  >
                    {first.label}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Modal>
      {actions.modals}
    </div>
  );
}
