import { Modal, message } from "antd";
import { openTutorial } from "./Tutorial";

export const errText = (e: unknown): string => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "").replace(/^FEATURE:/, "");

export function showError(e: unknown): void {
  const text = errText(e);
  if (/模型|AI|Key|接口|余额|额度/.test(text)) {
    Modal.confirm({ title: "AI 模型调用失败", content: text, okText: "看接入说明", cancelText: "关闭", closable: true, maskClosable: true, onOk: () => openTutorial("ai") });
    return;
  }
  message.error({ content: <span>{text} <a onClick={() => openTutorial("hot")}>查看说明</a></span>, duration: 6 });
}
