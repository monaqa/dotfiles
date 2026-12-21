import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const source = await readFile(new URL("../agent/extensions/preview/client.js", import.meta.url), "utf8");
const item = (text) => ({ role: "assistant", text, technical: false });

// Minimal DOM/timer harness: exercise live-update behavior without a browser or
// a socket. Markdown parsing itself is intentionally stubbed, not tested here.
function browser(initialItems, markup = (text) => [text], navigator = {}) {
  class Element {
    constructor(tagName = "div") {
      this.tagName = tagName.toUpperCase();
      this.nodeType = 1;
      this.children = [];
      this.textContent = "";
      this.events = {};
      if (tagName === "template") this.content = new Element("fragment");
    }
    get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
    set textContent(text) { this._text = text; this.children = []; }
    get childNodes() { return this.children; }
    get lastElementChild() { return this.children.at(-1); }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    replaceChildren(...nodes) { this.textContent = ""; this.append(...nodes); }
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
    get innerText() { return this._text + this.children.map((child) => child.innerText ?? child.textContent).join("\n"); }
    get innerHTML() {
      const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      return escape(this._text) + this.children.map((child) => {
        if (child.nodeType === 3) return escape(child.textContent);
        const tag = child.tagName.toLowerCase();
        return `<${tag}>${child.innerHTML}</${tag}>`;
      }).join("");
    }
    set innerHTML(text) {
      for (const descriptor of markup(text)) {
        if (typeof descriptor === "string") {
          this.content.append({ nodeType: 3, textContent: descriptor });
        } else {
          const element = new Element(descriptor.tag);
          element.append({ nodeType: 3, textContent: descriptor.text });
          this.content.append(element);
        }
      }
    }
    setAttribute(key, value) { (this.attributes ??= {})[key] = value; }
    getAttribute(key) { return this.attributes?.[key] ?? null; }
    querySelectorAll(selector) {
      const tags = selector.toUpperCase().split(",").map((tag) => tag.trim());
      return this.children.flatMap((child) => child.nodeType === 1
        ? [...(tags.includes(child.tagName) ? [child] : []), ...child.querySelectorAll(selector)] : []);
    }
    addEventListener(event, handler) { this.events[event] = handler; }
  }
  const ids = Object.fromEntries(["messages", "preview-title", "preview-data", "live-status", "print", "show-details", "outline"].map((id) => [id, new Element()]));
  ids["preview-title"].textContent = "initial title";
  ids["preview-data"].textContent = JSON.stringify(initialItems);
  ids["show-details"].checked = true;
  const events = {};
  const document = {
    hidden: false,
    documentElement: { get scrollHeight() { return 1000 + ids.messages.children.length * 100; } },
    getElementById: (id) => ids[id],
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: text }),
    addEventListener: (name, handler) => { events[name] = handler; },
  };
  const scrolls = [];
  const window = {
    scrollX: 0, scrollY: 0, innerHeight: 500,
    scrollTo(x, y) { this.scrollX = x; this.scrollY = y; scrolls.push([x, y]); },
  };
  let nextSnapshot = { title: "initial title", items: initialItems };
  let fail = false;
  const requests = [];
  const timers = new Map();
  let timerId = 0;
  runInNewContext(source, {
    document, window, navigator, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, URL, Blob,
    ClipboardItem: class { constructor(data) { this.data = data; } },
    marked: { parse: (text) => text },
    AbortSignal: { timeout: () => undefined },
    setTimeout: (handler, delay) => { timers.set(++timerId, { handler, delay }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (fail) throw new Error("offline");
      return { ok: true, json: async () => nextSnapshot };
    },
  });
  return {
    ids, document, window, scrolls, requests,
    snapshot(value) { nextSnapshot = value; },
    offline(value) { fail = value; },
    async tick(delay = 1000) {
      const pending = [...timers].filter(([, timer]) => timer.delay === delay);
      assert.equal(pending.length, 1, `expected one timer at ${delay} ms`);
      const [id, { handler }] = pending[0];
      timers.delete(id);
      await handler();
    },
    async visibility(hidden) {
      document.hidden = hidden;
      events.visibilitychange();
      await new Promise(setImmediate);
    },
  };
}

test("live polling appends without replacing old messages or resetting checkbox/scroll", async () => {
  const first = item("first");
  const b = browser([first]);
  const original = b.ids.messages.children[0];
  b.snapshot({ title: "new title", items: [first, item("second")] });
  await b.tick();
  assert.equal(b.ids.messages.children.length, 2);
  assert.equal(b.ids.messages.children[0], original);
  assert.equal(b.ids["show-details"].checked, true);
  assert.equal(b.ids["preview-title"].textContent, "new title");
  assert.equal(b.document.title, "new title · Pi preview");
  assert.deepEqual(b.scrolls, [[0, 0]], "reading old messages must not jump to bottom");
  assert.equal(b.requests[0].url, "./snapshot.json");
  assert.equal(b.requests[0].options.cache, "no-store");
  await b.tick();
  assert.equal(b.scrolls.length, 1, "unchanged snapshots should not touch scroll");
  assert.equal(b.ids.messages.children[0], original);
});

test("follows the bottom, replaces changed branches, and keeps last content on errors", async () => {
  const b = browser([item("old branch")]);
  b.window.scrollY = 600;
  b.snapshot({ title: "branch", items: [item("new branch"), item("answer")] });
  await b.tick();
  assert.deepEqual(b.scrolls.at(-1), [0, 1200]);
  const article = b.ids.messages.children[0];
  assert.equal(article.children[1].children[0].textContent, "new branch");
  b.offline(true);
  await b.tick();
  assert.equal(b.ids.messages.children[0], article);
  assert.match(b.ids["live-status"].textContent, /接続待ち/);
  b.offline(false);
  await b.tick();
  assert.match(b.ids["live-status"].textContent, /ライブ更新中/);
});

test("hidden tabs pause polling and refresh immediately when visible again", async () => {
  const b = browser([]);
  await b.visibility(true);
  assert.equal(b.requests.length, 0);
  b.snapshot({ title: "back", items: [item("while hidden")] });
  await b.visibility(false);
  assert.equal(b.requests.length, 1);
  assert.equal(b.ids.messages.children.length, 1);
  await b.tick();
  assert.equal(b.requests.length, 2);
});

function outlineEntries(b) {
  const describe = (li) => ({
    label: li.children[0].textContent,
    href: li.children[0].getAttribute("href"),
    children: li.children[1]?.children.map(describe) ?? [],
  });
  return b.ids.outline.children[0].children.map(describe);
}

const user = (text) => ({ role: "user", text, technical: false });

test("copy buttons write only the selected utterance's Markdown, including on live branch changes", async () => {
  const question = user("**質問**");
  const reply = item("## 回答\n\n```js\nconst x = 1;\n```\n");
  const replacement = item("# 別ブランチの回答");
  const technical = { role: "thinking", text: "private reasoning", technical: true };
  const copied = [];
  const b = browser([question, technical, reply], () => [{ tag: "p", text: "表示用本文" }], {
    clipboard: { async writeText(text) { copied.push(text); } },
  });
  const [questionButton, , replyButton] = b.ids.messages.querySelectorAll("button");
  assert.equal(b.ids.messages.querySelectorAll("button").length, 4);
  assert.equal(replyButton.type, "button");
  await replyButton.events.click();
  assert.deepEqual(copied, [reply.text]);
  assert.equal(replyButton.textContent, "コピーしました");
  assert.equal(questionButton.textContent, "Markdown をコピー");
  await b.tick(2000);
  assert.equal(replyButton.textContent, "Markdown をコピー");
  await questionButton.events.click();
  b.snapshot({ title: "branch", items: [question, replacement] });
  await b.tick();
  const [retainedButton, , newButton] = b.ids.messages.querySelectorAll("button");
  assert.equal(retainedButton, questionButton);
  await newButton.events.click();
  assert.deepEqual(copied, [reply.text, question.text, replacement.text]);
});

test("rich copy writes sanitized HTML and rendered plain text for just the selected utterance", async () => {
  const copied = [];
  const b = browser([user("別の発言"), item("**回答**")], (text) => text === "**回答**" ? [
    { tag: "h2", text: "回答" },
    { tag: "strong", text: "太字 & 強調" },
    { tag: "script", text: "discard me" },
  ] : [text], {
    clipboard: { async write(items) { copied.push(...items); } },
  });
  const [, , , button] = b.ids.messages.querySelectorAll("button");
  assert.equal(button.textContent, "書式付きでコピー");
  await button.events.click();
  assert.equal(copied.length, 1);
  const { data } = copied[0];
  assert.deepEqual(Object.keys(data).sort(), ["text/html", "text/plain"]);
  assert.equal(data["text/html"].type, "text/html");
  assert.equal(await data["text/html"].text(), "<h2>回答</h2><strong>太字 &amp; 強調</strong>");
  assert.equal(data["text/plain"].type, "text/plain");
  assert.equal(await data["text/plain"].text(), "回答\n太字 & 強調");
  assert.equal(button.textContent, "コピーしました");
});

test("copy buttons report failure when clipboard access is denied or unavailable", async () => {
  const deny = async () => { throw new Error("denied"); };
  for (const navigator of [{ clipboard: { writeText: deny, write: deny } }, {}]) {
    const b = browser([item("reply")], undefined, navigator);
    for (const button of b.ids.messages.querySelectorAll("button")) {
      const idleLabel = button.textContent;
      await button.events.click();
      assert.equal(button.textContent, "コピーできませんでした");
      await b.tick(2000);
      assert.equal(button.textContent, idleLabel);
    }
  }
});

test("outline groups a user and all replies, nesting assistant headings by level", () => {
  const markup = (text) => ({
    question: [{ tag: "h1", text: "最初の質問" }],
    answer: [
      { tag: "h2", text: "導入" },
      { tag: "h4", text: "手順" },
      { tag: "pre", text: "# コード中の見出しではない" },
    ],
    continuation: [{ tag: "h3", text: "補足" }, { tag: "h2", text: "導入" }],
  }[text] ?? [text]);
  const b = browser([
    user("question"), item("answer"),
    { role: "thinking", text: "# 思考", technical: true },
    { role: "call: bash", text: "# ツール", technical: true },
    item("continuation"), user("次の質問（応答待ち）"),
  ], markup);
  assert.deepEqual(outlineEntries(b), [
    { label: "1. 最初の質問", href: "#preview-message-1", children: [
      { label: "Assistant: 導入 手順 # コード中の見出しではない", href: "#preview-message-2", children: [
        { label: "導入", href: "#preview-heading-2-1", children: [
          { label: "手順", href: "#preview-heading-2-2", children: [] },
        ] },
      ] },
      { label: "Assistant: 補足 導入", href: "#preview-message-5", children: [
        { label: "補足", href: "#preview-heading-5-1", children: [] },
        { label: "導入", href: "#preview-heading-5-2", children: [] },
      ] },
    ] },
    { label: "2. 次の質問（応答待ち）", href: "#preview-message-6", children: [] },
  ]);
  // Every link targets a real, unique message or sanitized heading element.
  const links = b.ids.outline.querySelectorAll("a");
  const targets = b.ids.messages.querySelectorAll("article, h1, h2, h3, h4, h5, h6");
  const targetIds = targets.map((node) => node.id).filter(Boolean);
  assert.equal(new Set(targetIds).size, targetIds.length);
  for (const link of links) assert.ok(targetIds.includes(link.getAttribute("href").slice(1)));
});

test("outline updates for new replies and branch navigation, retaining its scroll position", async () => {
  const markup = (text) => text.startsWith("heading:") ? [{ tag: "h2", text: text.slice(8) }] : [text];
  const first = user("最初の質問");
  const b = browser([first], markup);
  b.ids.outline.scrollTop = 42;
  b.snapshot({ title: "title", items: [first, item("heading:追加の見出し")] });
  await b.tick();
  assert.equal(outlineEntries(b)[0].children[0].label, "Assistant: 追加の見出し");
  assert.equal(outlineEntries(b)[0].children[0].children[0].label, "追加の見出し");
  assert.equal(b.ids.outline.scrollTop, 42);
  const anchor = outlineEntries(b)[0].children[0].href;
  b.snapshot({ title: "title", items: [first, item("heading:追加の見出し"), user("見出しのない返答"), item("plain reply")] });
  await b.tick();
  assert.equal(outlineEntries(b)[0].children[0].href, anchor);
  assert.equal(outlineEntries(b).length, 2);
  assert.deepEqual(outlineEntries(b)[1].children, [
    { label: "Assistant: plain reply", href: "#preview-message-4", children: [] },
  ]);
  b.snapshot({ title: "title", items: [user("別のブランチ"), item("heading:別の見出し")] });
  await b.tick();
  assert.equal(outlineEntries(b).length, 1);
  assert.equal(outlineEntries(b)[0].label, "1. 別のブランチ");
  assert.equal(outlineEntries(b)[0].children[0].label, "Assistant: 別の見出し");
  assert.equal(outlineEntries(b)[0].children[0].children[0].label, "別の見出し");
});

test("outline handles empty conversations, leading assistants, and long untrusted labels", () => {
  assert.match(browser([]).ids.outline.textContent, /会話が追加されると/);
  const leading = browser([item("intro")]);
  assert.equal(outlineEntries(leading)[0].label, "1. 会話の続き");
  const text = '<script>alert("xss")</script>\n' + "長い質問".repeat(30);
  const b = browser([user(text)]);
  const link = b.ids.outline.querySelectorAll("a")[0];
  assert.ok(link.textContent.startsWith('1. <script>alert("xss")</script> '));
  assert.ok(link.textContent.endsWith("…"));
  assert.equal(link.children.length, 0, "labels must be text, not injected HTML");
  const assistant = browser([user("質問"), item(text)]);
  const reply = assistant.ids.outline.querySelectorAll("a")[1];
  assert.ok(reply.textContent.startsWith('Assistant: <script>alert("xss")</script> '));
  assert.ok(reply.textContent.endsWith("…"));
  assert.equal(Array.from(reply.textContent.slice("Assistant: ".length)).length, 61);
  assert.equal(reply.children.length, 0);
  assert.equal(reply.getAttribute("href"), "#preview-message-2");
});
