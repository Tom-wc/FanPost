import { Alert, Button } from "antd";
import type { MpHealthState } from "./useMpHealth";

const IP_CODES = [40164, 61004];

export function MpHealthAlert({ mp }: { mp: MpHealthState }) {
  const { status, health, checking } = mp;
  if (status.tone === "ok" || status.tone === "none" || checking) return null;
  const failed = status.tone === "bad";
  const unchecked = !health || health.state === "unset" || health.appId !== mp.appId;
  const ipHint = health?.code !== undefined && IP_CODES.includes(health.code);
  const message = unchecked ? "公众号接口还没检测过" : failed ? "公众号接口不通：" + health.message : "没测成：" + health.message;
  const description = ipHint
    ? "多半是公网 IP 变了，加进白名单后点重新检测。修好前「存公众号草稿」会失败，一键复制不受影响。"
    : "修好前「存公众号草稿」会失败，一键复制不受影响。";
  return (
    <Alert
      className="mp-health-alert"
      type={failed ? "error" : "warning"}
      showIcon
      message={message}
      description={description}
      action={<Button size="small" loading={checking} onClick={() => void mp.recheck()}>重新检测</Button>}
    />
  );
}
