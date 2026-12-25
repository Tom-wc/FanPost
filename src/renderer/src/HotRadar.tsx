import { useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Empty, Segmented, Select, Spin, Tag, Tooltip, message } from "antd";
import { FireOutlined, ReloadOutlined, RobotOutlined, UserOutlined } from "@ant-design/icons";
import type { Account } from "../../shared/types";
import { HOT_SOURCES, type AccountProfile, type HotSourceId, type ScoredTopic } from "../../shared/hot";
import { accountLabel } from "../../shared/accounts";
import { showError } from "./hot-error";

interface Suggest {
  title: string;
  source: string;
  heat: number;
  angle: string;
  why: string;
  count?: number;
}

interface HotRadarProps {
  accounts: Account[];
  profileOf: (id: string) => AccountProfile | undefined;
  topic?: ScoredTopic;
  onPick: (topic: ScoredTopic, angle: string, owner?: string) => void;
  onOpenProfile: () => void;
}

const heatText = (n: number) => (n >= 1e8 ? (n / 1e8).toFixed(1) + "亿" : n >= 1e4 ? Math.round(n / 1e4) + "万" : n ? String(n) : "");

function useHotList(sources: HotSourceId[], viewer: string) {
  const [items, setItems] = useState<ScoredTopic[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const refresh = async (force = false) => {
    const token = ++seq.current;
    setLoading(true);
    try {
      const r = await window.fanpost.hotList({ sources, accountId: viewer || undefined, force });
      if (token !== seq.current) return;
      setItems(r.items);
      setErrors(r.errors);
    } catch (e) {
      if (token === seq.current) showError(e);
    } finally {
      if (token === seq.current) setLoading(false);
    }
  };
  useEffect(() => {
    void refresh();
  }, [viewer, sources.join(",")]);
  return { items, errors, loading, refresh };
}

function useSuggests(viewer: string, pickFrom: "hot" | "comments") {
  const [suggests, setSuggests] = useState<Suggest[]>([]);
  const [owner, setOwner] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    seq.current++;
    setSuggests([]);
    setOwner("");
    setSuggesting(false);
  }, [viewer, pickFrom]);
  const suggest = async () => {
    if (!viewer) return;
    const forAccount = viewer;
    const token = ++seq.current;
    setSuggesting(true);
    try {
      let next: Suggest[];
      if (pickFrom === "comments") {
        const r = await window.fanpost.hotCommentTopics(forAccount);
        next = r.topics.map((t) => ({ title: t.title, source: "comments", heat: 0, angle: t.angle, why: t.why, count: t.count }));
        if (token === seq.current && !r.topics.length) message.info("读了 " + r.comments + " 条评论，没归纳出可写的选题");
      } else next = await window.fanpost.hotSuggest(forAccount);
      if (token !== seq.current) return;
      setSuggests(next);
      setOwner(forAccount);
    } catch (e) {
      if (token === seq.current) showError(e);
    } finally {
      if (token === seq.current) setSuggesting(false);
    }
  };
  return { suggests, owner, suggesting, suggest, clear: () => setSuggests([]) };
}

export function HotRadar({ accounts, profileOf, topic, onPick, onOpenProfile }: HotRadarProps) {
  const [viewer, setViewer] = useState("");
  const [sources, setSources] = useState<HotSourceId[]>(HOT_SOURCES.map((s) => s.id));
  const [onlyMatch, setOnlyMatch] = useState(false);
  const [pickFrom, setPickFrom] = useState<"hot" | "comments">("hot");
  const { items, errors, loading, refresh } = useHotList(sources, viewer);
  const { suggests, owner, suggesting, suggest, clear } = useSuggests(viewer, pickFrom);
  const shown = onlyMatch ? items.filter((i) => i.match.length && !i.risk) : items;
  const pickSuggest = (s: Suggest) => {
    if (!owner) return;
    onPick({ id: s.source + ":" + s.title, source: s.source as ScoredTopic["source"], title: s.title, url: "", heat: s.heat, rank: 0, score: 0, match: [] }, s.angle, owner);
  };
  return (
    <section className="panel hot-radar">
      <div className="hot-bar">
        <h3><FireOutlined /> 热点雷达</h3>
        <span className="grow" />
        <Button size="small" type="text" icon={<UserOutlined />} onClick={onOpenProfile}>账号画像</Button>
        <Tooltip title="刷新热榜">
          <Button size="small" type="text" icon={<ReloadOutlined />} loading={loading} onClick={() => void refresh(true)} aria-label="刷新热榜" />
        </Tooltip>
      </div>
      <div className="hot-sort">
        <span className="muted">排序</span>
        <Select
          size="small"
          className="hot-sort-select"
          value={viewer}
          onChange={(v) => setViewer(String(v))}
          options={[{ label: "按热度", value: "" }, ...accounts.filter((a) => profileOf(a.id)?.niche).map((a) => ({ label: "按「" + accountLabel(a) + "」的赛道", value: a.id }))]}
          popupMatchSelectWidth={false}
        />
        {!accounts.some((a) => profileOf(a.id)?.niche) && <span className="muted hot-sort-tip">给账号建画像后可按赛道推荐</span>}
      </div>
      <div className="hot-sources">
        {HOT_SOURCES.map((h) => {
          const on = sources.includes(h.id);
          return (
            <button key={h.id} type="button" className={"hot-chip" + (on ? " on" : "")} onClick={() => setSources(on ? sources.filter((x) => x !== h.id) : [...sources, h.id])}>
              {h.name}
            </button>
          );
        })}
        {viewer && <Checkbox checked={onlyMatch} onChange={(e) => setOnlyMatch(e.target.checked)}>只看和赛道相关的</Checkbox>}
      </div>
      {errors.length > 0 && <Alert type="warning" showIcon message={errors.join("；")} />}
      {viewer && (
        <div className="hot-suggest">
          <div className="hot-suggest-head">
            <b><RobotOutlined /> AI 选题</b>
            <Segmented size="small" value={pickFrom} onChange={(v) => { setPickFrom(v as "hot" | "comments"); clear(); }} options={[{ label: "从热榜", value: "hot" }, { label: "从粉丝评论", value: "comments" }]} />
            <span className="grow" />
            <Button size="small" type="primary" ghost loading={suggesting} onClick={() => void suggest()}>{suggests.length ? "重新挑" : "帮我挑"}</Button>
          </div>
          {suggests.map((s) => (
            <button key={s.title} className={"hot-suggest-item" + (topic?.title === s.title ? " active" : "")} onClick={() => pickSuggest(s)}>
              <span className="hot-title">{s.title}{s.count ? <Tag className="hot-count">{s.count} 人提到</Tag> : null}</span>
              <span className="hot-angle">切入：{s.angle}</span>
              {s.why && <span className="muted">{s.why}</span>}
            </button>
          ))}
          {!suggesting && suggests.length === 0 && (
            <span className="muted">
              {pickFrom === "hot"
                ? "还没挑。今天的热点和这个账号都不沾边时，AI 会少选甚至不选，不硬蹭。"
                : "从这个账号在「评论 · 私信」里抓到的粉丝评论中，归纳大家反复问的问题。粉丝真实需求写出来的内容最容易有互动。"}
            </span>
          )}
        </div>
      )}
      <Spin spinning={loading}>
        {shown.length ? (
          <ul className="hot-list">
            {shown.slice(0, 120).map((t) => (
              <li key={t.id} className={(topic?.id === t.id ? "active " : "") + (t.risk ? "risky" : "")}>
                <button disabled={Boolean(t.risk)} onClick={() => onPick(t, "")}>
                  <span className="hot-src">{HOT_SOURCES.find((s) => s.id === t.source)?.name}</span>
                  <span className="hot-title">{t.title}</span>
                  {t.match.length > 0 && <Tag color="green">匹配 {t.match.join("、")}</Tag>}
                  {t.risk ? <Tag color="red">{t.risk}</Tag> : <span className="hot-heat">{heatText(t.heat)}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty description={loading ? "加载中" : !sources.length ? "至少勾选一个平台" : "没有热点"} />
        )}
      </Spin>
    </section>
  );
}
