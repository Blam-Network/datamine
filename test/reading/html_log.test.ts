import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  build_banner,
  format_event_for_log,
} from "../../src/blam/cseries/event_log_format.ts";
import type { t_data_mine_header_layout } from "../../src/data_mine_file/data_mine_file_types.ts";
import {
  c_log_html_decoder,
  k_log_html_report_end,
  log_html_report_banner,
  log_html_report_file_name,
  log_html_report_line,
  log_html_report_text,
} from "../../src/log_text/log_html.ts";
import { log_detect_format } from "../../src/reading/log_detect.ts";
import { make_log_line, parse_log_text } from "../support/event_lines.ts";

// Synthetic, written by the HTML writer of the decompiled Halo 2 tools of Aug 24 2007.
const k_report = readFileSync(
  new URL("../fixtures/halo2/11122-debug.html", import.meta.url),
  "utf8"
);
const k_version =
  "sapien  symbols pc 11122.07.08.24.1808.main  Aug 24 2007 18:10:29";

const k_head =
  '<HTML><HEAD><meta http-equiv="content-type" content="text-html; charset=utf-8"><TITLE>debug.html</TITLE></HEAD>';
const k_line_break_regex = /\r?\n/;
const k_not_ascii_regex = /[^\p{ASCII}]/gu;

// Wraps a text log as the tools do: a head, <br> where a line ends, and nothing escaped but
// the characters that aren't ASCII.
function html_from_text(text: string): string {
  const lines = text.split(k_line_break_regex);
  const body = lines
    .join("<br>")
    .replace(
      k_not_ascii_regex,
      (character) =>
        `&#x${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()};`
    );
  return k_head + body;
}

function head_bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("the halo 2 tools' html report", () => {
  const { all, entries, parser, sessions } = parse_log_text(k_report);

  it("is detected, whatever the file is called", () => {
    expect(log_detect_format("debug.html", head_bytes(k_report))).toBe(
      "html_log"
    );
    expect(log_detect_format("debug.txt", head_bytes(k_report))).toBe(
      "html_log"
    );
  });

  it("is detected when its start was trimmed off", () => {
    const trimmed = k_report.slice(k_report.indexOf("synthetic sample"));
    expect(trimmed.startsWith("<")).toBe(false);
    expect(log_detect_format("debug.html", head_bytes(trimmed))).toBe(
      "html_log"
    );
  });

  it("is read without being told the format", () => {
    expect(parser.is_html).toBe(true);
    expect(parser.format).toBe("halo2_style_log");
    expect(parser.banner_version).toBe(k_version);
  });

  it("gives each run a session with its version", () => {
    // Two runs of a banner and six entries.
    expect(all).toHaveLength(14);
    expect(sessions.map((entry) => entry.session)).toEqual([
      { number: 1, version: k_version },
      { number: 2, version: k_version },
    ]);
  });

  it("reads the entries of a run", () => {
    expect(entries.slice(0, 6).map((entry) => entry.message)).toEqual([
      "synthetic sample: tag_load failed for 'objects\\example\\example'",
      'synthetic sample: 3 < 4 & "quoted" text is written as it is',
      "synthetic sample: non-ASCII text café ∞ 日本",
      "synthetic sample: first line\nsecond line of the same entry",
      "synthetic sample: a line of the networking category",
      "d:\\example\\path.txt could not be opened",
    ]);
    expect(entries[0].date_text).toBe("12.27.26 20:00:04.666");
    expect(entries[0].date).toEqual(new Date(2026, 11, 27, 20, 0, 4, 666));
    // The tools write no network events, so no line has a level or a category.
    for (const entry of entries) {
      expect(entry.level).toBeUndefined();
      expect(entry.category_path).toBe("");
    }
  });

  it("keeps none of the html", () => {
    for (const entry of all) {
      expect(entry.raw).not.toMatch(/<br>|<HTML>|<HEAD>|&#x/i);
    }
  });

  it("reads the same when told the format", () => {
    expect(parse_log_text(k_report, "html_log").all).toEqual(all);
  });

  it.each([1, 3, 7, 64, 1000])("reads the same in chunks of %i", (size) => {
    expect(parse_log_text(k_report, undefined, size).all).toEqual(all);
    expect(parse_log_text(k_report, "html_log", size).all).toEqual(all);
  });

  it("reads a report whose start was trimmed off, when told the format", () => {
    const trimmed = k_report.slice(k_report.indexOf("synthetic sample"));
    const found = parse_log_text(trimmed, "html_log");
    expect(found.parser.format).toBe("halo2_style_log");
    // The cut entry is lost, the rest is there.
    expect(found.entries).toHaveLength(11);
    expect(found.sessions).toHaveLength(1);
  });
});

describe("writing an html report", () => {
  it("rebuilds the tools' report byte for byte", () => {
    const { all } = parse_log_text(k_report);
    let rebuilt = "";
    all.forEach((entry, at) => {
      if (entry.kind === "session") {
        // A tool that exits ends its report before the next run starts one.
        rebuilt += at > 0 ? k_log_html_report_end : "";
        const date = all[at + 1].date;
        rebuilt += log_html_report_banner(
          "debug.html",
          build_banner(entry.session?.version ?? "", "halo2", date)
        );
        return;
      }
      // The tools' lines are a date and a text; the parser joins a text's lines with a line feed.
      rebuilt += log_html_report_line(
        `${entry.date_text}  ${entry.text.replaceAll("\n", "\r\n")}\r\n`
      );
    });
    expect(rebuilt + k_log_html_report_end).toBe(k_report);
  });

  it("names a report file .html", () => {
    expect(log_html_report_file_name("debug.txt")).toBe("debug.html");
    expect(log_html_report_file_name("hs_log.TXT")).toBe("hs_log.html");
    expect(log_html_report_file_name("notes.log")).toBe("notes.log");
  });

  it("keeps a line that has no ending without one", () => {
    expect(log_html_report_line("a\r\n")).toBe("a<br>");
    expect(log_html_report_line("a\n")).toBe("a<br>");
    expect(log_html_report_line("a")).toBe("a");
    expect(log_html_report_line("\u{1f600} a\r\nb\r\n")).toBe(
      "&#x1F600; a\r\nb<br>"
    );
  });
});

describe("a log of any style in html", () => {
  const k_layouts: [t_data_mine_header_layout, string][] = [
    ["halo2", "halo2_style_log"],
    ["1.1", "halo3_style_log"],
    ["2.1", "halo3_style_log"],
    ["3.1", "destiny_style_log"],
  ];

  function text_of(layout: t_data_mine_header_layout): string {
    const line = make_log_line();
    return (
      build_banner("test build 1.2.3", layout, line.date) +
      format_event_for_log(line, layout) +
      format_event_for_log(
        make_log_line({ text: "networking: first line\r\nsecond ∞ line" }),
        layout
      ) +
      build_banner("test build 1.2.3", layout, line.date) +
      format_event_for_log(
        make_log_line({ text: "networking: a < b & c > d" }),
        layout
      )
    );
  }

  it.each(k_layouts)("layout %s reads as the text does", (layout, format) => {
    const text = text_of(layout);
    const html = html_from_text(text);
    const plain = parse_log_text(text);
    const wrapped = parse_log_text(html);
    expect(plain.parser.format).toBe(format);
    expect(plain.parser.is_html).toBe(false);
    expect(plain.entries).toHaveLength(3);
    expect(plain.sessions).toHaveLength(2);
    expect(wrapped.parser.format).toBe(format);
    expect(wrapped.parser.is_html).toBe(true);
    expect(wrapped.all).toEqual(plain.all);
    expect(parse_log_text(html, "html_log", 5).all).toEqual(plain.all);
    expect(log_detect_format("report.html", head_bytes(html))).toBe("html_log");
    expect(log_detect_format("report.txt", head_bytes(text))).toBe(format);
  });
});

describe("a text too short to tell from an html report", () => {
  it("still ends its lines where they end", () => {
    const { parser } = parse_log_text("a\nb");
    expect(parser.is_html).toBe(false);
    const short = format_event_for_log(make_log_line({ text: "x" }), "halo2");
    expect(
      parse_log_text(`${short}${short}`, undefined, 4).entries
    ).toHaveLength(2);
  });
});

describe("a run that ended", () => {
  it("leaves its closing tag before the next run's banner", () => {
    expect(k_report).toContain("<br>  </HTML><HTML><HEAD>");
    expect(log_html_report_text("a<br>  </HTML><HTML>b<br>")).toBe(
      "a\r\n  \r\nb\r\n"
    );
  });

  it("ends a line that was cut off, too", () => {
    expect(log_html_report_text(`cut off${k_head}next<br>`)).toBe(
      "cut off\r\nnext\r\n"
    );
  });
});

describe("what is not an html report", () => {
  it("is a web page with no log in it", () => {
    const page = "<html><head><title>x</title></head>hello<br>world</html>";
    expect(log_detect_format("page.html", head_bytes(page))).toBeUndefined();
  });

  it("is a text log with a tag in a message", () => {
    const line = make_log_line({ text: "networking: wrote <br> to the page" });
    const text = format_event_for_log(line, "3.1");
    expect(log_detect_format("debug.txt", head_bytes(text))).toBe(
      "destiny_style_log"
    );
    const { entries, parser } = parse_log_text(text);
    expect(parser.is_html).toBe(false);
    expect(entries[0].message).toBe("wrote <br> to the page");
  });
});

describe("c_log_html_decoder", () => {
  it("takes the head off and ends lines at <br>", () => {
    expect(log_html_report_text(`${k_head}one<br>two<BR>three`)).toBe(
      "one\r\ntwo\r\nthree"
    );
  });

  it("takes the head of every run off", () => {
    expect(log_html_report_text(`${k_head}one<br>${k_head}two<br>`)).toBe(
      "one\r\ntwo\r\n"
    );
  });

  it("decodes the numbered characters and leaves the rest", () => {
    expect(
      log_html_report_text("caf&#xE9; &#x221E; &#26085; &amp; &#xZZ; a<b>c &")
    ).toBe("café ∞ 日 &amp; &#xZZ; a<b>c &");
  });

  it("gives the same text however the report is cut", () => {
    const whole = log_html_report_text(k_report);
    for (const size of [1, 2, 5, 13, 100]) {
      const decoder = new c_log_html_decoder();
      let text = "";
      for (let at = 0; at < k_report.length; at += size) {
        text += decoder.push(k_report.slice(at, at + size));
      }
      expect(text + decoder.finish()).toBe(whole);
    }
  });

  it("gives a cut tag or character back at the end", () => {
    const decoder = new c_log_html_decoder();
    expect(decoder.push("a <b")).toBe("a ");
    expect(decoder.finish()).toBe("<b");
  });
});
