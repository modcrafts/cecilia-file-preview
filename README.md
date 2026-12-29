<div align="center">

# 文件内联预览

**不是替你下载————是替你把内容，先看清。**

[Cecilia](https://github.com/Wesley-Young/Cecilia) 插件。消息流里的 `.json`、`.md`、代码与纯文本文件，原地展成 Discord 风格卡片。该读的先读，不该动的先不动。

[![release](https://img.shields.io/github/v/release/modcrafts/cecilia-file-preview?style=flat-square&label=release&color=6c8cff)](https://github.com/modcrafts/cecilia-file-preview/releases)
![plugin api](https://img.shields.io/badge/Cecilia-%E2%89%A50.26.2%20%7C%20API%20v1-6c8cff?style=flat-square)
![license](https://img.shields.io/badge/license-GPL--3.0--only-d4380d?style=flat-square)
![味](https://img.shields.io/badge/%E5%91%B3-%E5%BE%88%E5%A4%A7-ffa940?style=flat-square)

</div>

---

不急。

群里甩来一个文件，先别急着往本地存。存下来是成本，看不清是风险。

先看。看准了，再动。

---

## 先把边界说清

这个插件只做一件事：把消息流里能读的文本文件，原地摊开。

- 不是下载器。它不替你把大文件整包拖下来。
- 不是编辑器。它不改内容，不碰本地目录，也不越界。
- 不是全能解析器。二进制文件来了，它退回原生卡片，一声不吭。

怕漏看，更怕失控。体积有上限，拉取有超时，视野外不发起请求。该停的时候先停。

边界画清了，卡片才能立住。

## 它做什么

**Markdown 渲染 / 源码双视图**
复用 Cecilia 原生 Markdown 渲染器（`MessageSegments`），明暗主题跟着宿主走。排版看结构，源码看细节————随时切。

**JSON 自动美化与降级**
完整合法的 JSON 自动缩进格式化，保留切换原始文本的余地。截断的、带注释的 JSONC、不合法的————不动，原样降级。宁可朴素，不能造假。

**常见代码与文本**
内置 `.txt`、`.log`、`.csv`、`.tsv`、`.yaml`、`.yml`、`.toml`、`.ini`、`.cfg`、`.conf`、`.env`、`.properties`、`.xml`、`.html`、`.htm`、`.svg`、`.diff`、`.patch`、`.js`/`.mjs`/`.cjs`/`.jsx`、`.ts`/`.mts`/`.cts`/`.tsx`、`.py`、`.go`、`.rs`、`.java`、`.kt`/`.kts`、`.c`/`.h`/`.cpp`/`.cc`/`.hpp`、`.cs`、`.swift`、`.rb`、`.php`、`.lua`、`.sh`/`.bash`/`.zsh`/`.ps1`/`.bat`、`.sql`、`.css`/`.scss`/`.less`、`.vue`、`.svelte`、`.dockerfile` 等扩展名，以及 `Dockerfile`、`Makefile`、`README`、`LICENSE`、`.gitignore`、`.editorconfig`、`.env` 等精确文件名。不够用，再在设置里补后缀。

**Discord 一体化交互与大屏阅读弹窗**
- **视口懒加载**：`IntersectionObserver`（`rootMargin: 200px 0px`）守着视野。翻历史记录时，屏幕外的先不动。
- **两段式按需拉取**：折叠态对大于 `8 KB` 的文件先只拽前 `8 KB`（`collapsedPeekBytes`），不把整份文件一股脑拖下来。看一眼够用，就别多吞；点「展开预览」或「全屏弹窗」，再按需升到 `maxPreviewKB`（默认 `100 KB`，范围 `16`–`512 KB`）。
- **克制展开与吸底锚定**：默认卡片宽 `460px`，收起态最多显示 `12` 行；展开态放宽至配置宽度（默认 `720px`），内联最多 `500` 行，默认最大高度 `500px` 卡片内滚动，收起自动回第 1 行。人在底部时吸底向上展开、收起保持贴底；翻在历史消息中间时，不碰视口滚动条，自然往下摊开。
- **宿主原生大屏弹窗**：接入 Cecilia SDK `<Dialog chrome="none" scroll="inside">` 与原生 `<Tabs size="sm" />`，默认宽屏 `980px × 82vh`，支持一键铺满窗口、焦点陷阱与宿主统一开关动效（尊重系统减弱动画偏好）。弹窗内配 `Ctrl+F`（macOS `⌘F`）查找跳转（兼容中文输入法组合态）、固定行号栏、行号与换行切换，以及超长文件分段加载（初始 `1500` 行，每次再加载 `2000` 行或显示全部）。
- **原生底栏保留**：默认自动折行，一键复制、失败重试，底部无缝接回 Cecilia 原生文件卡片。下载、打开目录、右键操作————一样不丢。能复用，就别另起炉灶。

**流式截断与安全解码**
- 主进程走 `Range` 请求，并由流式读取器按字节硬截断（`minPreviewBytes` `4 KB` 下限，默认上限 `100 KB`，范围 `16`–`512 KB`）。就算服务端无视 `Range`，拉够字节立刻 `cancel`，多一口都不吞。
- 超时硬限 15 秒，并发请求按 `inFlight` 去重。
- 先嗅探二进制：含 `NUL`（非 UTF-16 BOM）或控制字节占比过高，直接判二进制，无声退回原生卡片。
- 解码有顺序：先认 UTF-16LE / UTF-16BE BOM，再剥 UTF-8 BOM、裁掉截断处半个多字节字符；严格 UTF-8 过不了，再退到 GB18030，最后才兜底容错。
- 空文件遇 `416` 正常归空；`401`/`403`/`404`/`410` 各自说清状态。
- 缓存键走 SHA-256 摘要，固定 `67` 字符（`v1:<64位hex>`）。不是怕长，是怕撞上 Cecilia `128` 字符的缓存键上限————尤其私聊的超长 `fileId + hash`。成功与二进制判定写入托管缓存（分类 `previews`，TTL 24 小时）。

顺序稳了，体验才不乱。

## 装

两步。别绕弯。

1. 去 [Releases](https://github.com/modcrafts/cecilia-file-preview/releases) 下载 `file-preview-<版本>.zip`。
2. 打开 Cecilia（`≥ 0.26.2`）**设置 → 插件**，把 `.zip` 拖进去。

装完之后不用再手动盯着 Releases————`manifest.json` 已声明宿主托管的自动更新源（`github-release`，匹配 `file-preview-*.zip` 并由 Cecilia 自动做 SHA-256 完整性校验），后续版本在 **设置 → 插件** 里一键升级即可。

能拖进去解决的事，就别折腾环境。

路径顺了，动作才轻。

## 设置

都在插件设置页。改了即生效，不用重来。字段与 `manifest.json` 严格对齐：

| 字段 | 名称 | 默认值 | 取值 / 说明 |
| --- | --- | --- | --- |
| `loadMode` | 加载方式 | `auto` | `auto`（进入视野自动预览） / `manual`（手动点击预览） |
| `defaultMarkdownMode` | Markdown 默认视图 | `rendered` | `rendered`（渲染预览） / `source`（源码预览） |
| `prettyJson` | 自动格式化 JSON | `true` | 对完整合法 JSON 自动缩进美化，卡片内仍可切原始文本 |
| `showLineNumbers` | 显示行号 | `true` | 在源码与代码视图左侧显示行号栏 |
| `wordWrap` | 代码自动换行 | `true` | 默认自动折行显示长代码；关闭时保持单行横向滚动 |
| `cardWidth` | 默认卡片宽度 (px) | `460` | 范围 `320`–`760`，步进 `20`；折叠态宽度，仍受聊天窗口宽度限制 |
| `expandedWidth` | 展开预览宽度 (px) | `720` | 范围 `460`–`1100`，步进 `20`；且不小于 `cardWidth`，受限于聊天窗口可用宽度 |
| `expandedMaxHeight` | 展开预览最大高度 (px) | `500` | 范围 `0`–`900`，步进 `50`；非零下限 `200`，设为 `0` 则不限高度 |
| `maxPreviewKB` | 单文件预览上限 (KB) | `100` | 范围 `16`–`512`，步进 `16`；超出部分仅流式读取开头 |
| `extraExtensions` | 额外预览扩展名 | `[]` | 最多 `30` 项，如 `.prisma`、`.graphql` |

尺度定在自己手里，节奏才不会失衡。

## 权限

插件向宿主申请的四项，少一个不行，多一个不要：

| 权限 | 位置 | 为什么 |
| --- | --- | --- |
| 运行后台本地代码 | `main` 入口（`main.mjs`） | 渲染进程受 CSP 限制（`connect-src 'self'`），不能直连外部文件地址————网络与截断必须收口在主进程 |
| `media:read` | 主进程 `ctx.media.resolveUrl` | 根据消息里的 `fileId` 解析真实文件下载链接 |
| `network` | 主进程 `ctx.net.fetch` | 经宿主代理感知发起 `Range` 请求，受 15 秒超时与字节上限约束 |
| `cache` | 主进程 `ctx.cache` | 写入 Cecilia 托管缓存（分类 `previews`，24 小时 TTL），少一次重复拉取 |

没要的，写清楚————这叫分寸：

- 没要 `chat:read`。不翻你的聊天记录。
- 没要 `chat:write`。不替你发一句话。
- 没要 `secrets`。不碰你的密钥。
- 没要 `storage`。不留自己的持久化账本。

权限可以够用，底线不能松动。

## 从源码构建

先稳住工具链，再谈构建。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

- `pnpm build` 同时构建主进程（`tsdown` → `dist/main.mjs`）与渲染进程（`vite` → `dist/renderer.mjs`、`dist/styles.css`），并在根目录生成分发包 `file-preview-<版本>.zip`。
- **开发调试**：开启 Cecilia **开发者模式**，在 **设置 → 插件 → 安装插件 → 链接开发目录** 指向 `dist/`，配合 `pnpm dev:main` 与 `pnpm dev:renderer` 热重载。

流程简单，才经得起反复。

## 文件

仓库不大，结构很沉。每一份文件各守各的位置：

| 文件 | 职责 |
| --- | --- |
| `src/renderer.tsx` | 渲染进程入口：注册独立与内联 `file` 段渲染器（优先级 `50`），按配置分流 |
| `src/PreviewCard.tsx` | 预览卡片：视口懒加载、两段式拉取（8 KB / 全量）、折叠/展开（12 / 500 行、可配宽高、吸底锚定）、双视图、换行、复制、重试、挂回原生文件卡片 |
| `src/FullscreenViewer.tsx` | 独立大屏阅读弹窗：基于宿主 SDK `<Dialog chrome="none" scroll="inside">` 与 `<Tabs size="sm" />`，支持宽屏/铺满切换、按需补拉、`Ctrl+F` 查找跳转（兼容输入法组合态）、固定行号栏、分段加载（1500 / +2000 行） |
| `src/highlight.ts` | 轻量语法高亮分词器（`tokenizeLine`）与 `tryPrettyJson`（截断或非法 JSON 原样降级） |
| `src/styles.css` | Discord 风格卡片与弹窗样式，明暗主题自适应与可配宽度/高度变量 |
| `src/main.ts` | 主进程入口：`preview` RPC、SHA-256 缓存键（67 字符）、并发去重、超时控制、链接解析、`Range` 拉取、24h 托管缓存 |
| `src/decoder.ts` | 流式字节硬截断（`readResponseCapped`）、`Content-Range` 解析、二进制嗅探、UTF-8 尾字节裁剪与 UTF-16 / UTF-8 / GB18030 解码 |
| `src/shared.ts` | 共享类型、`normalizeConfig`（含宽高钳位）、`classifyFileName`（扩展名与精确文件名分类）、`formatBytes` |
| `test/preview.test.ts` | `node:test` 单元测试（14 个用例）：分类、高亮与 JSON 美化、二进制判定、编码解码、流式截断边界、配置钳位、SHA-256 缓存键、8 KB 窥视与 `manifest.json` 声明式更新校验 |

各归其位，系统才稳。

## 许可

[GPL-3.0-only](LICENSE)。

没有花哨条款，也没有夹带。规矩写在前头，后来人好做事。

开源这件事，轻的是嘴上表态，重的是守住协议。

---

文件是轻的，判断是重的。

先看清，再下载。先立住规矩，再谈效率。
