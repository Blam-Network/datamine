# Event logs

How to raise events, where they go, and every option of `events_initialize`.

- [Raising events](#raising-events)
- [Levels](#levels)
- [Categories](#categories)
- [Report files](#report-files)
- [Line style](#line-style)
- [Contexts, listeners, sinks and providers](#contexts-listeners-sinks-and-providers)
- [Spam suppression](#spam-suppression)
- [Console commands](#console-commands)
- [Options](#options)

## Raising events

```ts
import {
  e_event_level,
  event,
  event_error,
  event_warning,
  events_dispose,
  events_initialize,
} from "@blamnetwork/datamine";

events_initialize({ root: "./logs" });

event_warning("networking:session: join %s failed %d", "someone", 5);
event_error("ui:menu: missing screen %s", "settings");
event(e_event_level.status, "audio: %d voices playing", 12);

events_dispose();
```

- `event(level, format, ...args)` takes the level as an argument. `event_verbose`, `event_status`, `event_message`, `event_warning`, `event_error` and `event_critical` are shorthands.
- The category is the start of the format string: segments of `[A-Za-z0-9_-]`, each followed by a colon, up to eight deep. `"networking:session: join failed"` is in the category `networking:session:`.
- Arguments are printf style: `%s`, `%d` (32 bit), `%I64d` (64 bit), `%f` and so on.
- An event can go to four places: the console, the log files, the datamine and the live server. Its level and its category decide which.

## Levels

| Level | Name | Use it for |
| --- | --- | --- |
| 0 | `verbose` | Everything about how a system works, in as much detail as you like. |
| 1 | `status` | Notable events that, read together, let someone follow what a system is doing. |
| 2 | `message` | A significant change in a system's state. |
| 3 | `warning` | Something unusual that was expected to happen sometimes and was handled safely. It can happen in a shipping build, but it is still worth knowing about. Content cleaned up or fixed during import also belongs here. |
| 4 | `error` | A failure that was handled safely but should never happen in a shipping build. Content that cannot load, loads at a high performance cost, or stops a tool from finishing also belongs here. |
| 5 | `critical` | A massive failure that does not crash, but can only be recovered from with drastic measures and should never happen in a shipping build. |

- Levels are `e_event_level` (0 to 5). They are also exported under Bungie's names: `_event_verbose`, `_event_status`, `_event_message`, `_event_warning`, `_event_error` and `_event_critical`.
- `k_event_level_none` turns a level off.
- `event_level_from_name("warning" | "none" | "disable" | "3")` turns a level name from a script into a level.

An event is shown, logged or recorded when its level is at or above the matching level of its category. There are five such levels per category: display (the console), log (the files), remote log (the datamine), debugger break and halt. A category nobody configured uses the global levels, which all start at `error`. Change where they start with `initial_levels`:

```ts
events_initialize({
  root: "./logs",
  initial_levels: { display: e_event_level.warning, log: e_event_level.verbose },
});
```

## Categories

No categories ship with the package. You provide the table:

```ts
import {
  e_event_level,
  events_initialize,
  k_event_level_none,
  type s_event_category_default_configuration,
} from "@blamnetwork/datamine";

const categories: s_event_category_default_configuration[] = [
  {
    name: "networking:",
    display_level: k_event_level_none,
    display_color: { red: 1, green: 0.4, blue: 0.7 },
    log_level: e_event_level.message,
    log_name: "networking_debug.txt",
    log_format: "netbuf",
    remote_log_level: e_event_level.message,
  },
  // No log_name: lines go to networking_debug.txt, inherited from networking:.
  {
    name: "networking:spawning:",
    display_level: k_event_level_none,
    display_color: { red: 1, green: 0.4, blue: 0.7 },
    log_level: e_event_level.message,
    remote_log_level: k_event_level_none,
  },
];

events_initialize({ root: "./logs", categories });
```

How the table applies:

- Entries apply in order, each to its own category only.
- A category created later, by a later entry or at runtime, starts as a copy of its parent at that moment.
- An entry without `log_name` keeps the file its parent handed down.
- `log_format: "netbuf"` adds the session clock columns to that category's own file. See [Line style](#line-style).
- A category name needs its trailing colon, as in `"networking:"`. The empty name is the root, which applies to every category.

## Report files

The files go in `<root>/reports/`, plus any `log_name` your categories give. Each file is opened on first use and starts with a banner, so a file that is appended to holds one banner per run. Lines end in CRLF.

| Option | File | Takes | Default |
| --- | --- | --- | --- |
| (always) | `debug.txt` | events at or above the global log level | |
| `debug_log_includes_unfiled` | `debug.txt` | also the events of categories that have no file of their own | `false` |
| `full_log` | `debug_full.txt` | every event that is logged | `true` |
| `datamine_log` | `debug_datamine.txt` | events sent to the datamine | `false` |
| `uncategorized_log` | `debug_spam.txt` | events without a category prefix | `false` |
| `root_debug_log` | `<root>/debug.txt` | the same as `debug.txt`, in the root, recreated on every start | `false` |

More about the files:

- `separate_session_reports: true` puts each run in its own folder, `<root>/reports/<YYYYMMDD_HHMMSS>[_<session_suffix>]/`, such as `20261016_120005_pc_web-tiger`. The suffix is the `session_suffix` option, and is left off when there is none.
- `append` (default `true`) keeps adding to the files of earlier runs. With `false`, each file is recreated the first time the process writes to it.
- `trim_bytes` cuts an appended file to its last `trim_bytes` bytes when it is first opened. Zero, the default, never trims.
- `write_mode: "cached"` buffers lines and writes them in batches. The default, `"immediate"`, writes each line as it arrives.
- `write_files: false` writes no files at all. The console, listeners and the live server still work.
- `event_logs_snapshot()` copies every file into `<root>/error_snapshot/`.

### HTML reports

`html: true` writes every report file as HTML, the way Halo 2's PC tools of 2007 write theirs. A browser shows such a file as it is, and [the reader](reading.md#html-reports) reads it as it reads the text.

- Each file is named `.html` where it would be named `.txt`: `debug.html`, `debug_full.html`, and `networking_debug.html` for a category whose `log_name` is `networking_debug.txt`.
- The lines are those of the `layout`, whichever it is. Only the wrapping is added: a head before the banner, `<br>` where a line ends, and `&#x...;` for a character that isn't ASCII.
- Nothing else is escaped, as in the tools' reports. A `<` or a `&` in an event's text is written as it is.
- A report is ended with `</HTML>` by `events_dispose()` and when the process exits. A run that appends to the file starts a new report after it.
- `thrown_away_events.txt` stays a text file.

The format is in [File formats](file-formats.md#html-reports).

## Line style

The `layout` option picks the game whose lines are written. It is the same option the datamine takes, and the default is `"3.1"`:

| `layout` | Line style |
| --- | --- |
| `"3.1"` | Destiny |
| `"1.1"`, `"2.1"` | Halo 3 |
| `"halo2"` | Halo 2 |

```
Destiny
10/16/2026 00:53:27.067 g00025637 0000ABCD message  networking: request started

Halo 3
10.16.26 00:53:27.067 0000061 g025637 f0092363  message networking: request started [(job)A]

Halo 2
10.16.26 00:53:27.067  NET message                                       g025637 f0092363 networking: request started
```

- Events and the datamine each take `layout` as their own option. They are not tied together, so pass the same value to both.
- `date_utc: true` writes UTC instead of local time.
- A category with `log_format: "netbuf"` gets three `hh:mm:ss.mmm` session clocks before the severity in its own file. This applies to Halo 3 lines only; Halo 2 lines always have the clocks.
- The console line is the level, the text, and ` (<context>)` when there is one. Destiny's shows the lower case level name, the others the upper case severity. A forced display shows as critical.

The columns of each style, and the banners, are in [File formats](file-formats.md#text-logs).

## Contexts, listeners, sinks and providers

- `event_context_run(type, description, fn)` tags every event raised inside `fn`. It uses `AsyncLocalStorage`, so concurrent requests keep their own context.
- `events_register_listener(categories, fn)` hands events to your own code.
- **Sinks** are where output goes: `display`, `debug_output`, `debugger_break` and `halt`. Pass them to `events_initialize`. A halt never exits the process; your sink decides what happens.
- **Providers** supply what a line needs from your program: `clock`, `game_time`, `frame_index`, `thread_id` and `network_session_clocks`. Without a `game_time` provider the game time column reads zero or is left blank, depending on the style.

## Spam suppression

There are two separate mechanisms:

- **The per-category filter**, `spam_mode`. With the default, `"console_only"`, a category that repeats the same text stops printing on the console but is still logged. `"faithful"` drops those events from every output, as the games do. `"disabled"` suppresses nothing.
- **The console limiter**, `console_spam_limit`. Past 5 console lines in about 10 seconds, lines below critical only go to debug output. The notice it shows points at `debug.txt`, so the notice is left out when there is no such file.

## Console commands

The games drive events and datamine from HaloScript. This package has no script engine; the same commands are plain functions.

Each setter prints what it did on the display sink, as the console commands do. `command_echo: false` turns that off.

| Function | What it does |
| --- | --- |
| `events_enabled(enable)` | Turns all events on or off. |
| `events_disable_suppression(enable)` | Ignores per-event console suppression. |
| `events_spam_suppression_enable(enable)` | Turns spam suppression on or off: both the per-category filter and the console limiter. |
| `event_set_display_level_global(level)` | Lowest level shown on the console for categories without their own. |
| `event_set_log_level_global(level)` | Lowest level written to the log files for categories without their own. |
| `event_set_remote_log_level_global(level)` | Lowest level sent to the datamine for categories without their own. |
| `event_set_debugger_break_level_global(level)` | Lowest level that calls the debugger break sink. |
| `event_set_display_level_by_name(name, level)` | Console level for a category and its children. |
| `event_set_force_display_level_by_name(name, level)` | Level from which a category always shows on the console, even when suppressed. |
| `event_set_log_level_by_name(name, level)` | Log level for a category and its children. |
| `event_set_remote_log_level_by_name(name, level)` | Datamine level for a category and its children. |
| `event_set_debugger_break_level_by_name(name, level)` | Debugger break level for a category and its children. |
| `event_set_halt_level_by_name(name, level)` | Halt level for a category and its children. |
| `event_dump_categories(name)` | Lists a category and its children with their levels. |
| `event_logs_snapshot()` | Copies the current log files into the error snapshot folder. |
| `event_logs_flush()` | Writes out any buffered log lines. |

The datamine has commands of its own, see [Datamine](datamine.md#console-commands).

## Options

`events_initialize` takes `root` and these options. Leave one out and you get its default.

| Option | Default | |
| --- | --- | --- |
| `name` | none | shown in the live server's hello |
| `version_string` | `"blamnet events"` | the banner's version line |
| `categories` | `[]` | the category table |
| `initial_levels` | `{ display: error, log: error, remote_log: error }` | global levels at start |
| `spam_mode` | `"console_only"` | `"console_only"`, `"faithful"` or `"disabled"` |
| `console_spam_limit` | `true` | the console limiter |
| `command_echo` | `true` | setters print what they did on the display sink |
| `text_encoding` | `"utf8"` | `"utf8"` or `"latin1"` |
| `write_mode` | `"immediate"` | `"immediate"` or `"cached"` |
| `layout` | `"3.1"` | the [line style](#line-style) |
| `date_utc` | `false` | local time |
| `write_files` | `true` | `false` writes nothing and ignores `root` |
| `html` | `false` | `true` writes the report files as [HTML](#html-reports) |
| `separate_session_reports` | `false` | everything in `<root>/reports/` |
| `session_suffix` | none | |
| `debug_log_includes_unfiled` | `false` | level alone decides `debug.txt` |
| `full_log` | `true` | `debug_full.txt` |
| `datamine_log` | `false` | `debug_datamine.txt` |
| `uncategorized_log` | `false` | `debug_spam.txt` |
| `root_debug_log` | `false` | an extra `debug.txt` in the root |
| `append` | `true` | |
| `trim_bytes` | `0` | never trim |
| `install_exit_flush` | `true` | flush when the process exits, and end the HTML reports |
| `sinks`, `providers`, `remote_log` | none | callbacks |
