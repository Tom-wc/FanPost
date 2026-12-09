import { useState } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { Alert, Button, DatePicker, InputNumber, Modal, Space, message } from "antd";
import { SCHEDULE_HINT } from "../../shared/schedule";

const MIN_LEAD_MS = 60000;
const DEFAULT_GAP_MIN = 60;
const MAX_GAP_MIN = 1440;

const QUICK: [string, () => Dayjs][] = [
  ["10 分钟后", () => dayjs().add(10, "minute")],
  ["1 小时后", () => dayjs().add(1, "hour")],
  ["今晚 8 点", () => {
    const t = dayjs().hour(20).minute(0).second(0);
    return t.valueOf() < Date.now() ? t.add(1, "day") : t;
  }],
  ["明早 9 点", () => dayjs().add(1, "day").hour(9).minute(0).second(0)],
];

interface Props {
  open: boolean;
  topics: number;
  rows: number;
  busy: boolean;
  onCancel: () => void;
  onOk: (start: number, gapMin: number) => void;
}

export function PackSchedule({ open, topics, rows, busy, onCancel, onOk }: Props) {
  const [time, setTime] = useState<Dayjs | null>(null);
  const [gap, setGap] = useState<number>(DEFAULT_GAP_MIN);
  const last = time && topics > 1 ? time.add((topics - 1) * gap, "minute") : undefined;
  const ok = () => {
    if (!time) return message.warning("先选一个开始时间");
    if (time.valueOf() < Date.now() + MIN_LEAD_MS) return message.warning("时间要晚于现在 1 分钟以上");
    onOk(time.valueOf(), topics > 1 ? gap : 0);
  };
  return (
    <Modal open={open} title={"定时发布 " + rows + " 条"} okText="排进定时" cancelText="取消" confirmLoading={busy} onCancel={onCancel} onOk={ok} destroyOnHidden>
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <DatePicker
          showTime={{ format: "HH:mm" }}
          format="YYYY-MM-DD HH:mm"
          value={time}
          onChange={setTime}
          placeholder="第一个选题的开始时间"
          style={{ width: "100%" }}
          disabledDate={(d) => d && d.startOf("day").valueOf() < dayjs().startOf("day").valueOf()}
        />
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {QUICK.map(([label, at]) => (
            <Button key={label} size="small" onClick={() => setTime(at())}>{label}</Button>
          ))}
        </div>
        {topics > 1 && (
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span>共 {topics} 个选题，每个选题间隔</span>
            <InputNumber min={0} max={MAX_GAP_MIN} step={10} value={gap} onChange={(v) => setGap(Number(v ?? 0))} suffix="分钟" style={{ width: 130 }} />
            {last && <span className="muted">最后一个约 {last.format("MM-DD HH:mm")} 开始</span>}
          </div>
        )}
        <p className="muted">同一个选题的各平台到点一起开始；间隔填 0 就是所有选题同时开始，按队列依次跑。</p>
        <Alert type="warning" showIcon title="到点软件必须开着、电脑不能睡眠" description={<span style={{ whiteSpace: "pre-line" }}>{SCHEDULE_HINT}</span>} />
      </Space>
    </Modal>
  );
}
