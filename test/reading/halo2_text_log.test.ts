import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { e_event_level } from "../../src/blam/cseries/event_levels.ts";
import {
  build_banner,
  build_networking_buffer_for_log,
  format_event_for_log,
} from "../../src/blam/cseries/event_log_format.ts";
import { c_log_text_parser } from "../../src/log_text/log_text_parser.ts";
import { log_detect_format } from "../../src/reading/log_detect.ts";
import type { s_log_entry } from "../../src/reading/log_entry.ts";

// Synthetic, written by the decompiled game's own line and banner writers.
function fixture(name: string): string {
  return readFileSync(
    new URL(`../fixtures/halo2/${name}-debug.txt`, import.meta.url),
    "utf8"
  );
}

function parse(text: string): s_log_entry[] {
  const parser = new c_log_text_parser();
  const entries = [...parser.push(text), ...parser.finish()];
  expect(parser.format).toBe("halo2_style_log");
  return entries;
}

const k_versions = {
  "9809": "halo2  symbols xbox 02.09.27.09809  Sep 27 2004 03:37:42",
  "11122": "sapien  profile pc 11122.07.08.24.1808.main  Aug 24 2007 18:10:29",
};

describe.each(["9809", "11122"] as const)("halo 2 text log %s", (name) => {
  const text = fixture(name);
  const entries = parse(text);

  it("is detected, also from its banner alone", () => {
    const head = (value: string) => new TextEncoder().encode(value);
    expect(log_detect_format("debug.txt", head(text))).toBe("halo2_style_log");
    expect(log_detect_format("debug.txt", head(text.slice(0, 200)))).toBe(
      "halo2_style_log"
    );
  });

  it("gives each run a session with its version", () => {
    // Two runs of a banner and ten entries.
    expect(entries).toHaveLength(22);
    const sessions = entries.filter((entry) => entry.kind === "session");
    expect(sessions.map((entry) => entry.session)).toEqual([
      { number: 1, version: k_versions[name] },
      { number: 2, version: k_versions[name] },
    ]);
  });

  it("reads network events", () => {
    const events = entries.slice(12).filter((entry) => entry.level_text);
    expect(events.map((entry) => entry.level)).toEqual([
      e_event_level.message,
      e_event_level.verbose,
      e_event_level.status,
      e_event_level.message,
      e_event_level.warning,
      e_event_level.error,
      e_event_level.critical,
      e_event_level.message,
    ]);
    expect(events[0]).toMatchObject({
      category_path: "lifecycle",
      frame_index: 0,
      message: "STARTUP",
    });
    expect(events[0].game_time).toBeUndefined();
    expect(events[0].custom_prefix).toBeUndefined();
    expect(events[4]).toMatchObject({
      category_path: "online:session",
      frame_index: 8,
      game_time: 0,
      message: "synthetic warning",
    });
    expect(events[4].custom_prefix?.trim()).toBe("00:00:01.035 01:02:05.042");
    expect(events[6].message).toBe("synthetic critical\nwith a second line");
    expect(events[7].game_time).toBeUndefined();
  });

  it("keeps plain lines whole, without a level or a category", () => {
    const plain = entries.filter(
      (entry) => entry.kind !== "session" && !entry.level_text
    );
    expect(plain).toHaveLength(4);
    for (const entry of plain) {
      expect(entry.level).toBeUndefined();
      expect(entry.categories).toEqual([]);
      expect(entry.date).toBeInstanceOf(Date);
    }
    expect(plain[1].message).toBe("d:\\example\\path.txt could not be opened");
  });

  it("reads the same in small chunks", () => {
    const parser = new c_log_text_parser("halo2_style_log");
    const found: s_log_entry[] = [];
    for (let at = 0; at < text.length; at += 7) {
      found.push(...parser.push(text.slice(at, at + 7)));
    }
    expect([...found, ...parser.finish()]).toEqual(entries);
  });
});

it("reads the one line banner of the 2003 build", () => {
  const entries = parse(fixture("1968"));
  expect(entries[0]).toMatchObject({
    kind: "session",
    session: {
      number: 1,
      version: "guerilla  debug pc 02.05.03.1968  May  3 2003 23:53:46",
    },
  });
  expect(entries.slice(1).map((entry) => entry.message)).toEqual([
    "synthetic sample: tag_load failed for 'objects\\example\\example'",
    "synthetic sample: first line\nsecond line of the same entry",
    "d:\\example\\path.txt could not be opened",
  ]);
});

describe("writing the halo 2 style", () => {
  const k_dated_regex =
    /^(\d{2})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3}) {2}/;

  function line_of(entry: s_log_entry) {
    return {
      date: entry.date as Date,
      level: entry.level as e_event_level,
      // The parser joins the lines of an entry with a bare line feed.
      text: entry.text.replaceAll("\n", "\r\n"),
      custom_prefix: entry.custom_prefix,
      game_time: entry.game_time,
      frame_index: entry.frame_index,
      category_path: entry.category_path,
      context: "",
      event_index: 0,
      thread_id: 0,
    };
  }

  // The Xbox build has the three session columns this package writes; the PC tools have two.
  it("writes the banners and network events of the game's own file, byte for byte", () => {
    const text = fixture("9809");
    let rebuilt = "";
    for (const entry of parse(text)) {
      const raw = (entry.raw ?? "").replaceAll("\n", "\r\n");
      if (entry.kind === "session") {
        const [, month, day, year, hour, minute, second, milli] = (
          k_dated_regex.exec(raw.split("\r\n")[1]) as RegExpExecArray
        ).map(Number);
        const date = new Date(
          2000 + year,
          month - 1,
          day,
          hour,
          minute,
          second,
          milli
        );
        rebuilt += build_banner(entry.session?.version ?? "", "halo2", date);
      } else if (entry.level === undefined) {
        // A line without a severity is one this package never writes.
        rebuilt += `${raw}\r\n`;
      } else {
        rebuilt += format_event_for_log(line_of(entry), "halo2");
      }
    }
    expect(rebuilt).toBe(text);
  });

  it("reads back what it writes", () => {
    const line = {
      date: new Date(2026, 9, 16, 0, 53, 27, 67),
      level: e_event_level.error,
      text: "networking:session: join failed",
      custom_prefix: build_networking_buffer_for_log([1000, undefined, 62_005]),
      game_time: 25,
      frame_index: 1234,
      category_path: "networking:session",
      context: "",
      event_index: 61,
      thread_id: 7,
    };
    const written =
      build_banner("halo2 test build", "halo2", line.date) +
      format_event_for_log(line, "halo2") +
      format_event_for_log(
        { ...line, custom_prefix: undefined, game_time: undefined },
        "halo2"
      );
    const [session, first, second] = parse(written);
    expect(session.session).toEqual({ number: 1, version: "halo2 test build" });
    expect(first).toMatchObject({
      date: line.date,
      date_text: "10.16.26 00:53:27.067",
      level: e_event_level.error,
      category_path: "networking:session",
      message: "join failed",
      game_time: 25,
      frame_index: 1234,
      custom_prefix: line.custom_prefix,
    });
    expect(second.game_time).toBeUndefined();
    expect(second.custom_prefix).toBeUndefined();
    expect(second.message).toBe("join failed");
  });
});
