// The text export of a datamine file, read only:
// "MM.DD.YY HH:mm:ss.SSS %07d [<priority>] <message>", the priority being a level name or "Unknown (n)".

import {
  k_short_date_index_start_regex,
  log_banner_is_datamine_text,
  log_banner_version,
  log_date_from_groups,
  type s_log_line_start,
  type s_log_text_style,
} from "./log_text_style.ts";

const k_line_regex =
  /^(?<date>(?<month>\d{2})\.(?<day>\d{2})\.(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})\.(?<milli>\d{3})) (?<index>\d{7,})(?: (?<level>verbose|status|message|WARNING|-ERROR-|-CRITICAL-|-FATAL-|Unknown \(\d+\)))? (?<rest>.*)$/s;

function line_start(line: string): s_log_line_start | undefined {
  const groups = k_line_regex.exec(line)?.groups;
  if (!groups) {
    return;
  }
  const level_text = groups.level ?? "";
  let rest = groups.rest;
  // The exporter's priority table has "status " with a trailing space.
  if (level_text === "status" && rest.startsWith(" ")) {
    rest = rest.slice(1);
  }
  return {
    date: log_date_from_groups(groups, false),
    date_text: groups.date,
    level_text,
    rest,
    fields: { event_index: Number.parseInt(groups.index, 10) },
  };
}

export const k_log_text_style_datamine_text: s_log_text_style = {
  format: "datamine_text",
  banner_line_detect: log_banner_is_datamine_text,
  banner_version: log_banner_version,
  line_detect: (line) => k_line_regex.test(line),
  // Same opening as a Halo 3 style line.
  line_is_start: (line) => k_short_date_index_start_regex.test(line),
  line_start,
};
