const sessions = new Map();
const targets = new Map();

const MODEL_EXTENSIONS = [".glb", ".gltf", ".obj", ".fbx", ".stl", ".ply", ".bin"];
const MODEL_MIMES = new Map([
  ["model/gltf-binary", ".glb"],
  ["model/gltf+json", ".gltf"],
  ["model/obj", ".obj"],
  ["model/stl", ".stl"]
]);

function send(tabId, message) {
  chrome.tabs.sendMessage(tabId, message).catch(() => {});
}

function extensionFromUrl(url) {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return MODEL_EXTENSIONS.find(ext => pathname.endsWith(ext)) || "";
  } catch (_) {
    return "";
  }
}

function classify(response) {
  const mime = (response.mimeType || "").split(";", 1)[0].toLowerCase();
  const urlExtension = extensionFromUrl(response.url);
  if (urlExtension) return urlExtension;
  if (mime === "application/octet-stream" && /(?:model|mesh|asset|tripo)/i.test(response.url)) {
    return ".glb";
  }
  return MODEL_MIMES.get(mime) || "";
}

function safeFilename(url, extension, index) {
  let name = "";
  try {
    name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch (_) {}
  name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 120);
  if (!name || !name.toLowerCase().endsWith(extension)) {
    name = `model-${index}${extension}`;
  }
  return name;
}

async function attach(tabId, reload) {
  if (sessions.has(tabId)) return;
  const target = { tabId };
  await chrome.debugger.attach(target, "1.3");
  await chrome.debugger.sendCommand(target, "Network.enable", {
    maxResourceBufferSize: 100 * 1024 * 1024,
    maxTotalBufferSize: 500 * 1024 * 1024
  });
  targets.set(tabId, target);
  sessions.set(tabId, { candidates: new Map(), pending: new Map() });
  send(tabId, { type: "catch-status", status: "listening" });
  if (reload) await chrome.tabs.reload(tabId, { bypassCache: true });
}

async function detach(tabId, notify = true) {
  const target = targets.get(tabId);
  sessions.delete(tabId);
  targets.delete(tabId);
  if (target) {
    try { await chrome.debugger.detach(target); } catch (_) {}
  }
  if (notify) send(tabId, { type: "catch-status", status: "idle" });
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  const tabId = source.tabId;
  const session = sessions.get(tabId);
  if (!tabId || !session) return;

  if (method === "Network.responseReceived") {
    const extension = classify(params.response);
    if (!extension) return;
    session.pending.set(params.requestId, {
      requestId: params.requestId,
      url: params.response.url,
      mime: params.response.mimeType || "",
      extension,
      encodedSize: Number(params.response.encodedDataLength || 0)
    });
  }

  if (method === "Network.loadingFinished") {
    const candidate = session.pending.get(params.requestId);
    if (!candidate) return;
    session.pending.delete(params.requestId);
    candidate.encodedSize = Number(params.encodedDataLength || candidate.encodedSize || 0);
    candidate.filename = safeFilename(
      candidate.url,
      candidate.extension,
      session.candidates.size + 1
    );
    session.candidates.set(params.requestId, candidate);
    send(tabId, {
      type: "catch-candidate",
      candidate: {
        id: candidate.requestId,
        url: candidate.url,
        mime: candidate.mime,
        extension: candidate.extension,
        size: candidate.encodedSize,
        filename: candidate.filename
      }
    });
  }
});

chrome.debugger.onDetach.addListener(source => {
  if (!source.tabId) return;
  sessions.delete(source.tabId);
  targets.delete(source.tabId);
  send(source.tabId, { type: "catch-status", status: "idle" });
});

async function ensureOffscreenDocument() {
  const url = chrome.runtime.getURL("offscreen.html");
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [url]
  });
  if (contexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["BLOBS"],
      justification: "将捕获的模型响应转换为浏览器可下载的 Blob"
    });
  }
}

async function downloadCandidate(tabId, candidateId) {
  const session = sessions.get(tabId);
  const target = targets.get(tabId);
  const candidate = session?.candidates.get(candidateId);
  if (!session || !target || !candidate) throw new Error("候选资源已失效，请重新识别");

  send(tabId, { type: "catch-download-state", id: candidateId, state: "reading" });
  const result = await chrome.debugger.sendCommand(target, "Network.getResponseBody", {
    requestId: candidateId
  });
  const base64 = result.base64Encoded
    ? result.body
    : btoa(unescape(encodeURIComponent(result.body)));
  await ensureOffscreenDocument();
  const response = await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "make-download",
    base64,
    mime: candidate.mime || "application/octet-stream",
    filename: candidate.filename
  });
  if (!response?.ok) throw new Error(response?.error || "创建下载失败");
  send(tabId, { type: "catch-download-state", id: candidateId, state: "done" });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target === "offscreen") return false;
  const tabId = sender.tab?.id ?? message.tabId;
  (async () => {
    if (message.type === "catch-start") {
      await attach(tabId, message.reload !== false);
      return { ok: true };
    }
    if (message.type === "catch-stop") {
      await detach(tabId);
      return { ok: true };
    }
    if (message.type === "catch-download") {
      await downloadCandidate(tabId, message.id);
      return { ok: true };
    }
    if (message.type === "catch-state") {
      const session = sessions.get(tabId);
      return {
        ok: true,
        listening: Boolean(session),
        candidates: session ? [...session.candidates.values()].map(item => ({
          id: item.requestId,
          url: item.url,
          mime: item.mime,
          extension: item.extension,
          size: item.encodedSize,
          filename: item.filename
        })) : []
      };
    }
    return { ok: false, error: "未知操作" };
  })().then(sendResponse).catch(error => {
    send(tabId, { type: "catch-error", error: error.message || String(error) });
    sendResponse({ ok: false, error: error.message || String(error) });
  });
  return true;
});

chrome.action.onClicked.addListener(tab => {
  if (tab.id) send(tab.id, { type: "catch-toggle-panel" });
});

chrome.tabs.onRemoved.addListener(tabId => detach(tabId, false));
