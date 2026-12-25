import test from "node:test";
import assert from "node:assert/strict";
import { articleHtml, BUILTIN_STYLES, LENGTHS, miaobiMessages, parseArticle, parseStyles } from "./miaobi.ts";
import { MP_RULES } from "./mp-rules.ts";

const sample = "标题：下班后的两小时，决定了你五年后的样子\n摘要：不是熬夜，也不是自律打卡，而是三个小习惯。\n正文：\n很多人觉得下班就该躺平。\n\n## 一、先把手机放远一点\n我试过一个月，**每天多出四十分钟**。\n\n## 二、只做一件小事\n比如读十页书。";

test("成文要求里写明主题、字数和公众号标题摘要上限", () => {
  const [system, user] = miaobiMessages({ mode: "write", topic: "下班后的时间管理", length: "medium" });
  assert.equal(system.role, "system");
  assert.ok(system.content.includes(String(MP_RULES.titleMax)));
  assert.ok(system.content.includes(String(MP_RULES.digestMax)));
  assert.ok(user.content.includes("下班后的时间管理"));
  assert.ok(user.content.includes(String(LENGTHS.medium.min)) && user.content.includes(String(LENGTHS.medium.max)));
});

test("选了写作风格和参考素材时一起带进要求", () => {
  const style = BUILTIN_STYLES[0];
  const [system, user] = miaobiMessages({ mode: "write", topic: "存钱", length: "short", style: style.prompt, reference: "去年存了三万的经历" });
  assert.ok(system.content.includes(style.prompt));
  assert.ok(user.content.includes("去年存了三万的经历"));
});

test("复刻只学结构不抄句子，没给新主题就沿用原主题换说法", () => {
  const [system, user] = miaobiMessages({ mode: "remake", topic: "", length: "medium", reference: "原文：早起改变了我的人生……" });
  assert.ok(system.content.includes("不能照抄"));
  assert.ok(user.content.includes("原文：早起改变了我的人生"));
  const [, other] = miaobiMessages({ mode: "remake", topic: "早睡", length: "medium", reference: "原文" });
  assert.ok(other.content.includes("早睡"));
});

test("去机器味保留原意和小标题，只改说法", () => {
  const [system, user] = miaobiMessages({ mode: "humanize", topic: "", length: "medium", reference: "总而言之，我们需要……" });
  assert.ok(system.content.includes("保留"));
  assert.ok(user.content.includes("总而言之，我们需要"));
});

test("解析出标题、摘要和正文，去掉多余的代码块标记", () => {
  const a = parseArticle("```\n" + sample + "\n```");
  assert.equal(a.title, "下班后的两小时，决定了你五年后的样子");
  assert.equal(a.digest, "不是熬夜，也不是自律打卡，而是三个小习惯。");
  assert.ok(a.body.startsWith("很多人觉得下班就该躺平。"));
  assert.ok(a.body.includes("## 二、只做一件小事"));
});

test("标题摘要超长时按公众号上限截断", () => {
  const a = parseArticle("标题：" + "长".repeat(80) + "\n摘要：" + "摘".repeat(200) + "\n正文：\n内容");
  assert.equal(Array.from(a.title).length, MP_RULES.titleMax);
  assert.equal(Array.from(a.digest).length, MP_RULES.digestMax);
});

test("模型没按格式写时，第一行当标题、其余当正文，摘要取正文开头", () => {
  const a = parseArticle("# 一个标题\n\n第一段内容比较长。\n\n第二段。");
  assert.equal(a.title, "一个标题");
  assert.ok(a.body.startsWith("第一段内容比较长。"));
  assert.ok(a.digest.startsWith("第一段内容比较长"));
});

test("空回复给出明确错误", () => {
  assert.throws(() => parseArticle("   "), /没有写出内容/);
});

test("正文转成公众号 HTML：小标题、段落、加粗，并转义尖括号", () => {
  const html = articleHtml("开头 <b>不是标签</b>\n\n## 一、小标题\n这是**重点**内容");
  assert.ok(html.includes("<h2"));
  assert.ok(html.includes("一、小标题</h2>"));
  assert.ok(html.includes("<strong>重点</strong>"));
  assert.ok(html.includes("&lt;b&gt;不是标签&lt;/b&gt;"));
  assert.equal((html.match(/<p /g) || []).length, 2);
});

test("纯文本去掉小标题井号和加粗星号", () => {
  const a = parseArticle(sample);
  assert.ok(!a.text.includes("##"));
  assert.ok(!a.text.includes("**"));
  assert.ok(a.text.includes("一、先把手机放远一点"));
});

test("写作风格：自建的保留，内置的不会被覆盖或删除，坏数据丢掉", () => {
  const styles = parseStyles([{ id: "mine", name: "我的风格", prompt: "像朋友聊天" }, { id: "x" }, "bad", { id: BUILTIN_STYLES[0].id, name: "改名", prompt: "改" }]);
  assert.equal(styles.length, BUILTIN_STYLES.length + 1);
  assert.equal(styles.find((s) => s.id === BUILTIN_STYLES[0].id)?.name, BUILTIN_STYLES[0].name);
  assert.equal(styles.find((s) => s.id === "mine")?.builtin, false);
});

test("模型漏写「正文：」时，摘要只取一行，后面的内容都算正文", () => {
  const a = parseArticle("标题：下班后的两小时\n\n摘要：给一套可执行的框架。\n\n## 一、别按加法用\n\n很多人把计划排满。\n\n## 二、设一个开关\n换衣服就是开关。");
  assert.equal(a.digest, "给一套可执行的框架。");
  assert.ok(a.body.startsWith("## 一、别按加法用"));
  assert.ok(a.body.includes("换衣服就是开关。"));
});

test("标签单独占一行、内容在下一行时也能认出来", () => {
  const a = parseArticle("标题：\n下班后的两小时\n摘要：\n一句话摘要\n正文：\n第一段。");
  assert.equal(a.title, "下班后的两小时");
  assert.equal(a.digest, "一句话摘要");
  assert.equal(a.body, "第一段。");
});

test("有正文没标题时，正文第一行当标题", () => {
  const a = parseArticle("正文：\n# 早睡的第七天\n那天我十点就困了。");
  assert.equal(a.title, "早睡的第七天");
  assert.equal(a.body, "那天我十点就困了。");
});
