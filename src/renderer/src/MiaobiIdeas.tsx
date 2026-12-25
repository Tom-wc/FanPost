import { useEffect, useState } from "react";
import { Alert, Button, Drawer, List, Tag } from "antd";
import { HOT_SOURCES, type ScoredTopic } from "../../shared/hot";
import { FEATURE_ERROR } from "../../shared/license";
import { miaobiErrText } from "./useMiaobiRun";

interface IdeasProps {
  open: boolean;
  onClose: () => void;
  onPick: (topic: string) => void;
}

const SHOW_MAX = 60;
const sourceName = (id: string) => HOT_SOURCES.find((s) => s.id === id)?.name ?? id;
const rawText = (e: unknown) => String(e instanceof Error ? e.message : e);

export function MiaobiIdeas({ open, onClose, onPick }: IdeasProps) {
  const [items, setItems] = useState<ScoredTopic[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);

  const load = async (force: boolean) => {
    setLoading(true);
    setError("");
    try {
      const r = await window.fanpost.hotList({ force });
      setItems(r.items.filter((t) => !t.risk).slice(0, SHOW_MAX));
      if (!r.items.length && r.errors.length) setError("热榜暂时没取到：" + r.errors.join("；"));
    } catch (e) {
      const isLocked = rawText(e).includes(FEATURE_ERROR);
      setLocked(isLocked);
      if (!isLocked) setError(miaobiErrText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && !items.length && !locked) void load(false);
  }, [open]);

  return (
    <Drawer title="找灵感：今天的热门话题" open={open} onClose={onClose} width={480} extra={!locked && <Button size="small" loading={loading} onClick={() => void load(true)}>刷新</Button>}>
      {locked ? (
        <Alert type="info" showIcon message="找灵感用的是「热点创作」插件的热榜" description="激活热点创作插件后，这里会列出微博、抖音、头条、知乎、哔哩哔哩、百度的实时热门话题，点一下就带到妙笔里写。没激活也可以直接在主题里填你想写的内容。" />
      ) : (
        <>
          {error && <Alert type="warning" showIcon message={error} className="miaobi-gap" />}
          <List
            loading={loading}
            dataSource={items}
            locale={{ emptyText: "暂无热门话题" }}
            renderItem={(t) => (
              <List.Item actions={[<Button key="use" size="small" type="link" onClick={() => onPick(t.title)}>写这个</Button>]}>
                <List.Item.Meta title={t.title} description={<><Tag>{sourceName(t.source)}</Tag>{t.match.length > 0 && <span className="muted">贴合：{t.match.join("、")}</span>}</>} />
              </List.Item>
            )}
          />
        </>
      )}
    </Drawer>
  );
}
