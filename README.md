# 地球 ONLINE · 全息世界

一个可直接访问的三维全息地球网页 Demo：全息粒子地球 / 写实卫星地球双主题、搜索城市与地标、点击取经纬度、UTM / MGRS 读数、开屏双语简报，以及手机竖屏版。

## 在线访问（GitHub Pages）

将本仓库设为公开，并在 **Settings → Pages → Build and deployment** 选择 **Deploy from a branch**，分支选 `main`、目录选 `/ (root)`，保存后访问：

`https://pask2026.github.io/earth-online/`

仓库根目录已经包含 `.nojekyll`，不需要额外构建步骤。

## 本地预览

直接双击 `index.html` 在部分浏览器中可能因模块 / 贴图跨域策略受限，建议用本地服务器：

```powershell
python serve_site.py 8769
```

然后打开 `http://127.0.0.1:8769/`。该脚本支持 gzip 与 Range 分块，适合本地或手机模拟。

## 操作

- 拖动地球旋转；滚轮 / 双指缩放；点击地表读取坐标。
- 顶部搜索框支持城市、拼音、省区、地标、经纬度；手机端输入会直接弹出结果列表。
- 右上角切换「全息 / 写实」；「简报」开始 / 暂停 / 重播；「背景音」开关。
- 开屏简报可随时点「跳过简报」；点「重播简报」重新观看。
- 底部音乐条：上一首 / 下一首，三首曲目循环播放。
- 手机竖屏（≤760px）自动切换为移动布局，桌面（≥761px）保持横屏版。

## 文件结构

- `index.html`、`app.js`、`style.css`、`shared.css`、`military.css`、`mobile.css`、`mobile.js`：主页面与交互
- `vendor/`：Three.js 本地副本（无外部 CDN 依赖）
- `assets/`：3D 模型、地球贴图、地理数据、语音与背景音乐
- `serve_site.py`：本地 gzip + Range 静态服务器

## 说明

- 首次进入不会自动播放声音，需要点击「背景音 开」或「简报」按钮触发（浏览器自动播放策略）。
- 背景音乐来自用户提供的本地文件；如将仓库设为公开，请先确认相关曲目的分享 / 公播授权。
- 模型 `assets/signal_scene.glb` 经过 meshopt 压缩；页面通过 `vendor/three/` 中的解码器加载。

技术栈：Three.js、WebGL2、原生 JavaScript；无构建依赖。
