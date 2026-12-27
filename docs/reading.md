# Reading files

`@blamnetwork/datamine/reading` reads text reports and binary datamine files, from the games or from this package. It imports no `node:` module and uses neither `Buffer` nor `process`, so it runs in a browser too. Datamine Explorer is built on it.

- [What is this file?](#what-is-this-file)
- [Text logs](#text-logs)
- [Datamine files](#datamine-files)
- [The log entry](#the-log-entry)
- [Writing files back](#writing-files-back)

## What is this file?

```ts
import { log_detect_format } from "@blamnetwork/datamine/reading";

const format = log_detect_format("debug.txt", head_bytes);
```

`log_detect_format` takes the file name and the first bytes of the file. 64 KiB is plenty. It returns one of these, or `undefined` for a file it doesn't know:

| Format | What it is |
| --- | --- |
| `halo3_style_log` | A text report of Halo 3 or Halo: Reach, or one this package wrote for layouts `"1.1"` and `"2.1"`. |
| `destiny_style_log` | A text report of Destiny, or one this package wrote for layout `"3.1"`. |
| `halo2_style_log` | A text report of Halo 2, or one this package wrote for layout `"halo2"`. |
| `datamine_text` | A text export of a datamine file. |
| `html_log` | A text report of any of these styles wrapped in HTML, as the `debug.html` of Halo 2's PC tools of 2007. |
| `datamine_binary` | A binary datamine file of any layout: `.datamine`, or Halo 2's `.dmd`. |
| `datamine_upload` | The zip of an upload, holding one datamine file. |

- It goes by the contents. The file name only decides when the bytes can't, for a `.datamine` or `.dmd` file whose start is cut off.
- `k_log_text_formats` lists the line styles. `c_log_text_parser` reads those, and `html_log`.
- `k_log_source_format_names` has a display name for each format.

## Text logs

```ts
import { c_log_text_parser } from "@blamnetwork/datamine/reading";

const parser = new c_log_text_parser(format);
const entries = [];
for await (const chunk of stream) {   // chunks of text
  entries.push(...parser.push(chunk));
}
entries.push(...parser.finish());
```

- The parser takes text in chunks of any size. It keeps a partial last line for the next `push`.
- Leave the format out and the parser works it out from the first lines. `parser.format` says what it found.
- A line that doesn't open with a date continues the entry before it. So an entry is only returned once the next one starts, or on `finish()`.
- Each banner becomes a session row. A report that several runs appended to has one per run. `parser.banner_version` is the version line of the first one.

In a Halo 2 report only the network events, the lines with `NET`, have a level and categories. Every other line is a date and a text.

### HTML reports

Halo 2's PC tools of 2007 write their reports as HTML, not as text. The parser reads these the same way, with no format or with `"html_log"`:

- An HTML report is a text log with a wrapping: a head before each banner, `<br>` where a line ends, and `&#x...;` for a character that isn't ASCII. The parser takes the wrapping off and reads what is left, in whatever line style it is.
- `parser.is_html` says whether the text was HTML. `parser.format` is the line style inside, such as `halo2_style_log`.
- An entry's `raw` and `line` are of the text inside, not of the HTML. The tools write a whole run on one line of the file.
- The parser sees HTML by the `<HTML>` the file opens with. For a report whose start was cut off, pass `"html_log"`. `log_detect_format` knows such a file by its `<br>` tags.
- `log_html_report_text(html)` gives the text inside a whole report. `c_log_html_decoder` does the same a chunk at a time.

## Datamine files

```ts
import {
  log_entries_from_datamine,
  read_datamine_file,
  read_datamine_upload,
} from "@blamnetwork/datamine/reading";

const file = read_datamine_file(bytes);            // a .datamine or .dmd file
const upload = read_datamine_upload(zip_bytes);    // the zip of an upload

console.log(file.header.layout, file.header.sessionid, file.records.length);
const entries = log_entries_from_datamine(file);
```

- `file.header` has the layout, byte order, session id, build, system id and title.
- `file.records` are the records in file order. A record is an `event`, or in layout `"3.1"` a `definition` or an `occurrence`.
- `file.truncated_at` is the offset of the first record that could not be read. It is `undefined` for a file that parsed to its end. Everything before it is still returned.
- `log_entries_from_datamine` gives one session row for the header, then one entry per event or occurrence.

### A piece at a time

`read_datamine_file` wants the whole file. For a large file, or one that is still growing, use the reader:

```ts
import {
  c_datamine_file_reader,
  k_data_mine_header_maximum_size,
  log_entry_from_datamine,
} from "@blamnetwork/datamine/reading";

// The header is always within the first k_data_mine_header_maximum_size bytes.
const reader = new c_datamine_file_reader(head_bytes);
let offset = reader.header_size;

const read = reader.read(chunk_bytes);    // bytes of the file from `offset` on
for (const { item, offset: at, size } of read.records) {
  const entry = log_entry_from_datamine(item, 0, reader.header.layout);
}
offset += read.end;
```

- `read()` takes any run of bytes that begins on a record boundary, and reads as many whole records as it holds.
- `read.end` is where it stopped, and `read.stop` says why:

  | `stop` | Meaning |
  | --- | --- |
  | `"end"` | Every byte was read. |
  | `"partial"` | The bytes end inside a record. `read.need` is how long that record says it is; read again from `end` with at least that much. |
  | `"malformed"` | What is at `end` is not a record. |

- Each record comes with its `offset` and `size` in the bytes you passed. Keep them, and you can read that record again later on its own.
- The reader remembers what a record needs from earlier ones (the definitions of layout `"3.1"`), so the pieces don't have to arrive in one call.
- `log_entry_from_datamine` returns `undefined` for a definition, which is not an event.

### Layout "halo2"

Halo 2's records are C structs, not named events. They are read into the same record shape as the later layouts:

- A network event has its level as the `priority` and its text as the `event_name`.
- Any other record keeps its event name, such as `_event_map_loaded`, and has the struct's fields as parameters. As a log entry its text reads `map_loaded: map=scenarios\multi\lockout\lockout`, and it has no level.

The exact mapping is in [File formats](file-formats.md#layout-halo2).

## The log entry

Text and binary files give the same `s_log_entry`:

| Field | |
| --- | --- |
| `kind` | `"session"` for a banner or a file header; left out for an event. |
| `ordinal` | Position in the file, from 0. |
| `date`, `date_text` | The date, and the date as the file wrote it. |
| `level`, `level_text` | The level, and the severity as the file wrote it (`"WARNING"`, `"error"`, `"Unknown (63)"`). `level` is left out when the file gives none. |
| `categories`, `category_path` | `["networking", "session"]` and `"networking:session"`. |
| `message` | The text after the category prefix. |
| `text` | The whole text, prefix included. |
| `context` | The context column, where the line has one. |
| `event_index`, `game_time`, `frame_index`, `thread_id`, `custom_prefix` | The other columns, where the file has them. |
| `parameters` | The parameters of a datamine record. |
| `definition_id` | The definition of a `"3.1"` occurrence. |
| `line`, `raw` | Text logs only: the line the entry starts on, from 1, and its original lines. |
| `session` | On a session row: its number, its version and, for a datamine file, the session id. |

`log_session_info_build(file_name, format, entries)` sums a file up: counts per level and per category, the time range and the session id.

## Writing files back

- `encode_datamine_file(file)` turns what `read_datamine_file` returned back into bytes. For layouts `"1.1"` to `"3.1"` the result is the same file, byte for byte. A `"halo2"` file comes back equal field for field: the game leaves a pointer and padding in each record, and those bytes are not kept.
- `format_event_for_log`, `format_console_line` and `build_banner` write log lines and banners that the parser reads. They take the layout, `"3.1"` by default. They are in the browser entry too, so a tool can write files without the event system.
