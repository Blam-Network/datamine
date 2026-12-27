# File formats

What the files look like, for anyone who wants to check this package or write a reader of their own. To use the package you don't need any of it.

- [Datamine files](#datamine-files)
  - [Layout halo2](#layout-halo2)
  - [Layouts 1.1 and 2.1](#layouts-11-and-21)
  - [Layout 3.1](#layout-31)
- [Text logs](#text-logs)
- [What has been checked](#what-has-been-checked)

## Datamine files

A datamine file is a header, then records until the end of the file.

| Layout | Game | Header | Records |
| --- | --- | --- | --- |
| `halo2` | Halo 2 | as long as its tables | C structs, one per data type |
| `1.1` | Halo 3, and Halo: Reach until its beta | 370 bytes | events that describe themselves |
| `2.1` | Halo: Reach | 371 bytes | the same |
| `3.1` | Destiny | 472 bytes | definitions and occurrences |

- The layouts are named after the version in their header, `major.minor`. Halo 2's file has no version in it, so its layout is named after the game: `halo2`.
- From `1.1` on, the file starts with the 16 bit marker `0xFFFE`, written in the file's own byte order: `FE FF` is little endian, `FF FE` big endian. Any layout can be written either way.
- A `halo2` file has no marker. It is recognised by a header that makes sense, in either byte order.
- Dates are Windows FILETIMEs: 100 ns ticks since 1601, UTC.
- A `char[n]` holds at most `n - 1` bytes of text and is zero filled.

### Layout halo2

Halo 2's `.dmd` files.

**Header**

| Offset | Type | |
| --- | --- | --- |
| 0 | `i32` | record count |
| 4 | `char[256]` | session id |
| 260 | `char[256]` | title |
| 516 | `char[256]` | build string |
| 772 | `char[256]` | system id |
| 1028 | `i32` | event count, at most 63 |
| | `char[64]` each | the event names, such as `_event_map_loaded` |
| | `i32` | data type count, at most 63 |
| | `char[64]`, `i32` each | the data types: a name such as `_data_type_map_loaded`, and the size of its struct |

There is no build number and no start date. The build number is read out of the build string, as the game does.

**Record**

An 88 byte header, then the struct of the record's data type.

| Offset | Type | |
| --- | --- | --- |
| 0 | `i32` | index into the event names |
| 4 | `i32` | index into the data types |
| 8 | `u64` | date |
| 16 | `u32` | milliseconds since the session began |
| 20 | `u32` | milliseconds since the game began |
| 24 | `u64`, `u32` | squad session id and its timestamp |
| 40 | `u64`, `u32` | target squad session id and its timestamp |
| 56 | `u64`, `u32` | group session id and its timestamp |
| 72 | `u64` | game id |
| 80 | `u32` | the game's pointer to the data; meaningless in a file |

The session fields are padded to 8 bytes. A session or a game there is none of is all ones.

The file gives the name and size of each struct, but not its fields. The fields of Halo 2's 22 data types, and which of its 35 events carries which, are listed in [`layout_halo2_tables.ts`](../src/data_mine_file/layout_halo2_tables.ts). A record of a data type that is not listed is kept as bytes.

One struct differs between builds: a map name is `char[256]` in the Xbox builds and `wchar_t[256]` in the PC tools of 2007, under the same data type name. The size in the header tells which.

**As a record of this package**

A `halo2` record is read into the same `s_datamine_record` the later layouts use.

| | Network event (`_data_type_network_event_gamma`) | Any other record |
| --- | --- | --- |
| `priority` | its level, 0 to 5 | `k_event_level_none` |
| `event_name` | its text, with `%` doubled | the event's name, such as `_event_map_loaded` |
| `parameter_signature` | empty | the data type's name |
| `parameters` | the record header, see below | the struct's fields, then the record header |
| `event_date` | the date | the date |
| `game_info.game_instance` | the game id, 0 for none | the same |
| `event_index` | -1: records are not numbered | the same |

- The text has its `%` doubled because `event_name` is a printf format in every other layout.
- The record header becomes named parameters: `squad session id`, `squad session timestamp`, the same for `target` and `group`, then `session time` and `game time`. These are the names the event bridge of the later games gives the same values. A session there is none of is 0.
- The game cuts the text of a network event at 511 bytes and carries on in another record. Each stays a record of its own.
- As a log line, a network event reads as its text. Any other record reads as `map_loaded: map=...`, its name and its fields.

**Writing**

- A record whose `event_name` is one of the file's events is written as that event's struct. Its fields come from the parameters with the same names.
- Any other record is written as a network event, its text formatted and split at 511 bytes.
- The record count goes into the header when the file closes.
- The tables written are Halo 2's on Xbox, where a map name is a `char[256]`.
- Uploads go the way the Halo 3 layouts' do. Halo 2's own upload, several files in one zip, is not reproduced.

### Layouts 1.1 and 2.1

**Header**

| | `1.1` | `2.1` | Type |
| --- | --- | --- | --- |
| marker | 0 | 0 | `u16` |
| major version | 2 | 2 | `u16`: 1 or 2 |
| minor version | 4 | 4 | `u16`: 1 |
| session id | 6 | 6 | `char[128]` |
| build string | 134 | 134 | `char[32]` |
| build number | 166 | 166 | `i32` |
| system id | 170 | 170 | `char[160]` |
| title | 330 | 330 | `char[32]` |
| session start date | 362 | 362 | `u64` |
| source flag | | 370 | `u8` |

Nothing is aligned. The two headers differ only in the major version and the source flag byte at the end.

**Record**

Every record stands alone.

| Offset | Type | |
| --- | --- | --- |
| 0 | `u32` | size of the whole record |
| 4 | `char[512]` | event name: the format string |
| 516 | `char[512]` | parameter signature, such as `%s, %d` |
| 1028 | `i32` | priority |
| 1032 | `i32` | event index, counting from 1 |
| 1036 | `u64` | game instance |
| 1044 | `char[260]` | map |
| 1304 | `u64` | date |
| 1312 | `i32` | category count, at most 16 |
| | `char[32]` each | the categories |
| | `i32` | parameter count |
| | | the parameters |

A parameter is a `char[32]` name, a `u32` type and a value:

| Type | | Value |
| --- | --- | --- |
| 0 | `long` | `i32` |
| 1 | `int64` | `i64` |
| 2 | `float` | `f32` |
| 3 | `string` | `u32` length, then that many bytes with no terminator; at most 511 |

A `*` width or precision in the event name has no parameter. For `%.*s` a record holds one string, the whole one, and nothing for the length.

A record fits in 16 KiB.

### Layout 3.1

Destiny writes an event's name, categories and parameter names once per file, as a definition. After that an occurrence carries only the values.

**Header**

| Offset | Type | |
| --- | --- | --- |
| 0 | `u16` | marker |
| 2 | `u16` | major version, 3 |
| 4 | `u16` | minor version, 1 |
| 6 | `char[128]` | session id |
| 134 | `char[128]` | build string |
| 264 | `u64` | session start date |
| 272 | `i32` | build number |
| 276 | `char[160]` | system id |
| 436 | `char[32]` | the application name |

The date is aligned to 8, and the header is padded to 472 bytes.

**Definition record**

| Type | |
| --- | --- |
| `u32` | size of the whole record |
| `u8` | kind, 1 |
| `u8` | priority |
| `char[512]` | event name |
| `char[512]` | parameter signature |
| `u32` | definition id |
| `u32` | category count, then `char[32]` each |
| `u32` | parameter count, then a `char[32]` name and a `u32` type each |

**Occurrence record**

| Type | |
| --- | --- |
| `u32` | size of the whole record |
| `u8` | kind, 2 |
| `u32` | event index, counting from 0 |
| `u32` | definition id |
| `u64` | date |
| | the values, in the order of the definition's parameters |

- Every file stands alone, so the definitions are written again after a rotation.
- Definition ids come from one registry per process of at most 0x2000 entries, starting at 1 as Destiny's do.
- An occurrence whose definition is missing from the file can't be decoded. It is kept as bytes.

## Text logs

A text log is lines, each one event, and a banner where each run begins. A line that does not open with a date continues the event before it. Lines end in CRLF.

### Destiny style

```
10/16/2026 00:53:27.067 g00025637 0000ABCD message  networking: request started
date                    game time thread   level    text
```

`MM/DD/YYYY HH:MM:SS.mmm g%08d %08X <level> <text>`

- The level is the lower case name, padded to 8.
- There is no index, frame, session clock or context column.
- `g%08d` is the game time in ticks. Destiny counts it up by one every game tick. Written by this package, it reads zero without a `game_time` provider.

### Halo 3 style

```
10.16.26 00:53:27.067 0000061 g025637 f0092363  message networking: request started [(job)A]
date                  index   game time, frame  level   text                        context
```

`MM.DD.YY HH:MM:SS.mmm %07d <game time and frame> <session clocks> <severity> <text> <context>`

- The severity is `verbose`, `status `, `message`, `WARNING`, `-ERROR-` or `-FATAL-`, always 7 characters.
- The game time and frame are `g%06d f%07d` in a game, and eight spaces then `f%07d` outside one.
- The session clocks are three `hh:mm:ss.mmm` columns, 38 characters in all, with twelve spaces for a session that has no clock. Only the files of categories with `log_format: "netbuf"` have them. Without them the column is empty, which leaves a double space.
- The context is `[(type)description:(type)description]`. An empty context leaves a trailing space.

### Halo 2 style

```
10.16.26 00:53:27.067  NET message                                       g025637 f0092363 networking: request started
date                   NET level   session clocks                        game time, frame text
```

Halo 2 has no event system yet. A line is a date, two spaces and a text:

`MM.DD.YY HH:MM:SS.mmm  <text>`

Only a network event says more, inside its text:

`NET <severity> <session clocks><game time and frame> <text>`

- The severity, the session clocks and the game time are as in the Halo 3 style.
- The session clocks are always there. The game time follows the last clock with nothing between.
- The Xbox builds have three session clocks, the PC tools of 2007 two. Both are read; three are written.
- There is no index and no context.
- The game writes network events to `reports\networking_debug.txt` and nowhere else. `debug.txt` and `reports\debug.txt` take every other line.
- A line without `NET` has no level and no category when it is read, even if its text starts with a word and a colon.
- This package gives every event a level, so it writes every event as a `NET` line.

### HTML reports

Halo 2's PC tools of August 2007 (`tool`, `sapien` and `h2guerilla`) write their reports as HTML: `debug.html` where the game writes `debug.txt`. The game itself, and every Xbox build, writes text. An HTML report is the Halo 2 style with a wrapping:

```
<HTML><HEAD><meta http-equiv="content-type" content="text-html; charset=utf-8"><TITLE>debug.html</TITLE></HEAD>
```

- This head comes before each run's banner, so a file that several runs appended to has several.
- A line ends with `<br>`, not with a line break. A run is one line of the file. Only a text of more than one line has line breaks, its own.
- A character that isn't ASCII is written as `&#x<hex>;`.
- Nothing else is escaped. A `<`, a `&` or a `"` in a text is written as it is.
- The banner is the text one without the blank lines before it: rule, version, rule, one blank line. After it the tools write a line of two characters, `&#x38F; &#x221E;`.
- A tool that exits ends each report with two spaces and `</HTML>`. The next run's head follows at once, on the same line.
- The tools have no network events, so their reports have no `NET` lines.

This package reads HTML reports, and writes them with the `html` option of the events. Both work for any line style: the reader takes the wrapping off and reads the text inside in whatever style it finds, and the writer puts the same wrapping around the lines of the layout. No game after Halo 2 is known to write an HTML report.

What this package writes differs from the tools in one thing. The tools drop bits of some characters above U+07FF when they number them, so those come out as other characters. This package numbers every character rightly.

### Banners

| Style | Banner |
| --- | --- |
| Destiny | An 80 column rule of `=`, the version, a rule, a blank line. |
| Halo 3 | Two blank lines, a 92 column rule, the version, a rule, two blank lines. |
| Halo 2 | Two blank lines, a 92 column rule, the date and the version on one line, a rule, two blank lines. |
| Halo 2, builds of 2003 | One line: the date, the version, then a run of dashes. |

```
================================================================================
my_app 1.0
================================================================================
```

The banner says nothing about the columns. A reader tells the style from the lines, and from the width of the rule when there are no lines yet.

### Datamine text export

A text export of a datamine file is read, not written:

`MM.DD.YY HH:mm:ss.SSS %07d <priority> <message>`

The priority is a level name or `Unknown (n)`. The banner's version line starts with `blamnet datamine`.

## What has been checked

| | Checked against |
| --- | --- |
| Layout `halo2` and the Halo 2 line style | Files written by Halo 2's own code, as decompiled by [OpenCommunityEdition/halo2](https://github.com/OpenCommunityEdition/halo2), for the Xbox build 9809 and the PC build 11122. That code also loads the `.dmd` files this package writes. No file from a real Halo 2 build has been seen. |
| HTML reports | A report written by the HTML writer of the same decompiled code, for the PC build 11122. No report from a real build has been seen. |
| Layout `1.1` | Real files of Halo 3 (a build of March 2007, and the release build 11856), of the Halo: Reach pre-alpha of February 2010, and of a PC build (little endian). Also the header writers of a Halo 3 build of September 2006 and of two Halo: Reach builds of February and March 2010. |
| Layout `2.1` | Real files of the Halo: Reach release build (11860, July 2010) and its first DLC build (11883). Reach wrote `1.1` until at least March 2010. |
| Layout `3.1` | Real Destiny files, of the alpha build 36735 (December 2013) and of build 39573 (April 2014). |

Not supported:

- Any other version. A file whose header has a version that is not listed above is refused.
- Halo 4. Eww.

Still unknown:

- The category dump has six level columns, but its header names only five. Which is which is partly a guess.
