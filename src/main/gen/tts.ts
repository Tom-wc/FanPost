import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { videoDurationSec } from "../video-cover";
import { sayArgs, systemVoiceFor, WIN_DEFAULT_VOICE } from "../../shared/system-voice";

export const DEFAULT_VOICE = WIN_DEFAULT_VOICE;
export const VOICE_TEXT_MAX = 4000;
const SYNTH_TIMEOUT_MS = 120000;

const quote = (text: string) => "'" + text.replace(/'/g, "''") + "'";

function synthScript(outPath: string, voice: string, rate: number) {
  return [
    "Add-Type -AssemblyName System.Speech",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    "try { $s.SelectVoice(" + quote(voice) + ") } catch {}",
    "$s.Rate = " + Math.max(-10, Math.min(10, Math.round(rate))),
    "$s.SetOutputToWaveFile(" + quote(outPath) + ")",
    "$text = [Console]::In.ReadToEnd()",
    "if (-not $text) { $text = '' }",
    "$s.Speak($text)",
    "$s.Dispose()",
  ].join("; ");
}

function runSynth(command: string, args: string[], input: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("配音超时，文本可能太长"));
    }, SYNTH_TIMEOUT_MS);
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error("配音失败：" + e.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error("配音失败：" + (stderr.trim().slice(0, 160) || "退出码 " + code)));
    });
    child.stdin.end(input, "utf8");
  });
}

async function synthMac(body: string, outPath: string, voice: string, rate: number): Promise<void> {
  const textFile = path.join(path.dirname(outPath), path.parse(outPath).name + ".txt");
  await fs.writeFile(textFile, body, "utf8");
  try {
    await runSynth("say", sayArgs(outPath, textFile, systemVoiceFor("darwin", voice), rate), "");
  } finally {
    await fs.rm(textFile, { force: true });
  }
}

export async function synthesizeVoice(text: string, outPath: string, voice = DEFAULT_VOICE, rate = 0) {
  const body = text.trim().slice(0, VOICE_TEXT_MAX);
  if (!body) throw new Error("没有可配音的文本");
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  if (process.platform === "win32") await runSynth("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", synthScript(outPath, voice, rate)], body);
  else if (process.platform === "darwin") await synthMac(body, outPath, voice, rate);
  else throw new Error("当前系统没有内置配音，请改用云端配音");
  const stat = await fs.stat(outPath).catch(() => undefined);
  if (!stat || stat.size <= 0) throw new Error("配音没有生成音频文件");
  const duration = await videoDurationSec(outPath);
  if (!duration) throw new Error("配音时长读取失败");
  return { path: outPath, duration };
}
