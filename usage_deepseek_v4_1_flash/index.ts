import { Plugin } from "@opencode/plugin"

/**
 * The statusline itself is a TUI-only plugin (./tui). This server-side
 * entrypoint exists so OpenCode's server plugin loader has a valid, JSX-free
 * module to load and does not try to evaluate the TUI source.
 */
export default Plugin.define({
  id: "neo.usage-deepseek-v4-1-flash.server",
  setup() {},
})
