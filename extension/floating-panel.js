(() => {
  if (window.top !== window || document.getElementById("gltf-catch-host")) return;

  const host = document.createElement("div");
  host.id = "gltf-catch-host";
  host.style.cssText = "all:initial;position:fixed;right:18px;top:120px;z-index:2147483647";
  const root = host.attachShadow({ mode: "open" });
  document.documentElement.appendChild(host);

  root.innerHTML = `
    <style>
      *{box-sizing:border-box} .panel{width:310px;color:#e8edf5;background:#121722;
      border:1px solid #334057;border-radius:14px;box-shadow:0 14px 42px #0009;
      font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
      .head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#1a2231;
      cursor:move;user-select:none}.title{font-weight:700;flex:1}.dot{width:8px;height:8px;
      border-radius:50%;background:#667085}.dot.on{background:#31c48d;box-shadow:0 0 8px #31c48d}
      button{border:0;border-radius:8px;padding:7px 10px;color:#fff;background:#2d6cdf;
      cursor:pointer;font:inherit}button:hover{filter:brightness(1.12)}button.secondary{background:#354052}
      button.icon{padding:2px 7px;background:transparent;font-size:18px}button:disabled{opacity:.45;cursor:default}
      .body{padding:12px}.actions{display:flex;gap:8px}.hint{color:#9da9bb;margin:9px 0}
      .list{display:grid;gap:7px;max-height:290px;overflow:auto}.empty{padding:18px 8px;text-align:center;
      color:#78869b;border:1px dashed #354052;border-radius:9px}.item{padding:8px;background:#1a2231;
      border:1px solid #2d394d;border-radius:9px}.row{display:flex;align-items:center;gap:7px}
      .name{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
      .meta{color:#8f9db1;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .download{padding:5px 8px;background:#16865f}.error{color:#ff8c8c;margin-top:8px}
      .hidden{display:none!important}
    </style>
    <section class="panel">
      <header class="head"><span class="dot"></span><span class="title">3D 模型抓取</span>
        <button class="icon collapse" title="收起">−</button><button class="icon close" title="隐藏">×</button></header>
      <div class="body">
        <div class="actions"><button class="start">开始识别</button><button class="stop secondary" disabled>停止</button></div>
        <div class="hint">开始后会刷新当前页面，以捕获模型网络响应。</div>
        <div class="list"><div class="empty">尚未发现 GLB/glTF 模型</div></div>
        <div class="error hidden"></div>
      </div>
    </section>`;

  const panel = root.querySelector(".panel");
  const body = root.querySelector(".body");
  const dot = root.querySelector(".dot");
  const start = root.querySelector(".start");
  const stop = root.querySelector(".stop");
  const list = root.querySelector(".list");
  const errorBox = root.querySelector(".error");
  const candidates = new Map();

  function formatBytes(value) {
    if (!value) return "大小未知";
    const units = ["B", "KB", "MB", "GB"];
    let size = value; let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return `${size.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  }

  function setError(message = "") {
    errorBox.textContent = message;
    errorBox.classList.toggle("hidden", !message);
  }

  function setListening(value) {
    dot.classList.toggle("on", value);
    start.disabled = value;
    stop.disabled = !value;
    start.textContent = value ? "正在识别…" : "开始识别";
  }

  function render() {
    list.replaceChildren();
    if (!candidates.size) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "尚未发现 GLB/glTF 模型";
      list.appendChild(empty);
      return;
    }
    for (const candidate of candidates.values()) {
      const item = document.createElement("div");
      item.className = "item";
      const row = document.createElement("div"); row.className = "row";
      const name = document.createElement("div"); name.className = "name";
      name.textContent = candidate.filename; name.title = candidate.url;
      const button = document.createElement("button"); button.className = "download";
      button.textContent = "下载";
      button.addEventListener("click", async () => {
        setError(); button.disabled = true; button.textContent = "读取中…";
        const response = await chrome.runtime.sendMessage({ type: "catch-download", id: candidate.id });
        if (!response?.ok) { setError(response?.error || "下载失败"); button.disabled = false; button.textContent = "重试"; }
      });
      const meta = document.createElement("div"); meta.className = "meta";
      meta.textContent = `${candidate.extension.toUpperCase()} · ${formatBytes(candidate.size)}`;
      row.append(name, button); item.append(row, meta); list.appendChild(item);
    }
  }

  start.addEventListener("click", async () => {
    setError(); candidates.clear(); render(); setListening(true);
    const response = await chrome.runtime.sendMessage({ type: "catch-start", reload: true });
    if (!response?.ok) { setListening(false); setError(response?.error || "无法启动识别"); }
  });
  stop.addEventListener("click", () => chrome.runtime.sendMessage({ type: "catch-stop" }));
  root.querySelector(".close").addEventListener("click", () => { host.style.display = "none"; });
  root.querySelector(".collapse").addEventListener("click", event => {
    body.classList.toggle("hidden"); event.currentTarget.textContent = body.classList.contains("hidden") ? "+" : "−";
  });

  let drag = null;
  root.querySelector(".head").addEventListener("pointerdown", event => {
    if (event.target.closest("button")) return;
    const rect = host.getBoundingClientRect();
    drag = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  });
  root.querySelector(".head").addEventListener("pointermove", event => {
    if (!drag) return;
    host.style.left = `${Math.max(0, event.clientX - drag.x)}px`;
    host.style.top = `${Math.max(0, event.clientY - drag.y)}px`;
    host.style.right = "auto";
  });
  root.querySelector(".head").addEventListener("pointerup", () => { drag = null; });

  chrome.runtime.onMessage.addListener(message => {
    if (message.type === "catch-status") setListening(message.status === "listening");
    if (message.type === "catch-candidate") { candidates.set(message.candidate.id, message.candidate); render(); }
    if (message.type === "catch-error") setError(message.error);
    if (message.type === "catch-download-state" && message.state === "done") {
      const buttons = [...list.querySelectorAll("button.download")];
      const index = [...candidates.keys()].indexOf(message.id);
      if (buttons[index]) { buttons[index].textContent = "已下载"; buttons[index].disabled = true; }
    }
    if (message.type === "catch-toggle-panel") {
      host.style.display = host.style.display === "none" ? "block" : "none";
    }
  });

  chrome.runtime.sendMessage({ type: "catch-state" }).then(state => {
    setListening(Boolean(state?.listening));
    for (const candidate of state?.candidates || []) candidates.set(candidate.id, candidate);
    render();
  });
})();

