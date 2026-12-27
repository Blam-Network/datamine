# Running in a browser

Bundlers that use the `browser` export condition (Vite, esbuild, webpack, a Tauri webview) get the browser entry when they import `@blamnetwork/datamine`. `@blamnetwork/datamine/events` is the same entry, for tools that ignore conditions.

It needs no polyfills: it imports no `node:` module and never reads the `Buffer` or `process` globals.

| In the browser entry | Node only |
| --- | --- |
| The event API, levels, categories, listeners and event contexts | `data_mine_initialize` and the rest of datamine file writing and upload |
| The line and banner formatters | The netdebug ids |
| Datamine records (`c_datamine`) | The live server |
| Everything in the [reader](reading.md) | The HTTP transport |

```ts
import {
  e_event_level,
  event_warning,
  events_initialize,
} from "@blamnetwork/datamine";

events_initialize({
  root: "",
  write_files: false,
  console_spam_limit: false,
  command_echo: false,
  initial_levels: { display: e_event_level.status },
  sinks: {
    display: (line, level) =>
      level >= e_event_level.error ? console.error(line) : console.info(line),
  },
});

event_warning("ide:files: %s is missing", "a.txt");
```

## Differences from Node

- `write_files` must be `false`. With it on, `events_initialize` throws `DatamineError`, because there is no file system.
- An event context only covers the synchronous part of its callback. On Node, contexts live in `AsyncLocalStorage` and follow awaits. In a browser, `event_context_run(..., async () => { await x; event_error(...) })` raises the event after the await without the context.
- The thread id is `providers.thread_id()`, or 0 when there is none.
- Nothing is flushed on exit.

## In Node

- The shared code loads the Node built-ins it uses (`node:fs`, `node:path`, `node:async_hooks`, `node:worker_threads`) through `process.getBuiltinModule`. That is why Node 20.16 or later is needed.
- Byte arrays the package returns, such as `encode_datamine_file`'s, are plain `Uint8Array`s in Node too. Wrap one in `Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)` for Buffer's methods.
