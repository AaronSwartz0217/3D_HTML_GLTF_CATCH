function decodeBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target !== "offscreen" || message.type !== "make-download") return false;
  (async () => {
    const blob = new Blob([decodeBase64(message.base64)], { type: message.mime });
    const url = URL.createObjectURL(blob);
    try {
      const downloadId = await chrome.downloads.download({
        url,
        filename: `3D-Models/${message.filename}`,
        conflictAction: "uniquify",
        saveAs: false
      });
      return { ok: true, downloadId };
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  })().then(sendResponse).catch(error => {
    sendResponse({ ok: false, error: error.message || String(error) });
  });
  return true;
});

