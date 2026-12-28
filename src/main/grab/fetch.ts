const IMAGE_TIMEOUT_MS = 120_000;

export async function fetchImage(url: string, referer: string) {
  const res = await fetch(url, {
    headers: referer ? { referer } : undefined,
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error("图片返回 " + res.status);
  return { bytes: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") || "", finalUrl: url };
}
