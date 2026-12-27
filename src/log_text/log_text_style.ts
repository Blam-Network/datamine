// A text log is lines in one of a few styles, a banner opening each run. This is what a style
// has to provide so the parser and the writers can stay generic, and what the styles share.

import { csnzprintf } from "../blam/cseries/cseries_printf.ts";
import {
  type e_event_level,
  event_level_name,
  k_event_level_severity_strings,
} from "../blam/cseries/event_levels.ts";
import type { t_event_line_style } from "../config/data_mine_options.ts";
import type { s_log_entry, t_log_text_format } from "../reading/log_entry.ts";

// An event as a log line needs it.
export interface s_event_log_line {
  category_path: string;
  // Console form is a different string; this is the log form, "[(type)description:...]".
  context: string;
  // Netbuf columns, already formatted.
  custom_prefix?: string;
  date: Date;
  event_index: number;
  // Undefined when no provider knows it, which leaves the frame out of the game time column.
  frame_index?: number;
  // Undefined means no game in progress.
  game_time?: number;
  level: e_event_level;
  text: string;
  thread_id: number;
}

// The columns of a line that opens an entry.
export interface s_log_line_start {
  date: Date;
  date_text: string;
  fields: Partial<s_log_entry>;
  level_text: string;
  rest: string;
}

// What the gathered text of an entry holds besides the message.
export interface s_log_entry_text {
  // False when the text has no category prefix to take off.
  categorised?: boolean;
  context?: string;
  text: string;
}

export interface s_log_text_style {
  // A banner line only this style has, which settles the format before any log line.
  banner_line_detect?(line: string): boolean;
  // A whole banner on one line, where the style has such.
  banner_line_is_whole?(line: string): boolean;
  // The width of the rules around the banner, where that tells the style.
  banner_rule_length?: number;
  // The version out of the banner's first line.
  banner_version(line: string): string;
  // The banner's version line opens like a log line.
  banner_version_dated?: boolean;
  // The banner a run opens with. A style without one is only read.
  build_banner?(version: string, date: Date | undefined, utc: boolean): string;
  // Takes apart the text of an entry, continuation lines included. Default: all of it is the
  // message, behind its category prefix.
  entry_text?(text: string, level_text: string): s_log_entry_text;
  format: t_log_text_format;
  // The line of an event, cut to maximum_length characters and with its line ending.
  format_line?(
    line: s_event_log_line,
    utc: boolean,
    maximum_length: number
  ): string;
  // Whether a whole line is one of this style's.
  line_detect(line: string): boolean;
  // Whether a line opens an entry; any other line continues the entry before it.
  line_is_start(line: string): boolean;
  // The columns of a line that opens an entry; undefined when they aren't understood.
  line_start(line: string): s_log_line_start | undefined;
  // The line style of the datamine layouts that write this, where there is one.
  line_style?: t_event_line_style;
}

// Names are ours: room for the game time or session columns, both far shorter.
export const k_event_format_buffer_maximum_size = 256;
// The lower case level column.
const k_event_level_column_width = 8;

export const k_event_banner_rule_length = 80;

// "MM.DD.YY HH:MM:SS.mmm %07d ", how a Halo 3 style line and a line of a datamine text export open.
export const k_short_date_index_start_regex =
  /^\d{2}\.\d{2}\.\d{2} \d{2}:\d{2}:\d{2}\.\d{3} \d{7,} /;

const k_datamine_banner_regex = /^blamnet datamine (?<version>.*)$/;

export function log_date_from_groups(
  groups: Record<string, string>,
  full_year: boolean
): Date {
  const year = Number.parseInt(groups.year, 10);
  return new Date(
    full_year ? year : 2000 + year,
    Number.parseInt(groups.month, 10) - 1,
    Number.parseInt(groups.day, 10),
    Number.parseInt(groups.hour, 10),
    Number.parseInt(groups.minute, 10),
    Number.parseInt(groups.second, 10),
    Number.parseInt(groups.milli, 10)
  );
}

// The banner of a datamine text export names the tool before the version.
export function log_banner_is_datamine_text(line: string): boolean {
  return k_datamine_banner_regex.test(line);
}

export function log_banner_version(line: string): string {
  return k_datamine_banner_regex.exec(line)?.groups?.version.trim() ?? line;
}

export function event_level_text(
  level: e_event_level,
  style: "upper" | "lower"
): string {
  return style === "upper"
    ? (k_event_level_severity_strings[level] ?? "")
    : event_level_name(level).padEnd(k_event_level_column_width);
}

// "g%06d f%07d" in a game, eight spaces and the frame outside one.
export function game_time_and_frame_text(line: s_event_log_line): string {
  const frame_index = line.frame_index ?? 0;
  return line.game_time === undefined
    ? csnzprintf(k_event_format_buffer_maximum_size, "        f%07d", [
        frame_index,
      ])
    : csnzprintf(k_event_format_buffer_maximum_size, "g%06d f%07d", [
        line.game_time,
        frame_index,
      ]);
}

export function log_line_finish(
  content: string,
  maximum_length: number
): string {
  return `${content.slice(0, maximum_length)}\r\n`;
}

// Rule, version, rule, blank line.
export function build_plain_banner(version: string): string {
  const rule = "=".repeat(k_event_banner_rule_length);
  return `${rule}\r\n${version}\r\n${rule}\r\n\r\n`;
}
