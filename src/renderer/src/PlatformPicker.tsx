import { PlusOutlined } from "@ant-design/icons";
import type { Platform } from "../../shared/types";
import { platforms } from "../../shared/platforms";
import { supportsType } from "../../shared/platform-rules";
import { PlatformLogo } from "./PlatformLogo";

export const PLATFORM_GLOW: Partial<Record<Platform, string>> = { douyin: "#fe2c55", kuaishou: "#ff5a1f", xiaohongshu: "#ff2442", toutiao: "#f04438", weixin: "#fa9d3b", bilibili: "#00aeec", qqmedia: "#ffb000", zhihu: "#0084ff", baijiahao: "#2932e1", weibo: "#e6162d" };

const TAGLINE: Partial<Record<Platform, string>> = {
  douyin: "流量池最大，图文视频齐发",
  kuaishou: "粉丝粘性高，覆盖下沉市场",
  xiaohongshu: "种草笔记，消费人群集中",
  toutiao: "资讯推荐，阅读量起得快",
  weixin: "微信生态，社群裂变传播",
  bilibili: "中长视频，年轻用户活跃",
  qqmedia: "一次分发腾讯多个 App",
  zhihu: "问答专栏，长尾搜索稳定",
  baijiahao: "百度搜索加信息流曝光",
  weibo: "热点传播快，适合造势",
};

export function PlatformPicker({ counts, onPick, large }: { counts: Partial<Record<Platform, number>>; onPick: (p: Platform) => void; large?: boolean }) {
  return (
    <div className={"pp-grid" + (large ? " is-large" : "")}>
      {platforms.map((p, i) => {
        const n = counts[p.id] || 0;
        return (
          <button key={p.id} type="button" className={"pp-item" + (n ? " has" : "")} style={{ ["--c" as string]: PLATFORM_GLOW[p.id] || "var(--accent)", animationDelay: i * 30 + "ms" }} onClick={() => onPick(p.id)}>
            <PlatformLogo platform={p.id} />
            <span className="pp-name">
              <b>{p.name}</b>
              {large && <span className="pp-tag">{TAGLINE[p.id]}</span>}
              <small>
                {supportsType(p.id, "image_text") && <em>图文</em>}
                {supportsType(p.id, "video") && <em>视频</em>}
              </small>
            </span>
            {n ? <span className="pp-count num">已接入 {n}</span> : null}
            <span className="pp-add"><PlusOutlined /></span>
          </button>
        );
      })}
    </div>
  );
}
