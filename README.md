# 3D HTML GLTF CATCH

输入一个包含 3D 预览的网页 URL，自动捕获并导出模型文件。工具优先保存页面实际加载的
GLB/glTF/OBJ/FBX/STL/PLY/BIN 响应；未命中时，自动尝试定位页面内存中的 Three.js
`Scene`，通过 `GLTFExporter` 导出 GLB。

项目同时提供一个无需输入 URL 的 Chrome/Edge 悬浮窗扩展。进入模型页面后点击“开始识别”，
模型候选会直接显示在当前页面，点击即可下载到浏览器下载目录的 `3D-Models` 子目录。

> 请只抓取你拥有、获准下载或许可条款允许使用的模型。本项目不会绕过登录、DRM、加密、
> 付费墙或网站的访问控制。

## 功能

- Playwright/Chromium 监听所有网络响应，兼容带查询参数的 CDN URL
- 通过文件签名、MIME、扩展名与 URL 特征识别并排序候选模型
- `auto`、`network`、`scene` 三种策略
- Three.js 场景导出自动降级
- headed 模式及持久化浏览器目录，支持用户自行完成授权登录
- 可保存全部候选资源，并生成记录来源、大小和策略的 JSON 清单
- 可作为命令行工具或 Python API 使用

## 浏览器悬浮窗扩展（推荐）

浏览器扩展不依赖 Python。打开 Chrome 的 `chrome://extensions/` 或 Edge 的
`edge://extensions/`，启用开发者模式，选择“加载已解压的扩展程序”，然后选择仓库中的
`extension` 文件夹。

进入 3D 模型页面后：

1. 点击页面右侧悬浮窗的“开始识别”。
2. 扩展连接当前标签页并自动刷新，从页面加载开始监听模型响应。
3. 点击识别结果旁的“下载”，文件会进入浏览器默认下载目录下的 `3D-Models` 文件夹。
4. 点击“停止”释放调试连接。

完整安装说明和权限解释见 [`extension/README.md`](extension/README.md)。浏览器会提示该扩展使用
调试权限，这是读取网络响应正文所必需的；扩展只在用户点击“开始识别”后连接当前标签页。

## 安装

需要 Python 3.10 或更高版本：

```bash
git clone git@github.com:AaronSwartz0217/3D_HTML_GLTF_CATCH.git
cd 3D_HTML_GLTF_CATCH
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
python -m pip install -e .
playwright install chromium
```

## 使用

最常用的自动模式：

```bash
grab3d "https://example.com/3d-viewer" -o model.glb
```

仅监听网络资源，或仅尝试 Three.js 场景导出：

```bash
grab3d "https://example.com/viewer" --strategy network --save-all
grab3d "https://example.com/viewer" --strategy scene -o exported.glb
```

页面需要用户登录时，首次显示浏览器并使用持久化用户目录：

```bash
grab3d "https://example.com/private-viewer" --headed --user-data-dir .browser-profile
```

慢速页面可增加等待时间：

```bash
grab3d URL --timeout 120 --settle 20 -v
```

完整参数：

```text
grab3d URL [-o PATH] [--strategy auto|network|scene] [--headed]
           [--timeout SECONDS] [--settle SECONDS] [--min-bytes N]
           [--user-data-dir DIR] [--user-agent TEXT] [--save-all]
           [--no-manifest] [-v]
```

也可不安装命令入口直接运行：

```bash
python -m grab3d URL -o model.glb
```

## Python API

```python
import asyncio
from pathlib import Path

from grab3d import CaptureOptions, capture


async def main():
    result = await capture(
        "https://example.com/viewer",
        CaptureOptions(output=Path("model.glb"), strategy="auto"),
    )
    print(result.path, result.strategy, result.size)


asyncio.run(main())
```

## 工作原理与限制

1. `network` 策略读取浏览器已获准加载的响应，根据 GLB magic、glTF JSON、MIME 和 URL
   扩展名识别模型。自动模式选择最高评分的候选；`--save-all` 会将所有候选写入独立目录。
2. `scene` 策略遍历页面和 canvas 上的可访问对象，寻找 Three.js `Scene`，再动态加载官方
   Three.js exporter。闭包、Web Worker、跨域 iframe、CSP 或网站私有引擎可能令此方法失败。
3. 分离式 `.gltf` 可能依赖同页捕获的 `.bin` 和纹理。使用 `--save-all` 保留所有资源；若页面
   本身加载 GLB，优先使用 GLB。
4. Babylon.js/WebGL buffer 逆向重建不在本版本范围内。GPU 底层捕获无法可靠还原材质、节点、
   蒙皮和动画，也容易越过站点预期的访问边界。

若自动模式失败，请用 `--headed -v` 观察页面是否需要交互，并适当增加 `--settle`。登录必须由
用户在可见浏览器中自行完成，本工具不会接收或存储账号密码。

## 开发与测试

```bash
python -m pip install -e ".[dev]"
ruff check .
pytest
```

测试聚焦于候选资源识别和排序；真实网站会随时变化，建议用你有权限控制的本地测试页面做集成测试。
