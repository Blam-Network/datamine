// Layout 3.1, Destiny's: a wider header, then definition records that describe an event once
// and occurrence records that carry only its values.

import { c } from "@craftycodie/cstruct";
import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import type { s_datamine_parameter } from "../blam/data_mining/data_mining.ts";
import { DatamineError } from "../datamine_error.ts";
import {
  c_struct_reader,
  c_struct_writer,
  type t_byte_order,
} from "../struct_io.ts";
import type {
  s_data_mine_header,
  s_data_mine_layout_codec,
  s_datamine_definition_parameter,
  s_datamine_definition_v3,
  s_datamine_file_occurrence,
  s_datamine_occurrence_v3,
  t_data_mine_header_layout,
} from "./data_mine_file_types.ts";
import {
  check_parameter_type,
  datamine_record_format_text,
  encode_datamine_parameter_value,
  finish_record,
  fixed_string,
  k_data_mine_sessionid_length,
  k_data_mine_systemid_length,
  k_data_mine_title_length,
  k_marker,
  read_categories,
  read_parameter_value,
  record_part_schemas,
  s_datamine_count_u32,
  schemas_by_encoding,
  sized_record_at,
} from "./layout_shared.ts";

export const k_data_mine_layout_3_header_size = 472;

// v3_1 widened the build string; the u64 after it is aligned to 8.
export const k_data_mine_build_string_v3_length = 128;
export const k_data_mine_v3_alignment_padding = 2;
// The v3_1 header struct is padded out to a multiple of 8.
export const k_data_mine_v3_tail_padding = 4;

const k_version_major = 3;
const k_version_minor = 1;

export const e_datamine_record_kind_v3 = {
  definition: 1,
  occurrence: 2,
} as const;

const k_definition_record_minimum_size = 4 + 1 + 1 + 512 + 512 + 4 + 4 + 4;

const schemas = schemas_by_encoding((encoding) => {
  const parts = record_part_schemas(encoding);
  return {
    header: c.struct({
      marker: k_marker,
      version_major: c.u16(),
      version_minor: c.u16(),
      sessionid: fixed_string(k_data_mine_sessionid_length, encoding),
      build_string: fixed_string(k_data_mine_build_string_v3_length, encoding),
      alignment: c.pad(k_data_mine_v3_alignment_padding),
      session_start_date: c.u64(),
      build_number: c.i32(),
      systemid: fixed_string(k_data_mine_systemid_length, encoding),
      title: fixed_string(k_data_mine_title_length, encoding),
      tail: c.pad(k_data_mine_v3_tail_padding),
    }),
    // Up to the category count.
    definition_record: c.struct({
      size: c.u32(),
      kind: c.u8(),
      priority: c.u8(),
      event_name: parts.event_name,
      parameter_signature: parts.parameter_signature,
      definition_id: c.u32(),
    }),
  };
});

export const s_datamine_occurrence_v3_prefix = c.struct({
  size: c.u32(),
  kind: c.u8(),
  event_index: c.u32(),
  definition_id: c.u32(),
  // FILETIME
  event_date: c.u64(),
});

export const k_datamine_occurrence_v3_prefix_size =
  s_datamine_occurrence_v3_prefix.size;

function header_read(
  bytes: Uint8Array,
  layout: t_data_mine_header_layout,
  byte_order: t_byte_order,
  encoding: t_text_encoding
) {
  const size = k_data_mine_layout_3_header_size;
  if (bytes.length < size) {
    throw new DatamineError(
      `datamine file is ${bytes.length} bytes, shorter than the ${size} byte ${layout} header`
    );
  }
  const {
    marker: _marker,
    ...fields
  }: { marker: number } & Omit<s_data_mine_header, "layout" | "byte_order"> =
    schemas(encoding).header.read(bytes, byte_order);
  return {
    header: { layout, byte_order, version_minor: 0, ...fields },
    size,
  };
}

function header_encode(
  header: s_data_mine_header,
  encoding: t_text_encoding
): Uint8Array {
  const writer = new c_struct_writer(header.byte_order);
  writer.write(schemas(encoding).header, {
    ...header,
    version_major: header.version_major ?? k_version_major,
    version_minor: header.version_minor ?? k_version_minor,
  });
  return writer.finish();
}

function read_definition_record(
  record: Uint8Array,
  byte_order: t_byte_order,
  encoding: t_text_encoding
): s_datamine_definition_v3 {
  const parts = record_part_schemas(encoding);
  const reader = new c_struct_reader(record, byte_order);
  const head = reader.read(schemas(encoding).definition_record);
  const categories = read_categories(
    reader,
    reader.read(s_datamine_count_u32).count,
    encoding
  );

  const parameter_count = reader.read(s_datamine_count_u32).count;
  const parameters: s_datamine_definition_parameter[] = [];
  for (let index = 0; index < parameter_count; index++) {
    const parameter = reader.read(parts.parameter);
    parameters.push({
      name: parameter.name,
      type: check_parameter_type(parameter.type),
    });
  }

  return {
    priority: head.priority,
    event_name: head.event_name,
    parameter_signature: head.parameter_signature,
    definition_id: head.definition_id,
    categories,
    parameters,
  };
}

function read_occurrence_record(
  record: Uint8Array,
  byte_order: t_byte_order,
  encoding: t_text_encoding,
  definitions: Map<number, s_datamine_definition_v3>
): s_datamine_file_occurrence {
  const reader = new c_struct_reader(record, byte_order);
  const { event_index, definition_id, event_date } = reader.read(
    s_datamine_occurrence_v3_prefix
  );

  const definition = definitions.get(definition_id);
  if (!definition) {
    return {
      kind: "occurrence",
      definition_id,
      unresolved_values: record.subarray(k_datamine_occurrence_v3_prefix_size),
      record: {
        priority: 0,
        event_name: "",
        parameter_signature: "",
        event_index,
        game_info: { game_instance: 0n, map: "" },
        event_date,
        categories: [],
        parameters: [],
      },
    };
  }

  const parameters: s_datamine_parameter[] = definition.parameters.map(
    (parameter) => ({
      name: parameter.name,
      type: parameter.type,
      value: read_parameter_value(reader, parameter.type, encoding),
    })
  );
  return {
    kind: "occurrence",
    definition_id,
    record: {
      priority: definition.priority,
      event_name: definition.event_name,
      parameter_signature: definition.parameter_signature,
      event_index,
      game_info: { game_instance: 0n, map: "" },
      event_date,
      categories: [...definition.categories],
      parameters,
    },
  };
}

export function encode_datamine_definition_v3(
  definition: s_datamine_definition_v3,
  byte_order: t_byte_order,
  encoding: t_text_encoding = "utf8"
): Uint8Array {
  const parts = record_part_schemas(encoding);
  const writer = new c_struct_writer(byte_order);
  writer.write(schemas(encoding).definition_record, {
    size: 0,
    kind: e_datamine_record_kind_v3.definition,
    priority: definition.priority,
    event_name: definition.event_name,
    parameter_signature: definition.parameter_signature,
    definition_id: definition.definition_id,
  });

  writer.write(s_datamine_count_u32, { count: definition.categories.length });
  for (const category of definition.categories) {
    writer.write(parts.category, { name: category });
  }

  writer.write(s_datamine_count_u32, { count: definition.parameters.length });
  for (const parameter of definition.parameters) {
    writer.write(parts.parameter, parameter);
  }

  return finish_record(writer, byte_order);
}

export function encode_datamine_occurrence_v3(
  occurrence: s_datamine_occurrence_v3,
  byte_order: t_byte_order,
  encoding: t_text_encoding = "utf8",
  // Value bytes copied as they are, after any encoded values.
  raw_values?: Uint8Array
): Uint8Array {
  const writer = new c_struct_writer(byte_order);
  writer.write(s_datamine_occurrence_v3_prefix, {
    size: 0,
    kind: e_datamine_record_kind_v3.occurrence,
    event_index: occurrence.event_index,
    definition_id: occurrence.definition_id,
    event_date: occurrence.event_date,
  });
  for (const value of occurrence.values) {
    encode_datamine_parameter_value(writer, value.type, value.value, encoding);
  }
  if (raw_values) {
    writer.bytes(raw_values);
  }
  return finish_record(writer, byte_order);
}

function encode_occurrence(
  entry: s_datamine_file_occurrence,
  byte_order: t_byte_order,
  encoding: t_text_encoding
): Uint8Array {
  return encode_datamine_occurrence_v3(
    {
      event_index: entry.record.event_index,
      definition_id: entry.definition_id,
      event_date: entry.record.event_date,
      values: entry.unresolved_values ? [] : entry.record.parameters,
    },
    byte_order,
    encoding,
    entry.unresolved_values
  );
}

export const k_data_mine_layout_3_codec: s_data_mine_layout_codec = {
  header_read,
  header_encode,
  record_read(state, bytes, offset) {
    const size = sized_record_at(bytes, offset, state.byte_order);
    if (typeof size !== "number") {
      return size;
    }
    const kind = bytes[offset + 4];
    const is_occurrence = kind === e_datamine_record_kind_v3.occurrence;
    const minimum_size = is_occurrence
      ? k_datamine_occurrence_v3_prefix_size
      : k_definition_record_minimum_size;
    if (size < minimum_size) {
      return { stop: "malformed" };
    }
    if (offset + size > bytes.length) {
      return { stop: "partial", need: size };
    }
    const record = bytes.subarray(offset, offset + size);
    if (is_occurrence) {
      const item = read_occurrence_record(
        record,
        state.byte_order,
        state.encoding,
        state.definitions
      );
      return { item, size };
    }
    if (kind !== e_datamine_record_kind_v3.definition) {
      return { stop: "malformed" };
    }
    const definition = read_definition_record(
      record,
      state.byte_order,
      state.encoding
    );
    state.definitions.set(definition.definition_id, definition);
    return { item: { kind: "definition", definition }, size };
  },
  item_encode(state, item) {
    if (item.kind === "definition") {
      return [
        encode_datamine_definition_v3(
          item.definition,
          state.byte_order,
          state.encoding
        ),
      ];
    }
    if (item.kind === "occurrence") {
      return [encode_occurrence(item, state.byte_order, state.encoding)];
    }
    throw new DatamineError("layout 3.1 has no event records");
  },
  // The definition the first time the file sees the event, then the occurrence.
  record_write: (state, record) =>
    state.defined.encode_record_v3(record, state.registry, state.byte_order),
  record_text: datamine_record_format_text,
};
