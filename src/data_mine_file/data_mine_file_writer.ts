// Writes binary datamine files of any layout from their header and records.

import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import type {
  s_data_mine_file_state,
  s_data_mine_header,
  s_datamine_file,
} from "./data_mine_file_types.ts";
import { data_mine_layout_codec } from "./data_mine_layouts.ts";

export function encode_data_mine_header(
  header: s_data_mine_header,
  encoding: t_text_encoding = "utf8"
): Uint8Array {
  return data_mine_layout_codec(header.layout).header_encode(header, encoding);
}

// Header plus records in their original order. Anything past truncated_at is not written.
export function encode_datamine_file(file: s_datamine_file): Uint8Array {
  const codec = data_mine_layout_codec(file.header.layout);
  const state: s_data_mine_file_state = {
    header: file.header,
    encoding: file.encoding,
    byte_order: file.header.byte_order,
    definitions: new Map(),
  };
  const parts: Uint8Array[] = [codec.header_encode(file.header, file.encoding)];
  for (const item of file.records) {
    parts.push(...codec.item_encode(state, item));
  }
  const records_written = parts.length - 1;
  const file_bytes = new Uint8Array(
    parts.reduce((size, part) => size + part.length, 0)
  );
  let at = 0;
  for (const part of parts) {
    file_bytes.set(part, at);
    at += part.length;
  }
  if (file.header.record_count === undefined) {
    const patch = codec.header_patch?.(state, records_written);
    if (patch) {
      file_bytes.set(patch.bytes, patch.offset);
    }
  }
  return file_bytes;
}
