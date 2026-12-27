// The report files written as HTML, the way Halo 2's PC tools of 2007 write theirs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  event_error,
  event_logs_snapshot,
  event_warning,
  events_dispose,
  events_initialize,
  events_register_listener,
} from "../../../src/blam/cseries/cseries_events.ts";
import { build_banner } from "../../../src/blam/cseries/event_log_format.ts";
import type { s_events_initialize_options } from "../../../src/config/event_options.ts";
import type { t_data_mine_header_layout } from "../../../src/data_mine_file/data_mine_file_types.ts";
import {
  log_html_report_banner,
  log_html_report_text,
} from "../../../src/log_text/log_html.ts";
import type { s_log_entry } from "../../../src/reading/log_entry.ts";
import { k_test_category_defaults } from "../../fixtures/category_defaults.ts";
import { fixed_clock } from "../../support/clocks.ts";
import { parse_log_text } from "../../support/event_lines.ts";
import { temp_dirs } from "../../support/temp_dirs.ts";

const k_start = new Date(2026, 9, 16, 12, 0, 0, 0);
const k_version = "test build";
const k_head =
  '<HTML><HEAD><meta http-equiv="content-type" content="text-html; charset=utf-8">';
const k_end = "  </HTML>";

const temp = temp_dirs("datamine-events-html-");

function init(
  root: string,
  options: Partial<s_events_initialize_options> = {}
): void {
  events_initialize({
    root,
    html: true,
    install_exit_flush: false,
    categories: k_test_category_defaults,
    layout: "halo2",
    version_string: k_version,
    ...options,
    providers: {
      clock: fixed_clock(k_start, 100_000),
      frame_index: () => 1,
      ...options.providers,
    },
  });
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function count_of(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

// The same events in a run of their own, as HTML or as text.
function run(
  layout: t_data_mine_header_layout,
  html: boolean,
  options: Partial<s_events_initialize_options> = {}
): string {
  const root = temp.make();
  init(root, { layout, html, ...options });
  event_error('hs: 3 < 4 & "quoted" text');
  event_warning("networking: caf\u{e9} \u{221e} \u{65e5}\u{672c}");
  event_error("hs: first line\r\nsecond line");
  event_error("a plain line with no category");
  events_dispose();
  return read(
    join(root, "reports", html ? "debug_full.html" : "debug_full.txt")
  );
}

afterEach(() => {
  events_dispose();
  temp.remove_all();
});

describe("html report files", () => {
  it("are named .html where the text reports are named .txt", () => {
    const root = temp.make();
    init(root, { root_debug_log: true });
    event_error("hs: a");
    events_dispose();
    expect(existsSync(join(root, "debug.html"))).toBe(true);
    expect(readdirSync(join(root, "reports")).sort()).toEqual([
      "debug.html",
      "debug_full.html",
      "hs_log.html",
    ]);
  });

  it("open with the head and the banner, and end when the events do", () => {
    const report = run("halo2", true);
    const banner = log_html_report_banner(
      "debug_full.html",
      build_banner(k_version, "halo2", k_start)
    );
    const rule = "=".repeat(92);
    expect(banner).toBe(
      `${k_head}<TITLE>debug_full.html</TITLE></HEAD>${rule}<br>10.16.26 12:00:00.000  ${k_version}<br>${rule}<br><br>&#x38F; &#x221E;<br>`
    );
    expect(report.startsWith(banner)).toBe(true);
    expect(report.endsWith(`<br>${k_end}`)).toBe(true);
    expect(count_of(report, "<HTML>")).toBe(1);
  });

  it("end a line with <br> and number the characters that aren't ASCII", () => {
    const report = run("halo2", true);
    // Nothing else is escaped, and a line break inside a text stays one.
    expect(report).toContain('hs: 3 < 4 & "quoted" text<br>');
    expect(report).toContain(
      "networking: caf&#xE9; &#x221E; &#x65E5;&#x672C;<br>"
    );
    expect(report).toContain("hs: first line\r\nsecond line<br>");
    expect(report.split("\r\n")).toHaveLength(2);
    expect(/[^\p{ASCII}]/u.test(report)).toBe(false);
  });

  it.each([
    "halo2",
    "1.1",
    "2.1",
    "3.1",
  ] as const)("hold the lines of layout %s, which read as the text does", (layout) => {
    const text = parse_log_text(run(layout, false));
    const html = parse_log_text(run(layout, true));
    expect(html.parser.is_html).toBe(true);
    expect(html.parser.format).toBe(text.parser.format);
    expect(text.entries).toHaveLength(4);
    // All but where each stands: the text banner has blank lines around it.
    const unplaced = (entries: s_log_entry[]) =>
      entries.map(({ line: _line, ...entry }) => entry);
    expect(unplaced(html.all)).toEqual(unplaced(text.all));
    expect(html.entries[1].message).toBe("caf\u{e9} \u{221e} \u{65e5}\u{672c}");
  });

  it("are the same whether lines are written at once or cached", () => {
    expect(run("1.1", true, { write_mode: "cached" })).toBe(run("1.1", true));
  });

  it("start a report for each run that appends", () => {
    const root = temp.make();
    init(root);
    event_error("hs: before");
    events_dispose();
    init(root);
    event_error("hs: after");
    events_dispose();
    const report = read(join(root, "reports", "debug_full.html"));
    expect(count_of(report, k_head)).toBe(2);
    expect(count_of(report, k_end)).toBe(2);
    expect(report).toContain(`${k_end}${k_head}`);
    const { entries, sessions } = parse_log_text(report);
    expect(sessions).toHaveLength(2);
    expect(entries.map((entry) => entry.message)).toEqual(["before", "after"]);
  });

  it("go on after a snapshot, which copies them as they are", () => {
    const root = temp.make();
    init(root);
    events_register_listener("", () => {
      event_error("inner: thrown away");
    });
    event_error("networking: snapped");
    event_logs_snapshot();
    const names = readdirSync(join(root, "error_snapshot")).sort();
    expect(names).toContain("networking_debug.html");
    // What is thrown away is a text file whatever the reports are.
    expect(names).toContain("thrown_away_events.txt");
    const copy = read(join(root, "error_snapshot", "networking_debug.html"));
    expect(copy).not.toContain(k_end);
    expect(log_html_report_text(copy)).toContain("networking: snapped");

    event_error("networking: after");
    events_dispose();
    const report = read(join(root, "reports", "networking_debug.html"));
    expect(count_of(report, k_head)).toBe(1);
    expect(report.endsWith(`networking: after<br>${k_end}`)).toBe(true);
  });

  it("end a report that a snapshot closed and nothing was written to since", () => {
    const root = temp.make();
    init(root);
    event_error("hs: once");
    event_logs_snapshot();
    events_dispose();
    const report = read(join(root, "reports", "debug_full.html"));
    expect(count_of(report, k_end)).toBe(1);
    expect(report.endsWith(k_end)).toBe(true);
  });

  it("stay text without the option", () => {
    const root = temp.make();
    init(root, { html: false });
    event_error("hs: a");
    events_dispose();
    expect(readdirSync(join(root, "reports")).sort()).toEqual([
      "debug.txt",
      "debug_full.txt",
      "hs_log.txt",
    ]);
    expect(read(join(root, "reports", "debug_full.txt"))).not.toContain("<");
  });
});
