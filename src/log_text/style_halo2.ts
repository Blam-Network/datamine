// The Halo 2 style, from before the event system: "MM.DD.YY HH:MM:SS.mmm  <text>". The date is
// all most lines have. Only a network event has more, in its text:
// "NET <severity> <session clocks><g%06d f%07d | 8 spaces f%07d> <text>".

import { system_get_date_and_time } from "../blam/cseries/cseries_time.ts";
import {
  event_level_text,
  game_time_and_frame_text,
  log_date_from_groups,
  log_line_finish,
  type s_event_log_line,
  type s_log_line_start,
  type s_log_text_style,
} from "./log_text_style.ts";

const k_line_regex =
  /^(?<date>(?<month>\d{2})\.(?<day>\d{2})\.(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})\.(?<milli>\d{3})) {2}(?<rest>.*)$/s;
// Three clocks of 12 columns on Xbox and two on PC, with nothing between the last and the game time.
const k_network_regex =
  /^NET (?<level>verbose|status |message|WARNING|-ERROR-|-FATAL-) (?<prefix>(?:\d{2,}:\d{2}:\d{2}\.\d{3}| {12})(?: (?:\d{2,}:\d{2}:\d{2}\.\d{3}| {12})){1,2})(?:g(?<game>\d{6,}) f| {8}f)(?<frame>\d{7,}) (?<rest>.*)$/s;
// Builds of 2003 open a run with "<date>  <version> ------" instead of a banner between rules.
const k_run_regex = /^(?<version>.*\S) -{40,}$/;

const k_banner_rule_length = 92;
// Three session columns without a clock, as the Xbox builds have them.
const k_no_session_clocks = [12, 12, 12]
  .map((width) => " ".repeat(width))
  .join(" ");

function line_start(line: string): s_log_line_start | undefined {
  const groups = k_line_regex.exec(line)?.groups;
  if (!groups) {
    return;
  }
  const start: s_log_line_start = {
    date: log_date_from_groups(groups, false),
    date_text: groups.date,
    level_text: "",
    rest: groups.rest,
    fields: {},
  };
  const network = k_network_regex.exec(groups.rest)?.groups;
  if (network) {
    start.level_text = network.level.trim();
    start.rest = network.rest;
    start.fields.frame_index = Number.parseInt(network.frame, 10);
    if (network.game !== undefined) {
      start.fields.game_time = Number.parseInt(network.game, 10);
    }
    if (network.prefix.trim().length > 0) {
      start.fields.custom_prefix = network.prefix;
    }
  }
  return start;
}

// The version line of a banner is dated, and the one line banner of 2003 ends in a rule.
function banner_version(line: string): string {
  const undated = k_line_regex.exec(line)?.groups?.rest ?? line;
  return k_run_regex.exec(undated)?.groups?.version ?? undated;
}

// Every event is written the way the game writes a network event, the only kind of line it
// gives a severity. The game cuts a long line without its line ending; here the ending stays.
function format_line(
  line: s_event_log_line,
  utc: boolean,
  maximum_length: number
): string {
  const content = `${system_get_date_and_time(line.date, "short", utc)}  NET ${event_level_text(line.level, "upper")} ${line.custom_prefix ?? k_no_session_clocks}${game_time_and_frame_text(line)} ${line.text}`;
  return log_line_finish(content, maximum_length);
}

// Two blank lines, rule, the dated version, rule, two blank lines.
function build_banner(
  version: string,
  date: Date | undefined,
  utc: boolean
): string {
  const rule = "=".repeat(k_banner_rule_length);
  const dated = date
    ? `${system_get_date_and_time(date, "short", utc)}  ${version}`
    : version;
  return `\r\n\r\n${rule}\r\n${dated}\r\n${rule}\r\n\r\n\r\n`;
}

export const k_log_text_style_halo2: s_log_text_style = {
  format: "halo2_style_log",
  line_style: "halo2",
  banner_version,
  banner_version_dated: true,
  banner_line_is_whole(line) {
    const rest = k_line_regex.exec(line)?.groups?.rest;
    return rest !== undefined && k_run_regex.test(rest);
  },
  line_detect: (line) => k_line_regex.test(line),
  line_is_start: (line) => k_line_regex.test(line),
  line_start,
  // A plain line has no category, and may well open with a path or "word:".
  entry_text: (text, level_text) => ({
    text,
    categorised: level_text.length > 0,
  }),
  format_line,
  build_banner,
};
