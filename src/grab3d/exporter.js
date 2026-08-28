async ({ exporterUrl }) => {
  const seen = new WeakSet();
  const isObject = value => value !== null && (typeof value === "object" || typeof value === "function");

  function findScene(root, maxDepth = 8) {
    const queue = [[root, 0]];
    while (queue.length) {
      const [value, depth] = queue.shift();
      if (!isObject(value) || seen.has(value) || depth > maxDepth) continue;
      seen.add(value);
      try { if (value.isScene === true) return value; } catch (_) {}
      let keys = [];
      try { keys = Object.getOwnPropertyNames(value).slice(0, 250); } catch (_) {}
      for (const key of keys) {
        if (["window", "self", "parent", "top", "frames", "document"].includes(key)) continue;
        try {
          const child = value[key];
          if (isObject(child)) queue.push([child, depth + 1]);
        } catch (_) {}
      }
    }
    return null;
  }

  let scene = null;
  const roots = [window];
  for (const canvas of document.querySelectorAll("canvas")) {
    roots.push(canvas);
    for (const key of Object.getOwnPropertyNames(canvas)) {
      if (key.includes("react") || key.includes("fiber") || key.includes("three")) {
        try { roots.push(canvas[key]); } catch (_) {}
      }
    }
  }
  for (const root of roots) {
    scene = findScene(root);
    if (scene) break;
  }
  if (!scene) return { error: "Three.js Scene object was not found" };

  try {
    const { GLTFExporter } = await import(exporterUrl);
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(scene, {
      binary: true,
      onlyVisible: false,
      maxTextureSize: 4096,
    });
    const bytes = new Uint8Array(result);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return { type: "glb", data: btoa(binary) };
  } catch (error) {
    return { error: String(error && error.message ? error.message : error) };
  }
}

