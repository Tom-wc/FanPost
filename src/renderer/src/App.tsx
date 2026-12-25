import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { App as AntApp, Button, ConfigProvider, Modal, message } from "antd";
import zhCN from "antd/locale/zh_CN";
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  SettingOutlined,
  InfoCircleOutlined,
  CloseOutlined,
  HomeOutlined,
  ImportOutlined,
  PictureOutlined,
  PlaySquareOutlined,
  TeamOutlined,
  PlusOutlined,
  ReloadOutlined,
  UploadOutlined,
  WechatOutlined,
  RiseOutlined,
} from "@ant-design/icons";
import type { Account, AppData, ContentType, Platform, PublishTask, SavedDraft } from "../../shared/types";
import { platformMap, platforms } from "../../shared/platforms";
import { PlatformLogo } from "./PlatformLogo";
import { PublishComposer, type LeaveGuard } from "./PublishComposer";
import { DraftList } from "./DraftList";
import { useLeaveConfirm } from "./LeaveConfirm";
import { MissedSchedules } from "./MissedSchedules";
import dayjs from "dayjs";
import { AppstoreOutlined, ClockCircleOutlined } from "@ant-design/icons";
import { draftLabel } from "../../shared/drafts";
import { needsYou } from "../../shared/task-outcome";
import { PublishRecords } from "./PublishRecords";
import { ErrorBoundary } from "./ErrorBoundary";
import { AccountBoard } from "./AccountBoard";
import { PlatformPicker } from "./PlatformPicker";
import { AddNetwork } from "./AddNetwork";
import { useLicenseView } from "./AddonPanel";
import { shouldAskNetwork } from "../../shared/account-env";
import { SettingsPage } from "./SettingsPage";
import { UpgradeModal, handleQuota } from "./LicensePanel";
import { DEFAULT_SETTINGS, accountLabel, countByPlatform } from "../../shared/accounts";
import { NotificationBell, NotificationCenter } from "./NotificationCenter";
import { StatButton, StatPanel, type StatKind } from "./StatPanel";
import { BatchControl } from "./BatchControl";
import { ImportModal } from "./ImportModal";
import { MpPage } from "./MpPage";
import { GrowthPage } from "./GrowthPage";
import { AboutPage } from "./AboutPage";
import { NoticeBar, PromoSlotView, useAppInfo } from "./Promo";
import { UpdatePrompt } from "./UpdatePrompt";
import { HelpLink, TutorialHost } from "./Tutorial";
import type { TutorialTopic } from "../../shared/tutorial";
import type { UpdateSnooze } from "../../shared/types";
import { antTheme, applyCssVars, findTheme, loadThemeId, saveThemeId, type ThemeId } from "./theme";
const brandUrl = new URL("./assets/brand.png", import.meta.url).href;

type Page = "accounts" | "image" | "video" | "mp" | "growth" | "settings" | "about";
const STATS: Array<{ kind: StatKind; label: string; tone: (n: number) => "ok" | "warn" | "bad" | undefined }> = [
  { kind: "online", label: "在线账号", tone: () => "ok" },
  { kind: "offline", label: "已掉线", tone: (n) => (n ? "bad" : undefined) },
  { kind: "waiting", label: "待你点发布", tone: (n) => (n ? "warn" : undefined) },
  { kind: "done", label: "已发布", tone: () => undefined },
];
const empty: AppData = { accounts: [], drafts: [], savedDrafts: [], tasks: [], accountSelections: {}, notifications: [], settings: DEFAULT_SETTINGS, publishLog: [], mpDrafts: [] };
const NAV: Array<{ key: Page; label: string; icon: React.ReactNode }> = [
  { key: "accounts", label: "账号", icon: <TeamOutlined /> },
  { key: "image", label: "图文", icon: <PictureOutlined /> },
  { key: "video", label: "视频", icon: <PlaySquareOutlined /> },
  { key: "mp", label: "公众号", icon: <WechatOutlined /> },
  { key: "growth", label: "增长", icon: <RiseOutlined /> },
];
const PAGE_HELP: Record<Page, TutorialTopic> = { accounts: "accounts", image: "compose", video: "compose", mp: "mp", growth: "growth", settings: "settings", about: "start" };
const PAGE_TITLE: Record<Page, { eyebrow: string; title: string }> = {
  accounts: { eyebrow: "ACCOUNTS", title: "账号工作台" },
  image: { eyebrow: "IMAGE · TEXT", title: "图文一键分发" },
  video: { eyebrow: "VIDEO", title: "视频一键分发" },
  mp: { eyebrow: "OFFICIAL ACCOUNT", title: "公众号文章" },
  growth: { eyebrow: "GROWTH TOOLS", title: "增长工具" },
  settings: { eyebrow: "SETTINGS", title: "设置" },
  about: { eyebrow: "ABOUT", title: "关于与免责" },
};

function Main({ themeId, setThemeId }: { themeId: ThemeId; setThemeId: (id: ThemeId) => void }) {
  const [data, setData] = useState(empty),
    [page, setPage] = useState<Page>("accounts"),
    [active, setActive] = useState<string>(),
    [tabs, setTabs] = useState<string[]>([]),
    [addOpen, setAddOpen] = useState(false),
    [netFor, setNetFor] = useState<Platform>(),
    [notifyOpen, setNotifyOpen] = useState(false),
    [statOpen, setStatOpen] = useState<StatKind>(),
    [overlays, setOverlays] = useState<string[]>([]),
    [dataReady, setDataReady] = useState(false),
    host = useRef<HTMLDivElement>(null),
    guard = useRef<LeaveGuard | undefined>(undefined),
    [growthSeen, setGrowthSeen] = useState(false);
  const leave = useLeaveConfirm(guard);
  useEffect(() => {
    if (page === "growth") setGrowthSeen(true);
  }, [page]);
  const pending = useRef<Account | undefined>(undefined);
  const license = useLicenseView();
  const go = async (next: Page) => {
    if (next === page) return true;
    if (!(await leave.confirm())) return false;
    setPage(next);
    return true;
  };
  const [envEntry, setEnvEntry] = useState(0);
  const openEnvSettings = async () => {
    if (await go("settings")) setEnvEntry(Date.now());
  };
  const [draftsNonce, setDraftsNonce] = useState(0);
  const goRecords = async (type: ContentType) => {
    lastSection[type] = "records";
    if (await go(type === "video" ? "video" : "image")) setDraftsNonce((n) => n + 1);
  };
  const goDrafts = async (type: ContentType = "image_text") => {
    lastSection[type] = "drafts";
    if (await go(type === "video" ? "video" : "image")) setDraftsNonce((n) => n + 1);
  };
  useEffect(
    () =>
      window.fanpost.onCloseRequest(async () => {
        if (await leave.confirm()) await window.fanpost.confirmClose();
      }),
    [],
  );
  const refresh = () =>
    window.fanpost.getData().then((d) => {
      setData(d);
      setDataReady(true);
    });
  useEffect(() => {
    refresh();
    return window.fanpost.onDataChanged(refresh);
  }, []);
  useEffect(() => window.fanpost.onNotificationOpen(() => setNotifyOpen(true)), []);
  const appInfo = useAppInfo();
  const hasUpdate = !!appInfo?.hasUpdate;
  const saveSnooze = async (next: UpdateSnooze | null) => {
    try {
      setData(await window.fanpost.updateSettings({ updateSnooze: next }));
    } catch (e) {
      message.error("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };
  useEffect(
    () =>
      window.fanpost.onNotification((n) => {
        const show = n.level === "error" ? message.error : n.level === "warning" ? message.warning : n.level === "success" ? message.success : message.info;
        show(n.title, 4);
      }),
    [],
  );
  useEffect(() => {
    if (notifyOpen || statOpen || overlays.length) window.fanpost.hideBrowser();
    else if (page === "accounts" && active) window.fanpost.showBrowser(active);
  }, [notifyOpen, statOpen, overlays.length]);
  const overlay = (key: string) => (open: boolean) => setOverlays((o) => (open ? (o.includes(key) ? o : [...o, key]) : o.filter((x) => x !== key)));
  useEffect(() => {
    window.fanpost
      .getRecovery()
      .then((status) => {
        if (status.warning) message.warning(status.warning, 8);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (page !== "accounts") {
      window.fanpost.hideBrowser();
      setActive(undefined);
    }
  }, [page]);
  useLayoutEffect(() => {
    if (page !== "accounts" || !active) return;
    const update = () => {
      const r = host.current?.getBoundingClientRect();
      if (r) window.fanpost.setBrowserBounds({ x: r.x, y: r.y, width: r.width, height: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    if (host.current) ro.observe(host.current);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [page, active]);
  async function choose(a: Account) {
    if (!tabs.includes(a.id)) setTabs([...tabs, a.id]);
    setActive(a.id);
    await window.fanpost.showBrowser(a.id);
  }
  async function backToBoard() {
    setActive(undefined);
    await window.fanpost.hideBrowser();
  }
  async function closeTab(id: string) {
    await window.fanpost.closeBrowser(id);
    const next = tabs.filter((x) => x !== id);
    setTabs(next);
    if (active === id) {
      const id2 = next.at(-1);
      setActive(id2);
      if (id2) await window.fanpost.showBrowser(id2);
      else await window.fanpost.hideBrowser();
    }
  }
  async function openTask(task: PublishTask) {
    await openTasks([task]);
  }
  async function openTasks(list: PublishTask[], published = false) {
    const picked = list.filter((t, i) => list.findIndex((x) => x.accountId === t.accountId) === i);
    if (!picked.length || !(await go("accounts"))) return;
    for (const t of picked) {
      if (published) await window.fanpost.openPublished(t.id).catch(() => undefined);
      else setData(await window.fanpost.openTask(t.id));
    }
    const ids = picked.map((t) => t.accountId);
    setTabs((cur) => [...cur, ...ids.filter((id) => !cur.includes(id))]);
    setPage("accounts");
    setActive(ids[0]);
    setTimeout(() => window.fanpost.showBrowser(ids[0], "reveal"), 80);
    if (picked.length > 1) message.info("已打开 " + picked.length + " 个账号的页面，点上方标签逐个切换");
  }
  async function create(platform: Platform): Promise<Account | undefined> {
    if (pending.current) return pending.current;
    try {
      const result = await window.fanpost.addAccount({ platform });
      setData(result);
      const account = result.accounts.at(-1);
      pending.current = account;
      return account;
    } catch (e) {
      closeAdd();
      if (!handleQuota(e)) message.error(String(e instanceof Error ? e.message : e));
      return undefined;
    }
  }
  function closeAdd() {
    setAddOpen(false);
    setNetFor(undefined);
  }
  async function openLogin(account: Account) {
    pending.current = undefined;
    closeAdd();
    await choose(account);
    message.info("请在平台官方页面扫码登录，登录后会自动读取账号名称");
  }
  async function loginLocal(platform: Platform) {
    const made = pending.current;
    if (made) await window.fanpost.setEnvProxy(made.id, null).catch(() => undefined);
    const account = made || (await create(platform));
    if (account) await openLogin(account);
  }
  async function add(platform: Platform) {
    pending.current = undefined;
    const full = !!license && (accountCounts[platform] || 0) >= license.limit;
    if (!full && shouldAskNetwork(platform, data.accounts)) {
      setNetFor(platform);
      setAddOpen(true);
      return;
    }
    await loginLocal(platform);
  }
  const showAccount = async (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    if (!a || !(await go("accounts"))) return;
    void choose(a);
  };
  const online = data.accounts.filter((a) => a.loginStatus === "logged_in").length;
  const offline = data.accounts.filter((a) => a.loginStatus === "logged_out").length;
  const waiting = data.tasks.filter(needsYou).length;
  const done = data.tasks.filter((t) => t.status === "success").length;
  const head = PAGE_TITLE[page];
  const statValue: Record<StatKind, number> = { online, offline, waiting, done };
  const accountCounts = countByPlatform(data.accounts);
  const activeAccount = data.accounts.find((a) => a.id === active);
  return (
    <div className="shell">
      <div className="grain" aria-hidden />
      <nav className="rail" aria-label="主导航">
        <div className="rail-brand">
          <img src={brandUrl} alt="浪叉" />
        </div>
        {NAV.map((n) => (
          <button key={n.key} className={"rail-item" + (page === n.key ? " active" : "")} onClick={() => void go(n.key)} aria-current={page === n.key ? "page" : undefined}>
            <span className="glyph" aria-hidden>{n.icon}</span>
            <span className="rail-label">{n.label}</span>
          </button>
        ))}
        <div className="rail-foot">
          <NotificationBell data={data} onOpen={() => setNotifyOpen(true)} />
          <button className={"rail-item" + (page === "settings" ? " active" : "")} aria-label="设置" aria-current={page === "settings" ? "page" : undefined} onClick={() => void go("settings")}>
            <SettingOutlined className="glyph" />
            <span className="rail-label">设置</span>
          </button>
          <button className={"rail-item" + (page === "about" ? " active" : "")} aria-label="关于" title={hasUpdate ? "有新版本" : undefined} aria-current={page === "about" ? "page" : undefined} onClick={() => void go("about")}>
            <InfoCircleOutlined className="glyph" />
            {hasUpdate && <span className="rail-dot" aria-hidden />}
            <span className="rail-label">关于</span>
          </button>
        </div>
      </nav>
      <main className="stage">
        <header className="masthead">
          <div className="masthead-title">
            <span className="eyebrow">{head.eyebrow}</span>
            <h1>{head.title}</h1>
            <HelpLink topic={PAGE_HELP[page]} label="本页教程" />
          </div>
          <BatchControl data={data} onOverlay={overlay} />
          <div className="stats">
            {STATS.map((st) => (
              <StatButton
                key={st.kind}
                kind={st.kind}
                value={statValue[st.kind]}
                label={st.label}
                tone={st.tone(statValue[st.kind])}
                open={statOpen === st.kind}
                onOpenChange={(o) => setStatOpen(o ? st.kind : undefined)}
              >
                <StatPanel kind={st.kind} data={data} setData={setData} onShowAccount={showAccount} onOpenTask={openTask} onClose={() => setStatOpen(undefined)} />
              </StatButton>
            ))}
          </div>
        </header>
        <NoticeBar />
        {growthSeen || page === "growth" ? (
          <div className="stage-body" hidden={page !== "growth"}>
            <GrowthPage data={data} setData={setData} active={page === "growth"} guard={guard} onGoAccounts={() => void go("accounts")} onGoDrafts={(t) => void goDrafts(t)} onGoSettings={() => void go("settings")} />
          </div>
        ) : null}
        <div className="stage-body" key={page} hidden={page === "growth"}>
          {page === "accounts" ? (
            <div className={"accounts" + (active && activeAccount ? " is-browsing" : "")}>
              {active && activeAccount ? (
                <section className="browser-shell panel">
                  <div className="browser-tabs" role="tablist">
                    <button type="button" className="browser-back" onClick={() => void backToBoard()}>
                      <AppstoreOutlined /> 账号看板
                    </button>
                    {tabs.map((id) => {
                      const a = data.accounts.find((x) => x.id === id);
                      return a ? (
                        <div key={id} role="tab" aria-selected={active === id} className={"browser-tab" + (active === id ? " active" : "")} onClick={() => choose(a)}>
                          <PlatformLogo platform={a.platform} />
                          <span>{accountLabel(a)}</span>
                          <CloseOutlined aria-label="关闭标签" onClick={(e) => { e.stopPropagation(); closeTab(id); }} />
                        </div>
                      ) : null;
                    })}
                  </div>
                  <div className="browser-bar">
                    <div className="nav-btns">
                      <Button type="text" icon={<ArrowLeftOutlined />} aria-label="后退" onClick={() => window.fanpost.browserNavigate("back", active)} />
                      <Button type="text" icon={<ArrowRightOutlined />} aria-label="前进" onClick={() => window.fanpost.browserNavigate("forward", active)} />
                      <Button type="text" icon={<ReloadOutlined />} aria-label="刷新" onClick={() => window.fanpost.browserNavigate("reload", active)} />
                      <Button type="text" icon={<HomeOutlined />} aria-label="首页" onClick={() => window.fanpost.browserNavigate("home", active)} />
                    </div>
                    <span className="url num">{platformMap[activeAccount.platform].homeUrl}</span>
                    <Button type="primary" icon={<UploadOutlined />} onClick={() => window.fanpost.showBrowser(active, "publish")}>
                      进入发布页
                    </Button>
                  </div>
                  <div ref={host} className="browser-host" />
                </section>
              ) : (
                <>
                  <PromoSlotView slot="home" variant="strip" />
                  <AccountBoard
                    data={data}
                    setData={setData}
                    onOpen={(a) => void choose(a)}
                    onPublish={(a) => void choose(a).then(() => window.fanpost.showBrowser(a.id, "publish"))}
                    onAdd={() => setAddOpen(true)}
                    onAddPlatform={(p) => void add(p)}
                    onRemoved={closeTab}
                    onOpenDraft={(id) => {
                      const d = data.drafts.find((x) => x.id === id);
                      void goRecords(d?.type === "video" ? "video" : "image_text");
                    }}
                    onOpenLeads={() => {
                      try {
                        localStorage.setItem("fanpost.growthTab", "leads");
                      } catch {
                        void 0;
                      }
                      void go("growth");
                    }}
                  />
                </>
              )}
            </div>
          ) : page === "mp" ? (
            <ErrorBoundary>
              <MpPage data={data} setData={setData} guard={guard} confirmLeave={leave.confirm} />
            </ErrorBoundary>
          ) : page === "growth" ? null : page === "settings" ? (
            <SettingsPage data={data} setData={setData} guard={guard} onGoLead={() => void go("growth")} envEntry={envEntry} themeId={themeId} setThemeId={setThemeId} />
          ) : page === "about" ? (
            <AboutPage />
          ) : (
            <ErrorBoundary>
              <Publish key={page + ":" + draftsNonce} type={page === "video" ? "video" : "image_text"} data={data} setData={setData} openTask={openTask} openTasks={openTasks} guard={guard} confirmLeave={leave.confirm} />
            </ErrorBoundary>
          )}
        </div>
      </main>
      <UpgradeModal />
      <UpdatePrompt info={appInfo} snooze={data.settings.updateSnooze} ready={dataReady} onSnooze={(s) => void saveSnooze(s)} />
      <TutorialHost onOverlay={overlay("tutorial")} />
      {leave.modal}
      <MissedSchedules />
      <NotificationCenter open={notifyOpen} onClose={() => setNotifyOpen(false)} data={data} setData={setData} onShowAccount={showAccount} onOpenTask={openTask} onOpenTasks={openTasks} onOpenEnv={() => void openEnvSettings()} />
      <Modal
        title={null}
        width={820}
        open={addOpen}
        footer={null}
        className="pp-modal"
        onCancel={async () => {
          if (netFor) return loginLocal(netFor);
          setAddOpen(false);
          if (active) await window.fanpost.showBrowser(active);
        }}
        destroyOnHidden
      >
        {netFor ? (
          <AddNetwork
            platform={netFor}
            peers={data.accounts.filter((a) => a.platform === netFor && a.id !== pending.current?.id).length}
            create={() => create(netFor)}
            onReady={(a) => void openLogin(a)}
            onSkip={() => loginLocal(netFor)}
          />
        ) : (
          <>
            <div className="pp-head">
              <span className="kb-eyebrow">CONNECT</span>
              <h2>接入一个平台账号</h2>
              <p>选好平台后直接打开官方扫码页，用手机 App 扫码登录。账号密码不经过软件，同一平台可以接入多个账号，登录互不影响。</p>
            </div>
            <PlatformPicker counts={accountCounts} onPick={(p) => void add(p)} />
            <p className="pp-foot">公众号不在这里接入：左侧「公众号」页单独配置，走微信官方接口。</p>
          </>
        )}
      </Modal>
    </div>
  );
}

type Section = "compose" | "drafts" | "records";
const lastSection: Partial<Record<ContentType, Section>> = {};

function Publish({
  type,
  data,
  setData,
  openTask,
  openTasks,
  guard,
  confirmLeave,
}: {
  type: ContentType;
  data: AppData;
  setData: (d: AppData) => void;
  openTask: (task: PublishTask) => Promise<void>;
  openTasks: (list: PublishTask[], published?: boolean) => Promise<void>;
  guard: React.RefObject<LeaveGuard | undefined>;
  confirmLeave: () => Promise<boolean>;
}) {
  const [section, setSectionState] = useState<Section>(() => lastSection[type] || "compose"),
    [editing, setEditing] = useState<SavedDraft>(),
    [composerKey, setComposerKey] = useState(0),
    [importOpen, setImportOpen] = useState(false),
    [scheduledAt, setScheduledAt] = useState<string | undefined>(undefined);
  const scheduleApi = useRef<{ open: () => void; cancel: () => void } | undefined>(undefined);
  const pending = data.tasks.filter((t) => needsYou(t) && data.drafts.find((d) => d.id === t.draftId)?.type === type).length;
  const draftCount = data.savedDrafts.filter((d) => d.type === type).length;
  const kind = type === "video" ? "视频" : "图文";
  const setSection = (next: Section) => {
    lastSection[type] = next;
    setSectionState(next);
  };
  const switchTo = async (next: Section) => {
    if (next === section) return;
    if (section === "compose" && !(await confirmLeave())) return;
    setSection(next);
  };
  const startNew = async () => {
    if (section === "compose" && !(await confirmLeave())) return;
    setEditing(undefined);
    setComposerKey((k) => k + 1);
    setSection("compose");
  };
  const edit = (draft: SavedDraft) => {
    setEditing(draft);
    setComposerKey((k) => k + 1);
    setSection("compose");
  };
  return (
    <div className="publish">
      <div className="publish-bar">
        <div className="switcher" role="tablist">
          <button role="tab" aria-selected={section === "compose"} className={section === "compose" ? "active" : ""} onClick={() => void switchTo("compose")}>
            {editing ? "编辑草稿" : "新建" + kind}
          </button>
          <button role="tab" aria-selected={section === "drafts"} className={section === "drafts" ? "active" : ""} onClick={() => void switchTo("drafts")}>
            草稿箱{draftCount > 0 && <b className="num is-soft">{draftCount}</b>}
          </button>
          <button role="tab" aria-selected={section === "records"} className={section === "records" ? "active" : ""} onClick={() => void switchTo("records")}>
            发布记录{pending > 0 && <b className="num">{pending}</b>}
          </button>
        </div>
        {section === "compose" && editing && (
          <span className="editing-note">
            正在编辑：<b>{draftLabel(editing)}</b>
            <Button size="small" type="link" icon={<PlusOutlined />} onClick={() => void startNew()}>
              新建{kind}
            </Button>
          </span>
        )}
        <div className="bar-acts">
          {type === "image_text" && (
            <Button className="import-btn" icon={<ImportOutlined />} onClick={async () => { if (section !== "compose" || (await confirmLeave())) setImportOpen(true); }}>
              导入图文
            </Button>
          )}
          {section === "compose" && (
            <>
              {scheduledAt && (
                <Button size="small" type="text" onClick={() => scheduleApi.current?.cancel()}>
                  取消定时
                </Button>
              )}
              <Button
                className="import-btn"
                icon={<ClockCircleOutlined />}
                type={scheduledAt ? "default" : "primary"}
                ghost={!scheduledAt}
                onClick={() => {
                  if (!scheduleApi.current) return;
                  scheduleApi.current.open();
                }}
              >
                {scheduledAt ? "已定时 " + dayjs(scheduledAt).format("MM-DD HH:mm") : "定时发布"}
              </Button>
            </>
          )}
        </div>
      </div>
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} setData={setData} onOpenDraft={edit} onBatchDone={() => setSection("drafts")} />
      {section === "compose" ? (
        <PublishComposer
          key={composerKey}
          type={type}
          data={data}
          setData={setData}
          initial={editing}
          guard={guard}
          scheduleApi={scheduleApi}
          onScheduledAt={setScheduledAt}
          onSaved={setEditing}
          onStarted={() => {
            setEditing(undefined);
            setComposerKey((k) => k + 1);
            setSection("records");
          }}
        />
      ) : section === "drafts" ? (
        <DraftList type={type} data={data} setData={setData} onEdit={edit} />
      ) : (
        <PublishRecords type={type} data={data} setData={setData} openTask={openTask} openTasks={openTasks} />
      )}
    </div>
  );
}

export default function App() {
  const [themeId, setThemeIdState] = useState<ThemeId>(loadThemeId);
  const def = findTheme(themeId);
  useLayoutEffect(() => applyCssVars(def), [def]);
  const config = useMemo(() => antTheme(def), [def]);
  const setThemeId = (id: ThemeId) => {
    setThemeIdState(id);
    saveThemeId(id);
  };
  return (
    <ConfigProvider theme={config} locale={zhCN}>
      <AntApp>
        <Main themeId={themeId} setThemeId={setThemeId} />
      </AntApp>
    </ConfigProvider>
  );
}
