import type { FailureBucket, PublishTask } from "./types";

export const RETRY_MAX = 1;
export const RETRY_DELAY_MS = 5 * 60000;

export const BUCKET_LABEL: Record<FailureBucket, string> = {
  login: "登录失效",
  captcha: "需要验证",
  not_found: "页面没找到元素",
  timeout: "超时",
  unconfirmed: "点了发布但没查到",
  quota: "额度不足",
  network: "网络问题",
  input: "内容不完整",
  other: "其他",
};

const RULES: Array<[FailureBucket, RegExp]> = [
  ["input", /需要至少一张图片|没有选择视频|视频文件不存在|草稿没有/],
  ["login", /登录|掉线|未登录|扫码/],
  ["captcha", /验证码|安全验证|滑块|需要你完成|短信验证/],
  ["quota", /QUOTA:|额度|超出上限/],
  ["network", /net::|ERR_(SOCKS|PROXY|TUNNEL|CONNECTION|NAME_NOT_RESOLVED|INTERNET|NETWORK|ADDRESS|TIMED_OUT)|连不上|网络|ECONN|ETIMEDOUT|DNS/],
  ["timeout", /超时|超过 ?\d+ ?分钟(没有|没)完成/],
  ["not_found", /未找到|未定位|页面已打开但|改版|找不到/],
  ["unconfirmed", /未确认|没查到|暂未查到/],
];

export function classifyFailure(strings: string[]): { bucket: FailureBucket; reason: string } {
  const text = strings.filter(Boolean).join(" ");
  for (const [bucket, re] of RULES) if (re.test(text)) return { bucket, reason: BUCKET_LABEL[bucket] };
  return { bucket: "other", reason: text ? BUCKET_LABEL.other : BUCKET_LABEL.other };
}

const PROXY_ERROR = /ERR_(SOCKS_CONNECTION_FAILED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|SOCKS_CONNECTION_HOST_UNREACHABLE|PROXY_AUTH|MANDATORY_PROXY)/;
const NET_ERROR = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION_(REFUSED|RESET|CLOSED|TIMED_OUT|FAILED)|NETWORK_CHANGED|ADDRESS_UNREACHABLE|TIMED_OUT)/;
const STAYED = /。?发布页还停在这个账号里.*$/;

export function friendlyFailure(message: string, proxyDown = false): string {
  if (PROXY_ERROR.test(message) || (proxyDown && NET_ERROR.test(message))) return "账号设置的代理连不上，发布页没能打开。请检查这个账号的代理（或本机代理软件/隧道）是否在运行，恢复后重新发布";
  if (NET_ERROR.test(message)) return "网络连不上，发布页没能打开。请检查网络后重新发布";
  return message;
}

export const failureMessage = (message: string, proxyDown = false): string => (friendlyFailure(message, proxyDown) === message ? message : friendlyFailure(message.replace(STAYED, ""), proxyDown));

export const canRetryNow = (task: Pick<PublishTask, "status" | "failure">) => task.status === "failed" && task.failure?.bucket !== "input";

export const isRetryable = (task: Pick<PublishTask, "status" | "failure">) => {
  const f = task.failure;
  if (!f) return false;
  if (f.bucket === "input") return false;
  return task.status === "failed" && f.retried < RETRY_MAX && !f.gaveUp;
};
