import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { Alert, Button, Checkbox, Modal, Select, Table, Tag, Tooltip, Typography, message } from "antd";
import { ClockCircleOutlined, EyeOutlined, FolderOpenOutlined } from "@ant-design/icons";
import type { Account, AppData } from "../../shared/types";
import { accountLabel } from "../../shared/accounts";
import { platformMap } from "../../shared/platforms";
import { rowReady, withAccounts, type PackRow } from "../../shared/content-pack";
import { packScheduleTimes } from "../../shared/schedule";
import { PlatformLogo } from "./PlatformLogo";
import { PackPreview } from "./PackPreview";
import { PackAiGuide } from "./PackAiGuide";
import { PackSchedule } from "./PackSchedule";
import { ensureLicensed, handleQuota } from "./LicensePanel";
import { HelpLink } from "./Tutorial";

const errText = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "").replace(/^QUOTA:/, "");
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

const LAYOUT = `选题A/
  抖音.mp4      抖音.txt      抖音.jpg（封面，可省）
  快手.mp4      快手.txt      今日头条.mp4  视频号.mp4 …
  通用.mp4      通用.txt      通用.jpg      （没有自己视频的平台可选用）
  图文/
    小红书.txt  小红书_p1.jpg 小红书_p2.jpg …
    微博.txt    微博_p1.jpg   …
    通用.txt    通用_p1.jpg   …`;

interface Props {
  accounts: Account[];
  setData: (d: AppData) => void;
  onDrafts: (type: "image_text" | "video") => void;
}

export function ContentPackPanel({ accounts, setData, onDrafts }: Props) {
  const [busy, setBusy] = useState("");
  const [plan, setPlan] = useState<{ folder: string; rows: PackRow[]; problems: string[] }>();
  const [picked, setPicked] = useState<string[]>([]);
  const [viewing, setViewing] = useState<number>();
  const [scheduling, setScheduling] = useState(false);
  const ready = useMemo(() => (plan?.rows || []).filter(rowReady), [plan]);
  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      if (!handleQuota(e)) message.error(errText(e));
    } finally {
      setBusy("");
    }
  };
  const scan = () =>
    run("scan", async () => {
      if (!(await ensureLicensed())) return;
      const r = await window.fanpost.scanPack();
      if (!r) return;
      setPlan(r);
      setPicked(r.rows.filter((x) => rowReady(x) && !x.defaultOff).map((x) => x.id));
    });
  const commit = (mode: "save" | "publish" | "schedule", when?: { start: number; gapMin: number }) =>
    run(mode, async () => {
      const r = await window.fanpost.commitPack((plan?.rows || []).filter((x) => picked.includes(x.id) && rowReady(x)).map((x) => ({ id: x.id, accountIds: x.accountIds })));
      setData(r.data);
      const chosen = (plan?.rows || []).filter((x) => picked.includes(x.id));
      setPlan(undefined);
      setViewing(undefined);
      setScheduling(false);
      if (mode === "save") {
        onDrafts(chosen.some((x) => x.type === "video") ? "video" : "image_text");
        message.success("已存入草稿箱：" + r.ids.length + " 条");
        return;
      }
      if (mode === "schedule" && when) {
        const topicOf = new Map(chosen.map((x) => [x.id, x.topic]));
        const times = packScheduleTimes(r.rowIds.map((id) => topicOf.get(id) || id), when.start, when.gapMin);
        const s = await window.fanpost.scheduleSaved(r.ids.map((id, i) => ({ id, at: times[i] })));
        setData(s.data);
        message.success("已排进定时 " + s.queued + " 条，" + dayjs(when.start).format("MM-DD HH:mm") + " 开始，进度见看板日历和发布记录", 8);
        if (s.failed.length) message.error("未能定时：" + s.failed.join("；"), 8);
        if (s.skipped > 0) message.warning(s.skipped + " 条没排上，已留在草稿箱", 8);
        return;
      }
      const q = await window.fanpost.publishSaved(r.ids);
      setData(q.data);
      message.success("已排入发布队列 " + q.queued + " 条，按顺序自动填写并发布，进度见顶栏和发布记录", 8);
      if (q.failed.length) message.error("未能发布：" + q.failed.join("；"), 8);
    });
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const setAccounts = (row: PackRow, ids: string[]) => {
    const next = withAccounts(row, ids, accounts);
    setPlan((p) => (p ? { ...p, rows: p.rows.map((x) => (x.id === row.id ? next : x)) } : p));
    setPicked((p) => (!rowReady(next) ? p.filter((x) => x !== row.id) : rowReady(row) ? p : Array.from(new Set([...p, row.id]))));
  };
  const optionsOf = (row: PackRow) => {
    const own = accounts.filter((a) => a.platform === row.platform);
    const count = new Map<string, number>();
    for (const a of own) count.set(accountLabel(a), (count.get(accountLabel(a)) ?? 0) + 1);
    const seen = new Map<string, number>();
    return own.map((a) => {
      const base = accountLabel(a);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const label = (count.get(base) ?? 0) > 1 ? base + " #" + n : base;
      return { value: a.id, label: label + (a.loginStatus === "logged_in" ? "" : "（掉线）"), disabled: a.loginStatus !== "logged_in" && !row.accountIds.includes(a.id) };
    });
  };
  const columns = [
    {
      key: "pick",
      width: 40,
      render: (_: unknown, r: PackRow) => <Checkbox className="pack-pick" disabled={!rowReady(r)} checked={picked.includes(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} />,
    },
    { key: "topic", title: "选题", dataIndex: "topic", width: 110, ellipsis: true },
    {
      key: "platform",
      title: "平台",
      width: 120,
      render: (_: unknown, r: PackRow) => (
        <span className="pack-platform">
          <PlatformLogo platform={r.platform} />
          {platformMap[r.platform].name}
          <Tag bordered={false}>{r.type === "video" ? "视频" : "图文"}</Tag>
        </span>
      ),
    },
    {
      key: "account",
      title: "账号",
      width: 260,
      render: (_: unknown, r: PackRow) => {
        const options = optionsOf(r);
        return (
          <Select
            className="pack-accounts"
            size="small"
            mode="multiple"
            maxTagCount="responsive"
            placeholder="选账号"
            value={r.accountIds}
            options={options}
            onChange={(ids: string[]) => setAccounts(r, ids)}
            disabled={!options.length}
            notFoundContent="还没有这个平台的账号"
          />
        );
      },
    },
    {
      key: "media",
      title: "素材",
      width: 130,
      ellipsis: true,
      render: (_: unknown, r: PackRow) => (r.type === "video" ? baseName(r.media[0] || "") : r.media.length + " 张图"),
    },
    {
      key: "title",
      title: "标题",
      ellipsis: true,
      render: (_: unknown, r: PackRow, i: number) => (
        <Typography.Link onClick={() => setViewing(i)}>{r.title || "（无标题）"}</Typography.Link>
      ),
    },
    {
      key: "view",
      width: 64,
      render: (_: unknown, _r: PackRow, i: number) => (
        <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setViewing(i)}>预览</Button>
      ),
    },
    {
      key: "state",
      title: "状态",
      width: 150,
      render: (_: unknown, r: PackRow) =>
        r.problems.length ? (
          <Typography.Text type="danger">{r.problems.join("；")}</Typography.Text>
        ) : r.notes.length ? (
          <Tooltip title={r.notes.join("；")}>
            <Typography.Text type="warning">可发 · {r.notes[0]}</Typography.Text>
          </Tooltip>
        ) : (
          <Typography.Text type="success">可发</Typography.Text>
        ),
    },
  ];
  const close = () => {
    if (busy) return;
    setPlan(undefined);
    setViewing(undefined);
  };
  return (
    <section className="panel pack-panel">
      <div className="import-pane">
        <p className="muted">一个选题一个文件夹。导入时按你已添加账号的每个平台去找它的素材：找到「平台名.mp4」「平台名_p1.jpg」就用它，找不到就用通用素材并默认不勾。也可以选一个总文件夹，里面每个子文件夹一个选题，一次最多 50 个。</p>
        <pre className="pack-layout">{LAYOUT}</pre>
        <ul className="pack-rules">
          <li>平台名写中文或英文都行：抖音 / douyin、视频号 / weixin、今日头条 / 头条号、B站 / bilibili……其他平台（TikTok、YouTube 等）会提示跳过。</li>
          <li>平台.txt 是这个平台的文案：支持【标题】【正文】【话题】分段写法；也可以第一行（30 字内）当标题，# 开头的行当话题，其余是正文。没有就用 通用.txt。</li>
          <li>视频放在选题文件夹里（或「视频」子文件夹），同名图片是封面，不放就取视频首帧。图文放「图文」子文件夹或同一层：平台_p1.jpg、平台-2.jpg… 按编号排，1 是首图。</li>
          <li>同平台多个号：不写 @ 默认发给该平台全部已登录的账号，预览表里可以去掉；抖音@备注名.mp4 只发给这个号，适合每个号发不同版本。</li>
          <li>超出平台字数的标题和正文会自动缩短，声明默认「AI 生成」。想一次写对各平台的字数和调性，点「AI 生成规范」，一键复制给 AI 或复制规范全文。</li>
        </ul>
        <div className="import-actions">
          <Button type="primary" icon={<FolderOpenOutlined />} loading={busy === "scan"} onClick={() => void scan()}>选择文件夹</Button>
          <PackAiGuide />
          <HelpLink topic="pack" label="内容包教程" />
        </div>
      </div>
      <Modal title="导入内容包" open={!!plan} onCancel={close} footer={null} width={1080} destroyOnHidden>
        {plan && (
          <div className="import-pane">
            <p className="muted">
              <b title={plan.folder}>{plan.folder}</b>
              <br />
              共 {plan.rows.length} 条（视频 {plan.rows.filter((x) => x.type === "video").length}，图文 {plan.rows.filter((x) => x.type === "image_text").length}），可发 {ready.length} 条，已选 {picked.length} 条。按你已添加账号的平台逐个列出：有自己素材的默认勾上；没有自己素材、只能用通用素材的也列出来但默认不勾。账号默认勾选该平台全部已登录的号，可以去掉、可以改。
            </p>
            {plan.problems.length > 0 && <Alert type="warning" showIcon title={<ul className="confirm-issues">{plan.problems.map((p) => <li key={p}>{p}</li>)}</ul>} />}
            <Table className="pack-table" size="small" rowKey="id" columns={columns} dataSource={plan.rows} pagination={false} scroll={{ y: 420, x: 1064 }} />
            <div className="import-actions pack-actions">
              <Button onClick={() => void scan()} loading={busy === "scan"} disabled={!!busy && busy !== "scan"}>重新选择</Button>
              <span className="pack-spacer" />
              <Button icon={<EyeOutlined />} disabled={!plan.rows.length} onClick={() => setViewing(Math.max(0, plan.rows.findIndex((x) => picked.includes(x.id))))}>逐条预览</Button>
              <Button disabled={!picked.length} loading={busy === "save"} onClick={() => void commit("save")}>存入草稿箱</Button>
              <Button icon={<ClockCircleOutlined />} disabled={!picked.length || !!busy} onClick={() => setScheduling(true)}>定时发布</Button>
              <Button type="primary" disabled={!picked.length} loading={busy === "publish"} onClick={() => void commit("publish")}>一键自动发布 {picked.length}</Button>
            </div>
          </div>
        )}
      </Modal>
      <PackSchedule
        open={scheduling && !!plan}
        rows={picked.length}
        topics={new Set((plan?.rows || []).filter((x) => picked.includes(x.id)).map((x) => x.topic)).size}
        busy={busy === "schedule"}
        onCancel={() => setScheduling(false)}
        onOk={(start, gapMin) => void commit("schedule", { start, gapMin })}
      />
      {plan && viewing !== undefined && (
        <PackPreview rows={plan.rows} index={viewing} accounts={accounts} picked={picked} onIndex={setViewing} onToggle={toggle} onClose={() => setViewing(undefined)} />
      )}
    </section>
  );
}
