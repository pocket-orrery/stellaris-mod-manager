<div align="center">

<img src="build/icon.png" width="96" height="96" alt="Stellaris Mod Manager" />

# Stellaris Mod Manager · 群星 Mod 管理器

A fast, portable, practical mod manager for **Stellaris** on Windows.<br/>
一款专为 **《群星》(Stellaris)** 打造的快速、便携、实用的 Windows Mod 管理器。

<sub>Free, open-source third-party mod manager — not affiliated with Paradox Interactive.<br/>
本项目为免费开源的第三方 Mod 管理器，与 Paradox Interactive 无关。</sub>

![Version](https://img.shields.io/badge/version-0.4.1-5b8cff?style=flat-square)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4?style=flat-square)
![Stack](https://img.shields.io/badge/Electron%2038-React%2019%20%7C%20TypeScript-47848f?style=flat-square)
![Languages](https://img.shields.io/badge/UI-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%7C%20English-2fa58c?style=flat-square)

**[简体中文](#简体中文)** · **[English](#english)** · **[贡献者 / Contributors](#贡献者--contributors)** · **[变更记录 / Changelog](#变更记录--changelog)**

</div>

---

## 简体中文

**Stellaris Mod Manager（群星 Mod 管理器）** 可以替代官方 Paradox 启动器的 Mod 与 DLC 管理功能——支持合集管理、依赖排序、冲突检测、Steam 创意工坊信息拉取、与官方启动器双向同步，并直接启动游戏或继续上次存档。

> [!NOTE]
> 将 Mod 上传至 Steam 创意工坊需要 Steamworks SDK，本工具暂不支持，请使用官方启动器完成上传。

### 核心功能

#### 合集与官方启动器同步
- **完整合集管理**：新建、重命名、复制、删除、切换合集；支持导入/导出 `.playset.json` 分享文件及一键复制带创意工坊链接的 Mod 清单。
- **Paradox 启动器同步**：启动时自动读取官方启动器合集，保存时按关联 ID 同步写回（支持重命名与删除同步）；若检测到启动器正在运行（`Paradox Launcher.exe` 或 `-wal` 锁文件）则安全跳过并暂存状态，待下次同步时补推。
- **未保存状态追踪**：无论是加载顺序变动还是 DLC 开关改动，都会通过顶部高亮提示、脉冲「保存」按钮与横幅提醒用户；切换合集或退出窗口前也会询问保存或放弃，避免修改未写入游戏却误以为生效。

#### 加载顺序与依赖检查
- **高效排序操作**：支持多选（`Ctrl` / `Shift` 点击）、多选拖拽排序、右键菜单（或每行右侧的 `⋮` 按钮）启用 / 禁用、置顶 / 置底 / 移到第 N 位、打开文件夹或创意工坊页面，以及最多 100 步撤销/重做（`Ctrl+Z` / `Ctrl+Y`）。
- **依赖感知自动排序**：同时结合 `descriptor.mod` 声明的 `dependencies` 与 Steam 创意工坊页面标注的「必需物品（Required Items）」进行稳定拓扑排序。
- **可点击的问题标签**：清晰标出「版本不兼容」「缺少依赖」「需排在某 Mod 之后」「被覆盖 / 覆盖他人的数量」或「文件缺失」；点击标签即可弹出诊断卡片，一键完成启用、加入合集、跳转 Steam 订阅或自动调整位置。

#### 冲突检测与 DLC 管理
- **直观的文件冲突分析**：可在加载顺序页或冲突页一键扫描已启用 Mod 的同名文件覆盖关系，默认按「**覆盖了谁 / 被谁覆盖**」汇总展示，支持「按 Mod / 按覆盖关系 / 按文件」三种视图，并可按需展开具体冲突文件路径、定位到加载顺序。
- **DLC 开关与商店信息**：启用/禁用已安装 DLC（写入 `dlc_load.json`），支持从 Steam 商店拉取封面图与界面语言对应的简介（Paradox 官方未对群星 DLC 标题做中文翻译，因此名称保留英文）。

#### Steam 创意工坊集成与界面定制
- **多语言与详情面板**：可拉取并缓存创意工坊预览图、简介（经 HTML 白名单清洗）、订阅数、文件大小与更新时间；标题自动同步界面语言（搜索时仍同时兼容原始名称与工坊 ID）。
- **便携本地模组工具**：支持读取当前 `dlc_load.json` 生成合集、一键创建本地 Mod 骨架目录与 `.mod` 描述文件。
- **可调布局与双语切换**：支持小 / 中 / 大三档列表条目密度，可拖动调整左侧导航栏和右侧详情/添加面板宽度（双击分割线或点击按钮恢复默认布局），界面支持 `简体中文` / `English` 随时切换。

### 快捷键一览（加载顺序页）

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl + S` | 保存当前合集与 DLC 设置（写入 `dlc_load.json` 并同步启动器） |
| `Ctrl + Z` / `Ctrl + Y`（或 `Ctrl+Shift+Z`） | 撤销 / 重做加载顺序修改 |
| `Alt + ↑` / `Alt + ↓` | 上移 / 下移当前选中的 Mod |
| `↑` / `↓`（搭配 `Shift`） | 移动焦点 / 连续多选 |
| `Space` | 批量启用 / 禁用当前选中的 Mod |
| `Delete` | 从当前合集中移除选中 Mod |
| `Ctrl + A` / `Esc` | 全选可见项 / 清空选择 |

### 工作原理

《群星》游戏本体只读取用户数据目录下的 `dlc_load.json` 来决定启用哪些 Mod/DLC 及加载顺序。本工具的工作流程如下：

1. **扫描 Mod**：读取 `<用户数据目录>/mod/*.mod` 与 Steam 创意工坊目录 `steamapps/workshop/content/281990/`，自动识别本地、创意工坊和 Paradox Mods 来源（内层 `descriptor.mod` 元数据优先于外层过期 `.mod`）。
2. **安全写入与启动**：点击「保存」或「开始游戏」时，为缺少外层描述文件的创意工坊 Mod 自动生成 `ugc_<id>.mod`，备份原有 `dlc_load.json` 后原子写入最新列表，然后直接运行 `stellaris.exe`（需 Steam 在后台运行）。
3. **启动器数据库保护**：仅在导入或保存同步时读写 `launcher-v2.sqlite`；通过 `sql.js`（WASM）自适应探测列结构，写入前必定自动备份，遇到启动器正在运行（进程存在或存在未提交 `-wal` 文件）时绝不强行写库。
4. **Steam 信息缓存**：通过系统代理访问 Steam 公开接口与创意工坊页面，标题/简介/预览图缓存在 `data/workshop-cache.json`（3 天有效期），DLC 封面与简介缓存在 `data/dlc-cache.json`（14 天有效期），可在设置中随时关闭联网拉取。

### 数据存放位置（便携版 vs 安装版）

程序自身的数据（合集、设置、备份、缓存）存放位置取决于你使用的版本：

| 版本 | 数据目录 | 说明 |
| --- | --- | --- |
| **便携版**（`…-portable.exe`） | 便携版 `.exe` **同级目录**下的 `data\` | 不占用 C 盘，整个文件夹拷走即可迁移；可直接放在 U 盘或游戏盘 |
| **安装版**（`…-setup.exe`） | `%APPDATA%\Stellaris Mod Manager\` | 安装程序在**升级或卸载**时会清空整个安装目录，所以安装版的数据放在用户目录里，**升级、重装都不会丢失合集** |
| 免安装文件夹版（`win-unpacked`） | 程序目录下的 `data\` | 主要用于测试 |
| 开发模式（`npm run dev`） | 项目根目录下的 `data\` | 已在 `.gitignore` 中忽略 |

> [!TIP]
> - 如果使用便携版，请勿直接放在硬盘根目录（例如 `D:\`），建议单独新建一个文件夹存放，避免权限或路径异常。
> - 任何版本都可以用环境变量 `SMM_DATA_DIR` 指定自定义数据目录（优先级最高）。
> - 从旧版安装版（v0.4.0 及更早，数据在安装目录 `data\` 下）升级时，首次启动会**自动把旧数据迁移**到 `%APPDATA%\Stellaris Mod Manager\`，已有数据不会被覆盖。
> - 设置页「数据」一栏会显示当前实际使用的数据目录，并可一键打开。

数据目录中的内容：

- `data.json`：合集列表、加载顺序、DLC 开关与界面设置
- `backups/`：`dlc_load.json` 与 `launcher-v2.sqlite` 的历史备份（每个文件保留最近 20 份）
- `workshop-cache.json` / `dlc-cache.json`：Steam 创意工坊与 DLC 信息缓存
- `electron/`：Electron 运行时缓存、单实例锁与崩溃转储

### 开发与打包

环境要求：**Node.js 20+**（推荐 22 LTS 或更新），Windows 10/11。

```bash
npm install
npm run dev
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动 Electron 开发模式（支持热重载） |
| `npm run preview:web` | 仅在浏览器中使用模拟数据预览 UI 界面 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm test` | 运行 Vitest 单元测试 |
| `npm run build` | 构建主进程、Preload 与渲染进程生产代码 |
| `npm run icons` | 根据 `src/renderer/src/assets/logo.svg` 重新生成 `build/icon.png` 与 `build/icon.ico` |
| `npm run dist:win` | 构建 Windows NSIS 安装包与便携版到 `release/` |
| `npm run dist:win:portable` | 仅构建单文件便携版 `.exe` 到 `release/` |
| `npm run dist:dir` | 仅输出免打包文件夹版本 `win-unpacked`（调试最快） |

> [!TIP]
> 如果使用 npm 11+ 执行 `npm install` 时提示 install scripts 被拦截，可先批准 `electron`、`esbuild` 与 `electron-winstaller`，再执行 `npm rebuild`：
> `npm install-scripts approve electron esbuild electron-winstaller && npm rebuild`

<details>
<summary>点击展开项目目录结构 / Project Layout</summary>

```text
src/
  shared/            共享类型、IPC 通道常量、版本比较、拓扑排序、冲突汇总与状态归一化
  main/
    index.ts         Electron 主进程入口、窗口管理、smm-img:// 协议与 IPC 注册
    core/            纯 Node 核心逻辑（路径探测、.mod 解析、扫描、冲突扫描、SQLite 同步、Steam 缓存）
  preload/           contextBridge 安全桥接 window.api
  renderer/
    src/             React 19 UI、Zustand 状态管理、HTML 清洗器与浏览器模拟后端
    src/i18n/        en.ts / zh-CN.ts 双语词典（由 TypeScript Strings 类型约束完整性）
scripts/             SVG 转 PNG/ICO 图标构建脚本
tests/               Vitest 单元测试（核心模块 + 渲染层 Store 逻辑）
docs/                开发调研计划、用户反馈清单与审查记录
```

所有界面文案均定义在 `src/renderer/src/i18n/en.ts` 中，`zh-CN.ts` 必须完整实现 `Strings` 类型中的所有键（否则 `npm run typecheck` 会报错）。

</details>

### 免责声明

> [!IMPORTANT]
> - **依赖与版本提示仅供参考**：Mod 依赖项、创意工坊「必需物品」及 `supported_version` 均读取自作者填写的元数据，**不代表一定强制需要或绝对准确**（如可选联动、已整合补丁，或 UI/汉化/音乐等旧版本 Mod 仍可正常运行），请以模组简介与实际游玩为准。
> - **文件覆盖不一定是坏冲突**：兼容补丁、汉化 Mod 本身就是通过覆盖目标 Mod 的同名文件生效的，关键在于将补丁排在靠后的加载顺序位置。
> - **数据安全与关联声明**：本工具在写入 `dlc_load.json` 与 `launcher-v2.sqlite` 前均会自动备份至 `data/backups/`，但修改重要合集或长期存档前仍建议自行做好备份，使用风险由用户自担。本项目为独立开源工具，与 Paradox Interactive 无任何关联。

---

## English

**Stellaris Mod Manager** is a lightweight desktop mod & DLC manager for **Stellaris** on Windows. It replaces the official Paradox launcher's mod workflow with fast load-order editing, dependency resolution, conflict inspection, Steam Workshop metadata, automatic Paradox launcher sync, and one-click game launching.

> [!NOTE]
> Uploading mods to the Steam Workshop requires the Steamworks SDK and is not supported — use the official Paradox launcher for publishing.

### Key Features

#### Playsets & Paradox Launcher Sync
- **Full Playset Management**: Create, rename, duplicate, delete, and switch playsets; export/import portable `.playset.json` files or copy formatted mod lists with Workshop links.
- **Two-Way Paradox Launcher Sync**: Automatically imports launcher playsets on startup and writes saved playsets back by linked ID (supporting renames and deletions). Safely skips writes when `Paradox Launcher.exe` or an active `-wal` journal is detected, queueing pending syncs for the next run.
- **Strong Unsaved-Changes Tracking**: Tracks both load-order edits and DLC toggles with a prominent warning banner, highlighted **Save** button, and confirmation dialogs before switching playsets or closing the window.

#### Load Order & Dependency Analysis
- **Productive Editing**: Multi-select (`Ctrl` / `Shift`), multi-item drag & drop, a right-click menu (or the `⋮` button on each row) to enable / disable, move to top / bottom / position N, or open the mod folder / Workshop page, and 100-step Undo / Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Dependency-Aware Auto Sort**: Topologically sorts mods using both `descriptor.mod` `dependencies` and Steam Workshop **Required Items** while preserving relative order elsewhere.
- **Actionable Issue Badges**: Clickable badges spell out exact issues (version mismatch, missing dependencies, wrong load order, overrides / overridden-by counts, missing files) and offer direct fixes such as enabling, adding before the dependent mod, opening Steam to subscribe, or moving below dependencies.

#### Conflict Analysis & DLC Toggles
- **Clean Conflict Overview**: Analyze shared files directly from the Load Order or Conflicts view. Summarizes conflicts by **Overrides / Overridden by** relations (`By mod`, `By relation`, and `By file` views), with expandable file lists and one-click navigation back to the load order.
- **DLC Management**: Toggle installed DLCs (`dlc_load.json`) with Steam Store header covers and localized descriptions (official Stellaris DLC titles remain English on Steam and in-game).

#### Steam Workshop & Customizable UI
- **Localized Workshop Metadata**: Fetches and caches Workshop previews, sanitized HTML/BBCode descriptions, subscriber counts, file sizes, and update timestamps, syncing displayed titles with the UI language (`en` / `zh-CN`) while keeping original names searchable.
- **Utilities**: Import the current `dlc_load.json` mod list into a playset or scaffold a new local mod (`descriptor.mod` + folder).
- **Adjustable Layout**: Switch row density (`S` / `M` / `L`), drag to resize the navigation sidebar and right-hand details panel (double-click any divider or reset in Settings), and switch between English and Simplified Chinese anytime.

### Keyboard Shortcuts (Load Order)

| Shortcut | Action |
| --- | --- |
| `Ctrl + S` | Save active playset & DLC settings (`dlc_load.json` + Paradox launcher) |
| `Ctrl + Z` / `Ctrl + Y` (or `Ctrl+Shift+Z`) | Undo / Redo load-order edits |
| `Alt + ↑` / `Alt + ↓` | Move selected mods up / down |
| `↑` / `↓` (with `Shift`) | Move focus / range select |
| `Space` | Enable / disable selected mods |
| `Delete` | Remove selected mods from playset |
| `Ctrl + A` / `Esc` | Select all visible / clear selection |

### How It Works

Stellaris reads `Documents/Paradox Interactive/Stellaris/dlc_load.json` directly to decide which mods and DLCs load and in what order:

1. **Scanning**: Scans `<userDir>/mod/*.mod` and Steam Workshop content under `steamapps/workshop/content/281990/`, preferring the inner `descriptor.mod` metadata when outer `.mod` files are stale.
2. **Apply & Launch**: On Save or Play, generates any missing `ugc_<id>.mod` descriptors, backs up `dlc_load.json`, writes it atomically, and launches `stellaris.exe` directly (Steam must be running).
3. **Launcher Database Safety**: Reads/writes `launcher-v2.sqlite` defensively using `sql.js` (WASM) with schema inspection, mandatory pre-write backups, and WAL/process busy guards.
4. **Steam Caching**: Uses Electron's network stack (respecting system proxies) with 15s timeouts and rate-limit protection, caching Workshop pages in `data/workshop-cache.json` (3-day TTL) and DLC metadata in `data/dlc-cache.json` (14-day TTL).

### Where Data Is Stored (Portable vs Installer)

Where the manager keeps its own data (playsets, settings, backups, caches) depends on the build you use:

| Build | Data folder | Notes |
| --- | --- | --- |
| **Portable** (`…-portable.exe`) | `data\` **next to the portable `.exe`** | Nothing on drive C:; move the whole folder to migrate; works from a USB stick or game drive |
| **Installer** (`…-setup.exe`) | `%APPDATA%\Stellaris Mod Manager\` | The installer wipes the install folder on **update or uninstall**, so installed builds keep data in the user profile — **updates and reinstalls never lose playsets** |
| Unpacked folder (`win-unpacked`) | `data\` inside the program folder | Mainly for testing |
| Dev mode (`npm run dev`) | `data\` in the project root | Ignored by git |

> [!TIP]
> - If you use the portable build, avoid placing it directly in a drive root (e.g. `D:\`); put it in its own dedicated folder to avoid permission or path issues.
> - The `SMM_DATA_DIR` environment variable overrides the data folder for any build.
> - When an older installed version (v0.4.0 or earlier, data in the install folder's `data\`) is updated, the first start **migrates the old data automatically** to `%APPDATA%\Stellaris Mod Manager\`; existing data there is never overwritten.
> - Settings → Data shows the folder actually in use and can open it.

Contents of the data folder:

- `data.json` — Playsets, load orders, DLC toggles, and settings
- `backups/` — Timestamped backups of `dlc_load.json` and `launcher-v2.sqlite` (last 20 per file)
- `workshop-cache.json` & `dlc-cache.json` — Cached Steam metadata
- `electron/` — Electron runtime data, single-instance lock, and Crashpad dumps

### Development & Building

Requirements: **Node.js 20+** (22 LTS+ recommended) on Windows 10/11.

```bash
npm install
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run Electron app in dev mode with hot reload |
| `npm run preview:web` | Preview UI in a browser with mock data |
| `npm run typecheck` | Run TypeScript type checking |
| `npm test` | Run Vitest unit tests |
| `npm run build` | Build main, preload, and renderer bundles |
| `npm run icons` | Regenerate `build/icon.png` and `build/icon.ico` from `logo.svg` |
| `npm run dist:win` | Build Windows NSIS installer and portable `.exe` into `release/` |
| `npm run dist:win:portable` | Build portable `.exe` only into `release/` |
| `npm run dist:dir` | Build unpacked directory (`win-unpacked`) for fast testing |

> [!TIP]
> If npm 11+ blocks lifecycle scripts during `npm install`, approve `electron`, `esbuild`, and `electron-winstaller`, then rebuild:
> `npm install-scripts approve electron esbuild electron-winstaller && npm rebuild`

<details>
<summary>Project Layout</summary>

```text
src/
  shared/            Shared types, IPC constants, version matcher, dependency sort, conflict summary & state normalization
  main/
    index.ts         Electron main entry, window lifecycle, smm-img:// protocol, IPC handlers
    core/            Pure Node core modules (path detection, .mod parser, scanner, conflicts, SQLite sync, Steam caches)
  preload/           contextBridge exposing window.api
  renderer/
    src/             React 19 UI, Zustand store, HTML sanitizer, and browser mock API
    src/i18n/        en.ts & zh-CN.ts dictionaries (key parity enforced by TypeScript)
scripts/             SVG-to-PNG/ICO icon generator
tests/               Vitest unit tests (core + renderer store)
docs/                Design plan, user feedback backlog, and v0.3/v0.4 review notes
```

All UI strings live in `src/renderer/src/i18n/en.ts`; `zh-CN.ts` must implement every key in `Strings` (enforced by `npm run typecheck`).

</details>

### Disclaimers

> [!IMPORTANT]
> - **Dependencies & Version Badges Are Advisory**: Dependency lists, Workshop required items, and `supported_version` tags are written by mod authors and are **for reference only** (some are optional, bundled, or still work across versions such as UI/music/translation mods).
> - **File Overrides Are Not Always Bad Conflicts**: Compatibility patches and localizations intentionally override target files; placing the patch lower in the load order makes it take effect properly.
> - **Backups & Affiliation**: Backups are saved automatically to `data/backups/` before modifying `dlc_load.json` or `launcher-v2.sqlite`, though you should still back up important saves and playsets yourself. Use at your own risk. Not affiliated with Paradox Interactive.

---

## 贡献者 / Contributors

- **Claude Opus 5.5** 核心架构、界面设计与主要功能实现/Core architecture, UI design, and main features
- **Gemini 4 Neon/Hydrogen** 代码审查、测试验证、问题修复、图标与文档/Code review, testing, bug fixes, icon, and documentation

## 变更记录 / Changelog

### v0.4.1
**EN**

- Stored installer build data in `%APPDATA%\Stellaris Mod Manager` (preventing data loss when the NSIS uninstaller/updater clears the install folder), with automatic one-time migration from legacy `<installDir>\data`; portable and unpacked builds keep `data\` beside the executable.
- Added a right-click context menu on load-order rows (matching the row `⋮` menu).
- Added a simplified small-size icon variant (`16–32 px` and in-app mark) for sharper rendering at small sizes.

**中文**
- 安装版数据改为存放在 `%APPDATA%\Stellaris Mod Manager`（避免 NSIS 卸载或覆盖升级时清空安装目录导致合集丢失），并支持从旧版 `<安装目录>\data` 自动一次性迁移；便携版与免安装版继续将 `data\` 保存在程序同级目录。
- 加载顺序列表新增右键菜单（与每行右侧 `⋮` 菜单功能一致）。
- 新增小尺寸简化版图标（用于 `16–32 px` 图标与程序内标识），小尺寸显示更清晰。

### v0.4.0
**EN**
- Fixed quit-time save/discard races, in-flight debounced save tracking on window close, and Workshop cache atomic flush races; decoupled targeted vs. background Workshop refreshes.
- Hardened Paradox launcher sync: preserved `launcherPending` without retrying dirty unsaved playsets, filtered soft-deleted launcher playsets, and cached path resolution for `smm-img://` thumbnails to avoid repeated registry queries.
- Integrated Steam Workshop Required Items into auto-sort and mod details, added unsaved-changes tracking for DLC toggles, added author/conflict/backup disclaimers, hardened Steam fetch timeouts & rate-limit handling, replaced the app icon with the new orrery design, and expanded unit tests (`tests/renderer.test.ts` + `tests/core.test.ts`).

**中文**
- 修复退出时的保存/放弃竞态、窗口关闭前防抖写盘追踪及创意工坊缓存原子写入竞态；分离单条与后台批量创意工坊拉取。
- 加固 Paradox 启动器同步：同步时保留未推送状态且不误推未保存草稿、过滤已软删除的启动器合集，并缓存 `smm-img://` 缩略图的路径探测结果以减少注册表查询。
- 将创意工坊「必需物品」接入自动排序与 Mod 详情面板，新增 DLC 开关未保存状态追踪与免责声明，增强 Steam 请求超时与限流处理，更新星仪主题应用图标，并扩充单元测试（`tests/renderer.test.ts` 与 `tests/core.test.ts`）。

### v0.3.0
**EN**
- Added clickable issue badges with one-click fixes and clearer diagnostic wording, Steam Workshop Required Items detection, redesigned Conflicts page (`By mod` / `By relation` / `By file`), and Steam Store DLC covers & localized descriptions.

**中文**
- 新增可点击的问题标签及一键修复操作、优化提示文案、支持识别创意工坊「必需物品」、重构冲突检测页（按 Mod / 按覆盖关系 / 按文件），并支持拉取 Steam 商店的 DLC 封面与多语言简介。

### v0.2.0
**EN**
- Added automatic two-way Paradox launcher playset sync, prominent unsaved-changes tracking, Steam Workshop previews/descriptions/localized titles, simplified conflict summary, S/M/L row density options, resizable layout panels, custom SVG icon, and Electron locale pruning.

**中文**
- 新增 Paradox 启动器合集自动双向同步、醒目的未保存状态提醒、创意工坊预览图/简介/多语言标题、简化的冲突汇总、小/中/大三档列表密度、可拖拽调整宽度的面板布局、自定义 SVG 图标与 Electron 多余语言包裁剪。

### v0.1.0
**EN**
- Initial release: core architecture, mod scanner, Clausewitz `.mod` parser, playsets with multi-select drag-and-drop & undo/redo, file conflict detection, Paradox launcher DB integration, DLC toggles, local `<appDir>/data` storage (with `PORTABLE_EXECUTABLE_DIR` and `SMM_DATA_DIR` support), and bilingual React UI.

**中文**
- 首个版本：核心架构、Mod 扫描器、Clausewitz `.mod` 解析器、支持多选拖拽与撤销/重做的合集管理、文件冲突检测、Paradox 启动器数据库集成、DLC 开关、程序同级 `data/` 便携数据目录（支持 `PORTABLE_EXECUTABLE_DIR` 与 `SMM_DATA_DIR`）以及中英双语界面。
