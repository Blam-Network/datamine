// Datamine files as log entries: one per event or occurrence record, in file order.

import {
  date_from_filetime,
  system_get_date_and_time,
  type t_date_style,
} from "../blam/cseries/cseries_time.ts";
import {
  e_event_level,
  event_level_name,
  k_event_level_none,
} from "../blam/cseries/event_levels.ts";
import type { s_datamine_record } from "../blam/data_mining/data_mining.ts";
import { data_mine_layout_behaviour } from "../config/data_mine_options.ts";
import type {
  s_data_mine_header,
  s_datamine_file,
  s_datamine_file_record,
  t_data_mine_header_layout,
} from "../data_mine_file/data_mine_file_types.ts";
import { data_mine_layout_codec } from "../data_mine_file/data_mine_layouts.ts";
import {
  log_category_split,
  type s_log_datamine_header,
  type s_log_entry,
} from "./log_entry.ts";

export { datamine_record_format_text } from "../data_mine_file/layout_shared.ts";

// Dates are written the way the layout's own log lines have them.
function date_style_of(layout: t_data_mine_header_layout): t_date_style {
  return data_mine_layout_behaviour(layout).line_style === "destiny"
    ? "long"
    : "short";
}

export function log_header_from_datamine(
  header: s_data_mine_header
): s_log_datamine_header {
  const result: s_log_datamine_header = {
    layout: header.layout,
    byte_order: header.byte_order,
    sessionid: header.sessionid,
    build_string: header.build_string,
    build_number: header.build_number,
    systemid: header.systemid,
    title: header.title,
  };
  if (header.session_start_date !== 0n) {
    result.session_start_date = date_from_filetime(header.session_start_date);
  }
  return result;
}

function entry_from_record(
  record: s_datamine_record,
  ordinal: number,
  layout: t_data_mine_header_layout,
  definition_id: number | undefined
): s_log_entry {
  const codec = data_mine_layout_codec(layout);
  const text = codec.record_text(record);
  const split =
    codec.record_categorised?.(record) === false
      ? { categories: [], category_path: "", message: text }
      : log_category_split(text);
  const categories =
    record.categories.length > 0 ? [...record.categories] : split.categories;

  const entry: s_log_entry = {
    ordinal,
    date_text: "",
    // The halo2 layout doesn't number its records.
    ...(record.event_index >= 0 ? { event_index: record.event_index } : {}),
    level_text: `Unknown (${record.priority})`,
    category_path: categories.join(":"),
    categories,
    message: split.message,
    text,
    parameters: record.parameters.map((parameter) => ({
      name: parameter.name,
      type: parameter.type,
      value: parameter.value,
    })),
  };
  if (
    record.priority >= e_event_level.verbose &&
    record.priority <= e_event_level.critical
  ) {
    entry.level = record.priority as e_event_level;
    entry.level_text = event_level_name(entry.level);
  } else if (record.priority === k_event_level_none) {
    entry.level_text = "";
  }
  if (record.event_date !== 0n) {
    entry.date = date_from_filetime(record.event_date);
    entry.date_text = system_get_date_and_time(
      entry.date,
      date_style_of(layout)
    );
  }
  if (definition_id !== undefined) {
    entry.definition_id = definition_id;
  }
  const context = record.parameters.find(
    (parameter) => parameter.name === "context"
  );
  if (typeof context?.value === "string" && context.value.length > 0) {
    entry.context = context.value;
  }
  return entry;
}

function entry_from_unresolved(
  record: s_datamine_record,
  ordinal: number,
  layout: t_data_mine_header_layout,
  definition_id: number
): s_log_entry {
  const text = `(no definition for id ${definition_id})`;
  const entry: s_log_entry = {
    ordinal,
    date_text: "",
    event_index: record.event_index,
    definition_id,
    level_text: "",
    category_path: "",
    categories: [],
    message: text,
    text,
  };
  if (record.event_date !== 0n) {
    entry.date = date_from_filetime(record.event_date);
    entry.date_text = system_get_date_and_time(
      entry.date,
      date_style_of(layout)
    );
  }
  return entry;
}

// The session row that stands for the file's header.
export function log_session_from_datamine(
  header: s_data_mine_header
): s_log_entry {
  const session: s_log_entry = {
    kind: "session",
    session: {
      number: 1,
      version: header.build_string,
      session_id: header.sessionid,
    },
    ordinal: 0,
    date_text: "",
    level_text: "",
    category_path: "",
    categories: [],
    message: header.build_string,
    text: header.build_string,
  };
  if (header.session_start_date !== 0n) {
    session.date = date_from_filetime(header.session_start_date);
    session.date_text = system_get_date_and_time(
      session.date,
      date_style_of(header.layout)
    );
  }
  return session;
}

// One record of a file as a log entry. A definition is no event, so it has none.
export function log_entry_from_datamine(
  item: s_datamine_file_record,
  ordinal: number,
  layout: t_data_mine_header_layout
): s_log_entry | undefined {
  if (item.kind === "definition") {
    return;
  }
  if (item.kind === "event") {
    return entry_from_record(item.record, ordinal, layout, undefined);
  }
  return item.unresolved_values
    ? entry_from_unresolved(item.record, ordinal, layout, item.definition_id)
    : entry_from_record(item.record, ordinal, layout, item.definition_id);
}

export function log_entries_from_datamine(
  file: s_datamine_file
): s_log_entry[] {
  const entries: s_log_entry[] = [log_session_from_datamine(file.header)];
  for (const item of file.records) {
    const entry = log_entry_from_datamine(
      item,
      entries.length,
      file.header.layout
    );
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}
