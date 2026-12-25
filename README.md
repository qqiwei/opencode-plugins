# opencode-plugins

[中文](#中文) | [English](#english)

## 中文

OpenCode 插件集合。插件按目录存放，每个目录是一个可被 OpenCode 直接加载的插件包。

### 插件

<table>
  <tr>
    <th align="left">插件</th>
    <th align="left">说明</th>
  </tr>
  <tr>
    <td valign="top"><a href="./usage_deepseek_v4_1_flash"><code>usage_deepseek_v4_1_flash</code></a></td>
    <td>DeepSeek V4.1 Flash 用量：cache 命中率、只统计 DeepSeek API key 的本会话/今日/本会话今日官方价费用，命令：<code>/usage_deepseek_v4_1_flash on|off|statistics</code>。<br>
      <a href="./usage_deepseek_v4_1_flash/docs/statusline.png"><img src="./usage_deepseek_v4_1_flash/docs/statusline.png" width="1000" alt="OpenCode 状态栏：OFFPEAK 标签、CACHE HIT、COST 与 CONTEXT 三组数值"></a>
    </td>
  </tr>
</table>

### 目录约定

```
opencode-plugins/
├── <plugin-name>/
│   ├── package.json
│   ├── index.ts          # server 入口（可选）
│   ├── tui.tsx           # TUI 入口（可选）
│   ├── tsconfig.json
│   └── README.md
└── ...
```

插件运行时由 OpenCode 直接加载 TypeScript/TSX 源码，**没有构建步骤**，也不需要本地
`node_modules`：`@opencode/plugin/tui`、`solid-js`、`@opentui/*` 都由 OpenCode 宿主在运行时
解析。

### 本机安装方式

本仓库可以放在任意目录。为了不让 OpenCode 配置目录里出现
第二份源码，本机用 symlink 把插件目录暴露给 OpenCode：

```sh
ln -s "$HOME/src/opencode-plugins/usage_deepseek_v4_1_flash" \
  "$HOME/.config/opencode/plugins/usage_deepseek_v4_1_flash"
```

`~/.config/opencode/cli.json` 中登记：

```json
{
  "plugins": [
    { "package": "./plugins/usage_deepseek_v4_1_flash" }
  ]
}
```

OpenCode 会跟随 symlink 读取仓库中的 `package.json`，并分别加载 server 入口 `index.ts` 和
TUI 入口 `tui.tsx`。

### 构建产物

仓库本身不产生构建产物。如果以后某个插件需要 `bun install` / `npm install` / 构建，依赖和
输出目录（`node_modules/`、`dist/`、`build/`、`.venv/` 等）必须放在仓库之外，或通过
symlink / 工具配置指向外部缓存目录；它们已在 `.gitignore` 中排除，避免同步或增量构建缓存冲突。

---

## English

A collection of OpenCode plugins. Plugins are stored by directory, with each directory being a plugin package that OpenCode can load directly.

### Plugins

<table>
  <tr>
    <th align="left">Plugin</th>
    <th align="left">Description</th>
  </tr>
  <tr>
    <td valign="top"><a href="./usage_deepseek_v4_1_flash"><code>usage_deepseek_v4_1_flash</code></a></td>
    <td>DeepSeek V4.1 Flash usage: cache hit rate, official-price cost counting only DeepSeek API-key requests for this session / today / this session today, with command: <code>/usage_deepseek_v4_1_flash on|off|statistics</code>.<br>
      <a href="./usage_deepseek_v4_1_flash/docs/statusline.png"><img src="./usage_deepseek_v4_1_flash/docs/statusline.png" width="1000" alt="OpenCode status bar with OFFPEAK badge and CACHE HIT, COST, CONTEXT figures"></a>
    </td>
  </tr>
</table>

### Directory conventions

```
opencode-plugins/
├── <plugin-name>/
│   ├── package.json
│   ├── index.ts          # server entry (optional)
│   ├── tui.tsx           # TUI entry (optional)
│   ├── tsconfig.json
│   └── README.md
└── ...
```

At runtime OpenCode loads TypeScript/TSX source directly, so there is **no build step** and no local
`node_modules` is needed: `@opencode/plugin/tui`, `solid-js`, and `@opentui/*` are all resolved by
the OpenCode host at runtime.

### Local installation

This repository can live in any directory. To avoid keeping a second copy of the source in the
OpenCode config directory, expose the plugin directory to OpenCode with a symlink:

```sh
ln -s "$HOME/src/opencode-plugins/usage_deepseek_v4_1_flash" \
  "$HOME/.config/opencode/plugins/usage_deepseek_v4_1_flash"
```

Register it in `~/.config/opencode/cli.json`:

```json
{
  "plugins": [
    { "package": "./plugins/usage_deepseek_v4_1_flash" }
  ]
}
```

OpenCode follows the symlink, reads the repository's `package.json`, and loads the server entry
`index.ts` and the TUI entry `tui.tsx` separately.

### Build artifacts

The repository itself produces no build artifacts. If a plugin later needs `bun install` /
`npm install` / a build, dependencies and output directories (`node_modules/`, `dist/`, `build/`,
`.venv/`, etc.) must live outside the repository or point to an external cache directory via a
symlink or tool configuration. They are already excluded by `.gitignore` to avoid sync or
incremental-build cache conflicts.
