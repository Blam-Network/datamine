// The halo2 layout: Halo 2's .dmd files. The file has no marker and no version field, so the
// layout is named after the game. The header lists the events and data types the build knew, and
// each record is a fixed header followed by one data type's C struct.
//
// A record maps onto the same s_datamine_record the later layouts use:
// - a network event is its level and its text, like an event of the later games;
// - any other record keeps its event name, has no level, and names its data type where the later
//   layouts have the parameter signature;
// - the sessions in the record header are the parameters the later games' event bridge adds.

import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import { k_event_level_none } from "../blam/cseries/event_levels.ts";
import {
  e_datamine_parameter_type,
  type s_datamine_parameter,
  type s_datamine_record,
} from "../blam/data_mining/data_mining.ts";
import { DatamineError } from "../datamine_error.ts";
import { text_decode, text_encode } from "../platform/text.ts";
import type { t_byte_order } from "../struct_io.ts";
import type {
  s_data_mine_data_type,
  s_data_mine_file_state,
  s_data_mine_header,
  s_data_mine_header_read,
  s_data_mine_layout_codec,
  s_datamine_file_event,
  t_data_mine_header_layout,
  t_data_mine_record_read,
} from "./data_mine_file_types.ts";
import {
  data_mine_field_size,
  data_mine_fields_size,
  k_data_mine_data_type_fields,
  k_data_mine_event_data_types,
  k_data_mine_events,
  k_data_mine_map_length,
  k_data_mine_network_event_name,
  k_data_mine_network_event_type,
  type t_data_mine_field,
} from "./layout_halo2_tables.ts";
import { datamine_record_format_text } from "./layout_shared.ts";

const k_string_length = 256;
const k_name_length = 64;
// The game refuses tables of 64 entries or more.
const k_table_maximum_count = 63;
const k_record_count_maximum = 0x10_00_00;
// The largest record buffer any build has, which a record has to fit in.
const k_data_type_maximum_size = 0x4_00_00;
const k_tables_offset = 4 + 4 * k_string_length;
const k_data_type_entry_size = k_name_length + 4;
const k_printable_regex = /^[\x20-\x7e]*$/;

// No header is longer than this.
export const k_data_mine_layout_halo2_header_maximum_size =
  k_tables_offset +
  4 +
  k_table_maximum_count * k_name_length +
  4 +
  k_table_maximum_count * k_data_type_entry_size;

// The record header: two indices, the date, two clocks, three sessions, the game, and the
// pointer the game keeps to the data that follows.
const k_record_header_size = 88;
const k_world_time_offset = 8;
const k_session_time_offset = 16;
const k_game_time_offset = 20;
const k_sessions_offset = 24;
const k_session_size = 16;
const k_session_timestamp_offset = 8;
const k_game_id_offset = 72;

// What the game writes where there is no session or no game. The record has 0 there instead,
// as the later layouts do.
const k_none_32 = 0xff_ff_ff_ff;
const k_none_64 = 0xff_ff_ff_ff_ff_ff_ff_ffn;

// The game copies text into char[512] and carries on in another record with what didn't fit.
const k_network_event_text_size = 512;

const k_data_type_prefix = "_data_type_";
const k_event_prefix_regex = /^_event_/;
const k_session_names = ["squad", "target", "group"] as const;
const k_session_time_name = "session time";
const k_game_time_name = "game time";
const k_record_header_parameter_names = new Set<string>([
  ...k_session_names.flatMap((name) => [
    `${name} session id`,
    `${name} session timestamp`,
  ]),
  k_session_time_name,
  k_game_time_name,
]);

const k_filetime_ticks_per_millisecond = 10_000n;
const k_float_digits = 6;
// "02.MM.DD.<build number>" on Xbox, "<build number>.YY.MM.DD.HHMM.<branch>" on PC, then
// "__<configuration>". The game itself only understands the first and takes 0 for the other.
const k_xbox_build_regex = /^\d{2}\.\d{2}\.\d{2}\.(\d+)(?:_|$)/;
const k_pc_build_regex = /^(\d+)\.\d{2}\.\d{2}\.\d{2}\.\d{4}\./;

interface s_tables {
  data_types: readonly s_data_mine_data_type[];
  event_names: readonly string[];
}

// The tables a file is written with when its header brings none: Halo 2's on Xbox, where a map
// name is a char[256].
const k_default_tables: s_tables = {
  event_names: k_data_mine_events.map(([event]) => event),
  data_types: [...k_data_mine_data_type_fields].map(([name, fields]) => ({
    name,
    size: data_mine_fields_size(fields, 1),
  })),
};

function tables_of(header: s_data_mine_header): s_tables {
  return {
    event_names: header.event_names ?? k_default_tables.event_names,
    data_types: header.data_types ?? k_default_tables.data_types,
  };
}

function view_of(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function build_number_from_string(build: string): number {
  const match = k_pc_build_regex.exec(build) ?? k_xbox_build_regex.exec(build);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function read_string(
  bytes: Uint8Array,
  offset: number,
  size: number,
  encoding: t_text_encoding
): string {
  const field = bytes.subarray(offset, offset + size);
  const length = field.indexOf(0);
  return text_decode(length < 0 ? field : field.subarray(0, length), encoding);
}

// A char[size]: the text cut to size - 1 bytes, the rest left zero.
function write_string(
  into: Uint8Array,
  offset: number,
  size: number,
  text: string,
  encoding: t_text_encoding
): void {
  into.set(text_encode(text, encoding).subarray(0, size - 1), offset);
}

// Undefined when the bytes don't open with a whole header that makes sense in this byte order.
function header_parse(
  bytes: Uint8Array,
  byte_order: t_byte_order,
  encoding: t_text_encoding
): s_data_mine_header_read | undefined {
  if (bytes.length < k_tables_offset + 4) {
    return;
  }
  const view = view_of(bytes);
  const little = byte_order === "little";
  const record_count = view.getInt32(0, little);
  const event_count = view.getInt32(k_tables_offset, little);
  if (
    record_count < 0 ||
    record_count > k_record_count_maximum ||
    event_count < 1 ||
    event_count > k_table_maximum_count
  ) {
    return;
  }
  const strings = [0, 1, 2, 3].map((index) =>
    read_string(bytes, 4 + index * k_string_length, k_string_length, encoding)
  );
  if (!strings.every((text) => k_printable_regex.test(text))) {
    return;
  }

  let offset = k_tables_offset + 4;
  if (bytes.length < offset + event_count * k_name_length + 4) {
    return;
  }
  const event_names: string[] = [];
  for (let index = 0; index < event_count; index++) {
    event_names.push(read_string(bytes, offset, k_name_length, encoding));
    offset += k_name_length;
  }
  const data_type_count = view.getInt32(offset, little);
  offset += 4;
  if (
    data_type_count < 1 ||
    data_type_count > k_table_maximum_count ||
    bytes.length < offset + data_type_count * k_data_type_entry_size
  ) {
    return;
  }
  const data_types: s_data_mine_data_type[] = [];
  for (let index = 0; index < data_type_count; index++) {
    data_types.push({
      name: read_string(bytes, offset, k_name_length, encoding),
      size: view.getInt32(offset + k_name_length, little),
    });
    offset += k_data_type_entry_size;
  }
  if (
    !(
      event_names.every((name) => k_event_prefix_regex.test(name)) &&
      data_types.every(
        ({ name, size }) =>
          name.startsWith(k_data_type_prefix) &&
          size > 0 &&
          size <= k_data_type_maximum_size
      )
    )
  ) {
    return;
  }

  const [sessionid, title, build_string, systemid] = strings;
  return {
    size: offset,
    header: {
      layout: "halo2",
      byte_order,
      sessionid,
      title,
      build_string,
      build_number: build_number_from_string(build_string),
      systemid,
      // The file doesn't say when the session began.
      session_start_date: 0n,
      record_count,
      event_names,
      data_types,
    },
  };
}

// The file has no marker, so this goes by the header making sense. `head` has to hold all of
// it: k_data_mine_layout_halo2_header_maximum_size bytes always do.
export function data_mine_layout_halo2_detect(
  head: Uint8Array
): t_byte_order | undefined {
  return (["little", "big"] as const).find(
    (byte_order) => header_parse(head, byte_order, "utf8") !== undefined
  );
}

function header_read(
  bytes: Uint8Array,
  _layout: t_data_mine_header_layout,
  byte_order: t_byte_order,
  encoding: t_text_encoding
): s_data_mine_header_read {
  const read = header_parse(bytes, byte_order, encoding);
  if (!read) {
    throw new DatamineError("not a halo2 datamine file, or its header is cut");
  }
  return read;
}

function header_encode(
  header: s_data_mine_header,
  encoding: t_text_encoding
): Uint8Array {
  const { event_names, data_types } = tables_of(header);
  const little = header.byte_order === "little";
  const bytes = new Uint8Array(
    k_tables_offset +
      4 +
      event_names.length * k_name_length +
      4 +
      data_types.length * k_data_type_entry_size
  );
  const view = view_of(bytes);
  view.setInt32(0, header.record_count ?? 0, little);
  const strings = [
    header.sessionid,
    header.title,
    header.build_string,
    header.systemid,
  ];
  for (const [index, text] of strings.entries()) {
    const offset = 4 + index * k_string_length;
    write_string(bytes, offset, k_string_length, text, encoding);
  }
  let offset = k_tables_offset;
  view.setInt32(offset, event_names.length, little);
  offset += 4;
  for (const name of event_names) {
    write_string(bytes, offset, k_name_length, name, encoding);
    offset += k_name_length;
  }
  view.setInt32(offset, data_types.length, little);
  offset += 4;
  for (const { name, size } of data_types) {
    write_string(bytes, offset, k_name_length, name, encoding);
    view.setInt32(offset + k_name_length, size, little);
    offset += k_data_type_entry_size;
  }
  return bytes;
}

// The field list of a data type, and how wide its map names are: the name alone doesn't tell
// the Xbox struct from the PC one, the size does. Undefined for a type that isn't known.
function fields_of(
  data_type: s_data_mine_data_type
):
  | { fields: readonly t_data_mine_field[]; map_character_size: number }
  | undefined {
  const fields = k_data_mine_data_type_fields.get(data_type.name);
  const map_character_size = fields
    ? [1, 2].find(
        (size) => data_mine_fields_size(fields, size) === data_type.size
      )
    : undefined;
  return fields && map_character_size !== undefined
    ? { fields, map_character_size }
    : undefined;
}

function read_wide_string(
  view: DataView,
  offset: number,
  length: number,
  little: boolean
): string {
  let text = "";
  for (let index = 0; index < length; index++) {
    const unit = view.getUint16(offset + index * 2, little);
    if (unit === 0) {
      break;
    }
    text += String.fromCharCode(unit);
  }
  return text;
}

function read_fields(
  state: s_data_mine_file_state,
  data_type: s_data_mine_data_type,
  data: Uint8Array
): s_datamine_parameter[] | undefined {
  const known = fields_of(data_type);
  if (!known) {
    return;
  }
  const view = view_of(data);
  const little = state.byte_order === "little";
  const { long, float, int64, string } = e_datamine_parameter_type;
  const values: s_datamine_parameter[] = [];
  let offset = 0;
  for (const [name, kind] of known.fields) {
    const size = data_mine_field_size(kind, known.map_character_size);
    switch (kind) {
      case "pad":
        break;
      case "long":
        values.push({ name, type: long, value: view.getInt32(offset, little) });
        break;
      case "byte":
        values.push({ name, type: long, value: data[offset] });
        break;
      case "real":
        values.push({
          name,
          type: float,
          value: view.getFloat32(offset, little),
        });
        break;
      case "qword":
        values.push({
          name,
          type: int64,
          value: view.getBigUint64(offset, little),
        });
        break;
      default:
        values.push({
          name,
          type: string,
          value:
            kind === "map" && known.map_character_size === 2
              ? read_wide_string(view, offset, k_data_mine_map_length, little)
              : read_string(data, offset, size, state.encoding),
        });
    }
    offset += size;
  }
  return values;
}

function write_fields(
  state: s_data_mine_file_state,
  data_type: s_data_mine_data_type,
  record: s_datamine_record,
  data: Uint8Array
): void {
  const known = fields_of(data_type);
  if (!known) {
    throw new DatamineError(
      `the halo2 layout can't write ${data_type.name}: its fields aren't known`
    );
  }
  const view = view_of(data);
  const little = state.byte_order === "little";
  const values = new Map<string, number | bigint | string>();
  // The first of a name wins, as a lookup in the list would have it.
  for (const { name, value } of [...record.parameters].reverse()) {
    values.set(name, value);
  }
  let offset = 0;
  for (const [name, kind] of known.fields) {
    const size = data_mine_field_size(kind, known.map_character_size);
    const value = values.get(name);
    if (kind === "pad" || value === undefined) {
      offset += size;
      continue;
    }
    switch (kind) {
      case "long":
        view.setInt32(offset, Number(value), little);
        break;
      case "byte":
        view.setUint8(offset, Number(value));
        break;
      case "real":
        view.setFloat32(offset, Number(value), little);
        break;
      case "qword":
        view.setBigUint64(offset, BigInt(value), little);
        break;
      default:
        if (kind === "map" && known.map_character_size === 2) {
          const text = String(value).slice(0, k_data_mine_map_length - 1);
          for (let index = 0; index < text.length; index++) {
            view.setUint16(offset + index * 2, text.charCodeAt(index), little);
          }
        } else {
          write_string(data, offset, size, String(value), state.encoding);
        }
    }
    offset += size;
  }
}

// The sessions and clocks of the record header, named as the later games' event bridge names them.
function read_record_header_parameters(
  view: DataView,
  offset: number,
  little: boolean
): s_datamine_parameter[] {
  const { long, int64 } = e_datamine_parameter_type;
  const parameters: s_datamine_parameter[] = [];
  for (const [index, name] of k_session_names.entries()) {
    const at = offset + k_sessions_offset + index * k_session_size;
    const id = view.getBigUint64(at, little);
    const in_session = id !== k_none_64;
    parameters.push(
      {
        name: `${name} session id`,
        type: int64,
        value: in_session ? BigInt.asIntN(64, id) : 0n,
      },
      {
        name: `${name} session timestamp`,
        type: long,
        value: in_session
          ? view.getUint32(at + k_session_timestamp_offset, little)
          : 0,
      }
    );
  }
  parameters.push(
    {
      name: k_session_time_name,
      type: long,
      value: view.getUint32(offset + k_session_time_offset, little),
    },
    {
      name: k_game_time_name,
      type: long,
      value: view.getUint32(offset + k_game_time_offset, little),
    }
  );
  return parameters;
}

function record_read(
  state: s_data_mine_file_state,
  bytes: Uint8Array,
  offset: number
): t_data_mine_record_read {
  if (offset + k_record_header_size > bytes.length) {
    return { stop: "partial", need: k_record_header_size };
  }
  const view = view_of(bytes);
  const little = state.byte_order === "little";
  const { event_names, data_types } = tables_of(state.header);
  const event_name = event_names[view.getInt32(offset, little)];
  const data_type = data_types[view.getInt32(offset + 4, little)];
  if (event_name === undefined || data_type === undefined) {
    return { stop: "malformed" };
  }
  const size = k_record_header_size + data_type.size;
  if (offset + size > bytes.length) {
    return { stop: "partial", need: size };
  }

  const data = bytes.subarray(offset + k_record_header_size, offset + size);
  const fields = read_fields(state, data_type, data);
  const header_parameters = read_record_header_parameters(view, offset, little);
  const game_id = view.getBigUint64(offset + k_game_id_offset, little);
  const record: s_datamine_record = {
    priority: k_event_level_none,
    event_name,
    parameter_signature: data_type.name,
    // The records aren't numbered.
    event_index: -1,
    game_info: {
      game_instance: game_id === k_none_64 ? 0n : game_id,
      map: "",
    },
    event_date: view.getBigUint64(offset + k_world_time_offset, little),
    categories: [],
    parameters: [...(fields ?? []), ...header_parameters],
  };
  const item: s_datamine_file_event = { kind: "event", record };
  if (!fields) {
    item.unresolved_values = data.slice();
  } else if (data_type.name === k_data_mine_network_event_type) {
    const [level, text] = fields.map((field) => field.value);
    record.priority = Number(level);
    // The name of an event is a printf format everywhere else.
    record.event_name = String(text).replaceAll("%", "%%");
    record.parameter_signature = "";
    record.parameters = header_parameters;
  }
  return { item, size };
}

function parameter_value(
  record: s_datamine_record,
  name: string
): number | bigint | string | undefined {
  return record.parameters.find((parameter) => parameter.name === name)?.value;
}

function milliseconds_since(start: bigint, date: bigint): number {
  return start !== 0n && date > start
    ? Number((date - start) / k_filetime_ticks_per_millisecond)
    : 0;
}

// A record's bytes, the data left zero.
function record_create(
  state: s_data_mine_file_state,
  record: s_datamine_record,
  event_name: string,
  data_type_name: string
): { data: Uint8Array; data_type: s_data_mine_data_type; bytes: Uint8Array } {
  const { event_names, data_types } = tables_of(state.header);
  const event_index = event_names.indexOf(event_name);
  const data_type_index = data_types.findIndex(
    (type) => type.name === data_type_name
  );
  if (event_index < 0 || data_type_index < 0) {
    throw new DatamineError(
      `the halo2 file has no ${event_index < 0 ? event_name : data_type_name} in its tables`
    );
  }
  const data_type = data_types[data_type_index];
  const bytes = new Uint8Array(k_record_header_size + data_type.size);
  const view = view_of(bytes);
  const little = state.byte_order === "little";
  view.setInt32(0, event_index, little);
  view.setInt32(4, data_type_index, little);
  view.setBigUint64(k_world_time_offset, record.event_date, little);

  const session_time = Number(
    parameter_value(record, k_session_time_name) ??
      milliseconds_since(state.header.session_start_date, record.event_date)
  );
  const game_time = Number(
    parameter_value(record, k_game_time_name) ?? session_time
  );
  view.setUint32(k_session_time_offset, session_time, little);
  view.setUint32(k_game_time_offset, game_time, little);
  for (const [index, name] of k_session_names.entries()) {
    const at = k_sessions_offset + index * k_session_size;
    const id = BigInt(parameter_value(record, `${name} session id`) ?? 0);
    const timestamp = Number(
      parameter_value(record, `${name} session timestamp`) ?? 0
    );
    view.setBigUint64(at, id === 0n ? k_none_64 : id, little);
    view.setUint32(
      at + k_session_timestamp_offset,
      id === 0n ? k_none_32 : timestamp,
      little
    );
  }
  const { game_instance } = record.game_info;
  view.setBigUint64(
    k_game_id_offset,
    game_instance === 0n ? k_none_64 : game_instance,
    little
  );
  return {
    bytes,
    data_type,
    data: bytes.subarray(k_record_header_size),
  };
}

// The data type of a record that is one of the file's own events; undefined for anything
// else, which is written as a network event.
function struct_type_name(
  state: s_data_mine_file_state,
  record: s_datamine_record
): string | undefined {
  if (record.parameter_signature.startsWith(k_data_type_prefix)) {
    return record.parameter_signature;
  }
  return tables_of(state.header).event_names.includes(record.event_name)
    ? k_data_mine_event_data_types.get(record.event_name)
    : undefined;
}

function record_encode(
  state: s_data_mine_file_state,
  record: s_datamine_record,
  unresolved_values?: Uint8Array
): Uint8Array[] {
  const type_name = struct_type_name(state, record);
  if (type_name !== undefined) {
    const { bytes, data, data_type } = record_create(
      state,
      record,
      record.event_name,
      type_name
    );
    if (unresolved_values) {
      data.set(unresolved_values.subarray(0, data.length));
    } else {
      write_fields(state, data_type, record, data);
    }
    return [bytes];
  }

  // Like the game, one record for every 511 bytes of the text, and one for no text at all.
  const text = text_encode(datamine_record_format_text(record), state.encoding);
  const step = k_network_event_text_size - 1;
  const records: Uint8Array[] = [];
  for (let at = 0; at < text.length || at === 0; at += step) {
    const { bytes, data } = record_create(
      state,
      record,
      k_data_mine_network_event_name,
      k_data_mine_network_event_type
    );
    data[0] = record.priority;
    data.set(text.subarray(at, at + step), 1);
    records.push(bytes);
  }
  return records;
}

function field_text({ name, type, value }: s_datamine_parameter): string {
  if (type === e_datamine_parameter_type.float) {
    return `${name}=${Number((value as number).toPrecision(k_float_digits))}`;
  }
  return `${name}=${value}`;
}

// Only a network event has categories, in its text. Any other record is one of the game's own
// events, and the name its text opens with is the event's.
function record_is_network_event(record: s_datamine_record): boolean {
  return !record.parameter_signature.startsWith(k_data_type_prefix);
}

// A network event reads as its text. Any other record reads as "event: field=value, ...".
function record_text(record: s_datamine_record): string {
  if (record_is_network_event(record)) {
    return datamine_record_format_text(record);
  }
  const fields = record.parameters.filter(
    (parameter) => !k_record_header_parameter_names.has(parameter.name)
  );
  const name = record.event_name.replace(k_event_prefix_regex, "");
  const text =
    fields.length > 0
      ? fields
          .filter((field) => field.value !== "")
          .map(field_text)
          .join(", ")
      : `(${record.parameter_signature})`;
  return `${name}: ${text}`;
}

export const k_data_mine_layout_halo2_codec: s_data_mine_layout_codec = {
  header_read,
  header_encode,
  // The header leads with the number of records, known only once they are written.
  header_patch(state, records_written) {
    const bytes = new Uint8Array(4);
    view_of(bytes).setInt32(0, records_written, state.byte_order === "little");
    return { offset: 0, bytes };
  },
  record_read,
  item_encode(state, item) {
    if (item.kind !== "event") {
      throw new DatamineError("the halo2 layout has only event records");
    }
    return record_encode(state, item.record, item.unresolved_values);
  },
  record_write: record_encode,
  record_categorised: record_is_network_event,
  record_text,
};
