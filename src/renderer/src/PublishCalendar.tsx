import { useMemo, useState } from "react";
import { Button, Tooltip } from "antd";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import type { AppData } from "../../shared/types";
import { calendarDays, calendarItems, dayKey, type CalendarItem, type CalendarState } from "../../shared/board";
import { PlatformLogo } from "./PlatformLogo";

const STATE_TEXT: Record<CalendarState, string> = { published: "已发布", scheduled: "已定时", waiting: "待你点发布", failed: "有失败", running: "进行中", planned: "计划中（草稿）" };
const WEEK = ["一", "二", "三", "四", "五", "六", "日"];
const DAY_MS = 86_400_000;

export function PublishCalendar({ data, onOpenDraft }: { data: AppData; onOpenDraft: (draftId: string) => void }) {
  const [shift, setShift] = useState(0);
  const now = Date.now();
  const days = useMemo(() => calendarDays(now + shift * 7 * DAY_MS, 1, 2), [shift, now]);
  const items = useMemo(() => calendarItems(data, days[0], days[days.length - 1] + DAY_MS, now), [data, days, now]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of items) m.set(it.day, [...(m.get(it.day) || []), it]);
    return m;
  }, [items]);
  const today = dayKey(now);
  const first = new Date(days[0]);
  const last = new Date(days[days.length - 1]);
  const range = first.getMonth() + 1 + "/" + first.getDate() + " – " + (last.getMonth() + 1) + "/" + last.getDate();
  return (
    <div className="cal">
      <div className="cal-bar">
        <Button size="small" icon={<LeftOutlined />} onClick={() => setShift((s) => s - 1)} aria-label="上一周" />
        <b className="num">{range}</b>
        <Button size="small" icon={<RightOutlined />} onClick={() => setShift((s) => s + 1)} aria-label="下一周" />
        {shift !== 0 && <Button size="small" type="link" onClick={() => setShift(0)}>回到本周</Button>}
        <span className="grow" />
        <span className="cal-legend">
          {(["published", "scheduled", "waiting", "running", "failed", "planned"] as CalendarState[]).map((s) => (
            <span key={s}><i className={"cal-dot is-" + s} />{STATE_TEXT[s]}</span>
          ))}
        </span>
      </div>
      <div className="cal-grid">
        {WEEK.map((w) => <div key={w} className="cal-week">周{w}</div>)}
        {days.map((d) => {
          const key = dayKey(d);
          const list = byDay.get(key) || [];
          const date = new Date(d);
          return (
            <div key={key} className={"cal-day" + (key === today ? " is-today" : "") + (key < today ? " is-past" : "")}>
              <span className="cal-date num">{date.getDate() === 1 ? date.getMonth() + 1 + "月" : ""}{date.getDate()}</span>
              {list.slice(0, 4).map((it) => (
                <Tooltip key={it.id} title={<span>{it.time} · {STATE_TEXT[it.state]}<br />{it.title}{it.total ? <><br />{it.state === "planned" ? it.total + " 个账号" : it.done + " / " + it.total + " 个账号已发布"}</> : null}</span>}>
                  <button type="button" className={"cal-item is-" + it.state} onClick={() => it.draftId && onOpenDraft(it.draftId)} disabled={!it.draftId}>
                    <span className="cal-time num">{it.time}</span>
                    <span className="cal-title">{it.title || (it.type === "video" ? "视频" : "图文")}</span>
                    <span className="cal-logos">{it.platforms.slice(0, 3).map((p) => <PlatformLogo key={p} platform={p} />)}</span>
                  </button>
                </Tooltip>
              ))}
              {list.length > 4 && <span className="cal-more muted">还有 {list.length - 4} 条</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
