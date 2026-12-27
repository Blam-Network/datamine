// What the layouts with a byte order marker (1.1 to 3.1) have in common: the marker, fixed
// strings, categories, parameters and their values.

import { c } from "@craftycodie/cstruct";
import {
  csnzprintf,
  printf_parse_specifiers,
} from "../blam/cseries/cseries_printf.ts";
import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import { k_error_message_buffer_maximum_size } from "../blam/cseries/event_spam.ts";
import {
  e_datamine_parameter_type,
  k_datamine_categories_maximum_count,
  k_datamine_category_name_length,
  k_datamine_event_name_length,
  k_datamine_parameter_name_length,
  k_datamine_parameter_signature_length,
  type s_datamine_record,
} from "../blam/data_mining/data_mining.ts";
import { DatamineError } from "../datamine_error.ts";
import { text_decode, text_encode } from "../platform/text.ts";
import type {
  c_struct_reader,
  c_struct_writer,
  t_byte_order,
} from "../struct_io.ts";

export const k_data_mine_byte_order_marker = 0xff_fe;

export const k_data_mine_sessionid_length = 128;
export const k_data_mine_build_string_length = 32;
export const k_data_mine_systemid_length = 160;
export const k_data_mine_title_length = 32;

// A Bungie char[size]: csstrnzcpy always keeps the NUL, so size - 1 bytes of text fit.
export function fixed_string(size: number, encoding: t_text_encoding) {
  return c.string(size - 1, encoding).padAfter(1);
}

export const k_marker = c.MagicNumber(k_data_mine_byte_order_marker, c.u16());

// The text fields take the file's encoding, so each encoding gets its own schemas.
export function schemas_by_encoding<T>(
  build: (encoding: t_text_encoding) => T
): (encoding: t_text_encoding) => T {
  const built = new Map<t_text_encoding, T>();
  return (encoding) => {
    let schemas = built.get(encoding);
    if (!schemas) {
      schemas = build(encoding);
      built.set(encoding, schemas);
    }
    return schemas;
  };
}

export const record_part_schemas = schemas_by_encoding((encoding) => ({
  event_name: fixed_string(k_datamine_event_name_length, encoding),
  parameter_signature: fixed_string(
    k_datamine_parameter_signature_length,
    encoding
  ),
  category: c.struct({
    name: fixed_string(k_datamine_category_name_length, encoding),
  }),
  parameter: c.struct({
    name: fixed_string(k_datamine_parameter_name_length, encoding),
    type: c.u32(),
  }),
}));

// The first three words: enough to tell the layouts apart.
export const s_data_mine_header_prefix = c.struct({
  marker: c.u16(),
  version_major: c.u16(),
  version_minor: c.u16(),
});

export const s_datamine_record_size = c.struct({ size: c.u32() });

// The v1 records count with signed ints, the v3_1 records with unsigned ones.
export const s_datamine_count_i32 = c.struct({ count: c.i32() });
export const s_datamine_count_u32 = c.struct({ count: c.u32() });

export const s_datamine_value_long = c.struct({ value: c.i32() });
export const s_datamine_value_int64 = c.struct({ value: c.i64() });
export const s_datamine_value_float = c.struct({ value: c.f32() });
// A string value is this length, then the bytes with no terminator.
export const s_datamine_value_string_length = c.struct({ length: c.u32() });

export function data_mine_byte_order_from_marker(
  first: number,
  second: number
): t_byte_order | undefined {
  // The marker 0xFFFE is stored in the file's own byte order.
  const high = k_data_mine_byte_order_marker >> 8;
  const low = k_data_mine_byte_order_marker & 0xff;
  if (first === high && second === low) {
    return "big";
  }
  if (first === low && second === high) {
    return "little";
  }
  return;
}

export function check_parameter_type(type: number): e_datamine_parameter_type {
  if (
    type !== e_datamine_parameter_type.long &&
    type !== e_datamine_parameter_type.int64 &&
    type !== e_datamine_parameter_type.float &&
    type !== e_datamine_parameter_type.string
  ) {
    throw new DatamineError(`unknown datamine parameter type ${type}`);
  }
  return type;
}

export function read_parameter_value(
  reader: c_struct_reader,
  type: e_datamine_parameter_type,
  encoding: t_text_encoding
): number | bigint | string {
  switch (type) {
    case e_datamine_parameter_type.long:
      return reader.read(s_datamine_value_long).value;
    case e_datamine_parameter_type.int64:
      return reader.read(s_datamine_value_int64).value;
    case e_datamine_parameter_type.float:
      return reader.read(s_datamine_value_float).value;
    default: {
      const { length } = reader.read(s_datamine_value_string_length);
      return text_decode(reader.bytes(length), encoding);
    }
  }
}

export function read_categories(
  reader: c_struct_reader,
  count: number,
  encoding: t_text_encoding
): string[] {
  if (count > k_datamine_categories_maximum_count) {
    throw new DatamineError(`datamine record has ${count} categories`);
  }
  const schema = record_part_schemas(encoding).category;
  const categories: string[] = [];
  for (let index = 0; index < count; index++) {
    categories.push(reader.read(schema).name);
  }
  return categories;
}

export function encode_datamine_parameter_value(
  writer: c_struct_writer,
  type: e_datamine_parameter_type,
  value: number | bigint | string,
  encoding: t_text_encoding
): void {
  switch (type) {
    case e_datamine_parameter_type.long:
      writer.write(s_datamine_value_long, { value: Number(value) });
      break;
    case e_datamine_parameter_type.int64:
      writer.write(s_datamine_value_int64, { value: BigInt(value) });
      break;
    case e_datamine_parameter_type.float:
      writer.write(s_datamine_value_float, { value: Number(value) });
      break;
    case e_datamine_parameter_type.string: {
      const bytes = text_encode(String(value), encoding);
      writer.write(s_datamine_value_string_length, { length: bytes.length });
      writer.bytes(bytes);
      break;
    }
    default:
      throw new DatamineError(`unknown datamine parameter type ${type}`);
  }
}

// Every record leads with its own size, so that is filled in last.
export function finish_record(
  writer: c_struct_writer,
  byte_order: t_byte_order
): Uint8Array {
  const record = writer.finish();
  s_datamine_record_size.write(
    { size: record.length },
    { into: record, endian: byte_order }
  );
  return record;
}

// Whether the bytes at offset hold all of a record that leads with its size: its size, or why not.
export function sized_record_at(
  bytes: Uint8Array,
  offset: number,
  byte_order: t_byte_order
): number | { need: number; stop: "partial" } {
  if (offset + s_datamine_record_size.size > bytes.length) {
    return { stop: "partial", need: s_datamine_record_size.size };
  }
  const { size } = s_datamine_record_size.read(bytes, {
    offset,
    endian: byte_order,
  });
  return size;
}

// The log line buffer holds 2048 characters, which is what the game formats these into.
const k_format_text_size = k_error_message_buffer_maximum_size;

// A "*" width or precision has no parameter in a record: the game takes that argument off and
// stores only the value, for "%.*s" the whole string. So the name is printed without them.
function format_without_stars(format: string): string {
  let out = "";
  let cursor = 0;
  for (const specifier of printf_parse_specifiers(format)) {
    if (specifier.width !== "*" && specifier.precision !== "*") {
      continue;
    }
    const text = format.slice(specifier.start, specifier.end);
    out += format.slice(cursor, specifier.start);
    out += text.replace(".*", "").replace("*", "");
    cursor = specifier.end;
  }
  return out + format.slice(cursor);
}

// Bungie's tools print the event name with the parameters the event was raised with, in
// order. Named parameters are the fixed ones the bridge adds (session ids, context), which
// the name has no specifier for. A format that doesn't fit its parameters is printed as far
// as it goes, and one the printf can't take is printed as it is.
export function datamine_record_format_text(record: s_datamine_record): string {
  const args: (number | bigint | string)[] = [];
  for (const parameter of record.parameters) {
    if (parameter.name.length === 0) {
      args.push(parameter.value);
    }
  }
  try {
    return csnzprintf(
      k_format_text_size,
      format_without_stars(record.event_name),
      args
    );
  } catch {
    return record.event_name;
  }
}
