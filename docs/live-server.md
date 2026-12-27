# Live server

The live server sends every event that produced output to connected viewers as it happens. Datamine Explorer connects to it with File > Connect.

## Running it

```ts
import { events_server_start, events_server_stop } from "@blamnetwork/datamine";

const { url } = await events_server_start({ port: 32557 });   // port 0 picks a free one

await events_server_stop();
```

To serve it from an existing Node http or Express server, mount `events_server_handler(options)` there. It answers only its own routes, under `/datamine`.

It uses Server-Sent Events over plain `node:http`. A viewer that connects late gets the recent past first.

| Option | Default | |
| --- | --- | --- |
| `host` | `127.0.0.1` | |
| `port` | | `0` picks a free port |
| `path_prefix` | `/datamine` | |
| `backlog` | 10000 | entries kept for viewers that connect late |
| `minimum_level` | | events below it are not sent |
| `client_buffer_limit` | 4 MiB | a viewer that falls this far behind is dropped, so it cannot slow the server |
| `heartbeat_ms` | | how often an idle connection gets a ping |

## Protocol

Version 1. Every response carries `Access-Control-Allow-Origin: *`, and `OPTIONS` answers 204.

### `GET <prefix>/info`

Returns the hello as JSON:

```
{ protocol, run_id, name?, version_string, session_id?, system_id?, build_string?,
  started_ms, session_number, backlog_count, entry_count }
```

- `name` is the `name` option of `events_initialize`. It is left out when there is none.
- The session, system and build ids come from the datamine, when it is initialized.
- `run_id` is new each time the server starts capturing. Entry indices only continue under the same run id.

### `GET <prefix>/events?backlog=<n>`

A `text/event-stream`:

1. `event: hello`, with the same JSON as `/info`.
2. Up to `n` buffered entries as `event: entry`. All of them by default, none for `backlog=0`.
3. Live entries, as they happen.

Also on the stream:

- `event: session`, `{ number, version, session_id?, started_ms }`, whenever `events_initialize` runs.
- `: ping` comments, which keep an idle connection open.

An entry is:

```
{ index, time_ms, level, category_path, text, context?, thread_id?, game_time?,
  frame_index?, session, parameters? }
```

- `index` is also the SSE `id`, so a reconnect with `Last-Event-ID` resumes from the buffer.
- `parameters` are the printf arguments as datamine parameters, `{ name: "", type, value }`, with bigints as strings.

The JSON types `s_events_server_hello`, `s_events_server_entry`, `s_events_server_session` and `s_events_server_parameter` are exported from `@blamnetwork/datamine/reading`.
