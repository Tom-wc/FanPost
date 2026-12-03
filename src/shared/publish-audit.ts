const AUDIT_REASON_MAX = 600;

function section(text: string, from: string, to: string[]) {
  const i = text.indexOf(from);
  if (i < 0) return "";
  const rest = text.slice(i + from.length);
  const end = Math.min(...to.map((t) => rest.indexOf(t)).filter((n) => n >= 0), rest.length);
  return rest.slice(0, end).replace(/\s+/g, " ").trim();
}

export function auditReasonFrom(text: string): string {
  const result = section(text, "处置结果", ["处置时间", "存在问题"]);
  const issue = section(text, "存在问题", ["1.", "违规内容"]);
  const part = section(text, "违规内容", ["可能存在", "平台建议"]);
  return [issue && "问题：" + issue, part && "违规位置：" + part, result].filter(Boolean).join("；").slice(0, AUDIT_REASON_MAX);
}
