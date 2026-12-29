export function publishUploadTimeout(platform: string) {
  return ["douyin", "toutiao", "weixin"].includes(platform) ? 600000 : 180000;
}

export function backendTitleCandidates(platform: string, title: string) {
  if (platform === "weixin" || platform === "bilibili") return [title];
  return [title, ...[24, 20, 16, 12].map((limit) => Array.from(title).slice(0, limit).join(""))]
    .filter((value) => value.length >= 2);
}

export function weiboProfileUrl(uid: string): string | undefined {
  const clean = String(uid || "").trim();
  return /^\d{5,20}$/.test(clean) ? "https://weibo.com/u/" + clean : undefined;
}

export const UPLOAD_HARD_LIMIT_MS = 1_800_000;
const UPLOADING_TEXT = /上传中|正在上传|上传进度|处理中|转码中|解析中|(?:^|\D)(?:[1-9]?\d)(?:\.\d+)?\s?%/;

export function stillUploading(pageText: string) {
  return UPLOADING_TEXT.test(pageText || "");
}
