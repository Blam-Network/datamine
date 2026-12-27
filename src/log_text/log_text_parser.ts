// Reads the text logs, whatever their line style. The parser is incremental, so a viewer can
// feed it chunks as they arrive.

import { DatamineError } from "../datamine_error.ts";
import {
  log_category_split,
  log_level_from_text,
  type s_log_entry,
  type s_log_entry_session,
  type t_log_source_format,
  type t_log_text_format,
} from "../reading/log_entry.ts";
import { c_log_html_decoder, log_html_report_starts } from "./log_html.ts";
import type { s_log_text_style } from "./log_text_style.ts";
import {
  k_banner_rule_regex,
  log_detect_banner_rule,
  log_detect_line,
  log_text_style,
} from "./log_text_styles.ts";

const k_byte_order_mark = "\u{feff}";
const k_html_format = "html_log";
// "<HTML>" and the white space a file may open with: until this much has come, a text can't be
// told from an HTML report.
const k_html_start_length = 16;

// Lines held back while the format is still unknown.
const k_detect_held_maximum_lines = 256;

// An entry waits here until the next one starts, because its text can go on for more lines.
interface s_pending_entry {
  continuation: string[];
  date: Date | undefined;
  date_text: string;
  fields: Partial<s_log_entry>;
  first_text: string;
  level_text: string;
  line: number;
  raw: string[];
}

export class c_log_text_parser {
  private m_style: s_log_text_style | undefined;
  private m_banner_version: string | undefined;
  private m_partial = "";
  private m_line_number = 0;
  private m_ordinal = 0;
  private m_pending: s_pending_entry | undefined;
  // Blank lines can be part of a multi-line text, so they wait for what follows them.
  private m_blank_lines: string[] = [];
  private m_in_banner = false;
  private m_banner_lines: string[] = [];
  private m_banner_line = 0;
  private m_session_count = 0;
  private m_started = false;
  // What came before the parser could tell a text from an HTML report.
  private m_start = "";
  private m_finished = false;
  private m_detect_held: { line: string; number: number }[] = [];

  // Set while the text is an HTML report; undefined until that is known.
  private m_html: c_log_html_decoder | false | undefined;

  // html_log is a log of any style wrapped in HTML. Without a format, the parser sees that for
  // itself, as it sees the style.
  constructor(format?: t_log_source_format) {
    if (format === k_html_format) {
      this.m_html = new c_log_html_decoder();
      return;
    }
    this.m_style = log_text_style(format);
    if (format !== undefined && !this.m_style) {
      throw new DatamineError(`${format} is not a text log format`);
    }
    if (this.m_style) {
      this.m_html = false;
    }
  }

  // The style of the lines. Undefined until a banner or a log line gives it away, when none was
  // passed in. For an HTML report this is the style of the log inside it.
  get format(): t_log_text_format | undefined {
    return this.m_style?.format;
  }

  // Whether the text came wrapped in HTML. Undefined until the first characters have come.
  get is_html(): boolean | undefined {
    return this.m_html === undefined ? undefined : this.m_html !== false;
  }

  // The version line of the first banner.
  get banner_version(): string | undefined {
    return this.m_banner_version;
  }

  // Parses the complete lines of the chunk and keeps a partial last line for the next call.
  // A line that doesn't start with a timestamp continues the entry before it, so an entry is
  // only returned once the next entry or a banner starts, or on finish().
  push(chunk: string): s_log_entry[] {
    if (this.m_finished) {
      throw new DatamineError("the log text parser is finished");
    }
    const entries: s_log_entry[] = [];
    const text = this.text_take(chunk, false);
    if (text !== undefined) {
      this.text_accept(text, entries);
    }
    return entries;
  }

  // Parses the partial last line and returns the entry that was still waiting.
  finish(): s_log_entry[] {
    const entries: s_log_entry[] = [];
    if (this.m_finished) {
      return entries;
    }
    this.m_finished = true;
    this.text_accept(this.text_take("", true) ?? "", entries);
    if (this.m_partial.length > 0) {
      const line = this.m_partial;
      this.m_partial = "";
      this.line_accept(line, entries);
    }
    if (!this.m_style) {
      this.m_style = log_detect_banner_rule(
        this.m_detect_held.map((held) => held.line)
      );
      this.detect_replay(entries);
    }
    if (this.m_in_banner && this.m_style) {
      this.session_emit(this.m_style, entries);
    }
    this.entry_flush(entries);
    return entries;
  }

  // The log text in a chunk of the file: the chunk itself, or what its HTML wraps. Undefined
  // while the first characters are still too few to tell which.
  private text_take(chunk: string, last: boolean): string | undefined {
    let text = chunk;
    if (!this.m_started) {
      text = this.m_start + chunk;
      if (text.startsWith(k_byte_order_mark)) {
        text = text.slice(1);
      }
      const decided = this.m_html !== undefined;
      if (!(decided || last) && text.length < k_html_start_length) {
        this.m_start = text;
        return;
      }
      this.m_start = "";
      this.m_started = text.length > 0 || last;
      if (!decided) {
        this.m_html = log_html_report_starts(text) && new c_log_html_decoder();
      }
    }
    if (!this.m_html) {
      return text;
    }
    return this.m_html.push(text) + (last ? this.m_html.finish() : "");
  }

  // Handles the complete lines of the text and keeps a partial last line.
  private text_accept(text: string, entries: s_log_entry[]): void {
    const lines = (this.m_partial + text).split("\n");
    this.m_partial = lines.pop() ?? "";
    for (const line of lines) {
      this.line_accept(line, entries);
    }
  }

  private line_accept(raw_line: string, entries: s_log_entry[]): void {
    const line = raw_line.endsWith("\r") ? raw_line.slice(0, -1) : raw_line;
    this.m_line_number++;
    if (this.m_style) {
      this.line_handle(this.m_style, line, this.m_line_number, entries);
      return;
    }
    // No format yet: hold the lines until a banner or a log line gives it away.
    this.m_detect_held.push({ line, number: this.m_line_number });
    if (this.m_detect_held.length > k_detect_held_maximum_lines) {
      this.m_detect_held.shift();
    }
    this.m_style = log_detect_line(line);
    if (this.m_style) {
      this.detect_replay(entries);
    }
  }

  private detect_replay(entries: s_log_entry[]): void {
    const held = this.m_detect_held;
    this.m_detect_held = [];
    if (!this.m_style) {
      return;
    }
    for (const { line, number } of held) {
      this.line_handle(this.m_style, line, number, entries);
    }
  }

  private line_handle(
    style: s_log_text_style,
    line: string,
    number: number,
    entries: s_log_entry[]
  ): void {
    if (
      this.banner_line_handle(style, line, number, entries) ||
      this.banner_whole_handle(style, line, number, entries)
    ) {
      return;
    }
    if (style.line_is_start(line)) {
      this.entry_flush(entries);
      this.entry_start(style, line, number);
      return;
    }
    if (line.trim().length === 0) {
      if (this.m_pending) {
        this.m_blank_lines.push(line);
      }
      return;
    }
    // Before the first entry this is the cut-off tail of a trimmed file.
    if (this.m_pending) {
      this.m_pending.continuation.push(...this.m_blank_lines, line);
      this.m_pending.raw.push(...this.m_blank_lines, line);
      this.m_blank_lines = [];
    }
  }

  // Files that are appended to get a banner per run, and a banner ends the entry before it.
  // Returns true when the line was part of one.
  private banner_line_handle(
    style: s_log_text_style,
    line: string,
    number: number,
    entries: s_log_entry[]
  ): boolean {
    if (k_banner_rule_regex.test(line)) {
      this.entry_flush(entries);
      if (this.m_in_banner) {
        this.m_banner_lines.push(line);
        this.session_emit(style, entries);
      } else {
        this.m_in_banner = true;
        this.m_banner_lines = [line];
        this.m_banner_line = number;
      }
      return true;
    }
    if (!this.m_in_banner) {
      return false;
    }
    // A dated version line opens like a log line, so there the banner's first line is no entry.
    const is_version =
      style.banner_version_dated === true && this.m_banner_lines.length === 1;
    if (!is_version && style.line_is_start(line)) {
      // A banner that never closed.
      this.session_emit(style, entries);
      return false;
    }
    this.m_banner_lines.push(line);
    return true;
  }

  // A banner that is one line.
  private banner_whole_handle(
    style: s_log_text_style,
    line: string,
    number: number,
    entries: s_log_entry[]
  ): boolean {
    if (!style.banner_line_is_whole?.(line)) {
      return false;
    }
    this.entry_flush(entries);
    this.m_banner_lines = [line];
    this.m_banner_line = number;
    this.session_emit(style, entries);
    return true;
  }

  private session_emit(style: s_log_text_style, entries: s_log_entry[]): void {
    const lines = this.m_banner_lines;
    this.m_in_banner = false;
    this.m_banner_lines = [];
    const first = lines.find(
      (line) => line.trim().length > 0 && !k_banner_rule_regex.test(line)
    );
    const version = style.banner_version(first?.trim() ?? "");
    if (this.m_banner_version === undefined && version.length > 0) {
      this.m_banner_version = version;
    }
    this.m_session_count++;
    const session: s_log_entry_session = {
      number: this.m_session_count,
      version,
    };
    entries.push({
      kind: "session",
      session,
      ordinal: this.m_ordinal++,
      line: this.m_banner_line,
      date_text: "",
      level_text: "",
      category_path: "",
      categories: [],
      message: version,
      text: version,
      raw: lines.join("\n"),
    });
  }

  private entry_start(
    style: s_log_text_style,
    line: string,
    number: number
  ): void {
    const start = style.line_start(line);
    if (start) {
      this.m_pending = {
        continuation: [],
        date: start.date,
        date_text: start.date_text,
        fields: start.fields,
        first_text: start.rest,
        level_text: start.level_text,
        line: number,
        raw: [line],
      };
      return;
    }
    // Opens with a timestamp but the rest isn't understood: the date is the first two words.
    const second_space = line.indexOf(" ", line.indexOf(" ") + 1);
    this.m_pending = {
      continuation: [],
      date: undefined,
      date_text: second_space < 0 ? line : line.slice(0, second_space),
      fields: {},
      first_text: second_space < 0 ? "" : line.slice(second_space + 1),
      level_text: "",
      line: number,
      raw: [line],
    };
  }

  private entry_flush(entries: s_log_entry[]): void {
    const pending = this.m_pending;
    this.m_pending = undefined;
    this.m_blank_lines = [];
    if (!pending) {
      return;
    }
    const gathered = [pending.first_text, ...pending.continuation].join("\n");
    const { text, context, categorised } = this.m_style?.entry_text?.(
      gathered,
      pending.level_text
    ) ?? { text: gathered };
    const split =
      categorised === false
        ? { categories: [], category_path: "", message: text }
        : log_category_split(text);
    const entry: s_log_entry = {
      ordinal: this.m_ordinal++,
      line: pending.line,
      date_text: pending.date_text,
      level_text: pending.level_text,
      category_path: split.category_path,
      categories: split.categories,
      message: split.message,
      text,
      raw: pending.raw.join("\n"),
      ...pending.fields,
    };
    if (pending.date && !Number.isNaN(pending.date.getTime())) {
      entry.date = pending.date;
    }
    const level = log_level_from_text(pending.level_text);
    if (level !== undefined) {
      entry.level = level;
    }
    if (context !== undefined) {
      entry.context = context;
    }
    entries.push(entry);
  }
}
