# cecilia-file-preview

[Cecilia](https://github.com/Wesley-Young/Cecilia) 的外部插件：在聊天消息流中为 `.json`、`.md` 以及常见代码与文本文件提供 Discord 风格的**内联预览卡片**。

## 功能特性

- **Markdown 渲染 / 源码双视图**：支持复用 Cecilia 原生 Markdown 渲染器（GFM 表格、数学公式、代码块、明暗主题自适应），可一键切换源码视图。
- **JSON 自动格式化与高亮**：自动美化压缩的 JSON（支持切换原始文本），带轻量语义语法高亮；截断或 JSONC 自动优雅降级。
- **常见代码与文本支持**：支持 `.txt` / `.log` / `.yaml` / `.toml` / `.ini` / `.xml` / `.html` / `.diff` / `.js` / `.ts` / `.py` / `.go` / `.rs` / `.sql` / `Dockerfile` / `Makefile` 等，并可在设置中追加自定义扩展名。
- **Discord 一体化卡片交互**：
  - 视口懒加载（`IntersectionObserver`），避免翻历史记录时批量拉取
  - 可折叠/展开预览、行号开关、自动换行开关、一键复制、弹窗全屏阅读
  - 底部无缝保留 Cecilia 原生文件卡片（下载进度条、打开所在文件夹、右键引用/撤回）
- **安全流式截断与缓存**：主进程通过 `Range` + 流式字节硬截断拉取（默认 100 KB 上限），自动嗅探二进制文件并支持 UTF-8 / UTF-16 / GB18030 解码，结果写入 Cecilia 托管缓存（24h）。

## 安装方式

1. 从 [Releases](../../releases) 下载最新 `file-preview-*.zip`（或本地构建生成）。
2. 打开 Cecilia **设置 → 插件**，将 `.zip` 拖入窗口即可安装。

> 插件申请权限：`media:read`（解析文件链接）、`network`（主进程代理感知拉取文件）、`cache`（托管预览缓存）。

## 本地开发

```bash
pnpm install
pnpm run typecheck
pnpm run test
pnpm run build
```

构建完成后：
- `dist/` 可在 Cecilia 开启 **开发者模式** 后通过 **设置 → 插件 → 安装插件 → 链接开发目录** 热重载调试。
- 根目录会自动生成 `file-preview-<version>.zip` 供分发安装。

## License

GPL-3.0-only
