import { useMemo, useState } from "react";
import { Button, Input, Modal, Table, Tag, message } from "antd";
import { CopyOutlined, FileTextOutlined, RobotOutlined } from "@ant-design/icons";
import { packAiPrompt, packGuide, packSpecText, type GuideRow } from "../../shared/pack-guide";
import { PlatformLogo } from "./PlatformLogo";

const dash = (v?: number) => (v === undefined ? "—" : String(v));

const columns = [
  {
    key: "platform",
    title: "平台",
    width: 120,
    render: (_: unknown, r: GuideRow) => (
      <span className="pack-platform">
        <PlatformLogo platform={r.platform} />
        {r.name}
      </span>
    ),
  },
  { key: "type", title: "类型", width: 60, render: (_: unknown, r: GuideRow) => <Tag bordered={false}>{r.type === "video" ? "视频" : "图文"}</Tag> },
  { key: "title", title: "标题字数", width: 90, render: (_: unknown, r: GuideRow) => (r.merged ? "并入正文" : r.titleMin ? r.titleMin + "-" + r.titleMax : dash(r.titleMax)) },
  { key: "body", title: "正文字数", width: 80, render: (_: unknown, r: GuideRow) => dash(r.bodyMax) },
  { key: "topic", title: "话题", width: 56, render: (_: unknown, r: GuideRow) => dash(r.topicMax) },
  { key: "media", title: "素材建议", dataIndex: "media" },
  { key: "tone", title: "写法", dataIndex: "tone" },
];

export function PackAiGuide() {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const rows = useMemo(packGuide, []);
  const prompt = packAiPrompt(topic);
  const copy = (text: string, done: string) =>
    window.fanpost.copyText(text).then(
      () => message.success(done),
      () => message.error("复制失败，请在下方文本框里全选复制"),
    );
  return (
    <>
      <Button icon={<RobotOutlined />} onClick={() => setOpen(true)}>AI 生成规范</Button>
      <Modal title="用 AI 生成内容包" open={open} onCancel={() => setOpen(false)} footer={null} width={1000} destroyOnHidden>
        <div className="import-pane">
          <p className="muted">两种用法：① 填上选题，点「复制给 AI」，直接粘贴到豆包、DeepSeek、ChatGPT 等，它会按各平台字数和格式一次写好；② 点「复制规范」，拿去自己写或发给写手。AI 给出的每段内容存成对应文件名的 .txt，再按「素材命名」放好视频和图片，就能导入。</p>
          <div className="pack-guide-topic">
            <Input placeholder="选题（可不填，粘贴后再告诉 AI），例如：电子发票一键打印报销单" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={60} allowClear />
            <Button type="primary" icon={<CopyOutlined />} onClick={() => void copy(prompt, "已复制，粘贴给 AI 即可")}>复制给 AI</Button>
            <Button icon={<FileTextOutlined />} onClick={() => void copy(packSpecText(), "规范已复制")}>复制规范</Button>
          </div>
          <Input.TextArea className="pack-guide-prompt" value={prompt} readOnly autoSize={{ minRows: 8, maxRows: 12 }} onFocus={(e) => e.target.select()} />
          <Table className="pack-guide-table" size="small" rowKey={(r) => r.platform + r.type} columns={columns} dataSource={rows} pagination={false} scroll={{ y: 260, x: 900 }} />
        </div>
      </Modal>
    </>
  );
}
