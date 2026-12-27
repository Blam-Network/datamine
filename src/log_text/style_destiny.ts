// The Destiny style: "MM/DD/YYYY HH:MM:SS.mmm g%08d %08X %-8s <text>"

import { csnzprintf } from "../blam/cseries/cseries_printf.ts";
import { system_get_date_and_time } from "../blam/cseries/cseries_time.ts";
import {
  build_plain_banner,
  event_level_text,
  k_event_banner_rule_length,
  k_event_format_buffer_maximum_size,
  log_banner_version,
  log_date_from_groups,
  log_line_finish,
  type s_event_log_line,
  type s_log_line_start,
  type s_log_text_style,
} from "./log_text_style.ts";

const k_line_regex =
  /^(?<date>(?<month>\d{2})\/(?<day>\d{2})\/(?<year>\d{4}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})\.(?<milli>\d{3})) g(?<game>\d{8,}) (?<thread>[0-9A-Fa-f]{8}) (?<level>[a-z]+) (?<rest>.*)$/s;
const k_start_regex = /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}\.\d{3} g\d{8,} /;

const k_level_column_width = 8;

function line_start(line: string): s_log_line_start | undefined {
  const groups = k_line_regex.exec(line)?.groups;
  if (!groups) {
    return;
  }
  // The level is padded to a column before the one separating space.
  let rest = groups.rest;
  let padding = k_level_column_width - groups.level.length;
  while (padding > 0 && rest.startsWith(" ")) {
    rest = rest.slice(1);
    padding--;
  }
  return {
    date: log_date_from_groups(groups, true),
    date_text: groups.date,
    level_text: groups.level,
    rest,
    fields: {
      game_time: Number.parseInt(groups.game, 10),
      thread_id: Number.parseInt(groups.thread, 16),
    },
  };
}

// "%s g%08d %08X %-8s %s": date, game time, thread id, level padded to eight, text. There is no
// index, frame, netbuf or context column.
function format_line(
  line: s_event_log_line,
  utc: boolean,
  maximum_length: number
): string {
  const game_time = csnzprintf(k_event_format_buffer_maximum_size, "g%08d", [
    line.game_time ?? 0,
  ]);
  const thread_id = csnzprintf(k_event_format_buffer_maximum_size, "%08X", [
    line.thread_id,
  ]);
  const content = [
    system_get_date_and_time(line.date, "long", utc),
    game_time,
    thread_id,
    event_level_text(line.level, "lower"),
    line.text,
  ].join(" ");
  return log_line_finish(content, maximum_length);
}

export const k_log_text_style_destiny: s_log_text_style = {
  format: "destiny_style_log",
  line_style: "destiny",
  banner_rule_length: k_event_banner_rule_length,
  banner_version: log_banner_version,
  line_detect: (line) => k_line_regex.test(line),
  line_is_start: (line) => k_start_regex.test(line),
  line_start,
  format_line,
  build_banner: build_plain_banner,
};
