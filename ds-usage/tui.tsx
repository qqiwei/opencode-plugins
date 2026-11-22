import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { createMemo } from "solid-js"
import type { ScrollBoxRenderable } from "@opentui/core"

type DialogSegment = { text: string; bold?: boolean }
type DialogLine = string | DialogSegment[]

type Usage = {
  input: number
  output: number
  reasoning: number
  cache: { read: number; write: number }
}

type ModelRef = { providerID: string; id: string }

type Pricing = "offpeak" | "peak" | "auto"
type Currency = "cny" | "usd"

type Rate = { hit: number; miss: number; out: number }

/** Official DeepSeek V4.1 Flash rates, USD/CNY per million tokens. */
const RATES: Record<Currency, Record<"offpeak" | "peak", Rate>> = {
  cny: {
    offpeak: { hit: 0.02, miss: 1, out: 4 },
    peak: { hit: 0.04, miss: 2, out: 8 },
  },
  usd: {
    offpeak: { hit: 0.003, miss: 0.15, out: 0.6 },
    peak: { hit: 0.006, miss: 0.3, out: 1.2 },
  },
}

type CostOptions = { pricing: Pricing; usdToCny: number }

type SummaryConfig = CostOptions & { holidays: ReadonlySet<string> }

type CostResult = {
  cny: number
  usd: number
  /** DeepSeek API key: providerID deepseek or baseURL api.deepseek.com */
  apiCny: number
  apiUsd: number
  /** explicitly free models / free tier */
  freeCny: number
  freeUsd: number
  /** plans and other non-official distributors */
  distCny: number
  distUsd: number
  /** at least one request was priced with the official DS V4.1 Flash rates */
  matched: boolean
  /** some requests belong to other models and use their reported cost */
  mixed: boolean
  /** whether the result comes from per-request data or session totals */
  basis: "requests" | "session"
  /** prompt-side/cache token counts for the computed scope */
  hit: number
  miss: number
  write: number
  out: number
  /** assistant requests counted in this scope */
  steps: number
}

type CostBreakdown = {
  cny: number
  usd: number
  apiCny: number
  apiUsd: number
  freeCny: number
  freeUsd: number
  distCny: number
  distUsd: number
  peakCny: number
  peakUsd: number
  offCny: number
  offUsd: number
  hit: number
  miss: number
  write: number
  out: number
}

type DayCost = CostBreakdown & {
  date: string
  steps: number
  sessions: number
  subagents: number
  hitRate: number
}

type WeekCost = CostBreakdown & {
  steps: number
  sessions: number
  subagents: number
  hitRate: number
  days: DayCost[]
}

type SummaryState = {
  today: DayCost | null
  week: WeekCost | null
  updatedAt: number
  loading: boolean
}

type StatsModel = { model: ModelRef; steps: number; tokens: Usage; cost: number }

type StatsInfo = {
  sessions: number
  subagents: number
  steps: number
  tokens: Usage
  cost: number
  models?: StatsModel[]
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const BEIJING_OFFSET = 8 * HOUR
const EMPTY_TOKENS: Usage = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }


type CacheStats = {
  /** tokens served from the prompt cache */
  read: number
  /** tokens written to the prompt cache (Anthropic-style providers) */
  write: number
  /** prompt tokens that missed the cache */
  fresh: number
  /** total prompt tokens = fresh + read + write */
  prompt: number
  /** total context tokens of this step = prompt + output + reasoning */
  used: number
  /** context window usage percent, when the model limit is known */
  percent?: number
  /** model context window size, when known */
  limit?: number
  /** 0..1 */
  hit: number
}

function stats(tokens?: Usage): CacheStats | undefined {
  if (!tokens) return
  const read = tokens.cache?.read ?? 0
  const write = tokens.cache?.write ?? 0
  const fresh = tokens.input ?? 0
  const prompt = fresh + read + write
  if (prompt <= 0) return
  const used = prompt + (tokens.output ?? 0) + (tokens.reasoning ?? 0)
  return { read, write, fresh, prompt, used, hit: read / prompt }
}

function formatContext(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0"
  if (n >= 1_000_000) {
    const value = n / 1_000_000
    return `${value >= 10 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")}M`
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(Math.round(n))
}

function formatPercent(hit: number): string {
  return `${(hit * 100).toFixed(1)}%`
}

function isDeepSeek(model?: ModelRef): boolean {
  if (!model) return false
  return /deepseek/i.test(model.id) || /deepseek/i.test(model.providerID)
}

function shortModelName(ctx: ReturnType<typeof usePlugin>, model?: ModelRef): string {
  const info = findModelInfo(ctx, model)
  if (matchesDS41Flash(model, info)) return "deepseek-v4.1-flash"
  if (info?.name) return info.name.toLowerCase().replace(/\s+/g, "-")
  if (model) return `${model.providerID}/${model.id}`
  return "unknown"
}

/**
 * Official DeepSeek pricing splits Beijing workdays into peak windows:
 * 09:00-12:00 and 14:00-18:00. Weekends are off-peak. Chinese statutory
 * holidays are not detected; use pricing:"offpeak" if that matters.
 */
function isPeak(created: number): boolean {
  const beijing = new Date(created + 8 * 60 * 60 * 1000)
  const day = beijing.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = beijing.getUTCHours() + beijing.getUTCMinutes() / 60
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18)
}

function findModelInfo(ctx: ReturnType<typeof usePlugin>, model?: ModelRef) {
  if (!model) return
  const models = ctx.data.location.model.list(ctx.location) ?? []
  return models.find(
    (item) => item.providerID === model.providerID && (item.modelID === model.id || item.id === model.id),
  )
}

/**
 * The user's rule: any model whose name/id carries deepseek + v4.1 + flash
 * (case-insensitive, any separators) is billed at official DS V4.1 Flash rates.
 */
function matchesDS41Flash(
  model: ModelRef | undefined,
  info: { name?: string; id?: string; modelID?: string } | undefined,
): boolean {
  const text = [model?.id, model?.providerID, info?.name, info?.id, info?.modelID]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
  return text.includes("deepseek") && text.includes("flash") && /v4[._-]?1/.test(text)
}

/** DeepSeek API key billing: provider `deepseek` or a custom provider pointing at api.deepseek.com. */
function isDeepSeekApi(
  model: ModelRef | undefined,
  info: { settings?: { baseURL?: string } } | undefined,
): boolean {
  if (!model) return false
  if (model.providerID === "deepseek") return true
  const baseURL = info?.settings?.baseURL
  return (
    typeof baseURL === "string" && /(^|\/\/|\.)api\.deepseek\.com(\/|$)/i.test(baseURL)
  )
}

type CostBucket = "api" | "free" | "dist"

/** Explicit free models and the opencode free tier, as opposed to paid plans/distributors. */
function isFreeModel(
  model: ModelRef | undefined,
  info:
    | {
        name?: string
        id?: string
        modelID?: string
        cost?: Array<{ input?: number; output?: number; cache?: { read?: number } }>
      }
    | undefined,
): boolean {
  if (!model) return false
  const text = [model.id, info?.name, info?.id, info?.modelID]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
  if (text.includes("free")) return true
  if (model.providerID === "opencode") {
    const costs = info?.cost ?? []
    if (costs.length === 0) return true
    return costs.every(
      (cost) => !cost.input && !cost.output && !(cost.cache?.read ?? 0),
    )
  }
  return false
}

function costBucket(
  model: ModelRef | undefined,
  info:
    | {
        name?: string
        id?: string
        modelID?: string
        settings?: { baseURL?: string }
        cost?: Array<{ input?: number; output?: number; cache?: { read?: number } }>
      }
    | undefined,
): CostBucket {
  if (isDeepSeekApi(model, info)) return "api"
  if (isFreeModel(model, info)) return "free"
  return "dist"
}

function formatTokenShort(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0"
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(Math.round(n))
}

function priceTokens(tokens: Usage, peak: boolean): { cny: number; usd: number } {
  const cny = RATES.cny[peak ? "peak" : "offpeak"]
  const usd = RATES.usd[peak ? "peak" : "offpeak"]
  const hit = tokens.cache?.read ?? 0
  const miss = tokens.input ?? 0
  const out = (tokens.output ?? 0) + (tokens.reasoning ?? 0)
  return {
    cny: (hit * cny.hit + miss * cny.miss + out * cny.out) / 1_000_000,
    usd: (hit * usd.hit + miss * usd.miss + out * usd.out) / 1_000_000,
  }
}

function computeCost(
  ctx: ReturnType<typeof usePlugin>,
  session: { model?: ModelRef; tokens: Usage; cost: number; time: { updated: number } },
  sessionID: string,
  config: CostOptions,
  since?: number,
): CostResult {
  const sessionPeak = (created: number) => (config.pricing === "peak" ? true : config.pricing === "offpeak" ? false : isPeak(created))
  const sessionInfo = findModelInfo(ctx, session.model)
  const sessionMatches = matchesDS41Flash(session.model, sessionInfo)
  const messages = (ctx.data.session.message.list(sessionID) ?? []).filter(
    (message) => since === undefined || (message.time?.created ?? 0) >= since,
  )

  let seenPrompt = 0
  let matched = false
  let mixed = false
  let count = 0
  const totals = {
    cny: 0,
    usd: 0,
    apiCny: 0,
    apiUsd: 0,
    freeCny: 0,
    freeUsd: 0,
    distCny: 0,
    distUsd: 0,
    hit: 0,
    miss: 0,
    write: 0,
    out: 0,
    steps: 0,
  }
  const add = (price: { cny: number; usd: number }, bucket: CostBucket) => {
    // Total means paid consumption: free-tier usage is reported separately.
    if (bucket !== "free") {
      totals.cny += price.cny
      totals.usd += price.usd
    }
    if (bucket === "api") {
      totals.apiCny += price.cny
      totals.apiUsd += price.usd
    } else if (bucket === "free") {
      totals.freeCny += price.cny
      totals.freeUsd += price.usd
    } else {
      totals.distCny += price.cny
      totals.distUsd += price.usd
    }
  }

  for (const message of messages) {
    if (message.type !== "assistant" || !message.tokens) continue
    const tokens = message.tokens
    const hit = tokens.cache?.read ?? 0
    const miss = tokens.input ?? 0
    const write = tokens.cache?.write ?? 0
    const out = (tokens.output ?? 0) + (tokens.reasoning ?? 0)
    seenPrompt += hit + miss + write
    count++
    totals.hit += hit
    totals.miss += miss
    totals.write += write
    totals.out += out
    totals.steps += 1
    const info = findModelInfo(ctx, message.model)
    const bucket = costBucket(message.model, info)
    if (matchesDS41Flash(message.model, info)) {
      add(priceTokens(tokens, sessionPeak(message.time?.created ?? session.time.updated)), bucket)
      matched = true
    } else {
      mixed = true
      const reported = message.cost ?? 0
      add({ cny: reported * config.usdToCny, usd: reported }, bucket)
    }
  }

  const sessionPrompt =
    (session.tokens.input ?? 0) +
    (session.tokens.cache?.read ?? 0) +
    (session.tokens.cache?.write ?? 0)

  // The TUI may only keep part of the transcript. Fall back to session totals
  // when the visible messages do not cover (almost) all prompt tokens. A
  // time-bounded scope (current session today) must never fall back: the
  // session totals cover every day and would overstate the day.
  if (since === undefined && (count === 0 || seenPrompt < sessionPrompt * 0.99)) {
    totals.cny = 0
    totals.usd = 0
    totals.apiCny = 0
    totals.apiUsd = 0
    totals.freeCny = 0
    totals.freeUsd = 0
    totals.distCny = 0
    totals.distUsd = 0
    totals.hit = session.tokens.cache?.read ?? 0
    totals.miss = session.tokens.input ?? 0
    totals.write = session.tokens.cache?.write ?? 0
    totals.out = (session.tokens.output ?? 0) + (session.tokens.reasoning ?? 0)
    totals.steps = 0
    const bucket = costBucket(session.model, sessionInfo)
    if (sessionMatches) {
      add(priceTokens(session.tokens, sessionPeak(session.time.updated)), bucket)
    } else {
      add({ cny: session.cost * config.usdToCny, usd: session.cost }, bucket)
    }
    return { ...totals, matched: sessionMatches, mixed: false, basis: "session" }
  }

  return { ...totals, matched, mixed, basis: "requests" }
}

function computeTodayCost(
  ctx: ReturnType<typeof usePlugin>,
  session: { model?: ModelRef; tokens: Usage; cost: number; time: { updated: number } },
  sessionID: string,
  config: CostOptions,
): CostResult {
  return computeCost(ctx, session, sessionID, config, beijingDayStart(Date.now()))
}

function cloneTokens(tokens: Usage): Usage {
  return {
    input: tokens.input ?? 0,
    output: tokens.output ?? 0,
    reasoning: tokens.reasoning ?? 0,
    cache: { read: tokens.cache?.read ?? 0, write: tokens.cache?.write ?? 0 },
  }
}

function addTokens(target: Usage, source: Usage): void {
  target.input += source.input ?? 0
  target.output += source.output ?? 0
  target.reasoning += source.reasoning ?? 0
  target.cache.read += source.cache?.read ?? 0
  target.cache.write += source.cache?.write ?? 0
}

function subTokens(total: Usage, part: Usage): Usage {
  return {
    input: Math.max(0, (total.input ?? 0) - (part.input ?? 0)),
    output: Math.max(0, (total.output ?? 0) - (part.output ?? 0)),
    reasoning: Math.max(0, (total.reasoning ?? 0) - (part.reasoning ?? 0)),
    cache: {
      read: Math.max(0, (total.cache?.read ?? 0) - (part.cache?.read ?? 0)),
      write: Math.max(0, (total.cache?.write ?? 0) - (part.cache?.write ?? 0)),
    },
  }
}

function modelKey(model?: ModelRef): string {
  return model ? `${model.providerID}/${model.id}` : "?"
}

function hitRate(hit: number, miss: number, write: number): number {
  const total = hit + miss + write
  return total > 0 ? hit / total : 0
}

/** Beijing natural day start (DeepSeek billing follows Beijing time). */
function beijingDayStart(ms: number): number {
  const bj = new Date(ms + BEIJING_OFFSET)
  return Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate()) - BEIJING_OFFSET
}

function beijingDateKey(dayStart: number): string {
  return new Date(dayStart + BEIJING_OFFSET).toISOString().slice(0, 10)
}

function isBeijingWeekend(dayStart: number): boolean {
  const day = new Date(dayStart + BEIJING_OFFSET).getUTCDay()
  return day === 0 || day === 6
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++
      if (index >= items.length) return
      result[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return result
}

/** Aggregate stats for a time range. The endpoint returns model-level token sums. */
async function statsRange(
  ctx: ReturnType<typeof usePlugin>,
  from: number,
  to: number,
): Promise<StatsInfo> {
  const response = (await ctx.client.experimental.session.stats({
    from,
    to,
    timezone: "Asia/Shanghai",
    tools: "none",
  })) as unknown as StatsInfo & { data?: StatsInfo }
  return response?.data ?? response
}

/** Peak-window tokens (09:00-12:00, 14:00-18:00 Beijing) keyed by model. */
async function peakTokensForDay(
  ctx: ReturnType<typeof usePlugin>,
  dayStart: number,
): Promise<Map<string, Usage>> {
  const ranges: Array<[number, number]> = [
    [dayStart + 9 * HOUR, dayStart + 12 * HOUR],
    [dayStart + 14 * HOUR, dayStart + 18 * HOUR],
  ]
  const results = await Promise.all(
    ranges.map(([from, to]) => statsRange(ctx, from, to).catch(() => undefined)),
  )
  const peak = new Map<string, Usage>()
  for (const info of results) {
    for (const item of info?.models ?? []) {
      const key = modelKey(item.model)
      const current = peak.get(key)
      if (current) addTokens(current, item.tokens)
      else peak.set(key, cloneTokens(item.tokens))
    }
  }
  return peak
}

function costFromStats(
  ctx: ReturnType<typeof usePlugin>,
  info: StatsInfo,
  peakMap: Map<string, Usage>,
  config: SummaryConfig,
): CostBreakdown {
  const out: CostBreakdown = {
    cny: 0,
    usd: 0,
    apiCny: 0,
    apiUsd: 0,
    freeCny: 0,
    freeUsd: 0,
    distCny: 0,
    distUsd: 0,
    peakCny: 0,
    peakUsd: 0,
    offCny: 0,
    offUsd: 0,
    hit: 0,
    miss: 0,
    write: 0,
    out: 0,
  }

  const models = info.models ?? []
  if (models.length === 0) {
    out.hit = info.tokens?.cache?.read ?? 0
    out.miss = info.tokens?.input ?? 0
    out.write = info.tokens?.cache?.write ?? 0
    out.out = (info.tokens?.output ?? 0) + (info.tokens?.reasoning ?? 0)
    out.distUsd = info.cost ?? 0
    out.distCny = out.distUsd * config.usdToCny
    out.cny = out.distCny
    out.usd = out.distUsd
    return out
  }

  for (const item of models) {
    const total = cloneTokens(item.tokens ?? EMPTY_TOKENS)
    out.hit += total.cache.read
    out.miss += total.input
    out.write += total.cache.write
    out.out += total.output + total.reasoning

    let peak = EMPTY_TOKENS
    if (config.pricing === "peak") peak = total
    else if (config.pricing === "auto") peak = peakMap.get(modelKey(item.model)) ?? EMPTY_TOKENS
    const off = subTokens(total, peak)

    const model = findModelInfo(ctx, item.model)
    const bucket = costBucket(item.model, model)
    if (matchesDS41Flash(item.model, model)) {
      const peakPrice = priceTokens(peak, true)
      const offPrice = priceTokens(off, false)
      out.peakCny += peakPrice.cny
      out.peakUsd += peakPrice.usd
      out.offCny += offPrice.cny
      out.offUsd += offPrice.usd
      const price = { cny: peakPrice.cny + offPrice.cny, usd: peakPrice.usd + offPrice.usd }
      addToBucket(out, bucket, price)
    } else {
      const reported = item.cost ?? 0
      addToBucket(out, bucket, { cny: reported * config.usdToCny, usd: reported })
    }
  }

  out.cny = out.apiCny + out.distCny
  out.usd = out.apiUsd + out.distUsd
  return out
}

function addToBucket(
  out: CostBreakdown,
  bucket: CostBucket,
  price: { cny: number; usd: number },
): void {
  if (bucket === "api") {
    out.apiCny += price.cny
    out.apiUsd += price.usd
  } else if (bucket === "free") {
    out.freeCny += price.cny
    out.freeUsd += price.usd
  } else {
    out.distCny += price.cny
    out.distUsd += price.usd
  }
}

async function daySummary(
  ctx: ReturnType<typeof usePlugin>,
  dayStart: number,
  config: SummaryConfig,
): Promise<DayCost> {
  const date = beijingDateKey(dayStart)
  const usePeak =
    config.pricing === "auto" && !isBeijingWeekend(dayStart) && !config.holidays.has(date)
  // Fetch peak windows first; then the full day is guaranteed to cover them even
  // when tokens arrive while today is still running.
  const peakMap = usePeak ? await peakTokensForDay(ctx, dayStart) : new Map<string, Usage>()
  const full = await statsRange(ctx, dayStart, dayStart + DAY)
  const cost = costFromStats(ctx, full, peakMap, config)
  return {
    date,
    ...cost,
    steps: full.steps ?? 0,
    sessions: full.sessions ?? 0,
    subagents: full.subagents ?? 0,
    hitRate: hitRate(cost.hit, cost.miss, cost.write),
  }
}

async function weekSummary(
  ctx: ReturnType<typeof usePlugin>,
  getDay: (dayStart: number) => Promise<DayCost>,
): Promise<{ today: DayCost; week: WeekCost }> {
  const todayStart = beijingDayStart(Date.now())
  const starts = Array.from({ length: 7 }, (_, index) => todayStart - (6 - index) * DAY)
  const days = await mapLimit(starts, 3, getDay)
  const weekStats = await statsRange(ctx, starts[0], todayStart + DAY).catch(() => undefined)

  const sum = (pick: (day: DayCost) => number) => days.reduce((total, day) => total + pick(day), 0)
  const hit = sum((day) => day.hit)
  const miss = sum((day) => day.miss)
  const write = sum((day) => day.write)

  return {
    today: days[6],
    week: {
      cny: sum((day) => day.cny),
      usd: sum((day) => day.usd),
      apiCny: sum((day) => day.apiCny),
      apiUsd: sum((day) => day.apiUsd),
      freeCny: sum((day) => day.freeCny),
      freeUsd: sum((day) => day.freeUsd),
      distCny: sum((day) => day.distCny),
      distUsd: sum((day) => day.distUsd),
      peakCny: sum((day) => day.peakCny),
      peakUsd: sum((day) => day.peakUsd),
      offCny: sum((day) => day.offCny),
      offUsd: sum((day) => day.offUsd),
      hit,
      miss,
      write,
      out: sum((day) => day.out),
      steps: sum((day) => day.steps),
      sessions: weekStats?.sessions ?? Math.max(0, ...days.map((day) => day.sessions)),
      subagents: weekStats?.subagents ?? sum((day) => day.subagents),
      hitRate: hitRate(hit, miss, write),
      days,
    },
  }
}

function lastStep(ctx: ReturnType<typeof usePlugin>, sessionID: string): CacheStats | undefined {
  const messages = ctx.data.session.message.list(sessionID) ?? []
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.type !== "assistant" || !message.tokens) continue
    const value = stats(message.tokens)
    if (value) {
      const info = findModelInfo(ctx, message.model)
      const limit = info?.limit.context
      return {
        ...value,
        percent: limit ? Math.round((value.used / limit) * 100) : undefined,
        limit,
      }
    }
  }
  return
}

function currentSessionID(ctx: ReturnType<typeof usePlugin>): string | undefined {
  const route = ctx.ui.router.current()
  return route.type === "session" ? route.sessionID : undefined
}

function UsageStatus(props: {
  sessionID?: string
  minTokens: number
  pricing: Pricing
  currency: Currency
  usdToCny: number
  today: DayCost | null
  shells: { sessionID: string; count: number }
}) {
  const ctx = usePlugin()

  const view = createMemo(() => {
    const sessionID = props.sessionID ?? currentSessionID(ctx)
    if (!sessionID) return
    const session = ctx.data.session.get(sessionID)
    if (!session) return
    const total = stats(session.tokens)
    if (!total || total.prompt < props.minTokens) return
    // Models without prompt caching report zero cache reads and no writes.
    // Keep showing zero for DeepSeek (the first request legitimately misses).
    if (!isDeepSeek(session.model) && total.read + total.write === 0) return
    const last = lastStep(ctx, sessionID)
    return { sessionID, session, total, last }
  })

  const cost = createMemo(() => {
    const v = view()
    if (!v) return
    return computeCost(ctx, v.session, v.sessionID, { pricing: props.pricing, usdToCny: props.usdToCny })
  })

  const todayCostMemo = createMemo(() => {
    const v = view()
    if (!v) return
    return computeTodayCost(ctx, v.session, v.sessionID, {
      pricing: props.pricing,
      usdToCny: props.usdToCny,
    })
  })

  const color = () => {
    const v = view()
    if (!v) return ctx.theme.text.muted
    if (v.total.hit >= 0.8) return ctx.theme.text.feedback.success.base
    if (v.total.hit >= 0.5) return ctx.theme.text.feedback.warning.base
    return ctx.theme.text.feedback.error.base
  }

  const text = () => {
    const v = view()
    const symbol = props.currency === "cny" ? "¥" : "$"
    const value = (cny: number, usd: number) => {
      const amount = props.currency === "cny" ? cny : usd
      if (!Number.isFinite(amount) || amount <= 0) return "0"
      const fixed =
        amount >= 0.1
          ? amount.toFixed(2)
          : amount >= 0.001
            ? amount.toFixed(3)
            : amount.toFixed(4)
      return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
    }
    const free = (cny: number, usd: number) => {
      const amount = props.currency === "cny" ? cny : usd
      return amount > 0 ? value(cny, usd) : "0"
    }
    const percent = (hit: number, digits: number) =>
      (hit * 100).toFixed(digits)

    const sections: string[] = []
    if (v) {
      sections.push(
        `cache(%):sess_${percent(v.total.hit, 1)},req_${v.last ? percent(v.last.hit, 0) : "-"}`,
      )
    }

    const todayCost = props.today && props.today.steps > 0
      ? `today_${value(props.today.cny, props.today.usd)},` +
        `${value(props.today.apiCny, props.today.apiUsd)},` +
        `${free(props.today.freeCny, props.today.freeUsd)}`
      : ""
    const c = cost()
    const sessionCost = c && (c.matched || c.cny > 0)
      ? `sess_${value(c.cny, c.usd)},` +
        `${value(c.apiCny, c.apiUsd)},` +
        `${free(c.freeCny, c.freeUsd)}`
      : ""
    const td = todayCostMemo()
    const sessTodayCost = td && td.steps > 0
      ? `sess_today_${value(td.cny, td.usd)},` +
        `${value(td.apiCny, td.apiUsd)},` +
        `${free(td.freeCny, td.freeUsd)}`
      : ""

    let costBody = ""
    if (todayCost) costBody += todayCost
    if (sessionCost) costBody += (costBody ? " " : "") + sessionCost
    if (sessTodayCost) costBody += (costBody ? "," : "") + sessTodayCost
    if (costBody) sections.push(`cost(total,api,free,${symbol}):${costBody}`)

    const tail: string[] = []
    const sessionID = v?.sessionID ?? props.sessionID ?? currentSessionID(ctx)
    const shells = props.shells.sessionID === sessionID ? props.shells.count : 0
    if (shells > 0) tail.push(`sh:${shells}`)

    if (v?.last) {
      const window = v.last.limit
      const ctxPercent = v.last.percent
      if (window !== undefined && ctxPercent !== undefined) {
        tail.push(`ctx:${ctxPercent}%,${formatContext(window)}`)
      } else if (ctxPercent !== undefined) {
        tail.push(`ctx:${ctxPercent}%`)
      }
    }
    if (tail.length > 0) sections.push(tail.join(", "))

    return sections.join("  ")
  }

  return (
    <text fg={color()} flexShrink={0} wrapMode="none">
      {text()}
    </text>
  )
}

function UsageDialog(props: { lines: DialogLine[] }) {
  const ctx = usePlugin()
  let box: ScrollBoxRenderable | undefined
  const page = () => box?.height ?? 10
  const close = () => ctx.ui.dialog.clear()
  const title = (): DialogLine => props.lines[0] ?? ""
  const body = () => props.lines.slice(1)
  const segments = (line: DialogLine): DialogSegment[] =>
    typeof line === "string" ? [{ text: line || " " }] : line.length > 0 ? line : [{ text: " " }]
  const segment = (value: DialogSegment) => (value.bold ? <b>{value.text}</b> : <span>{value.text}</span>)

  ctx.keymap.layer(() => ({
    mode: "modal",
    priority: 10,
    commands: [
      { bind: "up", title: "Scroll up", group: "Dialog", run: () => box?.scrollBy(-1) },
      { bind: "down", title: "Scroll down", group: "Dialog", run: () => box?.scrollBy(1) },
      { bind: "left", title: "Scroll left", group: "Dialog", run: () => box?.scrollBy({ x: -4, y: 0 }) },
      { bind: "right", title: "Scroll right", group: "Dialog", run: () => box?.scrollBy({ x: 4, y: 0 }) },
      { bind: "pageup", title: "Page up", group: "Dialog", run: () => box?.scrollBy(-page()) },
      { bind: "pagedown", title: "Page down", group: "Dialog", run: () => box?.scrollBy(page()) },
      { bind: "home", title: "Scroll to top", group: "Dialog", run: () => box?.scrollTo(0) },
      {
        bind: "end",
        title: "Scroll to bottom",
        group: "Dialog",
        run: () => box?.scrollTo(box.scrollHeight),
      },
      { bind: "q", title: "Close", group: "Dialog", run: close },
      { bind: "escape", title: "Close", group: "Dialog", run: close },
      { bind: "enter", title: "Close", group: "Dialog", run: close },
    ],
  }))

  return (
    <box
      flexDirection="column"
      width={Math.min(68, Math.max(40, ctx.renderer.width - 6))}
      height={Math.min(props.lines.length + 6, Math.max(12, ctx.renderer.height - 10))}
      gap={0}
      marginTop={-1}
      border={true}
      borderStyle="rounded"
      backgroundColor={ctx.theme.background.base}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" width="100%" flexShrink={0}>
        <text flexGrow={1} fg={ctx.theme.text.base}>
          {segments(title()).map((value) => segment(value))}
        </text>
        <text fg={ctx.theme.text.muted} onMouseUp={close}>
          ✕
        </text>
      </box>
      <scrollbox
        ref={(value) => {
          box = value
        }}
        flexGrow={1}
        minHeight={0}
        focusable={false}
        scrollX={true}
        scrollbarOptions={{ visible: false }}
        contentOptions={{ minHeight: 0 }}
      >
        <box flexDirection="column">
          {body().map((line) => (
            <text wrapMode="none" fg={ctx.theme.text.base}>
              {segments(line).map((value) => segment(value))}
            </text>
          ))}
        </box>
      </scrollbox>
      <text fg={ctx.theme.text.muted} marginTop={1}>↑/↓ · ←/→ · PgUp/PgDn · Home/End · q/esc close</text>
    </box>
  )
}

export default Plugin.define({
  id: "neo.ds-usage",
  setup(context) {
    const options = context.options ?? {}
    const minTokens = typeof options.minTokens === "number" ? options.minTokens : 1_000
    const pricing: Pricing =
      options.pricing === "peak" || options.pricing === "offpeak" ? options.pricing : "auto"
    const currency: Currency = options.currency === "usd" ? "usd" : "cny"
    const usdToCny =
      typeof options.usdToCny === "number" && options.usdToCny > 0 ? options.usdToCny : 6.7
    const holidays = new Set<string>(
      Array.isArray(options.holidays)
        ? options.holidays.filter((item: unknown): item is string => typeof item === "string")
        : [],
    )
    const costOptions: CostOptions = { pricing, usdToCny }
    const summaryConfig: SummaryConfig = { pricing, usdToCny, holidays }

    const [summary, setSummary] = context.storage.memory("cost-summary-v2", {
      initial: {
        today: null as DayCost | null,
        week: null as WeekCost | null,
        updatedAt: 0,
        loading: false,
      },
    })
    const [statusline, setStatusline] = context.storage.memory("ds-usage-statusline", {
      initial: { enabled: options.statusline !== false },
    })
    const [shellState, setShellState] = context.storage.memory("ds-usage-shells", {
      initial: { sessionID: "", count: 0 },
    })

    let disposeFooter: (() => void) | undefined
    const enableFooter = () => {
      if (disposeFooter) return
      disposeFooter = context.ui.slot({
        replace: "prompt.footer",
        render: (input) => (
          <box width="100%" height={1} flexDirection="row">
            <UsageStatus
              sessionID={input.sessionID}
              minTokens={minTokens}
              pricing={pricing}
              currency={currency}
              usdToCny={usdToCny}
              today={summary.today}
              shells={shellState}
            />
          </box>
        ),
      })
    }
    const disableFooter = () => {
      disposeFooter?.()
      disposeFooter = undefined
    }
    if (statusline.enabled) enableFooter()

    /**
     * Completed Beijing days are immutable enough to cache. Only today is
     * recomputed on every refresh; the previous day is invalidated once when
     * the date rolls over so late messages are picked up.
     */
    const dayCache = new Map<string, DayCost>()
    let lastTodayKey = ""
    let todayDayInFlight: Promise<DayCost> | undefined

    const getDay = (dayStart: number): Promise<DayCost> => {
      const currentTodayStart = beijingDayStart(Date.now())
      const currentTodayKey = beijingDateKey(currentTodayStart)
      if (lastTodayKey && lastTodayKey !== currentTodayKey) {
        dayCache.delete(lastTodayKey)
        todayDayInFlight = undefined
      }
      lastTodayKey = currentTodayKey

      const key = beijingDateKey(dayStart)
      if (key !== currentTodayKey) {
        const cached = dayCache.get(key)
        if (cached) return Promise.resolve(cached)
      } else if (todayDayInFlight) {
        return todayDayInFlight
      }

      const run = daySummary(context, dayStart, summaryConfig)
        .then((day) => {
          dayCache.set(day.date, day)
          const cutoff = beijingDateKey(beijingDayStart(Date.now()) - 30 * DAY)
          for (const cachedKey of dayCache.keys()) {
            if (cachedKey < cutoff) dayCache.delete(cachedKey)
          }
          return day
        })
        .finally(() => {
          if (key === currentTodayKey) todayDayInFlight = undefined
        })
      if (key === currentTodayKey) todayDayInFlight = run
      return run
    }

    let todayBusy: Promise<void> | undefined
    let weekBusy: Promise<void> | undefined
    let shellBusy: Promise<void> | undefined
    let disposed = false

    const refreshShells = (): Promise<void> => {
      if (!statusline.enabled) return Promise.resolve()
      if (shellBusy) return shellBusy
      const sessionID = currentSessionID(context)
      if (!sessionID) return Promise.resolve()
      const run = (async () => {
        const response = (await context.client.shell.list()) as unknown as { data?: Array<{ status?: string; metadata?: { sessionID?: string } }> } | Array<{
          status?: string
          metadata?: { sessionID?: string }
        }>
        const data = Array.isArray(response) ? response : response?.data ?? []
        const count = data.filter(
          (shell) => shell.status === "running" && shell.metadata?.sessionID === sessionID,
        ).length
        if (disposed) return
        setShellState((draft) => {
          draft.sessionID = sessionID
          draft.count = count
        })
      })()
        .catch(() => {})
        .finally(() => {
          shellBusy = undefined
        })
      shellBusy = run
      return run
    }
    let dialogOpen = false

    const ACTIVE_WINDOW = 2 * 60_000
    const TODAY_ACTIVE_MIN = 60_000
    const TODAY_IDLE_MIN = 5 * 60_000
    const WEEK_ACTIVE_MIN = 5 * 60_000
    const WEEK_IDLE_MIN = 15 * 60_000
    let lastUsageAt = 0
    let lastTodayRefresh = 0
    let lastWeekRefresh = 0

    const refreshToday = (): Promise<void> => {
      if (todayBusy) return todayBusy
      lastTodayRefresh = Date.now()
      const run = (async () => {
        const today = await getDay(beijingDayStart(Date.now()))
        if (disposed) return
        setSummary((draft) => {
          draft.today = today
          draft.updatedAt = Date.now()
        })
      })()
        .catch(() => {})
        .finally(() => {
          todayBusy = undefined
        })
      todayBusy = run
      return run
    }

    const refreshWeek = (): Promise<void> => {
      if (weekBusy) return weekBusy
      lastWeekRefresh = Date.now()
      const run = (async () => {
        setSummary((draft) => {
          draft.loading = true
        })
        const result = await weekSummary(context, getDay)
        if (disposed) return
        setSummary((draft) => {
          draft.today = result.today
          draft.week = result.week
          draft.updatedAt = Date.now()
          draft.loading = false
        })
      })()
        .catch(() => {
          if (disposed) return
          setSummary((draft) => {
            draft.loading = false
          })
        })
        .finally(() => {
          weekBusy = undefined
        })
      weekBusy = run
      return run
    }

    let todayTimer: ReturnType<typeof setTimeout> | undefined
    let weekTimer: ReturnType<typeof setTimeout> | undefined
    const scheduleToday = (delay = 3_000) => {
      if (todayTimer) clearTimeout(todayTimer)
      todayTimer = setTimeout(() => {
        todayTimer = undefined
        void refreshToday()
      }, delay)
    }
    const scheduleWeek = (delay = 30_000) => {
      if (weekTimer) clearTimeout(weekTimer)
      weekTimer = setTimeout(() => {
        weekTimer = undefined
        void refreshWeek()
      }, delay)
    }

    const stopUsage = context.data.listen(({ details }) => {
      if (details.type === "session.usage.updated") {
        lastUsageAt = Date.now()
        scheduleToday()
        scheduleWeek()
        void refreshShells()
      } else if (details.type.startsWith("shell.")) {
        void refreshShells()
      }
    })
    const shellInterval = setInterval(() => void refreshShells(), 10_000)
    const todayInterval = setInterval(() => {
      const active = Date.now() - lastUsageAt < ACTIVE_WINDOW
      const minimum = active ? TODAY_ACTIVE_MIN : TODAY_IDLE_MIN
      if (Date.now() - lastTodayRefresh >= minimum) void refreshToday()
    }, 60_000)
    const weekInterval = setInterval(() => {
      const active = Date.now() - lastUsageAt < ACTIVE_WINDOW
      const minimum = active ? WEEK_ACTIVE_MIN : WEEK_IDLE_MIN
      if (Date.now() - lastWeekRefresh >= minimum) void refreshWeek()
    }, 300_000)

    // Model display names ("DeepSeek V4.1 Flash 1017") are needed to match the
    // deepseek + v4.1 + flash rule even when the model id is just "deepseek-flash".
    const modelsReady = context.data.location.model.sync(context.location).catch(() => {})
    void refreshShells()
    void modelsReady.then(() => {
      void refreshToday()
      void refreshWeek()
    })

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "ds-usage",
          title: "DeepSeek usage",
          description: "Cache hit rate and official DeepSeek cost. Usage: /ds-usage footer-on|footer-off|dialog",
          group: "Session",
          palette: true,
          slash: { name: "ds-usage", arguments: true },
          run: async (input) => {
            const arg = (input ?? "").trim().toLowerCase()
            if (arg === "footer-on" || arg === "footer-off") {
              const enabled = arg === "footer-on"
              setStatusline((draft) => {
                draft.enabled = enabled
              })
              if (enabled) enableFooter()
              else disableFooter()
              context.ui.toast.show({
                message: `ds-usage footer ${enabled ? "on" : "off"}`,
                variant: "info",
              })
              if (enabled) {
                void refreshToday()
                void refreshShells()
              }
              return
            }
            if (arg && arg !== "dialog") {
              context.ui.toast.show({
                message: "Usage: /ds-usage footer-on|footer-off|dialog",
                variant: "warning",
              })
              return
            }

            const sessionID = currentSessionID(context)
            if (!sessionID) {
              context.ui.toast.show({ message: "Open a session first", variant: "warning" })
              return
            }
            const session = context.data.session.get(sessionID)
            const total = stats(session?.tokens)
            if (!session || !total) {
              context.ui.toast.show({ message: "No prompt cache data in this session yet", variant: "info" })
              return
            }
            context.ui.toast.show({
              message: "统计今天和近 7 天费用…",
              variant: "info",
              duration: 2_500,
            })
            await refreshWeek()

            const last = lastStep(context, sessionID)
            const cost = computeCost(context, session, sessionID, costOptions)
            const sessionToday = computeTodayCost(context, session, sessionID, costOptions)
            const today = summary.today
            const week = summary.week

            const yuan = (value: number) => `¥${(value > 0 ? value : 0).toFixed(2)}`
            const zero: CostBreakdown = {
              cny: 0,
              usd: 0,
              apiCny: 0,
              apiUsd: 0,
              freeCny: 0,
              freeUsd: 0,
              distCny: 0,
              distUsd: 0,
              peakCny: 0,
              peakUsd: 0,
              offCny: 0,
              offUsd: 0,
              hit: 0,
              miss: 0,
              write: 0,
              out: 0,
            }

            const title: DialogLine = [
              { text: `ds-usage ${shortModelName(context, session.model)} · ` },
              {
                text: `7d average: ${week ? yuan(week.cny / 7) : "—"}`,
                bold: true,
              },
            ]
            const lines: DialogLine[] = [title, "=".repeat(57), "", "cache performance"]

            const perfHeader =
              "scope".padEnd(10) +
              "hit%".padStart(7) +
              "cached".padStart(10) +
              "fresh".padStart(9) +
              "write".padStart(7) +
              "total".padStart(7)
            const perfRow = (
              scope: string,
              hit: string,
              cached: string,
              fresh: string,
              write: string,
              totalTokens: string,
            ) =>
              scope.padEnd(10) +
              hit.padStart(7) +
              cached.padStart(10) +
              fresh.padStart(9) +
              write.padStart(7) +
              totalTokens.padStart(7)

            lines.push(perfHeader)
            lines.push(
              perfRow(
                "session",
                formatPercent(total.hit),
                formatTokenShort(total.read),
                formatTokenShort(total.fresh),
                formatTokenShort(total.write),
                formatTokenShort(total.prompt),
              ),
            )
            if (last) {
              lines.push(
                perfRow(
                  "last req",
                  formatPercent(last.hit),
                  formatTokenShort(last.read),
                  formatTokenShort(last.fresh),
                  formatTokenShort(last.write),
                  formatTokenShort(last.read + last.fresh + last.write),
                ),
              )
            } else {
              lines.push(perfRow("last req", "-", "-", "-", "-", "-"))
            }

            lines.push("", "cost breakdown")
            const costHeader =
              "period".padEnd(10) +
              "total".padStart(8) +
              "api".padStart(8) +
              "free".padStart(8) +
              "dist".padStart(8) +
              "hit/steps".padStart(15)
            const costRow = (
              period: string,
              c: Pick<CostBreakdown, "cny" | "apiCny" | "freeCny" | "distCny">,
              hitSteps: string,
            ) =>
              period.padEnd(10) +
              yuan(c.cny).padStart(8) +
              yuan(c.apiCny).padStart(8) +
              yuan(c.freeCny).padStart(8) +
              yuan(c.distCny).padStart(8) +
              hitSteps.padStart(15)

            lines.push(costHeader)
            lines.push(costRow("session", cost, "-"))
            lines.push(
              costRow(
                "sess today",
                sessionToday,
                sessionToday.steps > 0
                  ? `${formatPercent(hitRate(sessionToday.hit, sessionToday.miss, sessionToday.write))} / ${sessionToday.steps.toLocaleString("en-US")}`
                  : "-",
              ),
            )
            lines.push(
              costRow(
                "today",
                today ?? zero,
                today
                  ? `${formatPercent(today.hitRate)} / ${today.steps.toLocaleString("en-US")}`
                  : "-",
              ),
            )
            if (week) {
              const hitSteps = `${formatPercent(week.hitRate)} / ${week.steps.toLocaleString("en-US")}`
              lines.push([
                { text: "7 days".padEnd(10) + yuan(week.cny).padStart(8), bold: true },
                {
                  text:
                    yuan(week.apiCny).padStart(8) +
                    yuan(week.freeCny).padStart(8) +
                    yuan(week.distCny).padStart(8) +
                    hitSteps.padStart(15),
                },
              ])
              lines.push(
                `  └─ peak/off-peak: ${yuan(week.peakCny)}/${yuan(week.offCny)} · ` +
                  `${week.sessions} sess/${week.subagents} subagents`,
              )
            } else {
              lines.push(costRow("7 days", zero, "-"))
            }

            lines.push("", "7-day breakdown")
            if (week) {
              const latest = [...week.days].reverse()
              const left = latest.slice(0, 4)
              const right = latest.slice(4)
              const cell = (day: DayCost) =>
                `${day.date.slice(5)} ${yuan(day.cny).padEnd(6)} ` +
                `${formatPercent(day.hitRate).padStart(5)} ` +
                `${day.steps.toLocaleString("en-US").padStart(6)}`
              for (let index = 0; index < Math.max(left.length, right.length); index++) {
                const l = left[index] ? cell(left[index]) : ""
                const r = right[index] ? cell(right[index]) : ""
                lines.push(r ? `${l} │ ${r}` : l)
              }
            } else {
              lines.push("  统计中…")
            }

            lines.push("", "notes")
            lines.push("• ¥/1m: off 0.02/1/4 · peak 0.04/2/8")
            lines.push("• peak 09-12,14-18 cst (wknd/holidays off)")
            lines.push("• api deepseek · free \"free\"/opencode · dist plans")
            lines.push("• total = api + dist; free 单列不计入 total")
            lines.push("• hit read/(in+read+write)")

            context.ui.dialog.clear()
            dialogOpen = false
            context.ui.dialog.set({ size: "xlarge", centered: true })
            dialogOpen = true
            context.ui.dialog.show(
              () => <UsageDialog lines={lines} />,
              () => {
                dialogOpen = false
              },
            )
          },
        },
      ],
    }))

    return () => {
      disposed = true
      if (dialogOpen) {
        context.ui.dialog.clear()
        dialogOpen = false
      }
      disableFooter()
      stopUsage()
      if (todayTimer) clearTimeout(todayTimer)
      if (weekTimer) clearTimeout(weekTimer)
      clearInterval(todayInterval)
      clearInterval(weekInterval)
      clearInterval(shellInterval)
    }
  },
})
