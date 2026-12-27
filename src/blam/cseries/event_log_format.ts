// Text formats for event logs and the console: the line and banner of the layout's style, the
// console line, the per-session timestamp columns and the category dump. All of them are pure
// and return text with its CRLF already attached where the log expects it.

import { data_mine_layout_behaviour } from "../../config/data_mine_options.ts";
import type { t_data_mine_header_layout } from "../../data_mine_file/data_mine_file_types.ts";
import {
  event_level_text,
  k_event_format_buffer_maximum_size,
  type s_event_log_line,
} from "../../log_text/log_text_style.ts";
import { log_text_style_of_line_style } from "../../log_text/log_text_styles.ts";
import { csnzprintf } from "./cseries_printf.ts";
import type { s_event_category_dump_row } from "./event_categories.ts";
import { e_event_level, event_level_name } from "./event_levels.ts";
import { k_error_message_buffer_maximum_size } from "./event_spam.ts";

export type { s_event_log_line } from "../../log_text/log_text_style.ts";
export { k_event_banner_rule_length } from "../../log_text/log_text_style.ts";

// A log line is cut to what the 2048 byte event buffer holds, then gets its line ending.
export const k_event_log_line_maximum_length =
  k_error_message_buffer_maximum_size - 1;

// The console keeps 1026 characters of a line for the terminal and the message buffer.
export const k_event_console_line_maximum_length = 1026;

// Sessions that get a timestamp column in networking lines.
export const k_network_maximum_sessions = 3;

// The text of one session column, "hh:mm:ss.mmm".
const k_network_timestamp_length = 12;
// The layout events are written for when none is given, the same default as the datamine's.
export const k_event_layout_default: t_data_mine_header_layout = "3.1";

export interface s_event_console_line {
  // Console form of the context stack.
  context: string;
  // Forced display prints as critical, whatever the real level was.
  forced: boolean;
  level: e_event_level;
  text: string;
}

// The line of a log file, in the style the datamine layout decides: Halo 2's for "halo2", Destiny's
// for "3.1" and Halo 3's for the layouts between. The line is cut to maximum_length characters,
// what the 2048 byte event buffer holds by default, and then gets its line ending.
export function format_event_for_log(
  line: s_event_log_line,
  layout: t_data_mine_header_layout = k_event_layout_default,
  utc = false,
  maximum_length = k_event_log_line_maximum_length
): string {
  const { line_style } = data_mine_layout_behaviour(layout);
  const style = log_text_style_of_line_style(line_style);
  if (!style.format_line) {
    throw new Error(`the ${style.format} style is only read`);
  }
  return style.format_line(line, utc, maximum_length);
}

// One "hh:mm:ss.mmm" column per session, or twelve spaces when the session has no clock,
// separated by single spaces. session_clocks are milliseconds.
export function build_networking_buffer_for_log(
  session_clocks: readonly (number | undefined)[]
): string {
  let buffer = "";
  for (
    let session_index = 0;
    session_index < k_network_maximum_sessions;
    session_index++
  ) {
    const separator =
      session_index === k_network_maximum_sessions - 1 ? "" : " ";
    const session_timestamp = session_clocks[session_index];
    if (session_timestamp === undefined) {
      buffer += " ".repeat(k_network_timestamp_length) + separator;
    } else {
      const session_sec = Math.trunc(session_timestamp / 1000);
      const session_msec = Math.trunc(session_timestamp) % 1000;
      const session_min = Math.trunc(session_sec / 60);
      const session_hour = Math.trunc(session_min / 60);
      buffer += csnzprintf(
        k_event_format_buffer_maximum_size,
        "%02d:%02d:%02d.%03d%s",
        [
          session_hour,
          session_min % 60,
          session_sec % 60,
          session_msec,
          separator,
        ]
      );
    }
  }
  return buffer;
}

// "%s %s" with the level text of the layout's line style, and " (%s)" after the text with a context.
export function format_console_line(
  line: s_event_console_line,
  layout: t_data_mine_header_layout = k_event_layout_default
): string {
  const level = line.forced ? e_event_level.critical : line.level;
  const style = data_mine_layout_behaviour(layout).line_style;
  const text = `${event_level_text(level, style === "destiny" ? "lower" : "upper")} ${line.text}`;
  return line.context.length > 0
    ? csnzprintf(k_error_message_buffer_maximum_size, "%s (%s)", [
        text,
        line.context,
      ])
    : csnzprintf(k_error_message_buffer_maximum_size, "%s", [text]);
}

// What the terminal and the message buffer get of a console line.
export function console_line_truncate(line: string): string {
  return line.slice(0, k_event_console_line_maximum_length);
}

// The banner a run opens a log file with, in the layout's style. Only Halo 2's has a date in it.
export function build_banner(
  version: string,
  layout: t_data_mine_header_layout = k_event_layout_default,
  date?: Date,
  utc = false
): string {
  const { line_style } = data_mine_layout_behaviour(layout);
  const style = log_text_style_of_line_style(line_style);
  if (!style.build_banner) {
    throw new Error(`the ${style.format} style is only read`);
  }
  return style.build_banner(version, date, utc);
}

export const k_category_dump_header =
  "ID Parent Log Output     Force      Log        Debug      Datamine   Name";

// The row has six level columns but the header names five, so which is which is partly a
// guess: display, force display, log, debugger break, remote log, then halt. The "Log"
// number is probably an event log index; we have none, so it prints 0.
export function format_category_dump(
  rows: readonly s_event_category_dump_row[]
): string {
  const lines = rows.map((row) =>
    csnzprintf(
      k_error_message_buffer_maximum_size,
      "%04d %04d %03d [%-8s] [%-8s] [%-8s] [%-8s] [%-8s] [%-8s] %s",
      [
        row.index,
        row.parent_index,
        0,
        event_level_name(row.display_level),
        event_level_name(row.force_display_level),
        event_level_name(row.log_level),
        event_level_name(row.debugger_break_level),
        event_level_name(row.remote_log_level),
        event_level_name(row.halt_level),
        row.path,
      ]
    )
  );
  return [k_category_dump_header, ...lines].join("\n");
}
