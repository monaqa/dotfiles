/* Markdown is untrusted. Rebuild an allowlisted DOM from an inert template;
 * never insert the parser's HTML into the live document. No external images,
 * event handlers, styles, arbitrary attributes, or active HTML are preserved. */
(() => {
  const allowed = new Set("P BR HR H1 H2 H3 H4 H5 H6 STRONG EM DEL BLOCKQUOTE PRE CODE UL OL LI TABLE THEAD TBODY TR TH TD A".split(" "));
  const dropped = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "TEMPLATE"]);
  function copySafe(node, target) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.append(document.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || dropped.has(node.tagName)) return;
    if (node.tagName === "IMG") {
      target.append(document.createTextNode(`[画像: ${node.getAttribute("alt") || "image"}]`));
      return;
    }
    let output = target;
    if (allowed.has(node.tagName)) {
      output = document.createElement(node.tagName.toLowerCase());
      if (node.tagName === "A") {
        const href = node.getAttribute("href") || "";
        // Relative filesystem paths have no useful meaning in this reader.
        try {
          const url = new URL(href);
          if (["https:", "http:", "mailto:"].includes(url.protocol)) {
            output.setAttribute("href", url.href);
            output.setAttribute("target", "_blank");
            output.setAttribute("rel", "noopener noreferrer");
          }
        } catch { /* Leave unsupported links as text. */ }
      }
      target.append(output);
    }
    for (const child of node.childNodes) copySafe(child, output);
  }
  const messages = document.getElementById("messages");
  const title = document.getElementById("preview-title");
  const status = document.getElementById("live-status");
  const outline = document.getElementById("outline");
  function copyButton(idleLabel, write) {
    const button = document.createElement("button");
    button.type = "button";
    const label = document.createElement("span");
    label.setAttribute("aria-live", "polite");
    label.textContent = idleLabel;
    button.append(label);
    let reset;
    let copying = false;
    button.addEventListener("click", async () => {
      if (copying) return;
      copying = true;
      clearTimeout(reset);
      try {
        await write();
        label.textContent = "コピーしました";
      } catch {
        label.textContent = "コピーできませんでした";
      } finally {
        copying = false;
        reset = setTimeout(() => { label.textContent = idleLabel; }, 2000);
      }
    });
    return button;
  }
  function rebuildOutline(items) {
    const scrollTop = outline.scrollTop;
    const list = document.createElement("ol");
    list.className = "outline-turns";
    let turn = 0;
    let turnRoot;
    const normalize = (text) => text.replace(/\s+/g, " ").trim();
    function excerpt(text, fallback) {
      const characters = Array.from(normalize(text) || fallback);
      return characters.slice(0, 60).join("") + (characters.length > 60 ? "…" : "");
    }
    function addLink(parent, target, text) {
      const node = document.createElement("li");
      const link = document.createElement("a");
      link.setAttribute("href", `#${target}`);
      link.textContent = text;
      node.append(link);
      parent.append(node);
      return node;
    }
    function addChild(parent, target, text) {
      if (!parent.list) {
        parent.list = document.createElement("ol");
        parent.node.append(parent.list);
      }
      return addLink(parent.list, target, text);
    }
    function startTurn(article, text) {
      const node = addLink(list, article.id, `${++turn}. ${excerpt(text, "ユーザの発言")}`);
      turnRoot = { node, list: null };
    }
    items.forEach((item, index) => {
      if (item.technical) return;
      const article = messages.children[index];
      article.id = `preview-message-${index + 1}`;
      const body = article.children[1];
      if (item.role === "user") {
        startTurn(article, body.textContent);
        return;
      }
      if (item.role !== "assistant") return;
      // Resumed/imported transcripts can start without a user message.
      if (!turnRoot) startTurn(article, "会話の続き");
      const text = Array.from(body.childNodes, (node) => node.textContent).join(" ");
      const reply = addChild(turnRoot, article.id, `Assistant: ${excerpt(text, "応答")}`);
      // Each utterance owns its headings; a later reply must not inherit the
      // previous reply's final heading level.
      const stack = [{ level: 0, node: reply, list: null }];
      // Read actual rendered headings: fenced code and thinking/tool text must
      // not become outline entries. Generated IDs also disambiguate repeats.
      body.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading, headingIndex) => {
        heading.id = `preview-heading-${index + 1}-${headingIndex + 1}`;
        const level = Number(heading.tagName.slice(1));
        while (stack.length > 1 && stack.at(-1).level >= level) stack.pop();
        const parent = stack.at(-1);
        const node = addChild(parent, heading.id, normalize(heading.textContent) || "（無題の見出し）");
        stack.push({ level, node, list: null });
      });
    });
    if (list.children.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "会話が追加されると表示されます。";
      outline.replaceChildren(empty);
    } else {
      outline.replaceChildren(list);
    }
    outline.scrollTop = scrollTop;
  }
  let renderedItems = [];
  function renderItems(items) {
    // Keep unchanged messages in place (selection and code-block scroll survive
    // normal appends). A branch change replaces only the differing suffix.
    if (renderedItems.length === 0) messages.replaceChildren();
    let shared = 0;
    while (shared < items.length && shared < renderedItems.length &&
      JSON.stringify(items[shared]) === JSON.stringify(renderedItems[shared])) shared++;
    while (messages.children.length > shared) messages.lastElementChild.remove();
    for (const item of items.slice(shared)) {
      const article = document.createElement("article");
      article.className = `message ${item.technical ? "technical" : item.role === "user" ? "user" : "assistant"}`;
      const meta = document.createElement("div");
      meta.className = "message-meta";
      const label = document.createElement("div");
      label.className = "role";
      label.textContent = item.role;
      meta.append(label);
      const body = document.createElement("div");
      body.className = "markdown";
      if (item.technical) {
        const pre = document.createElement("pre");
        pre.textContent = item.text;
        body.append(pre);
      } else {
        const template = document.createElement("template");
        template.innerHTML = marked.parse(item.text, { gfm: true, breaks: false });
        for (const child of template.content.childNodes) copySafe(child, body);
        const actions = document.createElement("div");
        actions.className = "copy-actions";
        actions.append(
          copyButton("Markdown をコピー", () => navigator.clipboard.writeText(item.text)),
          copyButton("書式付きでコピー", () => navigator.clipboard.write([new ClipboardItem({
            // Clipboard HTML must come from the sanitized DOM, not the parser output.
            "text/html": new Blob([body.innerHTML], { type: "text/html" }),
            "text/plain": new Blob([body.innerText], { type: "text/plain" }),
          })])),
        );
        meta.append(actions);
      }
      article.append(meta, body);
      messages.append(article);
    }
    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "表示する会話がありません。";
      messages.append(empty);
    }
    renderedItems = items;
    rebuildOutline(items);
  }
  const initial = { title: title.textContent, items: JSON.parse(document.getElementById("preview-data").textContent) };
  renderItems(initial.items);
  let previous = JSON.stringify(initial);
  let timer;
  let polling = false;
  async function poll() {
    if (polling) return;
    if (document.hidden) return; // visibilitychange restarts polling immediately.
    polling = true;
    try {
      const response = await fetch("./snapshot.json", { cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const snapshot = await response.json();
      const serialized = JSON.stringify(snapshot);
      if (serialized !== previous) {
        const follow = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 100;
        const { scrollX, scrollY } = window;
        title.textContent = snapshot.title;
        document.title = `${snapshot.title} · Pi preview`;
        renderItems(snapshot.items);
        previous = serialized;
        // Only follow if the reader was already at the bottom.
        window.scrollTo(scrollX, follow ? document.documentElement.scrollHeight : scrollY);
      }
      status.textContent = "ライブ更新中 · 確定したメッセージを自動反映";
    } catch {
      // Keep the last readable conversation if Pi stops or temporarily stalls.
      status.textContent = "接続待ち · Pi のプレビューサーバーへの再接続を試みています";
    } finally {
      polling = false;
      timer = setTimeout(poll, 1000);
    }
  }
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (!document.hidden) void poll();
  });
  timer = setTimeout(poll, 1000);
  document.getElementById("print").addEventListener("click", () => window.print());
})();
