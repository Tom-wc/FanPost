import { useState } from "react";
import { Alert, Button, Input, message } from "antd";
import type { Account, Platform } from "../../shared/types";
import { parseProxy } from "../../shared/account-env";
import { platformMap } from "../../shared/platforms";
import { ExtractRow, PROXY_HINT, PublicIpHint, errText } from "./EnvPanel";
import { PromoSlotView } from "./Promo";
import { PlatformLogo } from "./PlatformLogo";

interface AddNetworkProps {
  platform: Platform;
  peers: number;
  create: () => Promise<Account | undefined>;
  onReady: (account: Account) => void;
  onSkip: () => Promise<void>;
}

export function AddNetwork({ platform, peers, create, onReady, onSkip }: AddNetworkProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"local" | "proxy">();
  const [failure, setFailure] = useState("");
  const name = platformMap[platform].name;

  const run = async (kind: "local" | "proxy", work: () => Promise<void>) => {
    setBusy(kind);
    setFailure("");
    try {
      await work();
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(undefined);
    }
  };

  const skip = () => run("local", onSkip);

  const bind = () =>
    run("proxy", async () => {
      const proxy = parseProxy(text.trim());
      if (!proxy) throw new Error("代理格式不对。" + PROXY_HINT);
      const a = await create();
      if (!a) return;
      await window.fanpost.setEnvProxy(a.id, proxy);
      const exit = (await window.fanpost.checkEnvExit(a.id)).accounts[a.id]?.exit;
      if (!exit || exit.error) {
        setFailure(exit?.error || "查不到出口 IP");
        return;
      }
      message.success("代理通了，出口 " + exit.ip + (exit.region ? "（" + exit.region + "）" : "") + "，正在打开登录页");
      onReady(a);
    });

  return (
    <div className="an-step">
      <div className="pp-head">
        <span className="kb-eyebrow">NETWORK</span>
        <PromoSlotView slot="env" variant="strip" />
        <h2 className="an-title">
          <PlatformLogo platform={platform} />
          先给第 {peers + 1} 个{name}号配网络
        </h2>
        <p>
          {name}已经有 {peers} 个号在用本机网络。同平台多个号共用一个 IP 容易被关联，平台也会记住登录时的 IP，所以建议登录前就给这个号绑独立 IP，第一次登录就走代理。
        </p>
      </div>
      <div className="an-proxy">
        <div className="env-field">
          <label>提取链接</label>
          <ExtractRow need={1} onLines={(lines) => setText(lines[0] || "")} />
        </div>
        <div className="env-field">
          <label>
            代理<small>提取后自动填好，也可以直接粘贴</small>
          </label>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={PROXY_HINT} />
        </div>
        <PublicIpHint />
        {failure && (
          <Alert
            type="warning"
            showIcon
            message={"代理没测通：" + failure}
            description="核对代理地址和账号密码；白名单验证的，先把上面的本机公网 IP 加进代理商后台。改好再测一次，或者先用本机网络登录。"
          />
        )}
      </div>
      <div className="an-actions">
        <span className="muted">不配置就用本机网络登录，以后可以在「设置 → 账号环境」补绑</span>
        <Button onClick={() => void skip()} loading={busy === "local"} disabled={!!busy}>
          暂不配置，直接登录
        </Button>
        <Button type="primary" onClick={() => void bind()} loading={busy === "proxy"} disabled={!!busy || !text.trim()}>
          {failure ? "重新测试" : "测试并打开登录页"}
        </Button>
      </div>
    </div>
  );
}
