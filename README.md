# opencode-plugins

OpenCode 插件集合。插件按目录存放，每个目录是一个可被 OpenCode 直接加载的插件包。

## 插件

| 插件 | 说明 |
| --- | --- |
| [`ds-usage`](./ds-usage) | DeepSeek 用量：cache 命中率、本会话/今日/7 天官方价费用（API key / free / distributor 三桶），`/ds-usage on\|off\|dialog` |

## 目录约定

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

## 本机安装方式

本仓库可以放在任意目录。为了不让 OpenCode 配置目录里出现
第二份源码，本机用 symlink 把插件目录暴露给 OpenCode：

```sh
ln -s "$HOME/src/opencode-plugins/ds-usage" \
  "$HOME/.config/opencode/plugins/ds-usage"
```

`~/.config/opencode/cli.json` 中登记：

```json
{
  "plugins": [
    { "package": "./plugins/ds-usage" }
  ]
}
```

OpenCode 会跟随 symlink 读取仓库中的 `package.json`，并分别加载 server 入口 `index.ts` 和
TUI 入口 `tui.tsx`。

## 构建产物

仓库本身不产生构建产物。如果以后某个插件需要 `bun install` / `npm install` / 构建，依赖和
输出目录（`node_modules/`、`dist/`、`build/`、`.venv/` 等）必须放在仓库之外，或通过
symlink / 工具配置指向外部缓存目录；它们已在 `.gitignore` 中排除，避免同步或增量构建缓存冲突。
