import { useEffect, useMemo, useState } from "react";
import { Button, Input, Modal, Popconfirm, Progress, Select, Space, Switch, Table, Tooltip, Typography, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { Account, AppData, Platform } from "../../shared/types";
import { ENV_STATUS_LABELS, envStatus, fingerprintFor, localPeers, parseProxy, requiresProxy, type EnvStatus } from "../../shared/account-env";
import { platformMap, platforms } from "../../shared/platforms";
import { accountLabel } from "../../shared/accounts";
import type { EnvProgress, EnvState } from "../../main/env-ipc";
import { PlatformLogo } from "./PlatformLogo";
import { healthStats, type HealthStats } from "../../shared/env-health";
import { PromoSlotView } from "./Promo";
import { HelpLink } from "./Tutorial";
import { useLicenseView } from "./AddonPanel";
import { requestUpgrade } from "./LicensePanel";

const STUDIO_PITCH = "工作室版每个平台可以加 10 个号，配合账号环境给每个号绑独立 IP 和独立设备，适合多号运营。";
const SOLO_LIMIT = 1;

export const errText = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

export const PROXY_HINT = "支持 socks5://账号:密码@IP:端口、http://IP:端口、IP:端口:账号:密码";
const PAGE_SIZE = 20;
const STATUS_ORDER: EnvStatus[] = ["missing", "error", "shared", "moved", "unchecked", "ok", "direct"];
const STATUS_TONES: Record<EnvStatus, string> = { missing: "bad", error: "bad", shared: "warn", moved: "warn", unchecked: "idle", ok: "good", direct: "idle" };
const LOCAL_LABEL = "本机网络";

interface Row {
  account: Account;
  status: EnvStatus;
  proxyLabel: string;
  exitIp: string;
  exitRegion: string;
  device: string;
  error?: string;
  health?: HealthStats;
}

const SHAKY_RATE = 0.9;

function StabilityCell({ health }: { health?: HealthStats }) {
  if (!health?.total) return <span className="muted">—</span>;
  const pct = Math.round(health.okRate * 100);
  const tip = "最近 " + health.total + " 次检测成功 " + pct + "%" + (health.avgMs ? "，平均 " + health.avgMs + " ms" : "") + (health.failStreak ? "，已连续失败 " + health.failStreak + " 次" : "");
  return (
    <Tooltip title={tip}>
      <span className={"env-health" + (health.okRate < SHAKY_RATE || health.failStreak ? " shaky" : "")}>
        <i><em style={{ width: pct + "%" }} /></i>
        <span className="num">{pct}%{health.avgMs ? " · " + health.avgMs + "ms" : ""}</span>
      </span>
    </Tooltip>
  );
}

function ExitCell({ row }: { row: Row }) {
  if (row.error) return <span className="env-cell setting-warn">{row.error}</span>;
  if (!row.exitIp) return <span className="muted">—</span>;
  return (
    <span className="env-exit">
      <b className="num">{row.exitIp}</b>
      {row.exitRegion && <small>{row.exitRegion}</small>}
    </span>
  );
}

const gpuShort = (renderer: string) => renderer.replace(/^ANGLE \([^,]+, /, "").replace(/ \(0x.*$/, "").replace(/^(NVIDIA|AMD|Intel\(R\)) /, "");

function buildRows(accounts: Account[], state: EnvState): Row[] {
  const sharedIds = new Set(state.shared.flatMap((g) => g.accountIds));
  const accountIds = accounts.map((a) => a.id);
  const platformOf = (id: string) => accounts.find((a) => a.id === id)?.platform;
  return accounts.map((account) => {
    const env = state.accounts[account.id];
    const fp = env?.seed ? fingerprintFor(env.seed) : undefined;
    const exit = env?.exit;
    const crowded = requiresProxy(state.requireProxy, account.platform) && localPeers({ accountId: account.id, platform: account.platform, envs: state.accounts, platformOf, accountIds }).length > 0;
    const status = envStatus({ env: env && { seed: env.seed, exit: env.exit, ...(env.proxy ? { proxy: { ...env.proxy } } : {}) }, required: crowded, shared: sharedIds.has(account.id) });
    return {
      account,
      status,
      proxyLabel: env?.proxy?.label || LOCAL_LABEL,
      exitIp: exit?.ip || "",
      exitRegion: (exit?.region || "").replace(/^中国 /, ""),
      device: fp ? fp.cores + "核 " + fp.screen.width + "×" + fp.screen.height + " " + gpuShort(fp.gpu.renderer) : "首次打开时生成",
      error: exit?.error,
      health: env?.proxy ? healthStats(env.health) : undefined,
    };
  });
}

export function PublicIpHint() {
  const [ip, setIp] = useState("");
  useEffect(() => {
    window.fanpost
      .getIp()
      .then((i) => setIp(i.publicIp))
      .catch(() => setIp(""));
  }, []);
  return (
    <div className="env-whitelist">
      <span className="env-whitelist-ip">
        <small>本机公网 IP</small>
        {ip ? <Typography.Text copyable code className="num">{ip}</Typography.Text> : <span className="muted">查询中…</span>}
      </span>
      <p>代理商用「白名单」验证的，先把这个 IP 加进代理商后台的白名单；用账号密码验证的不用管。</p>
    </div>
  );
}

export function ExtractRow({ need, onLines }: { need: number; onLines: (lines: string[]) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const lines = (await window.fanpost.extractProxies(url)).slice(0, need);
      onLines(lines);
      message.success("提取到 " + lines.length + " 条" + (lines.length < need ? "，不够 " + need + " 个号用" : ""));
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Space.Compact className="env-extract">
      <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="代理商后台生成的 API 链接，长效 IP 提取一次就行" onPressEnter={() => void run()} />
      <Button type="primary" ghost loading={busy} disabled={!url.trim()} onClick={() => void run()}>提取</Button>
    </Space.Compact>
  );
}

function ProxyModal({ targets, onClose, onChange }: { targets: Account[]; onClose: () => void; onChange: (s: EnvState) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const single = targets.length === 1;
  const submit = async () => {
    setBusy(true);
    try {
      const ids = targets.map((a) => a.id);
      if (single) {
        const proxy = parseProxy(text.trim());
        if (!proxy) throw new Error("代理格式不对。" + PROXY_HINT);
        await window.fanpost.setEnvProxy(ids[0], proxy);
      } else await window.fanpost.bulkEnvProxy(ids, text);
      onChange(await window.fanpost.checkEnvMany(ids));
      message.success(single ? "已绑好，并测了出口" : "已按顺序绑好 " + ids.length + " 个号，并测了出口");
      onClose();
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const names = targets.map((a) => platformMap[a.platform].name + "·" + accountLabel(a));
  const title = (
    <div className="env-modal-head">
      <PromoSlotView slot="env" variant="strip" />
      <span>{single ? "给「" + names[0] + "」绑代理" : "给 " + targets.length + " 个号批量绑代理"}</span>
    </div>
  );
  return (
    <Modal open={!!targets.length} title={title} width={560} className="env-modal" okText="保存并测试" confirmLoading={busy} onOk={() => void submit()} onCancel={onClose} destroyOnHidden>
      {!single && <p className="muted env-order">一行一条，按顺序分配：{names.join("、")}</p>}
      <div className="env-field">
        <label>提取链接</label>
        <ExtractRow need={targets.length} onLines={(lines) => setText(lines.join("\n"))} />
      </div>
      <div className="env-field">
        <label>代理{single ? "" : "（一行一条）"}<small>提取后自动填好，也可以直接粘贴</small></label>
        <Input.TextArea autoSize={{ minRows: single ? 2 : 5, maxRows: 14 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={PROXY_HINT} />
      </div>
      <PublicIpHint />
      <p className="env-modal-note">同一平台的号别共用一个 IP，不同平台共用没关系。代理断了发布页会打不开，不会偷偷走本机网络。</p>
    </Modal>
  );
}

function SoloNote() {
  return (
    <section className="env-solo">
      <p>
        <b>基础版每个平台一个号，直接走本机网络就行，一般不用配。</b>
        <span className="muted">IP 被平台限制、或者要固定在某个地区登录时，再给那个号绑代理。设备环境每个号都自动生效。</span>
      </p>
      <Button size="small" type="link" onClick={() => requestUpgrade(STUDIO_PITCH)}>多号运营要每号独立 IP → 升级工作室版</Button>
    </section>
  );
}

function RequireSwitches({ state, counts, onChange }: { state: EnvState; counts: Map<Platform, number>; onChange: (s: EnvState) => void }) {
  const list = platforms.filter((p) => counts.get(p.id));
  if (!list.length) return null;
  return (
    <section className="env-require">
      <header>
        <b>多号共用本机网络提醒</b>
        <span className="muted">打开的平台，两个以上的号都走本机网络时，发布前提醒并在表格标「未绑」；留一个号走本机网络不提醒。绑了代理的号连不上、IP 变了、撞 IP，不管开没开都会提醒</span>
      </header>
      <div className="env-require-list">
        {list.map((p) => (
          <label key={p.id} className="env-require-item">
            <PlatformLogo platform={p.id} />
            <span>{p.name}</span>
            <Switch size="small" checked={requiresProxy(state.requireProxy, p.id)} onChange={(v) => void window.fanpost.setRequireProxy(p.id, v).then(onChange).catch((e) => message.error(errText(e)))} />
          </label>
        ))}
      </div>
    </section>
  );
}

export function EnvPanel({ data }: { data: AppData }) {
  const [state, setState] = useState<EnvState>();
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const [status, setStatus] = useState<EnvStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Account[]>([]);
  const [progress, setProgress] = useState<EnvProgress>();
  const [busy, setBusy] = useState(false);
  const license = useLicenseView();
  const solo = !!license && license.limit <= SOLO_LIMIT;
  const load = () =>
    window.fanpost
      .getEnvs()
      .then(setState)
      .catch((e) => message.error("读取账号环境失败：" + errText(e)));
  useEffect(() => {
    void load();
    const offChanged = window.fanpost.onEnvChanged(() => void load());
    const offProgress = window.fanpost.onEnvProgress((p) => setProgress(p.finished ? undefined : p));
    return () => {
      offChanged();
      offProgress();
    };
  }, []);
  const rows = useMemo(() => (state ? buildRows(data.accounts, state) : []), [data.accounts, state]);
  const counts = useMemo(() => new Map(platforms.map((p) => [p.id, data.accounts.filter((a) => a.platform === p.id).length])), [data.accounts]);
  const byPlatform = platform === "all" ? rows : rows.filter((r) => r.account.platform === platform);
  const statusCounts = new Map(STATUS_ORDER.map((s) => [s, byPlatform.filter((r) => r.status === s).length]));
  const q = query.trim().toLowerCase();
  const visible = byPlatform
    .filter((r) => status === "all" || r.status === status)
    .filter((r) => !q || [accountLabel(r.account), r.account.name, r.proxyLabel, r.exitIp, r.exitRegion].some((t) => t.toLowerCase().includes(q)));
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  const picked = selected.map((id) => byId.get(id)).filter((a): a is Account => !!a);
  const runMany = async (work: () => Promise<EnvState>, ok: string) => {
    setBusy(true);
    try {
      setState(await work());
      message.success(ok);
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (!state) return <span className="muted">正在读取…</span>;
  if (!data.accounts.length) return <span className="muted">还没有账号。先到「账号」页添加账号，再回来给每个号配网络。</span>;
  const columns: ColumnsType<Row> = [
    {
      title: "账号",
      key: "account",
      render: (_, r) => (
        <span className="env-who">
          <PlatformLogo platform={r.account.platform} />
          <span>
            <b>{accountLabel(r.account)}</b>
            <small>{platformMap[r.account.platform].name}</small>
          </span>
        </span>
      ),
    },
    {
      title: "状态",
      key: "status",
      width: 120,
      render: (_, r) => (
        <Tooltip title={r.error}>
          <span className={"env-state env-state-" + STATUS_TONES[r.status]}>{ENV_STATUS_LABELS[r.status]}</span>
        </Tooltip>
      ),
    },
    { title: "网络", key: "proxy", render: (_, r) => (r.proxyLabel === LOCAL_LABEL ? <span className="muted">—</span> : <span className="env-cell num">{r.proxyLabel}</span>) },
    { title: "出口 IP", key: "exit", render: (_, r) => <ExitCell row={r} /> },
    { title: "稳定性", key: "health", width: 110, render: (_, r) => <StabilityCell health={r.health} /> },
    { title: "设备", key: "device", responsive: ["xl"], render: (_, r) => <span className="env-cell muted">{r.device}</span> },
    {
      title: "",
      key: "ops",
      width: 168,
      render: (_, r) => (
        <span className="env-ops">
          <Button size="small" type="link" onClick={() => setEditing([r.account])}>{r.proxyLabel === LOCAL_LABEL ? "绑代理" : "换代理"}</Button>
          <Button size="small" type="link" onClick={() => void runMany(() => window.fanpost.checkEnvMany([r.account.id]), "已测出口")}>测出口</Button>
        </span>
      ),
    },
  ];
  const statusOptions = [
    { value: "all" as const, label: "全部 " + byPlatform.length },
    ...STATUS_ORDER.filter((s) => statusCounts.get(s) || s === status).map((s) => ({ value: s, label: ENV_STATUS_LABELS[s] + " " + (statusCounts.get(s) || 0) })),
  ];
  return (
    <div className="env-page">
      {solo ? <SoloNote /> : <RequireSwitches state={state} counts={counts} onChange={setState} />}
      <div className="env-toolbar">
        <Select
          className="env-platform"
          value={platform}
          onChange={(v) => {
            setPlatform(v);
            setStatus("all");
          }}
          options={[{ value: "all", label: "全部平台" }, ...platforms.filter((p) => counts.get(p.id)).map((p) => ({ value: p.id, label: p.name + " " + counts.get(p.id) }))]}
        />
        <div className="env-status" role="tablist">
          {statusOptions.map((o) => (
            <button key={o.value} type="button" role="tab" aria-selected={status === o.value} className={status === o.value ? "active" : ""} onClick={() => setStatus(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
        <Input.Search className="env-search" allowClear placeholder="搜账号、代理、IP" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {progress && <Progress percent={Math.round((progress.done / Math.max(1, progress.total)) * 100)} size="small" format={() => progress.done + " / " + progress.total} />}
      {!solo && <div className={"env-batch" + (picked.length ? " on" : "")}>
        <span>{picked.length ? "已选 " + picked.length + " 个号" : "勾选账号后可批量操作"}</span>
        <Button size="small" disabled={!picked.length || busy} onClick={() => setEditing(picked)}>批量绑代理</Button>
        <Button size="small" disabled={!picked.length || busy} onClick={() => void runMany(() => window.fanpost.checkEnvMany(picked.map((a) => a.id)), "检测完成")}>测出口</Button>
        <Popconfirm title={"解绑 " + picked.length + " 个号的代理？"} description="解绑后改走本机网络，发布前会提醒" okText="解绑" okButtonProps={{ danger: true }} cancelText="取消" disabled={!picked.length} onConfirm={() => runMany(() => window.fanpost.clearEnvMany(picked.map((a) => a.id)), "已解绑")}>
          <Button size="small" danger disabled={!picked.length || busy}>解绑</Button>
        </Popconfirm>
        <Popconfirm title={"给 " + picked.length + " 个号换新设备？"} description="平台会当成换了一台电脑，已登录的号可能要重新验证。一般只在号被关联后才换" okText="换设备" cancelText="取消" disabled={!picked.length} onConfirm={() => runMany(() => window.fanpost.regenerateEnvMany(picked.map((a) => a.id)), "已换新设备，下次打开生效")}>
          <Button size="small" disabled={!picked.length || busy}>换设备</Button>
        </Popconfirm>
        {!!picked.length && <Button size="small" type="text" onClick={() => setSelected([])}>取消选择</Button>}
      </div>}
      <Table
        size="small"
        rowKey={(r) => r.account.id}
        dataSource={visible}
        columns={columns}
        rowSelection={solo ? undefined : { selectedRowKeys: selected, onChange: (keys) => setSelected(keys.map(String)), preserveSelectedRowKeys: true }}
        pagination={{ pageSize: PAGE_SIZE, hideOnSinglePage: true, showSizeChanger: false }}
        locale={{ emptyText: <div className="empty-block">没有符合条件的账号</div> }}
      />
      <p className="muted env-note">每个号都有自己固定的一台「设备」（显卡、屏幕、CPU 等），时区跟随出口 IP，所有平台都生效。同平台多号最好一号一个 IP。软件每 30 分钟自动测一遍绑了代理的号，连不上、IP 变了、同平台撞 IP 都会发通知。<HelpLink topic="env" label="使用说明" /></p>
      <ProxyModal targets={editing} onClose={() => setEditing([])} onChange={setState} />
    </div>
  );
}
