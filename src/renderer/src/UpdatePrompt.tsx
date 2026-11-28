import { useEffect, useRef, useState } from "react";
import { Button, Modal, Typography, message } from "antd";
import { CloudDownloadOutlined } from "@ant-design/icons";
import type { AppInfoView } from "../../shared/app-info";
import type { UpdateSnooze } from "../../shared/types";
import { UPDATE_SNOOZE_MS, updatePromptDue } from "../../shared/update";

let forceSeq = 0;
const forceListeners = new Set<() => void>();

export function forceUpdatePrompt(): void {
  forceSeq += 1;
  for (const l of forceListeners) l();
}

const DOWNSIDES = [
  "平台一改版，旧版的自动填写就会失效。只有新版会跟着适配，旧版会一直卡在同一个地方，得手动填。",
  "平台的字数、图片数、必填声明和风控规则会变。旧版缺少新的校验，可能填完才发现不合规，白做一次。",
  "新版修掉的登录检测、发布结果核对、评论抓取等问题，旧版还会继续出现，只能自己绕过去。",
  "以后新增的平台和功能只在新版里提供，旧版不会补上。",
];

interface UpdatePromptProps {
  info?: AppInfoView;
  snooze: UpdateSnooze | null;
  ready: boolean;
  onSnooze: (snooze: UpdateSnooze) => void;
}

export function UpdatePrompt({ info, snooze, ready, onSnooze }: UpdatePromptProps) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<"main" | "ignore">("main");
  const [forcedAt, setForcedAt] = useState(0);
  const shownFor = useRef<string | undefined>(undefined);
  const handledForce = useRef(0);

  useEffect(() => {
    const bump = () => setForcedAt(forceSeq);
    forceListeners.add(bump);
    return () => void forceListeners.delete(bump);
  }, []);

  useEffect(() => {
    const latest = info?.latestVersion;
    if (!info?.hasUpdate || !latest) return;
    if (forcedAt > handledForce.current) {
      handledForce.current = forcedAt;
      shownFor.current = latest;
      setStage("main");
      setOpen(true);
      return;
    }
    if (!ready || shownFor.current === latest) return;
    if (!updatePromptDue(info, snooze, Date.now())) return;
    shownFor.current = latest;
    setStage("main");
    setOpen(true);
  }, [info, snooze, ready, forcedAt]);

  const download = async () => {
    try {
      await window.fanpost.openAppLink("downloadUrl");
      setOpen(false);
      message.success("已打开网盘，下载最新版覆盖安装即可，账号、草稿和授权都会保留", 6);
    } catch (e) {
      message.error("打开网盘失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };

  const skip = () => {
    if (info?.latestVersion) onSnooze({ version: info.latestVersion, until: Date.now() + UPDATE_SNOOZE_MS });
    setOpen(false);
  };

  const notes = (info?.releaseNotes || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const canDownload = !!info?.downloadUrl;

  return (
    <Modal open={open} width={580} footer={null} closable={false} maskClosable={false} keyboard={false} className="up-modal">
      {stage === "main" ? (
        <>
          <div className="up-head">
            <span className="kb-eyebrow">VERSION UPDATE</span>
            <h2>新版本 {info?.latestVersion} 已发布</h2>
            <p>
              你正在使用的是 {info?.version}，新版本已经放到网盘。覆盖安装即可，账号登录、草稿、发布记录和授权都会保留，不用重新激活。
            </p>
          </div>
          <section className="up-notes">
            <h3>这次更新了什么</h3>
            {notes.length ? (
              <ul>
                {notes.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">修复已知问题，适配平台最新的页面和规则。</p>
            )}
          </section>
          <section className="up-dl">
            <div className="up-dl-main">
              <b>网盘下载</b>
              {info?.downloadUrl ? <span className="up-url">{info.downloadUrl}</span> : <span className="muted">链接见卖家发货消息里的网盘</span>}
            </div>
            {info?.downloadCode && <Typography.Text copyable={{ text: info.downloadCode }}>提取码 {info.downloadCode}</Typography.Text>}
          </section>
          <p className="up-hint">Windows 下载 FanPost-Setup 开头的 exe 直接安装；Mac 按芯片下载 dmg，覆盖安装后如果提示「已损坏」，按发货消息里的终端命令再执行一次。</p>
          <div className="up-actions">
            <Button onClick={() => setStage("ignore")}>暂不更新</Button>
            <Button type="primary" icon={<CloudDownloadOutlined />} disabled={!canDownload} onClick={() => void download()}>
              去网盘下载
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="up-head">
            <span className="kb-eyebrow">SKIP UPDATE</span>
            <h2>不更新，这些问题会一直留在旧版</h2>
            <p>更新是免费的，不影响已有账号、草稿和授权。跳过之后会遇到：</p>
          </div>
          <ul className="up-risk">
            {DOWNSIDES.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="up-hint">跳过的话 3 天后会再提醒一次。期间关于页的下载入口和小橙点一直都在，也可以随时点「检查更新」。</p>
          <div className="up-actions">
            <Button onClick={skip}>仍然忽略（3 天后再提醒）</Button>
            <Button type="primary" icon={<CloudDownloadOutlined />} disabled={!canDownload} onClick={() => void download()}>
              还是去更新
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
