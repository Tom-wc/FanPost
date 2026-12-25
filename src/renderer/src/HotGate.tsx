import { useState } from "react";
import { Button, Checkbox, Space } from "antd";
import { WarningOutlined } from "@ant-design/icons";
import { SAFETY_NOTICE } from "../../shared/hot";
import { HelpLink } from "./Tutorial";

const ACK_KEY = "fanpost.hotAck";

export function readAck(): boolean {
  try {
    return localStorage.getItem(ACK_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAck() {
  try {
    localStorage.setItem(ACK_KEY, "1");
  } catch {
    void 0;
  }
}

export function SafetyGate({ onOk }: { onOk: () => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <section className="panel hot-gate">
      <h3><WarningOutlined /> 使用热点创作前请先看完</h3>
      <ol>{SAFETY_NOTICE.split("\n").map((t) => <li key={t}>{t}</li>)}</ol>
      <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)}>我已阅读并同意《免责条款》：AI 内容会强制标注，发布前由我本人确认，违反平台规则造成的限流封号由我自行承担</Checkbox>
      <Space>
        <Button type="primary" disabled={!checked} onClick={() => { writeAck(); onOk(); }}>开始使用</Button>
        <HelpLink topic="hot" label="完整使用说明" />
        <HelpLink topic="disclaimer" label="免责条款" />
      </Space>
    </section>
  );
}
