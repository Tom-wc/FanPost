import { useEffect, useState } from "react";
import { Button, Input, Tag, Tooltip, message } from "antd";
import { RobotOutlined } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import type { AccountProfile } from "../../shared/hot";
import { accountLabel } from "../../shared/accounts";
import { PlatformLogo } from "./PlatformLogo";
import { showError } from "./hot-error";

interface ProfileEditorProps {
  account: Account;
  profile?: AccountProfile;
  onSaved: (p: AccountProfile) => void;
}

export function ProfileEditor({ account, profile, onSaved }: ProfileEditorProps) {
  const [niche, setNiche] = useState(profile?.niche || "");
  const [audience, setAudience] = useState(profile?.audience || "");
  const [tone, setTone] = useState(profile?.tone || "");
  const [keywords, setKeywords] = useState((profile?.keywords || []).join("、"));
  const [avoid, setAvoid] = useState((profile?.avoid || []).join("、"));
  const [winning, setWinning] = useState(profile?.winning || "");
  const [busy, setBusy] = useState<"" | "learn" | "save">("");
  useEffect(() => {
    setNiche(profile?.niche || "");
    setAudience(profile?.audience || "");
    setTone(profile?.tone || "");
    setKeywords((profile?.keywords || []).join("、"));
    setAvoid((profile?.avoid || []).join("、"));
    setWinning(profile?.winning || "");
  }, [profile]);
  const run = async (which: "learn" | "save") => {
    setBusy(which);
    try {
      if (which === "learn") onSaved(await window.fanpost.hotLearn(account.id));
      else onSaved(await window.fanpost.hotSaveProfile({ accountId: account.id, niche, audience, tone, keywords, avoid, winning }));
      message.success(which === "learn" ? "已根据作品生成画像，可以再手动改" : "画像已保存");
    } catch (e) {
      showError(e);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="hot-profile">
      <div className="hot-profile-head">
        <PlatformLogo platform={account.platform} />
        <b>{accountLabel(account)}</b>
        {profile?.updatedAt && profile.niche ? <Tag color="green">已有画像</Tag> : <Tag>未建画像</Tag>}
        <span className="grow" />
        <Tooltip title="后台打开这个账号的作品管理页，读一次标题和数据，交给你配置的 AI 总结。同一账号 6 小时内只读一次。">
          <Button size="small" icon={<RobotOutlined />} loading={busy === "learn"} disabled={account.loginStatus !== "logged_in"} onClick={() => void run("learn")}>从作品自动生成</Button>
        </Tooltip>
      </div>
      <div className="hot-profile-grid">
        <label>领域<Input size="small" value={niche} maxLength={200} onChange={(e) => setNiche(e.target.value)} placeholder="例如：护肤、母婴、职场" /></label>
        <label>受众<Input size="small" value={audience} maxLength={200} onChange={(e) => setAudience(e.target.value)} placeholder="例如：25-35 岁上班族女性" /></label>
        <label>语气<Input size="small" value={tone} maxLength={200} onChange={(e) => setTone(e.target.value)} placeholder="例如：亲切、干货" /></label>
        <label>关键词<Input size="small" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="用顿号分隔，热点按这些词匹配" /></label>
        <label>禁区词<Input size="small" value={avoid} onChange={(e) => setAvoid(e.target.value)} placeholder="含这些词的热点不推荐" /></label>
        <label className="wide">效果好的规律（爆款结构）<Input.TextArea size="small" autoSize={{ minRows: 2, maxRows: 4 }} value={winning} maxLength={400} onChange={(e) => setWinning(e.target.value)} placeholder="自动生成时 AI 会对比数据高低的作品总结：标题句式、开头、篇幅、发布时段。写稿时会沿用。" /></label>
      </div>
      <div><Button size="small" type="primary" ghost loading={busy === "save"} onClick={() => void run("save")}>保存画像</Button></div>
    </div>
  );
}
