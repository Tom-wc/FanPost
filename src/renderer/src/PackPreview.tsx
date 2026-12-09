import { Alert, Button, Checkbox, Empty, Image, Modal, Tag, Typography, message } from "antd";
import { LeftOutlined, PlayCircleOutlined, RightOutlined } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import { accountLabel } from "../../shared/accounts";
import { platformMap } from "../../shared/platforms";
import { checkContent, mergedBody, platformRule } from "../../shared/platform-rules";
import { localSrc } from "../../shared/mp-html";
import { rowReady, type PackRow } from "../../shared/content-pack";
import { PlatformLogo } from "./PlatformLogo";

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

interface Props {
  rows: PackRow[];
  index: number;
  accounts: Account[];
  picked: string[];
  onIndex: (i: number) => void;
  onToggle: (id: string, on: boolean) => void;
  onClose: () => void;
}

function Media({ row }: { row: PackRow }) {
  const open = (f: string) => void window.fanpost.openPackMedia(f).catch((e: unknown) => message.error(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")));
  if (row.type === "image_text")
    return (
      <Image.PreviewGroup>
        <div className="pack-preview-images">
          {row.media.map((f, i) => (
            <div key={f} className="pack-preview-thumb">
              <Image src={localSrc(f)} alt={baseName(f)} />
              <span>{i === 0 ? "首图" : i + 1}</span>
            </div>
          ))}
        </div>
      </Image.PreviewGroup>
    );
  const video = row.media[0];
  return (
    <div className="pack-preview-video">
      {row.cover ? <Image width={160} src={localSrc(row.cover)} alt="封面" /> : <div className="pack-preview-nocover">没放封面，发布时取视频首帧</div>}
      <div>
        <div className="muted">视频文件</div>
        <Typography.Text copyable={{ text: video }}>{baseName(video || "")}</Typography.Text>
        <div>
          <Button size="small" icon={<PlayCircleOutlined />} disabled={!video} onClick={() => open(video)}>用系统播放器打开</Button>
        </div>
      </div>
    </div>
  );
}

export function PackPreview({ rows, index, accounts, picked, onIndex, onToggle, onClose }: Props) {
  const row = rows[index];
  if (!row) return null;
  const rule = platformRule(row.platform, row.type);
  const body = rule.mergeTitleIntoBody ? mergedBody(row.title, row.description) : row.description;
  const issues = checkContent(row.platform, row.type, row, row.media.length);
  const own = accounts.filter((a) => a.platform === row.platform);
  const nameOf = (id: string) => {
    const a = own.find((x) => x.id === id);
    if (!a) return "已删除的账号";
    const same = own.filter((x) => accountLabel(x) === accountLabel(a));
    return same.length > 1 ? accountLabel(a) + " #" + (same.indexOf(a) + 1) : accountLabel(a);
  };
  const names = row.accountIds.map(nameOf);
  const ready = rowReady(row);
  return (
    <Modal
      open
      width={760}
      onCancel={onClose}
      title={
        <span className="pack-platform">
          <PlatformLogo platform={row.platform} />
          {platformMap[row.platform].name}
          <Tag bordered={false}>{row.type === "video" ? "视频" : "图文"}</Tag>
          <span className="muted">{row.topic}</span>
        </span>
      }
      footer={
        <div className="pack-actions">
          <Button icon={<LeftOutlined />} disabled={index === 0} onClick={() => onIndex(index - 1)}>上一条</Button>
          <span className="muted">{index + 1} / {rows.length}</span>
          <Button disabled={index >= rows.length - 1} onClick={() => onIndex(index + 1)}>下一条<RightOutlined /></Button>
          <span className="pack-spacer" />
          <Checkbox className="pack-pick" disabled={!ready} checked={picked.includes(row.id)} onChange={(e) => onToggle(row.id, e.target.checked)}>发这一条</Checkbox>
        </div>
      }
    >
      <div className="pack-preview">
        {row.problems.length > 0 && <Alert type="error" showIcon title={row.problems.join("；")} />}
        {(row.notes.length > 0 || issues.length > 0) && <Alert type="warning" showIcon title={[...row.notes, ...issues.map((x) => x.text)].join("；")} />}
        <div className="pack-preview-field"><span className="muted">发到账号</span><span>{names.length ? names.join("、") : "没有选账号"}</span></div>
        {!rule.mergeTitleIntoBody && <div className="pack-preview-field"><span className="muted">标题</span><b>{row.title || "（空）"}</b></div>}
        <div className="pack-preview-field">
          <span className="muted">{rule.mergeTitleIntoBody ? "正文（标题并入第一行）" : row.type === "video" ? "简介" : "正文"}</span>
          {body.trim() ? <div className="pack-preview-body">{body}</div> : <span className="muted">（空）</span>}
        </div>
        <div className="pack-preview-field">
          <span className="muted">话题</span>
          <span>{row.topics.length ? row.topics.map((t) => <Tag key={t}>#{t}</Tag>) : <span className="muted">无</span>}</span>
        </div>
        <div className="pack-preview-field">
          <span className="muted">{row.type === "video" ? "视频和封面" : "图片 " + row.media.length + " 张"}</span>
          {row.media.length ? <Media row={row} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有素材" />}
        </div>
      </div>
    </Modal>
  );
}
