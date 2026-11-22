# ds-usage

OpenCode TUI 插件：显示 DeepSeek prompt cache 命中率、按 DeepSeek V4.1 Flash 官方单价估算的
费用，并把费用拆成 **DeepSeek API key / free / distributor** 三桶。

## 命令

```text
/ds-usage footer-on      只显示 ds-usage 状态栏，替换原 prompt footer
/ds-usage footer-off     隐藏 ds-usage，恢复原 prompt footer
/ds-usage dialog  打开统计 dialog
```

命令面板（`ctrl+p`）里的 “DeepSeek usage” 等价于 `/ds-usage dialog`。

> OpenCode 的 slash 命令在 `arguments` 模式下不会让裸命令一次回车执行，所以请使用
> `/ds-usage footer-on|footer-off|dialog`，不要只输入 `/ds-usage`。

## 状态栏

`footer-on` 时用 `replace: "prompt.footer"` 接管整个 prompt footer，只显示 ds-usage；
`footer-off` 时释放 slot，原 footer 完整恢复。

```text
cache(%):sess_98.4,req_100  cost(total,api,free,¥):today_10.74,7.39,0 sess_7.77,7.77,0,sess_today_2.31,2.31,0  ctx:85%,1M
```

- `cache(%):sess_98.4`：当前会话累计命中率（标签声明 %）
- `req_100`：最近一次 assistant 请求的命中率（取整）
- `cost(total,api,free,¥):`：费用三列，依次是 total、DeepSeek API key、free；`¥`/`$` 跟随 `currency`
- `today_10.74,7.39,0`：今天所有会话的 total / api / free
- `sess_7.77,7.77,0`：当前会话（不限日期）的 total / api / free
- `sess_today_2.31,2.31,0`：当前会话**今天**（北京时间自然日）的 total / api / free
- **total = api + dist，不包含 free**；free 的金额单列显示，为 0 时显示 `0`
- `sh:1`：当前 session 运行中的后台 shell 数；0 时省略
- `ctx:85%,1M`：当前上下文使用百分比，以及模型的**总 context window**（不是已使用量）
- footer 不显示 dist，dist 明细在 dialog 里
- 各大块之间用两个空格分隔；`today_` 与 `sess_` 之间用空格，`sess_` 与 `sess_today_` 之间用逗号
- 金额统一不带货币符号，符号只在 `cost(total,api,free,¥):` 标签里出现一次
- 命中率 ≥ 80% 绿、≥ 50% 黄，否则红

配置 `statusline: false` 可以让插件启动时不接管 footer。

## Dialog

```text
ds-usage deepseek-v4.1-flash · 7d average: ¥7.64
=========================================================

cache performance
scope        hit%    cached    fresh  write  total
session     98.4%     56.8m     947k      0  57.7m
last req    99.9%      339k      248      0   339k

cost breakdown
period       total     api    free    dist      hit/steps
session      ¥2.91   ¥2.91   ¥0.00   ¥0.00              -
sess today   ¥0.83   ¥0.83   ¥0.00   ¥0.00    98.9% / 42
today        ¥4.17   ¥1.88   ¥0.00   ¥2.29    99.0% / 268
7 days      ¥53.50  ¥42.58   ¥3.80   ¥7.12  99.0% / 5,276
  └─ peak/off-peak: ¥16.53/¥36.96 · 27 sess/3 subagents

7-day breakdown
11-23 ¥4.17  99.0%    268 │ 11-19 ¥6.94  99.4%    918
11-22 ¥8.65  99.2%  1,147 │ 11-18 ¥11.73 99.7%    619
11-21 ¥2.79  99.3%    392 │ 11-17 ¥9.28  99.3%    828
11-20 ¥9.93  98.1%  1,104

notes
• ¥/1m: off 0.02/1/4 · peak 0.04/2/8
• peak 09-12,14-18 cst (wknd/holidays off)
• api deepseek · free "free"/opencode · dist plans
• total = api + dist; free 单列不计入 total
• hit read/(in+read+write)
```

Dialog 操作：`↑/↓`、`←/→`、`PgUp/PgDn`、`Home/End`，右上角 `✕` / `q` / `Esc` / `Enter` 关闭。
没有滚动条；内容超出时用键盘滚动。

`7d average` 和 `7 days` 行的 `total` 使用粗体强调。

## 费用桶

优先级从上到下：

- **api**：`providerID === "deepseek"`，或 provider 的 `baseURL` 指向 `api.deepseek.com`
- **free**：模型名/ID 含 `free`，或 `opencode` 下成本为 0 的免费 tier
- **dist**：coding plan、agent plan、OpenRouter、其他收费 provider、非 DeepSeek 模型

匹配 `deepseek + v4.1 + flash`（不区分大小写）的模型在三个桶里都按 DS V4.1 Flash 官方单价
重算；不匹配模型使用 provider 上报的 `cost`，再按上面的规则归桶。

dialog 里的 `total` 列等于 `api + dist`，**不包含 free**；`free` 单独一列，便于区分免费额度
的消耗量。footer 只显示 `total / api / free` 三列。

官方单价（每百万 tokens）：

| 项目 | 空闲时段 | 高峰时段 |
| --- | --- | --- |
| 缓存命中输入 | ¥0.02 | ¥0.04 |
| 缓存未命中输入 | ¥1.00 | ¥2.00 |
| 输出（含 reasoning） | ¥4.00 | ¥8.00 |

USD 等价：命中 `$0.003` / 未命中 `$0.15` / 输出 `$0.60`，高峰翻倍。
高峰为北京时间周一至周五 9:00-12:00、14:00-18:00；周末和 `holidays` 中的日期按谷时。
`pricing: "auto"` 对当前会话按消息时间判断；对今天/7 天按时间区间拆分统计。

## 数据来源

**当前会话**：TUI 已加载的 assistant 消息（`tokens`、`model`、`time.created`）；如果消息不完整，
退回 session 累计 token 估算。

**今天 / 近 7 天（所有会话、所有项目）**：OpenCode 聚合接口

```text
GET /api/experimental/session/stats?from=<ms>&to=<ms>&timezone=Asia/Shanghai&tools=none
```

每个自然日分别请求全天和高峰区间（09-12、14-18）；谷时 = 全天 − 高峰（逐模型、逐 token
类型相减），所以能精确知道各时段消耗。自然日按北京时间（UTC+8）切分。

## 性能

- 不调用模型，不消耗 DeepSeek API key，也不产生 token。
- 已完成自然日缓存；7 天刷新只重算今天，并调用 1 次 7 天区间 stats 校准，约 2–4 次请求。
- 首次加载 warm-up 7 天；跨日只失效昨天一次。
- 刷新频率：
  - 活跃（最近 2 分钟有 usage）：today 最多 60s，7 天 5min；事件后 3s/30s 防抖
  - 空闲：today 5min，7 天 15min
  - `/ds-usage dialog`：强制刷新 7 天
- Dialog 内容只在执行时生成一次，打开期间滚动不重算。

## 安装位置

```text
~/src/opencode-plugins/ds-usage/
├── package.json
├── index.ts
├── tui.tsx
├── tsconfig.json
└── README.md
```

本机通过 symlink 暴露给 OpenCode：

```text
~/.config/opencode/plugins/ds-usage
  -> ~/src/opencode-plugins/ds-usage
```

`~/.config/opencode/cli.json`：

```json
{
  "plugins": [
    {
      "package": "./plugins/ds-usage",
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

## 配置

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `minTokens` | `1000` | prompt 总量低于该值不显示 |
| `pricing` | `"auto"` | `auto` / `offpeak` / `peak` |
| `currency` | `"cny"` | 状态栏币种：`cny` / `usd` |
| `usdToCny` | `6.7` | 非匹配模型上报 USD 成本折算人民币的汇率 |
| `holidays` | `[]` | 需要按谷时计算的工作日，如 `["2026-10-01"]` |
| `statusline` | `true` | 启动时是否接管 prompt footer；可随时用 `/ds-usage footer-on/footer-off` 切换 |

## 排查

- `/plugins` 查看插件是否 active
- `~/.local/share/opencode/log/opencode.log` 搜 `ds-usage` 或 `Plugin failed`
- 旧 dialog 叠加时按 `q` / `Esc` 关闭；插件重载会自动清理自己的 dialog
