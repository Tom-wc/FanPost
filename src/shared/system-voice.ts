export const WIN_DEFAULT_VOICE = "Microsoft Huihui Desktop";
export const MAC_DEFAULT_VOICE = "Tingting";

const SAY_BASE_WPM = 180;
const SAY_RATE_STEP = 0.04;
const RATE_LIMIT = 10;

export function subtitleFont(platform: string): string {
  return platform === "darwin" ? "PingFang SC" : "Microsoft YaHei";
}

export function systemVoiceFor(platform: string, voice: string): string {
  const name = voice.trim();
  if (platform === "darwin") return !name || name.startsWith("Microsoft ") ? MAC_DEFAULT_VOICE : name;
  return name || WIN_DEFAULT_VOICE;
}

export function sayArgs(outPath: string, textFile: string, voice: string, rate: number): string[] {
  const step = Math.max(-RATE_LIMIT, Math.min(RATE_LIMIT, Math.round(rate)));
  const wpm = Math.round(SAY_BASE_WPM * (1 + step * SAY_RATE_STEP));
  return ["-v", voice, "-r", String(wpm), "--file-format=WAVE", "--data-format=LEI16@22050", "-o", outPath, "-f", textFile];
}
