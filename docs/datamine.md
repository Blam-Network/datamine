# Datamine

How to record events into binary datamine files and upload them, and every option of `data_mine_initialize`.

- [Recording](#recording)
- [Datamine files](#datamine-files)
- [Uploading](#uploading)
- [What the layout decides](#what-the-layout-decides)
- [Console commands](#console-commands)
- [Options](#options)

## Recording

```ts
import {
  c_datamine,
  data_mine_dispose,
  data_mine_initialize,
  e_event_level,
} from "@blamnetwork/datamine";

data_mine_initialize({ root: "./logs", title: "my_app", enabled: true });

const record = new c_datamine(e_event_level.message, "players:joined", ["players"]);
record.add_long("count", 4);
record.add_string("name", "someone");
record.commit();

data_mine_dispose();
```

A record has a priority, a name, categories and typed parameters (`long`, `int64`, `float` or `string`).

You rarely build one yourself. Once events and datamine are both initialized, any event at or above its category's datamine level (`remote_log_level`) becomes a record:

- its format string is the name;
- its level is the priority;
- its categories are the categories;
- its printf arguments are the parameters.

More:

- Datamine is off until you pass `enabled: true` or call `data_mine_enable(true)`.
- `using record = new c_datamine(...)` commits when the scope ends.
- `args_mode: "faithful"` reads printf arguments only the way the games do. The default, `"lenient"`, also takes flags and 64 bit specifiers the games skip.

## Datamine files

- Records are written to `<root>/<directory>/<name>.datamine`. `directory` defaults to `datamine`, and the name is 16 random hex digits.
- A file is closed and a new one started by `data_mine_flush()`, by `rotate_bytes` or `rotate_interval_ms`, and before each upload.
- `layout` picks the game whose file is written: `"halo2"` for Halo 2, `"1.1"` for Halo 3, `"2.1"` for Halo: Reach, `"3.1"` for Destiny. The default is `"3.1"`.
- Layout `"halo2"` writes `.dmd` files named `<session id>_<n>.dmd`, as Halo 2 does.

The bytes of each layout are in [File formats](file-formats.md#datamine-files).

## Uploading

```ts
data_mine_initialize({
  root: "./logs",
  enabled: true,
  build_string: "00001.26.10.17.0000.release",
  build_number: 1,
  endpoint: { host: "example.com", port: 32556, path: "/ticket_drop", ssl: true },
});

const { uploaded, failed } = await data_mine_upload();
```

What an upload does:

1. It closes the current file and starts a new one.
2. It zips each finished file into a single entry named `compressed.dat`.
3. It posts each zip as `multipart/form-data` with the boundary `BUNGIEr0x0rz`.
4. It deletes each file the server accepted. A file that failed stays on disk for the next upload.

Rules:

- Only a tracked build uploads. With the default `build_number` of -1, `data_mine_upload()` rejects and `upload_interval_ms` starts no timer. The files are still written.
- Calls made during an upload share that upload.
- `data_mine_set_endpoint(endpoint)` changes the server later. `undefined` turns uploading off.
- `upload` changes the content type, file name, entry name, compression level, extra headers, retries and timeout.

How the request is sent:

| Option | Request |
| --- | --- |
| `http_version: "1.0"`, the default | The exact bytes the games send, over `net` or `tls`: `POST <path> HTTP/1.0`, no Host header and a lower case `Content-type`. |
| `http_version: "1.1"` | Through `fetch`. Use it for a server that needs a Host header, as most shared hosts do. |
| `transport` | Any `(request) => Promise<{ status, headers, body }>`. It replaces both of the above, and is handy for tests. |

What Destiny itself does, read from its PS4 build 39573 (April 2014):

- It posts to `dm-tiger.upload.deadorbit.net`, port 32556, path `/ticket_drop`.
- The request is `POST <path> HTTP/1.0` with `multipart/form-data` and the boundary `BUNGIEr0x0rz`, as in Halo.
- The file in the form is named `upload_temp_<console name>.zip`, and holds one entry, `compressed.dat`, deflated at level 3.
- The content type is `application/x-bungie-datamine`. A build that marks its datamine as coming from automation sends `application/x-bungie-datamine-automation` instead, so a server can keep test runs apart from players.
- Any status from 200 to 299 counts as accepted. The body is not looked at.
- It tries three times.

This package does the same for layout `"3.1"`. Set `automation: true` to mark your datamine as coming from automation: the upload then has the automation content type. The file in the form is named `upload_temp.zip`; set `upload.multipart_filename` for another name.

To take uploads on your own server, read the posted zip with `read_datamine_upload`, see [Reading files](reading.md#datamine-files). The content type of the posted file is `k_data_mine_upload_content_type`, or `k_data_mine_upload_content_type_automation` for a test run.

## What the layout decides

`layout` is one option, but it changes more than the file. None of the following is an option of its own. `data_mine_layout_behaviour(layout)` returns it as an object.

| | `"3.1"` | `"1.1"` and `"2.1"` | `"halo2"` |
| --- | --- | --- | --- |
| Log line style | Destiny | Halo 3 | Halo 2 |
| Console level text | lower case name | upper case severity | upper case severity |
| First event index | 0 | 1 | records have none |
| Event signature | keeps its trailing `", "` | drops it | records have none |
| Registered events | ids from 1, at most 0x2000 | none | none |
| Root category on bridged events | none | `"root"` | none |
| Parameters of bridged events | the printf arguments | session ids and timestamps, the context, then the arguments | the same; the sessions go in the record header |
| Session id | ends with `_000001` | no sequence | no sequence |
| File name | 16 hex digits `.datamine` | 16 hex digits `.datamine` | `<session id>_<n>.dmd` |
| Default byte order | big | big | little |
| Upload accepted when | status 200 to 299 | status 200 and the body `DONE` | status 200 and the body `DONE` |

A "bridged event" is an event that became a record, see [Recording](#recording).

## Console commands

The games drive datamine from HaloScript. Here the same commands are plain functions.

| Function | What it does |
| --- | --- |
| `data_mine_enable(enable)` | Turns datamine recording on or off. |
| `data_mine_flush()` | Closes the current datamine file and starts a new one. |
| `data_mine_upload()` | Uploads every finished datamine file. |
| `data_mine_insert(text)` | Records a plain text datamine entry. |
| `data_mine_set_endpoint(endpoint)` | Sets the datamine server, or turns uploading off. |

## Options

`data_mine_initialize` takes `root` and these options.

| Option | Default | |
| --- | --- | --- |
| `layout` | `"3.1"` | `"halo2"`, `"1.1"`, `"2.1"` or `"3.1"` |
| `byte_order` | `"big"`; `"little"` for `"halo2"` | `"big"` or `"little"` |
| `title` | `"datamine"` | the title in the header; the application name in `"3.1"` |
| `build_string` | `"untracked version"` | |
| `build_number` | `-1` | an untracked build: it writes files but never uploads |
| `automation` | `false` | marks the datamine as coming from an automated run; an upload says so in its content type |
| `header_extra` | none | `source_flag` and `version_minor`, where the layout has them |
| `directory` | `"datamine"` | under the root |
| `file_name` | see [Datamine files](#datamine-files) | `(rand, { index, session_id }) => string` |
| `text_encoding` | `"utf8"` | `"utf8"` or `"latin1"` |
| `args_mode` | `"lenient"` | `"lenient"` or `"faithful"` printf argument parsing |
| `enabled` | `false` | |
| `endpoint` | none | uploads are off without one |
| `http_version` | `"1.0"` | `"1.0"` or `"1.1"` |
| `transport` | none | replaces the HTTP client |
| `upload` | see below | |
| `rotate_bytes`, `rotate_interval_ms`, `upload_interval_ms` | none | |
| `session_id`, `system_id` | built from the start time and the machine | |
| `clock`, `rand`, `game_info`, `network_session_ids` | | providers |
| `install_exit_flush` | `true` | flush when the process exits |

`upload` defaults, the same for every layout:

| Option | Default |
| --- | --- |
| `content_type` | `"application/x-bungie-datamine"`; `"application/x-bungie-datamine-automation"` with `automation: true` |
| `multipart_filename` | `"upload_temp.zip"` |
| `entry_name` | `"compressed.dat"` |
| `compression_level` | `3` |
| `header_quoting` | `"plain"` |
| `extra_headers` | none |
| `retry_count` | `3` |
| `retry_delay_ms` | `0` |
| `timeout_ms` | 30 minutes |
