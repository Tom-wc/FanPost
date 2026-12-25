import { Alert, Button } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import { accountLabel } from "../../shared/accounts";
import { KIND_LABEL, accountsForKind, kindPlatformNames, type GenKind } from "../../shared/hot-kind";
import { PlatformLogo } from "./PlatformLogo";

interface HotAccountPickerProps {
  online: Account[];
  kind: GenKind;
  picked: string[];
  setPicked: (next: string[] | ((cur: string[]) => string[])) => void;
  hasProfile: (id: string) => boolean;
}

export function HotAccountPicker({ online, kind, picked, setPicked, hasProfile }: HotAccountPickerProps) {
  const fit = accountsForKind(online, kind);
  const allIds = fit.map((a) => a.id);
  const allOn = picked.length > 0 && picked.length === allIds.length;
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  return (
    <div className="hot-step">
      <div className="hot-step-title">
        <span className="hot-step-no">3</span>分发账号
        <span className="muted hot-step-sub">已选 {picked.length} 个</span>
        <span className="grow" />
        <Button size="small" type="link" disabled={!fit.length} onClick={() => setPicked(allOn ? [] : allIds)}>{allOn ? "取消全选" : "全选"}</Button>
      </div>
      {!online.length ? (
        <Alert type="warning" showIcon message="没有在线账号，先到账号页登录" />
      ) : !fit.length ? (
        <Alert type="info" showIcon message={"在线账号里没有能发" + KIND_LABEL[kind] + "的平台。支持" + KIND_LABEL[kind] + "的有：" + kindPlatformNames(kind).join("、")} />
      ) : (
        <div className="hot-acc-grid">
          {fit.map((a) => {
            const on = picked.includes(a.id);
            return (
              <button key={a.id} type="button" className={"hot-acc" + (on ? " on" : "")} onClick={() => toggle(a.id)}>
                <PlatformLogo platform={a.platform} />
                <span className="hot-acc-name">{accountLabel(a)}</span>
                {!hasProfile(a.id) ? <small>无画像</small> : null}
                {on && <CheckCircleFilled className="hot-acc-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
