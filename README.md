# Style Hub · 样式中枢

> A manually triggered style hub for Obsidian: keep one master vault's look, and push it on demand to other local vaults. 把主库调好的阅读样式，手动一键复制给其他本地仓库。

Obsidian stores themes, CSS snippets and community plugins **per vault**. If you generate many small project vaults (for example docs produced by AI tools), every new vault starts with the default look and none of your polished typography. Style Hub keeps one vault as the visual style master and lets you push its current style to any other vault with one click.

It is deliberately **manual**: no background daemon, no filesystem watcher, no automatic writes. Configuration is read and copied only when you click the button.

## Features

- **Master / follower model.** The vault where you installed it is the master and source of truth. In the master's ribbon, click the refresh icon **“更新样式到其他仓库”** (or open Settings → Style Hub · 样式中枢 → **更新样式…**).
- **Pick targets in Obsidian.** A modal lists every vault registered in this computer's Obsidian (`%APPDATA%\obsidian\obsidian.json`), excluding the master itself, with a status badge:
  - `未应用主库样式` / `样式与主库不同` — selected by default;
  - `主库已更新` — a previously managed follower whose stored style fingerprint differs from the master now;
  - `已是最新` — fingerprint matches, unchecked unless you force it;
  - `已有旧样式 · 未接入中枢` — looks like master theme already but was not managed by Style Hub; unchecked by default to avoid touching a legacy vault accidentally.
- **Live master snapshot.** Every click re-reads the master's current settings. Change a snippet, switch font size, install/enable another style plugin, then update again — the new state is included. No stale snapshot to refresh separately.
- **Followers get their own button.** After a push, the target gets a copy of this plugin in `follower` mode. Its ribbon icon becomes **“从主库更新样式”**, so later you can pull master's latest look from inside that vault too.
- **Per-plugin choice.** Master settings lists enabled community plugins with toggles. Newly installed plugins are included by default; untick any functional plugin you do not want copied as visual style. (Typora Keymap is functional but many users want it everywhere; it now also self-provisions in its own repository. In this repo it is optional like any other plugin.)
- **Unrelated plugins are preserved.** Community plugins already enabled in a follower but not managed by Style Hub are not disabled.
- **No note or workspace access.** Only visual configuration is written.

## What is synced

From master `.obsidian` at click time:

| Item | Behaviour |
| --- | --- |
| `appearance.json` | copied as authoritative: `cssTheme`, `enabledCssSnippets`, `baseFontSize`, etc. |
| `themes/` | theme folders copied/updated |
| `snippets/` | CSS snippet files copied/updated |
| enabled community plugin folders | copied only for plugins ticked in Style Hub settings (code, `manifest.json`, `data.json`, styles) |
| `community-plugins.json` | union of target's own unmanaged plugins + master's selected plugins + `style-hub`; previously managed plugins removed from master are dropped |
| Style Hub itself | installed in target as `role: follower`, with `masterPath`, `lastSync`, `profileHash`, `managedPlugins` in `data.json` |

Never copied: note files, attachments outside plugin data, `workspace.json`, recent files, cache/index, master's `app.json`, `core-plugins.json`, `hotkeys.json`, Iconize folder mapping. The source vault itself is never modified by a push.

Before writing to an existing target `.obsidian`, the previous config is recursively backed up to `%APPDATA%\obsidian-style-hub\backups\<vault-name>-<timestamp>`. Runtime log: `%APPDATA%\obsidian-style-hub\hub.log`.

## Install

### BRAT (recommended for beta)

1. Install [BRAT](https://github.com/TfTHacker/obsidian42-brat).
2. **Add Beta Plugin** → `https://github.com/YuanMouRenYe/obsidian-style-hub`.
3. Enable **Style Hub · 样式中枢** in Settings → Community plugins.
4. The vault where you enable it becomes the master. Arrange its theme/snippets/plugins the way you like, then click the ribbon refresh icon and pick target vaults.

### Manual

Copy `main.js`, `manifest.json`, `styles.css` (and optionally `style-core.js` for reference — the runtime entry `main.js` is already self-contained) into `<vault>/.obsidian/plugins/style-hub/`, then enable the plugin. The single-file `main.js` is required because Obsidian's plugin loader does not resolve relative `require('./…')` modules.

Version 0.2.0 requires desktop Obsidian 1.5.0+ (uses Node `fs`/`path` for local vault files; no network calls).

## Usage step by step

1. Configure the look in your master vault: theme, CSS snippets, font size, style-related community plugins. In this author's setup: Minimal + warm typography snippet + sidebar hierarchy + Iconize + Front Matter Title.
2. In another vault, add a local folder via Obsidian's vault manager. It initially opens with its own default config. That is expected: third-party plugins only run where installed.
3. Switch back to the master window and click the ribbon refresh icon **更新样式到其他仓库**.
4. Select the new vault (unconfigured targets are preselected) and click **更新到所选仓库（N）**.
5. The modal shows one result line per target and the backup location. If the target vault window is already open, switch to it and press `Ctrl+R` (reload) so the theme and newly enabled plugins take effect. Obsidian can hot-reload some appearance files, but enabling community plugins requires a reload.
6. Next time, either push again from master after style changes, or click **从主库更新样式** inside the follower vault to pull.

If master's style changes (for example you add a new snippet or install another style plugin), the next push reads it live and followers with an old fingerprint are shown as **主库已更新**.

## Settings

Open Settings → Style Hub · 样式中枢 in the master:

- **更新样式…** — opens the same target modal.
- Toggle list of enabled community plugins to decide what travels with visual style. Stored as `excludedPlugins` in master plugin `data.json`.
- **上次从主库推送** timestamp.

In a follower, settings show source master path, last sync time, managed plugin ids and a **从主库更新** button. Follower `data.json` example:

```json
{
  "role": "follower",
  "masterPath": "D:\\MasterVault",
  "lastSync": "2026-12-31T15:53:13.224Z",
  "profileHash": "0bef47f3…",
  "managedPlugins": ["obsidian-icon-folder", "obsidian-front-matter-title-plugin", "style-hub"]
}
```

## Limitations

- Obsidian has no official global theme/plugin switch; plugins are loaded per vault. Style Hub keeps the trigger manual: a vault that has never received it, opened alone in a cold session, shows default Obsidian style until you push from master. Style Hub itself is not a background bootstrap.
- A community plugin that stores its settings in browser `localStorage`/IndexedDB instead of vault files cannot be fully cloned by copying files; its code may sync but private state may not.
- Copy only plugins you trust. Community plugins run with full local Node/filesystem access.
- Shared plugin copies are snapshots: updating a plugin inside a follower does not update master or other vaults; update master then push/pull again.

## Development

This repository is plain JavaScript, no build dependencies beyond Node for bundling the core into the single entry that Obsidian loads:

- `style-core.js` — pure Node.js core: registry discovery, profile snapshot/fingerprint, target status, copy/apply with backup. No `obsidian` import; independently testable.
- `main.template.js` — Obsidian plugin shell: ribbon commands, master push modal, follower pull notice, settings tab. Uses `require('./style-core')` in readable source form.
- `build.js` — inlines `style-core.js` into `main.js` (Obsidian's loader cannot resolve relative modules). Run `node build.js` after editing either source file.
- `main.js` — generated self-contained runtime, also the file copied to followers.
- `styles.css` — modal/settings styles using Obsidian theme variables.

Quick verification used while building 0.2.0: pure Node apply to a temporary vault yielded Minimal theme, enabled snippets, 2 selected style plugins, follower fingerprint, `targetStatus → latest`; after changing selection it returned `outdated`. Real Obsidian 1.16.2 test: ribbon loaded, modal listed registered vaults with correct badges, clicking **更新到所选仓库（1）** wrote the target and showed “同步完成”; reopening modal showed target as `已是最新` and unchecked. Tests ran on Windows 11, Obsidian 1.16.2, Node 24.

## 中文说明

- **定位**：主库当视觉样式母版，其他由 AI 或工具生成的 Markdown 文件夹各自独立成仓库，不让主库变臃肿；要统一外观时手动点一下。
- **主库操作**：左侧功能区刷新图标 →「更新样式到其他仓库」→ 弹窗勾选目标 →「更新到所选仓库」。未配置的新仓库默认勾选；已同步且没变化的显示“已是最新”且不勾；旧的、本来就有相似主题的仓库默认不勾，避免误伤。
- **目标仓库**：若正在打开，切过去按 `Ctrl+R` 重载；之后它也带「从主库更新样式」按钮，可以直接从那边手动拉取。
- **同步范围**：主题、CSS 片段、字号、启用列表里勾选的样式插件及配置。每次点击实时读取主库，主库新装样式插件后下次更新自动带上；可在主库设置页取消任一功能插件。Typora Keymap 这类“任何仓库都想用”的功能插件更适合在它自己的仓库做成自铺开版，本插件仍支持按需选择。
- **不碰**：笔记正文、工作区布局、缓存、快捷键、主库图标映射与目标已有其它插件。
- **备份与日志**：`%APPDATA%\obsidian-style-hub\backups`、`%APPDATA%\obsidian-style-hub\hub.log`。
- **已知边界**：纯手动，纯桌面端；没有后台监听。新仓库第一次在 Obsidian 冷启动单独打开时还没装任何插件，需要回主库点一次更新后重载。依赖浏览器存储的插件私有设置无法靠复制文件保证同步。

## License

MIT
