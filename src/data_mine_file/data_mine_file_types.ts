// The binary datamine file as data: its header and records, whatever the layout, and what a
// layout has to provide so the generic reader and writer can handle it.

import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import type {
  e_datamine_parameter_type,
  s_datamine_record,
} from "../blam/data_mining/data_mining.ts";
import type { t_byte_order } from "../struct_io.ts";
import type {
  c_datamine_definition_file_state,
  c_datamine_definition_registry,
} from "./layout_3_definitions.ts";

// Named after the header's own version fields, "major.minor". 1.1 is Halo 3's and that of
// Halo: Reach until its beta, 2.1 is the released Halo: Reach's and adds a source flag byte,
// 3.1 is Destiny's. Halo 2's file is from before the header had a version, so its layout is
// named after the game.
export type t_data_mine_header_layout = "halo2" | "1.1" | "2.1" | "3.1";

export const k_data_mine_header_layouts: readonly t_data_mine_header_layout[] =
  ["halo2", "1.1", "2.1", "3.1"];

// A kind of record of layout halo2: the name of a C struct and its size.
export interface s_data_mine_data_type {
  name: string;
  size: number;
}

export interface s_data_mine_header {
  // 1.1 and later. In halo2 it is read out of the build string, as the game does.
  build_number: number;
  build_string: string;
  byte_order: t_byte_order;
  // halo2: the data types its records can be, which a record names by index.
  data_types?: s_data_mine_data_type[];
  // halo2: the events of the build, which a record names by index.
  event_names?: string[];
  layout: t_data_mine_header_layout;
  // halo2: how many records follow. Left out, a writer counts them.
  record_count?: number;
  // 1.1 and later; 0 in halo2, which doesn't have it.
  session_start_date: bigint;
  sessionid: string;
  // 2.1
  source_flag?: number;
  systemid: string;
  // The application name in v3_1.
  title: string;
  version_major?: number;
  version_minor?: number;
}

export interface s_datamine_definition_parameter {
  name: string;
  type: e_datamine_parameter_type;
}

// A registered event. Written once per file, ahead of the first occurrence that uses it.
export interface s_datamine_definition_v3 {
  categories: string[];
  definition_id: number;
  event_name: string;
  parameter_signature: string;
  parameters: s_datamine_definition_parameter[];
  priority: number;
}

export interface s_datamine_value {
  type: e_datamine_parameter_type;
  value: number | bigint | string;
}

// Values only, in the order the definition lists its parameters.
export interface s_datamine_occurrence_v3 {
  definition_id: number;
  event_date: bigint;
  event_index: number;
  values: readonly s_datamine_value[];
}

export interface s_datamine_file_event {
  kind: "event";
  record: s_datamine_record;
  // halo2: the bytes of a data type whose fields aren't known.
  unresolved_values?: Uint8Array;
}

export interface s_datamine_file_definition {
  definition: s_datamine_definition_v3;
  kind: "definition";
}

export interface s_datamine_file_occurrence {
  definition_id: number;
  kind: "occurrence";
  // Resolved through the definition. Name, signature and categories come from it.
  record: s_datamine_record;
  // The raw value bytes when the definition never appeared in the file.
  unresolved_values?: Uint8Array;
}

export type s_datamine_file_record =
  | s_datamine_file_event
  | s_datamine_file_definition
  | s_datamine_file_occurrence;

export interface s_datamine_file {
  encoding: t_text_encoding;
  header: s_data_mine_header;
  records: s_datamine_file_record[];
  // Offset of the first record that couldn't be read whole; undefined when the file parsed to its end.
  truncated_at?: number;
}

// What a layout keeps while one file is read or re-encoded.
export interface s_data_mine_file_state {
  byte_order: t_byte_order;
  // 3.1: the definitions met so far, by id.
  definitions: Map<number, s_datamine_definition_v3>;
  encoding: t_text_encoding;
  header: s_data_mine_header;
}

// And while one is written record by record, as the game does.
export interface s_data_mine_write_state extends s_data_mine_file_state {
  // 3.1: which registered events the file has its definition of.
  defined: c_datamine_definition_file_state;
  // 3.1: the process-wide table of registered events.
  registry: c_datamine_definition_registry;
}

// One record read, or why there is none: `partial` when the bytes end inside it (`need` is how
// long it says it is), `malformed` when what is there can't be a record.
export type t_data_mine_record_read =
  | { item: s_datamine_file_record; size: number }
  | { need: number; stop: "partial" }
  | { stop: "malformed" };

export interface s_data_mine_header_read {
  header: s_data_mine_header;
  size: number;
}

// One layout family: everything the generic code needs to know about it.
export interface s_data_mine_layout_codec {
  header_encode(
    header: s_data_mine_header,
    encoding: t_text_encoding
  ): Uint8Array;
  // What to overwrite in the header once the records are written, where it says anything of them.
  header_patch?(
    state: s_data_mine_file_state,
    records_written: number
  ): { bytes: Uint8Array; offset: number };
  // Throws DatamineError when the bytes hold no whole header.
  header_read(
    bytes: Uint8Array,
    layout: t_data_mine_header_layout,
    byte_order: t_byte_order,
    encoding: t_text_encoding
  ): s_data_mine_header_read;
  // A record of a file, as it is.
  item_encode(
    state: s_data_mine_file_state,
    item: s_datamine_file_record
  ): Uint8Array[];
  // Whether the text of a record opens with its categories. Left out, it does.
  record_categorised?(record: s_datamine_record): boolean;
  record_read(
    state: s_data_mine_file_state,
    bytes: Uint8Array,
    offset: number
  ): t_data_mine_record_read;
  // The text of a record as one log line.
  record_text(record: s_datamine_record): string;
  // A record the game commits, as the bytes the layout puts in the file for it.
  record_write(
    state: s_data_mine_write_state,
    record: s_datamine_record
  ): Uint8Array[];
}
