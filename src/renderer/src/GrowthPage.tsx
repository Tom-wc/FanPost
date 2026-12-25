import { useState, type RefObject } from "react";
import type { LeaveGuard } from "./PublishComposer";
import { Button, Result } from "antd";
import { LockOutlined } from "@ant-design/icons";
import type { AppData } from "../../shared/types";
import { FEATURE_HOT } from "../../shared/license";
import { LeadsPage } from "./LeadsPage";
import { HotPage } from "./HotPage";
import { ContentPackPanel } from "./ContentPackPanel";
import { useFeature } from "./AddonPanel";
import { ErrorBoundary } from "./ErrorBoundary";
import { HelpLink } from "./Tutorial";

export type GrowthTab = "hot" | "pack" | "leads";

const TABS: GrowthTab[] = ["hot", "pack", "leads"];

const TAB_KEY = "fanpost.growthTab";

function readTab(): GrowthTab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    return TABS.find((t) => t === saved) ?? "hot";
  } catch {
    return "hot";
  }
}

const LOCKED = {
  hot: { title: "热点创作是扩展插件", text: "每天抓 6 个平台热榜，按账号赛道让 AI 挑出能切入的选题，按每个账号的画像分别写图文，进待审箱确认后存草稿。插件还附带内容包导入和评论 · 私信工作台：一个文件夹放好各平台的视频图文，一次导入、一键发到多个平台多个号；评论和私信的抓取、单条和批量回复也在插件里。需要单独的插件卡密。" },
  pack: { title: "内容包导入是热点创作插件的功能", text: "一个选题一个文件夹，按平台命名放好视频、图片和文案，一次导入后逐条预览，存草稿或一键发到多个平台多个号。激活热点创作插件后可用。" },
  leads: { title: "评论 · 私信是热点创作插件的功能", text: "评论和私信是一个工作台：把各平台作品下的评论和收到的私信抓到一个队列，按意向自动或批量回复。评论、私信都属于热点创作插件，激活插件卡密后可用。" },
};

const LOCKED_TOPIC: Record<keyof typeof LOCKED, "hot" | "pack" | "leads"> = { hot: "hot", pack: "pack", leads: "leads" };

function HotLocked({ kind, onActivate }: { kind: keyof typeof LOCKED; onActivate: () => void }) {
  return (
    <section className="panel growth-locked">
      <Result
        icon={<LockOutlined />}
        title={LOCKED[kind].title}
        subTitle={LOCKED[kind].text}
        extra={[
          <Button type="primary" key="go" onClick={onActivate}>去激活插件</Button>,
          <HelpLink key="help" topic={LOCKED_TOPIC[kind]} label="先看使用说明" />,
        ]}
      />
    </section>
  );
}

interface GrowthPageProps {
  data: AppData;
  setData: (d: AppData) => void;
  active: boolean;
  guard: RefObject<LeaveGuard | undefined>;
  onGoAccounts: () => void;
  onGoDrafts: (type: "image_text" | "video") => void;
  onGoSettings: () => void;
}

export function GrowthPage({ data, setData, active, guard, onGoAccounts, onGoDrafts, onGoSettings }: GrowthPageProps) {
  const [tab, setTabState] = useState<GrowthTab>(readTab);
  const [seen, setSeen] = useState<GrowthTab[]>(() => [tab]);
  const hotOn = useFeature(FEATURE_HOT);
  const setTab = (t: GrowthTab) => {
    setTabState(t);
    setSeen((list) => (list.includes(t) ? list : [...list, t]));
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      void 0;
    }
  };
  return (
    <div className="growth-page">
      <div className="settings-switch growth-switch" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "hot"} className={tab === "hot" ? "active" : ""} onClick={() => setTab("hot")}>
          <b>热点创作 {!hotOn && <LockOutlined className="growth-lock" />}</b>
          <small>按账号赛道选热点，AI 分账号写稿</small>
        </button>
        <button type="button" role="tab" aria-selected={tab === "pack"} className={tab === "pack" ? "active" : ""} onClick={() => setTab("pack")}>
          <b>内容包导入 {!hotOn && <LockOutlined className="growth-lock" />}</b>
          <small>按平台放好素材，一次导入多平台视频图文</small>
        </button>
        <button type="button" role="tab" aria-selected={tab === "leads"} className={tab === "leads" ? "active" : ""} onClick={() => setTab("leads")}>
          <b>评论 · 私信 {!hotOn && <LockOutlined className="growth-lock" />}</b>
          <small>抓取评论和私信，按意向自动或批量回复</small>
        </button>
      </div>
      <div className="growth-body">
        <ErrorBoundary>
          {seen.includes("hot") ? (
            <div className="growth-pane" hidden={tab !== "hot"}>
              {hotOn ? (
                <HotPage data={data} setData={setData} active={active} guard={guard} onGoDrafts={onGoDrafts} />
              ) : (
                <HotLocked kind="hot" onActivate={onGoSettings} />
              )}
            </div>
          ) : null}
          {tab === "pack" ? (
            hotOn ? (
              <ContentPackPanel accounts={data.accounts} setData={setData} onDrafts={onGoDrafts} />
            ) : (
              <HotLocked kind="pack" onActivate={onGoSettings} />
            )
          ) : tab === "leads" ? (
            hotOn ? (
              <LeadsPage accounts={data.accounts} onGoAccounts={onGoAccounts} />
            ) : (
              <HotLocked kind="leads" onActivate={onGoSettings} />
            )
          ) : null}
        </ErrorBoundary>
      </div>
    </div>
  );
}
