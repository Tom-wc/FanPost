import type { ContentSource } from "../../shared/copy-check";

export type MpSourceKind = "article" | "picture" | "text" | "share" | "video" | "web";

export interface MpAttachment {
  name: string;
  file: string;
  size: number;
}

export interface MpGrab {
  title: string;
  author: string;
  digest: string;
  html: string;
  text: string;
  images: string[];
  cover?: string;
  coverUrl?: string;
  bodyImages: number;
  previewImages: number;
  skippedImages: number;
  attachments: MpAttachment[];
  kind: MpSourceKind;
  rendered: boolean;
  source: ContentSource;
}

export async function grabMpArticle(_input: string): Promise<MpGrab> {
  throw new Error("开源版不含文章抓取功能");
}
