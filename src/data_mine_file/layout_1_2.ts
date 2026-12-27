// Layouts 1.1 and 2.1, Halo 3's and Halo: Reach's: a header behind a byte order marker, then
// records that each carry their own name, categories and typed parameters.

import { c } from "@craftycodie/cstruct";
import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import {
  k_datamine_map_name_length,
  type s_datamine_parameter,
  type s_datamine_record,
} from "../blam/data_mining/data_mining.ts";
import { DatamineError } from "../datamine_error.ts";
import {
  c_struct_reader,
  c_struct_writer,
  type t_byte_order,
} from "../struct_io.ts";
import type {
  s_data_mine_header,
  s_data_mine_layout_codec,
  s_datamine_file_record,
  t_data_mine_header_layout,
} from "./data_mine_file_types.ts";
import {
  check_parameter_type,
  datamine_record_format_text,
  encode_datamine_parameter_value,
  finish_record,
  fixed_string,
  k_data_mine_build_string_length,
  k_data_mine_sessionid_length,
  k_data_mine_systemid_length,
  k_data_mine_title_length,
  k_marker,
  read_categories,
  read_parameter_value,
  record_part_schemas,
  s_datamine_count_i32,
  schemas_by_encoding,
  sized_record_at,
} from "./layout_shared.ts";

export type t_data_mine_layout_1_2 = "1.1" | "2.1";

export const k_data_mine_layout_1_2_header_sizes: Record<
  t_data_mine_layout_1_2,
  number
> = {
  "1.1": 370,
  "2.1": 371,
};

// The version fields each layout writes when the header doesn't say.
const k_layout_versions: Record<
  t_data_mine_layout_1_2,
  { major: number; minor: number }
> = {
  "1.1": { major: 1, minor: 1 },
  "2.1": { major: 2, minor: 1 },
};

// A record can't be smaller than its header plus the two counts.
const k_event_record_minimum_size = 1312 + 8;

const schemas = schemas_by_encoding((encoding) => {
  const header_body = {
    sessionid: fixed_string(k_data_mine_sessionid_length, encoding),
    build_string: fixed_string(k_data_mine_build_string_length, encoding),
    build_number: c.i32(),
    systemid: fixed_string(k_data_mine_systemid_length, encoding),
    title: fixed_string(k_data_mine_title_length, encoding),
    session_start_date: c.u64(),
  };
  const parts = record_part_schemas(encoding);
  return {
    headers: {
      "1.1": c.struct({
        marker: k_marker,
        version_major: c.u16(),
        version_minor: c.u16(),
        ...header_body,
      }),
      "2.1": c.struct({
        marker: k_marker,
        version_major: c.u16(),
        version_minor: c.u16(),
        ...header_body,
        source_flag: c.u8(),
      }),
    },
    // Up to the category count.
    event_record: c.struct({
      size: c.u32(),
      event_name: parts.event_name,
      parameter_signature: parts.parameter_signature,
      priority: c.i32(),
      event_index: c.i32(),
      game_instance: c.u64(),
      map: fixed_string(k_datamine_map_name_length, encoding),
      event_date: c.u64(),
    }),
  };
});

function header_read(
  bytes: Uint8Array,
  layout: t_data_mine_header_layout,
  byte_order: t_byte_order,
  encoding: t_text_encoding
) {
  const size =
    k_data_mine_layout_1_2_header_sizes[layout as t_data_mine_layout_1_2];
  if (bytes.length < size) {
    throw new DatamineError(
      `datamine file is ${bytes.length} bytes, shorter than the ${size} byte ${layout} header`
    );
  }
  // Only 2.1 has a source flag.
  const {
    marker: _marker,
    ...fields
  }: { marker: number } & Omit<s_data_mine_header, "layout" | "byte_order"> =
    schemas(encoding).headers[layout as t_data_mine_layout_1_2].read(
      bytes,
      byte_order
    );
  return {
    header: { layout, byte_order, version_minor: 0, ...fields },
    size,
  };
}

function header_encode(
  header: s_data_mine_header,
  encoding: t_text_encoding
): Uint8Array {
  const layout = header.layout as t_data_mine_layout_1_2;
  const versions = k_layout_versions[layout];
  // Each layout's schema takes the fields it has and ignores the rest.
  const fields = {
    ...header,
    version_major: header.version_major ?? versions.major,
    version_minor: header.version_minor ?? versions.minor,
    source_flag: header.source_flag ?? 0,
  };
  const writer = new c_struct_writer(header.byte_order);
  writer.write(schemas(encoding).headers[layout], fields);
  return writer.finish();
}

function read_event_record(
  record: Uint8Array,
  byte_order: t_byte_order,
  encoding: t_text_encoding
): s_datamine_record {
  const parts = record_part_schemas(encoding);
  const reader = new c_struct_reader(record, byte_order);
  const head = reader.read(schemas(encoding).event_record);
  const categories = read_categories(
    reader,
    reader.read(s_datamine_count_i32).count,
    encoding
  );

  const parameter_count = reader.read(s_datamine_count_i32).count;
  const parameters: s_datamine_parameter[] = [];
  for (let index = 0; index < parameter_count; index++) {
    const parameter = reader.read(parts.parameter);
    const type = check_parameter_type(parameter.type);
    parameters.push({
      name: parameter.name,
      type,
      value: read_parameter_value(reader, type, encoding),
    });
  }

  return {
    priority: head.priority,
    event_name: head.event_name,
    parameter_signature: head.parameter_signature,
    event_index: head.event_index,
    game_info: { game_instance: head.game_instance, map: head.map },
    event_date: head.event_date,
    categories,
    parameters,
  };
}

export function encode_datamine_event_record(
  record: s_datamine_record,
  byte_order: t_byte_order,
  encoding: t_text_encoding = "utf8"
): Uint8Array {
  const parts = record_part_schemas(encoding);
  const writer = new c_struct_writer(byte_order);
  writer.write(schemas(encoding).event_record, {
    size: 0,
    event_name: record.event_name,
    parameter_signature: record.parameter_signature,
    priority: record.priority,
    event_index: record.event_index,
    game_instance: record.game_info.game_instance,
    map: record.game_info.map,
    event_date: record.event_date,
  });

  writer.write(s_datamine_count_i32, { count: record.categories.length });
  for (const category of record.categories) {
    writer.write(parts.category, { name: category });
  }

  writer.write(s_datamine_count_i32, { count: record.parameters.length });
  for (const parameter of record.parameters) {
    writer.write(parts.parameter, parameter);
    encode_datamine_parameter_value(
      writer,
      parameter.type,
      parameter.value,
      encoding
    );
  }

  return finish_record(writer, byte_order);
}

function item_record(item: s_datamine_file_record): s_datamine_record {
  if (item.kind === "definition") {
    throw new DatamineError("only layout 3.1 has definition records");
  }
  return item.record;
}

export const k_data_mine_layout_1_2_codec: s_data_mine_layout_codec = {
  header_read,
  header_encode,
  record_read(state, bytes, offset) {
    const size = sized_record_at(bytes, offset, state.byte_order);
    if (typeof size !== "number") {
      return size;
    }
    if (size < k_event_record_minimum_size) {
      return { stop: "malformed" };
    }
    if (offset + size > bytes.length) {
      return { stop: "partial", need: size };
    }
    const record = read_event_record(
      bytes.subarray(offset, offset + size),
      state.byte_order,
      state.encoding
    );
    return { item: { kind: "event", record }, size };
  },
  item_encode: (state, item) => [
    encode_datamine_event_record(
      item_record(item),
      state.byte_order,
      state.encoding
    ),
  ],
  record_write: (state, record) => [
    encode_datamine_event_record(record, state.byte_order, state.encoding),
  ],
  record_text: datamine_record_format_text,
};
