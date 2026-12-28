import { Button, Modal } from "antd";
import type { Account } from "../../shared/types";
import { supportsType } from "../../shared/platform-rules";
import { draftMedia } from "../../shared/draft-media";
import type { GenKind } from "../../shared/hot-kind";
import { errText } from "./hot-error";
import type { HotMedia, HotPiece } from "./useHotMedia";

export interface SaveCounts {
  ids: string[];
  images: number;
  videos: number;
  skipped: number;
  videoErrors: string[];
}

interface SaveInput {
  chosen: Array<{ p: HotPiece; i: number }>;
  accounts: Account[];
  kind: GenKind;
  media: HotMedia;
  ownImages: string[];
  ownVideo?: string;
}

async function imageFiles(p: HotPiece, i: number, media: HotMedia, ownImages: string[]): Promise<string[]> {
  const files = ownImages.length ? ownImages : media.cards[i]?.files;
  if (files?.length) return files;
  return window.fanpost.hotCards({ accountId: p.accountId, title: p.title, body: p.description, style: i, photos: "auto" }).catch(() => []);
}

export async function saveHotDrafts({ chosen, accounts, kind, media, ownImages, ownVideo }: SaveInput): Promise<SaveCounts> {
  const out: SaveCounts = { ids: [], images: 0, videos: 0, skipped: 0, videoErrors: [] };
  for (const { p, i } of chosen) {
    const platform = accounts.find((a) => a.id === p.accountId)?.platform;
    const wantImage = !!platform && kind !== "video" && supportsType(platform, "image_text");
    const wantVideo = !!platform && kind !== "image_text" && supportsType(platform, "video");
    if (!wantImage && !wantVideo) out.skipped++;
    const base = { title: p.title.trim(), description: p.description.trim(), topics: p.topics, accountIds: [p.accountId], overrides: {}, declaration: "ai" as const };
    if (wantImage) {
      const files = await imageFiles(p, i, media, ownImages);
      const r = await window.fanpost.saveDraft(undefined, { ...base, type: "image_text", ...draftMedia(files) });
      out.ids.push(r.id);
      out.images++;
    }
    if (wantVideo) {
      try {
        const v = ownVideo ? { file: ownVideo, cover: undefined } : await media.videoFor(i);
        const r = await window.fanpost.saveDraft(undefined, { ...base, type: "video", mediaPaths: [v.file], ...(v.cover ? { coverPath: v.cover } : {}) });
        out.ids.push(r.id);
        out.videos++;
      } catch (e) {
        out.videoErrors.push(errText(e));
      }
    }
  }
  return out;
}

export function countsText(c: SaveCounts): string {
  return "图文 " + c.images + " 篇" + (c.videos ? "，视频 " + c.videos + " 条" : "") + (c.skipped ? "；" + c.skipped + " 个账号的平台不支持所选类型，已跳过" : "");
}

export function showSavedModal(c: SaveCounts, voiceOn: boolean, onGoDrafts: (type: "image_text" | "video") => void): void {
  const imageNote = c.images ? "，图文配好了卡片图（封面 + 要点）" : "";
  const videoNote = c.videos ? (voiceOn ? "，视频是带配音的竖屏卡片视频" : "，视频是同样内容的竖屏轮播（无配音）") : "";
  const info = Modal.success({
    title: "已存入草稿箱：" + countsText(c),
    content: (
      <div>
        <p>每篇都已勾选「含 AI 生成内容」声明{imageNote}{videoNote}。草稿箱里可以勾选后一键发布，也可以打开换成自己的素材。</p>
        {c.videoErrors.length > 0 && <p style={{ color: "var(--bad)" }}>视频生成失败：{c.videoErrors[0]}</p>}
        {c.videos > 0 && c.images > 0 && (
          <Button size="small" onClick={() => { info.destroy(); onGoDrafts("video"); }}>去视频草稿箱</Button>
        )}
      </div>
    ),
    okText: c.images ? "去图文草稿箱" : "去视频草稿箱",
    cancelText: "关闭",
    okCancel: true,
    closable: true,
    maskClosable: true,
    onOk: () => onGoDrafts(c.images ? "image_text" : "video"),
  });
}
