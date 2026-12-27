// The Halo 3 style, of Halo 3 and Halo: Reach:
// "MM.DD.YY HH:MM:SS.mmm %07d <g%06d f%07d | 8 spaces f%07d> <38 netbuf columns or none> <severity> <text> <context>"

import { csnzprintf } from "../blam/cseries/cseries_printf.ts";
import { system_get_date_and_time } from "../blam/cseries/cseries_time.ts";
import type { s_log_entry } from "../reading/log_entry.ts";
import {
  event_level_text,
  game_time_and_frame_text,
  k_event_format_buffer_maximum_size,
  k_short_date_index_start_regex,
  log_banner_version,
  log_date_from_groups,
  log_line_finish,
  type s_event_log_line,
  type s_log_line_start,
  type s_log_text_style,
} from "./log_text_style.ts";

const k_line_regex =
  /^(?<date>(?<month>\d{2})\.(?<day>\d{2})\.(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})\.(?<milli>\d{3})) (?<index>\d{7,}) (?:g(?<game>\d{6,}) f| {8}f)(?<frame>\d{7,}) (?<prefix>|.{38}) (?<level>verbose|status |message|WARNING|-ERROR-|-FATAL-) (?<rest>.*)$/s;

// "[(type)description:(type)description]" at the end of a line.
const k_context_regex = /^(?<text>.*?) (?<context>\[\(.*\])$/s;

const k_banner_rule_length = 92;

function line_start(line: string): s_log_line_start | undefined {
  const groups = k_line_regex.exec(line)?.groups;
  if (!groups) {
    return;
  }
  const fields: Partial<s_log_entry> = {
    event_index: Number.parseInt(groups.index, 10),
    frame_index: Number.parseInt(groups.frame, 10),
  };
  if (groups.game !== undefined) {
    fields.game_time = Number.parseInt(groups.game, 10);
  }
  if (groups.prefix.trim().length > 0) {
    fields.custom_prefix = groups.prefix;
  }
  return {
    date: log_date_from_groups(groups, false),
    date_text: groups.date,
    level_text: groups.level.trim(),
    rest: groups.rest,
    fields,
  };
}

// "%s %07d %s %s %s %s %s": date, event index, game time and frame, netbuf columns, severity,
// text, context. Without a game time the column is eight spaces and the frame, an empty netbuf
// leaves a double space and an empty context a trailing one.
function format_line(
  line: s_event_log_line,
  utc: boolean,
  maximum_length: number
): string {
  const index = csnzprintf(k_event_format_buffer_maximum_size, "%07d", [
    line.event_index,
  ]);
  const content = [
    system_get_date_and_time(line.date, "short", utc),
    index,
    game_time_and_frame_text(line),
    line.custom_prefix ?? "",
    event_level_text(line.level, "upper"),
    line.text,
    line.context,
  ].join(" ");
  return log_line_finish(content, maximum_length);
}

// As the games write it: two blank lines, rule, version, rule, two blank lines.
function build_banner(version: string): string {
  const rule = "=".repeat(k_banner_rule_length);
  return `\r\n\r\n${rule}\r\n${version}\r\n${rule}\r\n\r\n\r\n`;
}

export const k_log_text_style_halo3: s_log_text_style = {
  format: "halo3_style_log",
  line_style: "halo3",
  banner_rule_length: k_banner_rule_length,
  banner_version: log_banner_version,
  line_detect: (line) => k_line_regex.test(line),
  line_is_start: (line) => k_short_date_index_start_regex.test(line),
  line_start,
  // The line is "text context" and keeps the space when there is no context.
  entry_text(text) {
    const trimmed = text.endsWith(" ") ? text.slice(0, -1) : text;
    const match = k_context_regex.exec(trimmed)?.groups;
    return match
      ? { text: match.text, context: match.context }
      : { text: trimmed };
  },
  format_line,
  build_banner,
};
