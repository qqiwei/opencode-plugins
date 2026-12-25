# usage_deepseek_v4_1_flash

[中文](#中文) | [English](#english)

## 中文

OpenCode TUI 插件：显示 DeepSeek V4.1 Flash 的 prompt cache 命中率，以及**只通过 DeepSeek API key 产生的花费**。状态栏的文本与配色参考 [dsh-plugins/usage_deepseek_v4_1_flash](https://github.com/qqiwei/dsh-plugins/tree/main/usage_deepseek_v4_1_flash)。

### 只统计 DeepSeek API key 的花费

这是本插件的核心口径：只有请求实际走 **DeepSeek API key** 才计入费用。

- 判定条件：`providerID === "deepseek"`，或 provider 的 `baseURL` 指向 `api.deepseek.com`
- 不计入：free 模型、opencode 免费额度、coding plan / 第三方 distributor、非 DeepSeek 模型
- 命中 `deepseek + v4.1 + flash` 的请求按官方 V4.1 Flash 单价重算；同一 API key 上的其他模型用 provider 上报的 `cost`
- 无法从聚合接口分清桶归属时（无 per-model 明细），记 0，不把整段会话误算到 API key 上

statistics dialog 的 `cost breakdown` 只有一列 `cost`，就是这个口径；不再有 total / api / free / dist 三桶。

### 命令

```text
/usage_deepseek_v4_1_flash on            只显示本插件状态栏，替换原 prompt footer
/usage_deepseek_v4_1_flash off           隐藏，恢复原 prompt footer
/usage_deepseek_v4_1_flash statistics    打开统计 dialog
```

命令面板（`ctrl+p`）里的 “DeepSeek V4.1 Flash usage” 等价于 `/usage_deepseek_v4_1_flash statistics`。

> OpenCode 的 slash 命令在 `arguments` 模式下不会让裸命令一次回车执行，所以请使用
> `/usage_deepseek_v4_1_flash on|off|statistics`，不要只输入 `/usage_deepseek_v4_1_flash`。

### 状态栏

`on` 时用 `replace: "prompt.footer"` 接管整个 prompt footer；`off` 时释放 slot，原 footer 完整恢复。

文本与配色参考 dsh-plugins/usage_deepseek_v4_1_flash，行首是时段标签，后面一行三句，子句常驻（新会话显示 0 而不是整段消失）：

```text
OFFPEAK  CACHE HIT: session 97.4% last ask 100%  COST: today ¥0.47 session ¥0.69 session today ¥0.22  CONTEXT: 9.2% 1M
```

- 行首标签 `OFFPEAK` 绿底 / `PEAK` 红底，标的是**当前** DeepSeek 计费时段（北京时间工作日 09–12 / 14–18 为高峰）；`pricing` 锁定 `offpeak` / `peak` 时按配置显示，`auto` 时按当前时间判断
- 每个子句用一个大写标题开头，后接淡色冒号；词与单位淡色，数字按子句的色调色
- `CACHE HIT`：会话累计命中率与最近一次请求命中率；命中率 ≥ 80% 绿、50–79.9% 黄、< 50% 红；没有样本时保持中性
- `COST`：今天（所有会话）/ 本会话 / 本会话今天 的 DeepSeek API key 花费；金额用橙色固定色（是数量，不是好坏评分，所以不分级）；零值显示裸 `0`，不带 `¥`
- `CONTEXT`：最近一次请求的 prompt 占窗口比例与窗口容量；占用 ≤ 50% 绿、50–80% 黄、> 80% 红（方向相反，窗口越满越危险）；`/compact` 完成后重置为 0，直到下一次 assistant 请求报告压缩后的 prompt 大小
- 子句内一个空格分隔，子句间两个空格；金额不带币种符号，符号随 `currency` 配置

配色取自 OpenCode 主题的 `feedback.success / warning / error` 三色；金额为独立的橙色 `#ea580c`；时段标签用固定绿 `#15803d` / 红 `#b91c1c` 底色配白字，不随主题切换。

配置 `statusline: false` 可以让插件启动时不接管 footer。

### Dialog

```text
usage_deepseek_v4_1_flash deepseek-v4.1-flash · 7d average: ¥7.64
=========================================================

cache performance
scope        hit%    cached    fresh  write  total
session     98.4%     56.8m     947k      0  57.7m
last req    99.9%      339k      248      0   339k

cost breakdown (deepseek api key)
period         cost       hit/steps
session       ¥2.91               -
sess today    ¥0.83      98.9% / 42
today         ¥1.88      99.0% / 268
7 days       ¥42.58      99.0% / 5,276
  └─ peak/off-peak: ¥16.53/¥26.05 · 27 sess/3 subagents

7-day breakdown
11-23 ¥1.88  99.0%    268 │ 11-19 ¥6.94  99.4%    918
11-22 ¥8.65  99.2%  1,147 │ 11-18 ¥11.73 99.7%    619
11-21 ¥2.79  99.3%    392 │ 11-17 ¥9.28  99.3%    828
11-20 ¥9.93  98.1%  1,104

notes
• only deepseek api key spend (provider deepseek / api.deepseek.com)
• ¥/1m: off 0.02/1/4 · peak 0.04/2/8
• peak 09-12,14-18 cst (wknd/holidays off)
• hit read/(in+read+write)
```

Dialog 操作：`↑/↓`、`←/→`、`PgUp/PgDn`、`Home/End`，右上角 `✕` / `q` / `Esc` / `Enter` 关闭。
没有滚动条；内容超出时用键盘滚动。`7d average` 和 `7 days` 行的 `cost` 用粗体强调。

### 官方单价

每百万 tokens，仅用于命中 `deepseek + v4.1 + flash` 的请求：

| 项目 | 空闲时段 | 高峰时段 |
| --- | --- | --- |
| 缓存命中输入 | ¥0.02 | ¥0.04 |
| 缓存未命中输入 | ¥1.00 | ¥2.00 |
| 输出（含 reasoning） | ¥4.00 | ¥8.00 |

USD 等价：命中 `$0.003` / 未命中 `$0.15` / 输出 `$0.60`，高峰翻倍。
高峰为北京时间周一至周五 9:00-12:00、14:00-18:00；周末和 `holidays` 中的日期按谷时。
`pricing: "auto"` 对当前会话按消息时间判断；对今天/7 天按时间区间拆分统计。

### 数据来源

**当前会话**：TUI 已加载的 assistant 消息（`tokens`、`model`、`time.created`）；只计入模型属于 DeepSeek API key 的请求。消息不完整时，只有会话本身走 DeepSeek API key 才退回 session 累计 token 估算。

**今天 / 近 7 天（所有会话、所有项目）**：OpenCode 聚合接口

```text
GET /api/experimental/session/stats?from=<ms>&to=<ms>&timezone=Asia/Shanghai&tools=none
```

按 per-model 切片过滤出 DeepSeek API key 的模型再计价。每个自然日分别请求全天和高峰区间（09-12、14-18）；谷时 = 全天 − 高峰。自然日按北京时间（UTC+8）切分。

### 性能

- 不调用模型，不消耗 DeepSeek API key，也不产生 token。
- 已完成自然日缓存；7 天刷新只重算今天，并调用 1 次 7 天区间 stats 校准，约 2–4 次请求。
- 首次加载 warm-up 7 天；跨日只失效昨天一次。
- 刷新频率：
  - 活跃（最近 2 分钟有 usage）：today 最多 60s，7 天 5min；事件后 3s/30s 防抖
  - 空闲：today 5min，7 天 15min
  - `/usage_deepseek_v4_1_flash statistics`：强制刷新 7 天
- Statistics 内容只在执行时生成一次，打开期间滚动不重算。

### 安装位置

```text
~/src/opencode-plugins/usage_deepseek_v4_1_flash/
├── package.json
├── index.ts
├── tui.tsx
├── tsconfig.json
└── README.md
```

本机通过 symlink 暴露给 OpenCode：

```text
~/.config/opencode/plugins/usage_deepseek_v4_1_flash
  -> ~/src/opencode-plugins/usage_deepseek_v4_1_flash
```

`~/.config/opencode/cli.json`：

```json
{
  "plugins": [
    {
      "package": "./plugins/usage_deepseek_v4_1_flash",
      "options": {
        "minTokens": 1000,
        "pricing": "auto",
        "currency": "cny",
        "usdToCny": 6.7,
        "holidays": [],
        "statusline": true
      }
    }
  ]
}
```

### 配置

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `minTokens` | `1000` | prompt 总量低于该值不显示 |
| `pricing` | `"auto"` | `auto` / `offpeak` / `peak` |
| `currency` | `"cny"` | 状态栏币种：`cny` / `usd` |
| `usdToCny` | `6.7` | 非匹配模型上报 USD 成本折算人民币的汇率 |
| `holidays` | `[]` | 需要按谷时计算的工作日，如 `["2026-10-01"]` |
| `statusline` | `true` | 启动时是否接管 prompt footer；可随时用 `/usage_deepseek_v4_1_flash on/off` 切换 |

### 排查

- `/plugins` 查看插件是否 active
- `~/.local/share/opencode/log/opencode.log` 搜 `usage-deepseek-v4-1-flash` 或 `Plugin failed`
- 旧 dialog 叠加时按 `q` / `Esc` 关闭；插件重载会自动清理自己的 dialog

---

## English

An OpenCode TUI plugin: shows the prompt cache hit rate for DeepSeek V4.1 Flash and **spending generated only through the DeepSeek API key**. The status bar text and colors follow [dsh-plugins/usage_deepseek_v4_1_flash](https://github.com/qqiwei/dsh-plugins/tree/main/usage_deepseek_v4_1_flash).

### Counting only DeepSeek API-key spending

This is the plugin's core policy: only requests actually using a **DeepSeek API key** count toward cost.

- Detection: `providerID === "deepseek"`, or the provider's `baseURL` points to `api.deepseek.com`
- Excluded: free models, opencode free quota, coding plans / third-party distributors, non-DeepSeek models
- Requests matching `deepseek + v4.1 + flash` are repriced with official V4.1 Flash rates; other models on the same API key use the provider-reported `cost`
- When the aggregate API cannot separate buckets (no per-model breakdown), the value is `0`; the whole session is never mistakenly attributed to the API key

The `cost breakdown` in the statistics dialog has only one `cost` column for this policy; there are no total / api / free / dist buckets anymore.

### Commands

```text
/usage_deepseek_v4_1_flash on            Show this plugin's status bar, replacing the prompt footer
/usage_deepseek_v4_1_flash off           Hide it and restore the original prompt footer
/usage_deepseek_v4_1_flash statistics    Open the statistics dialog
```

The command palette (`ctrl+p`) entry “DeepSeek V4.1 Flash usage” is equivalent to `/usage_deepseek_v4_1_flash statistics`.

> OpenCode slash commands with `arguments` mode do not execute on a single Enter press for a bare command, so use
> `/usage_deepseek_v4_1_flash on|off|statistics` rather than typing `/usage_deepseek_v4_1_flash` alone.

### Status bar

With `on`, it takes over the whole prompt footer via `replace: "prompt.footer"`; with `off`, it releases the slot and the original footer is fully restored.

The text and colors follow dsh-plugins/usage_deepseek_v4_1_flash: a peak/off-peak badge at the start, followed by three clauses on one line, always present (a new session shows 0 instead of disappearing):

```text
OFFPEAK  CACHE HIT: session 97.4% last ask 100%  COST: today ¥0.47 session ¥0.69 session today ¥0.22  CONTEXT: 9.2% 1M
```

- The leading `OFFPEAK` badge has a green background and `PEAK` a red background, indicating the **current** DeepSeek billing window (weekdays in Beijing time 09–12 / 14–18 are peak). When `pricing` is pinned to `offpeak` / `peak`, the badge follows the configuration; in `auto` mode it uses the current time
- Each clause starts with an uppercase heading followed by a muted colon; words and units are muted, numbers use the clause's tone
- `CACHE HIT`: cumulative session hit rate and most recent request hit rate; ≥ 80% green, 50–79.9% yellow, < 50% red; neutral when there is no sample
- `COST`: DeepSeek API-key cost for today (all sessions) / this session / this session today; amounts use a fixed orange (a quantity, not a quality grade, so they are not graded); zero shows bare `0` without `¥`
- `CONTEXT`: the most recent request's prompt share of the window and the window capacity; occupancy ≤ 50% green, 50–80% yellow, > 80% red (opposite direction: a fuller window is riskier); resets to 0 after `/compact` until the next assistant request reports the compressed prompt size
- One space inside a clause, two spaces between clauses; money amounts omit the currency symbol, which follows the `currency` configuration

Colors come from the OpenCode theme's `feedback.success / warning / error` tones; money uses a separate orange `#ea580c`; the tariff badge uses fixed green `#15803d` / red `#b91c1c` backgrounds with white text and does not follow the theme.

Setting `statusline: false` prevents the plugin from taking over the footer at startup.

### Dialog

```text
usage_deepseek_v4_1_flash deepseek-v4.1-flash · 7d average: ¥7.64
=========================================================

cache performance
scope        hit%    cached    fresh  write  total
session     98.4%     56.8m     947k      0  57.7m
last req    99.9%      339k      248      0   339k

cost breakdown (deepseek api key)
period         cost       hit/steps
session       ¥2.91               -
sess today    ¥0.83      98.9% / 42
today         ¥1.88      99.0% / 268
7 days       ¥42.58      99.0% / 5,276
  └─ peak/off-peak: ¥16.53/¥26.05 · 27 sess/3 subagents

7-day breakdown
11-23 ¥1.88  99.0%    268 │ 11-19 ¥6.94  99.4%    918
11-22 ¥8.65  99.2%  1,147 │ 11-18 ¥11.73 99.7%    619
11-21 ¥2.79  99.3%    392 │ 11-17 ¥9.28  99.3%    828
11-20 ¥9.93  98.1%  1,104

notes
• only deepseek api key spend (provider deepseek / api.deepseek.com)
• ¥/1m: off 0.02/1/4 · peak 0.04/2/8
• peak 09-12,14-18 cst (wknd/holidays off)
• hit read/(in+read+write)
```

Dialog controls: `↑/↓`, `←/→`, `PgUp/PgDn`, `Home/End`; `✕` in the top-right corner, `q`, `Esc`, or `Enter` closes it.
There is no scrollbar; when content overflows, scroll with the keyboard. The `cost` on the `7d average` and `7 days` lines is bold.

### Official prices

Per million tokens, used only for requests matching `deepseek + v4.1 + flash`:

| Item | Off-peak | Peak |
| --- | --- | --- |
| Cache-hit input | ¥0.02 | ¥0.04 |
| Cache-miss input | ¥1.00 | ¥2.00 |
| Output (including reasoning) | ¥4.00 | ¥8.00 |

USD equivalents: hit `$0.003` / miss `$0.15` / output `$0.60`, doubled at peak.
Peak hours are Monday–Friday in Beijing time 09:00–12:00 and 14:00–18:00; weekends and dates in `holidays` count as off-peak.
`pricing: "auto"` uses message timestamps for the current session; for today / the last 7 days it splits usage by time range.

### Data sources

**Current session**: assistant messages already loaded by the TUI (`tokens`, `model`, `time.created`); only requests whose model belongs to a DeepSeek API key are counted. If messages are incomplete, fallback to the session's cumulative token estimate only when the session itself uses a DeepSeek API key.

**Today / last 7 days (all sessions, all projects)**: OpenCode aggregate endpoint

```text
GET /api/experimental/session/stats?from=<ms>&to=<ms>&timezone=Asia/Shanghai&tools=none
```

Filter per-model slices to DeepSeek API-key models and then price them. For each calendar day, fetch the full day and the peak intervals (09-12, 14-18) separately; off-peak = full day − peak. Calendar days are split by Beijing time (UTC+8).

### Performance

- Does not call models, consume DeepSeek API key quota, or generate tokens.
- Completed calendar days are cached; a 7-day refresh only recomputes today and makes one 7-day range stats call for calibration, about 2–4 requests.
- First load warms up 7 days; crossing midnight only invalidates yesterday once.
- Refresh intervals:
  - Active (usage in the last 2 minutes): today at most 60s, 7 days 5min; debounced 3s/30s after events
  - Idle: today 5min, 7 days 15min
  - `/usage_deepseek_v4_1_flash statistics`: forces a 7-day refresh
- Statistics content is generated once when executed; scrolling while open does not recompute it.

### Installation layout

```text
~/src/opencode-plugins/usage_deepseek_v4_1_flash/
├── package.json
├── index.ts
├── tui.tsx
├── tsconfig.json
└── README.md
```

Exposed to OpenCode via a symlink:

```text
~/.config/opencode/plugins/usage_deepseek_v4_1_flash
  -> ~/src/opencode-plugins/usage_deepseek_v4_1_flash
```

`~/.config/opencode/cli.json`:

```json
{
  "plugins": [
    {
      "package": "./plugins/usage_deepseek_v4_1_flash",
      "options": {
        "minTokens": 1000,
        "pricing": "auto",
        "currency": "cny",
        "usdToCny": 6.7,
        "holidays": [],
        "statusline": true
      }
    }
  ]
}
```

### Configuration

| Option | Default | Description |
| --- | --- | --- |
| `minTokens` | `1000` | Hidden when total prompt tokens are below this value |
| `pricing` | `"auto"` | `auto` / `offpeak` / `peak` |
| `currency` | `"cny"` | Status bar currency: `cny` / `usd` |
| `usdToCny` | `6.7` | Exchange rate for converting provider-reported USD cost of non-matching models to CNY |
| `holidays` | `[]` | Weekdays to treat as off-peak, e.g. `["2026-10-01"]` |
| `statusline` | `true` | Whether to take over the prompt footer at startup; toggle anytime with `/usage_deepseek_v4_1_flash on/off` |

### Troubleshooting

- `/plugins` to check whether the plugin is active
- Search `usage-deepseek-v4-1-flash` or `Plugin failed` in `~/.local/share/opencode/log/opencode.log`
- If old dialogs stack up, close them with `q` / `Esc`; reloading the plugin automatically clears its dialog
