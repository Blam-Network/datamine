// Reads binary datamine files of any layout, whole or in pieces.

import { CStructError } from "@craftycodie/cstruct";
import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import { DatamineError } from "../datamine_error.ts";
import { zip_read_single_entry } from "../transport/zip_writer.ts";
import type {
  s_data_mine_file_state,
  s_data_mine_header,
  s_data_mine_layout_codec,
  s_datamine_file,
  s_datamine_file_record,
  t_data_mine_header_layout,
} from "./data_mine_file_types.ts";
import {
  data_mine_layout_codec,
  data_mine_layout_detect,
} from "./data_mine_layouts.ts";

export interface s_datamine_read_options {
  encoding?: t_text_encoding;
  // Skips detection.
  layout?: t_data_mine_header_layout;
}

// A record, and where it was in the bytes it was read from.
export interface s_datamine_record_read {
  item: s_datamine_file_record;
  offset: number;
  size: number;
}

export interface s_datamine_records_read {
  // Where reading stopped.
  end: number;
  // With "partial", how many bytes the record at `end` says it has.
  need: number;
  records: s_datamine_record_read[];
  // "partial": the bytes end inside a record. "malformed": what is at `end` is no record.
  stop: "end" | "partial" | "malformed";
}

// Reads one file's records from wherever its bytes come from. It takes the header from the
// start of the file, then any run of bytes that begins on a record boundary, in file order or
// not: what a record needs from earlier ones (a 3.1 definition) is remembered.
export class c_datamine_file_reader {
  readonly header: s_data_mine_header;
  // Where the first record starts.
  readonly header_size: number;
  readonly encoding: t_text_encoding;
  private readonly m_codec: s_data_mine_layout_codec;
  private readonly m_state: s_data_mine_file_state;

  // `head` is the start of the file; k_data_mine_header_maximum_size bytes always hold the header.
  constructor(head: Uint8Array, options: s_datamine_read_options = {}) {
    const encoding = options.encoding ?? "utf8";
    const detected = data_mine_layout_detect(head);
    const layout = options.layout ?? detected.layout;
    this.m_codec = data_mine_layout_codec(layout);
    const { header, size } = this.m_codec.header_read(
      head,
      layout,
      detected.byte_order,
      encoding
    );
    this.header = header;
    this.header_size = size;
    this.encoding = encoding;
    this.m_state = {
      header,
      encoding,
      byte_order: header.byte_order,
      definitions: new Map(),
    };
  }

  // Reads the records in bytes that start on a record boundary, as far as they go.
  read(bytes: Uint8Array): s_datamine_records_read {
    const records: s_datamine_record_read[] = [];
    let offset = 0;
    while (offset < bytes.length) {
      let read: ReturnType<s_data_mine_layout_codec["record_read"]>;
      try {
        read = this.m_codec.record_read(this.m_state, bytes, offset);
      } catch (error) {
        if (
          !(error instanceof DatamineError || error instanceof CStructError)
        ) {
          throw error;
        }
        read = { stop: "malformed" };
      }
      if ("stop" in read) {
        return {
          records,
          end: offset,
          stop: read.stop,
          need: read.stop === "partial" ? read.need : 0,
        };
      }
      records.push({ item: read.item, offset, size: read.size });
      offset += read.size;
    }
    return { records, end: offset, stop: "end", need: 0 };
  }
}

export function read_datamine_file(
  buffer: Uint8Array,
  options: s_datamine_read_options = {}
): s_datamine_file {
  const reader = new c_datamine_file_reader(buffer, options);
  const read = reader.read(buffer.subarray(reader.header_size));
  const file: s_datamine_file = {
    header: reader.header,
    encoding: reader.encoding,
    records: read.records.map((record) => record.item),
  };
  // A short tail, a size that runs past the end, or a record that doesn't parse all stop the walk.
  if (read.stop !== "end") {
    file.truncated_at = reader.header_size + read.end;
  }
  return file;
}

// The upload is a zip with a single entry holding the datamine file.
export function read_datamine_upload(
  zip: Uint8Array,
  options: s_datamine_read_options = {}
): s_datamine_file {
  return read_datamine_file(zip_read_single_entry(zip).data, options);
}
