import test from "node:test";
import assert from "node:assert/strict";
import { MAC_DEFAULT_VOICE, sayArgs, subtitleFont, systemVoiceFor, WIN_DEFAULT_VOICE } from "./system-voice.ts";

test("字幕字体按系统选，Mac 用苹方", () => {
  assert.equal(subtitleFont("darwin"), "PingFang SC");
  assert.equal(subtitleFont("win32"), "Microsoft YaHei");
});

test("Windows 音色名在 Mac 上换成系统中文音色", () => {
  assert.equal(systemVoiceFor("darwin", WIN_DEFAULT_VOICE), MAC_DEFAULT_VOICE);
  assert.equal(systemVoiceFor("darwin", "Meijia"), "Meijia");
  assert.equal(systemVoiceFor("darwin", ""), MAC_DEFAULT_VOICE);
  assert.equal(systemVoiceFor("win32", ""), WIN_DEFAULT_VOICE);
  assert.equal(systemVoiceFor("win32", "Microsoft Kangkang Desktop"), "Microsoft Kangkang Desktop");
});

test("say 参数输出 wav，语速随档位变化", () => {
  const normal = sayArgs("/tmp/a.wav", "/tmp/a.txt", "Tingting", 0);
  assert.deepEqual(normal.slice(0, 2), ["-v", "Tingting"]);
  assert.ok(normal.includes("--file-format=WAVE"));
  assert.deepEqual(normal.slice(-4), ["-o", "/tmp/a.wav", "-f", "/tmp/a.txt"]);
  const fast = Number(sayArgs("o", "t", "Tingting", 10)[sayArgs("o", "t", "Tingting", 10).indexOf("-r") + 1]);
  const slow = Number(sayArgs("o", "t", "Tingting", -10)[sayArgs("o", "t", "Tingting", -10).indexOf("-r") + 1]);
  assert.ok(fast > slow);
});
