# @blamnetwork/datamine

Bungie's event logs and datamine files, for TypeScript. This package is a reimplementation of the event and datamine systems of Halo and Destiny: it reads their files, writes files the same way, uploads them and streams them live.

- **Events** are what Halo and Destiny call their logs. An event has a level (`verbose`, `status`, `message`, `warning`, `error` or `critical`), categories (such as `networking`, `audio` or `ui`) and a message. Halo modders will know them as the text files in the `reports/` folder of the Halo Editing Kits.
- **Datamine** is Bungie's larger system for gathering those events into binary `.datamine` files and uploading them to Bungie's servers. The server code is not public, but many Halo builds write `.datamine` files to disk. With this package you can read and write them, and build a server of your own for the uploads.

If you only want to look at logs or datamine files, use [Datamine Explorer](https://github.com/craftycodie/Datamine-Explorer). This package is for projects that want event logs and datamine of their own, or tools that read them.

## What it does

| | |
| --- | --- |
| [Read](#read-a-log-or-a-datamine-file) | Text reports and binary datamine files of every supported game become one kind of log entry. Runs in Node and in a browser. |
| [Write event logs](#write-event-logs) | Raise events with levels and categories, and get the same `reports/` files the games write. |
| [Record and upload datamine](#record-and-upload-datamine) | Events become records in a binary datamine file, which is zipped and posted to a server. |
| [Stream live](#stream-events-live) | Send events to Datamine Explorer as they happen. |

## Supported games

Bungie changed the datamine file from game to game. This package calls each version of the file a **layout**, and names it after the version number in the file's header. Halo 2's file has no version number, so its layout is called `halo2`.

| Game | Layout | Datamine file |
| --- | --- | --- |
| Halo 2 | `halo2` | `.dmd` |
| Halo 3 | `1.1` | `.datamine` |
| Halo: Reach | `2.1` | `.datamine` |
| Destiny | `3.1` | `.datamine` |

- **Reading:** the layout is detected from the file. You never say which game a file is from.
- **Writing:** the `layout` option picks the game. It decides the datamine file and how the log lines look. The default is `"3.1"`.

```ts
events_initialize({ root: "./logs", layout: "1.1" });       // Halo 3's log lines
data_mine_initialize({ root: "./logs", layout: "1.1" });    // Halo 3's datamine file
```

Only these versions are supported. We have no example of a file with any other version. If you have one, please [open an issue](https://github.com/Blam-Network/datamine/issues).

The details of each file are in [File formats](docs/file-formats.md), which also says [what has been checked against real files](docs/file-formats.md#what-has-been-checked).

## Install

```
npm install @blamnetwork/datamine
```

Node 20.16 or later. The package ships ESM and CommonJS builds.

| Import | What it has | Runs in |
| --- | --- | --- |
| `@blamnetwork/datamine` | Everything. | Node. A bundler that uses the `browser` condition gets the entry below instead. |
| `@blamnetwork/datamine/events` | Events, datamine records and the reader. No file system, no network. | Node and browsers |
| `@blamnetwork/datamine/reading` | The reader only. | Node and browsers |

## Read a log or a datamine file

```ts
import { readFileSync } from "node:fs";
import {
  c_log_text_parser,
  log_detect_format,
  log_entries_from_datamine,
  read_datamine_file,
  read_datamine_upload,
} from "@blamnetwork/datamine/reading";

const bytes = readFileSync("debug.txt");
const format = log_detect_format("debug.txt", bytes);

let entries;
if (format === "datamine_binary") {
  entries = log_entries_from_datamine(read_datamine_file(bytes));
} else if (format === "datamine_upload") {
  entries = log_entries_from_datamine(read_datamine_upload(bytes));
} else {
  const parser = new c_log_text_parser(format);
  entries = [...parser.push(bytes.toString("utf8")), ...parser.finish()];
}

for (const entry of entries) {
  console.log(entry.date, entry.level, entry.category_path, entry.message);
}
```

- `log_detect_format` tells the format from the first bytes of the file. You don't say which game a file is from.
- Text and binary files give the same `s_log_entry`, so the rest of your code handles one shape.
- The text parser takes its input in chunks of any size. `c_datamine_file_reader` does the same for binary files, so a file of any size can be read a piece at a time.

More in [Reading files](docs/reading.md).

## Write event logs

```ts
import {
  event_error,
  event_message,
  event_warning,
  events_dispose,
  events_initialize,
} from "@blamnetwork/datamine";

events_initialize({ root: "./logs" });

event_message("networking:session: %s joined", "someone");
event_warning("networking:session: join %s failed %d", "someone", 5);
event_error("ui:menu: missing screen %s", "settings");

events_dispose();
```

This writes `./logs/reports/debug.txt` and `debug_full.txt`, in Destiny's line style unless you pass a `layout`:

```
10/16/2026 00:53:27.067 g00000000 00000000 error    ui:menu: missing screen settings
```

- The categories are the start of the format string: `networking:session:` is the category `session` inside `networking`.
- Arguments are printf style: `%s`, `%d`, `%I64d`, `%f` and so on.
- Each category can have its own levels for the console, the log files and the datamine, and a log file of its own. You provide the category table; the package ships none.
- All levels start at `error`, so the `message` and `warning` above are not written until you lower a level with `initial_levels` or a category.

More in [Event logs](docs/events.md): categories, the report files, contexts, listeners, spam suppression and every option.

## Record and upload datamine

```ts
import {
  c_datamine,
  data_mine_dispose,
  data_mine_initialize,
  data_mine_upload,
  e_event_level,
} from "@blamnetwork/datamine";

data_mine_initialize({
  root: "./logs",
  title: "my_app",
  enabled: true,
  endpoint: { host: "example.com", port: 32556, path: "/ticket_drop", ssl: true },
});

// A record of your own.
const record = new c_datamine(e_event_level.message, "players:joined", ["players"]);
record.add_long("count", 4);
record.add_string("name", "someone");
record.commit();

const { uploaded, failed } = await data_mine_upload();

data_mine_dispose();
```

- You rarely build records yourself. Once events and datamine are both initialized, every event at or above its category's datamine level becomes a record.
- Records go to `./logs/datamine/<name>.datamine`. An upload zips each finished file and posts it the way the games do.
- Only a build with a `build_number` uploads. Without one the files are still written.

More in [Datamine](docs/datamine.md): records, files, uploading and every option.

## Stream events live

```ts
import { events_server_start, events_server_stop } from "@blamnetwork/datamine";

const { url } = await events_server_start({ port: 32557 });
// In Datamine Explorer: File > Connect, then the url.

await events_server_stop();
```

Datamine Explorer shows the events as they happen. A viewer that connects late gets the recent past first. More in [Live server](docs/live-server.md), which also has the protocol.

## Good to know

- There is one event system and one datamine system per process. They live on `globalThis`, so the ESM and CommonJS builds, and duplicate installs, share them.
- Calling `event()` before `events_initialize` does nothing. Initializing twice throws `DatamineError`.
- Each system flushes and closes in its `*_dispose`. Both also flush when the process exits, unless you pass `install_exit_flush: false`.
- Every option has a default and can be set on its own. There are no presets.
- The game's script commands for events and datamine (`event_set_log_level_global`, `data_mine_flush` and the rest) are plain functions here. See [Console commands](docs/events.md#console-commands).

## Documentation

| | |
| --- | --- |
| [Event logs](docs/events.md) | Raising events, levels, categories, report files, console commands, options. |
| [Datamine](docs/datamine.md) | Records, datamine files, uploading, what the layout decides, options. |
| [Reading files](docs/reading.md) | Format detection, the text parser, the binary reader, the log entry. |
| [File formats](docs/file-formats.md) | The binary layouts and the log line styles, byte by byte, and what is still unknown. |
| [Live server](docs/live-server.md) | Options and the protocol. |
| [Running in a browser](docs/browser.md) | What works there and what differs from Node. |

## Development

```
npm install
npm run validate    # lint, typecheck, build and test
```

`npm run release` validates, asks for the new version, and pushes the tag that publishes to npm.
