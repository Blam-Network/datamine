// The layouts of the binary datamine file: which one a file is, and the code that reads and
// writes each.

import {
  k_data_mine_file_extension,
  k_data_mine_layout_halo2_file_extension,
} from "../config/data_mine_options.ts";
import { DatamineError } from "../datamine_error.ts";
import type { t_byte_order } from "../struct_io.ts";
import type {
  s_data_mine_layout_codec,
  t_data_mine_header_layout,
} from "./data_mine_file_types.ts";
import {
  k_data_mine_layout_1_2_codec,
  k_data_mine_layout_1_2_header_sizes,
} from "./layout_1_2.ts";
import {
  k_data_mine_layout_3_codec,
  k_data_mine_layout_3_header_size,
} from "./layout_3.ts";
import {
  data_mine_layout_halo2_detect,
  k_data_mine_layout_halo2_codec,
  k_data_mine_layout_halo2_header_maximum_size,
} from "./layout_halo2.ts";
import {
  data_mine_byte_order_from_marker,
  s_data_mine_header_prefix,
} from "./layout_shared.ts";

const k_data_mine_layout_codecs: Record<
  t_data_mine_header_layout,
  s_data_mine_layout_codec
> = {
  halo2: k_data_mine_layout_halo2_codec,
  "1.1": k_data_mine_layout_1_2_codec,
  "2.1": k_data_mine_layout_1_2_codec,
  "3.1": k_data_mine_layout_3_codec,
};

export function data_mine_layout_codec(
  layout: t_data_mine_header_layout
): s_data_mine_layout_codec {
  return k_data_mine_layout_codecs[layout];
}

// The header sizes of the layouts that have a fixed one. A halo2 header is as long as its tables.
export const k_data_mine_header_layout_sizes = {
  ...k_data_mine_layout_1_2_header_sizes,
  "3.1": k_data_mine_layout_3_header_size,
};

// No header is longer than this, so this much of a file's start always holds all of it.
export const k_data_mine_header_maximum_size = Math.max(
  k_data_mine_layout_halo2_header_maximum_size,
  ...Object.values(k_data_mine_header_layout_sizes)
);

// What the files are named, by the layouts that write them.
export const k_data_mine_file_extensions: readonly string[] = [
  k_data_mine_file_extension,
  k_data_mine_layout_halo2_file_extension,
];

const k_marker_prefix_size = s_data_mine_header_prefix.size;
const k_marker_major_version_maximum = 3;

export interface s_data_mine_layout_detected {
  byte_order: t_byte_order;
  layout: t_data_mine_header_layout;
}

// The layouts that open with the byte order marker, by the version that follows it.
const k_marker_layouts = new Map<string, t_data_mine_header_layout>([
  ["1.1", "1.1"],
  ["2.1", "2.1"],
  ["3.1", "3.1"],
]);

function marker_layout_detect(
  buffer: Uint8Array
): s_data_mine_layout_detected | undefined {
  const byte_order = data_mine_byte_order_from_marker(buffer[0], buffer[1]);
  if (!byte_order) {
    return;
  }
  const { version_major, version_minor } = s_data_mine_header_prefix.read(
    buffer,
    byte_order
  );
  const version = `${version_major}.${version_minor}`;
  const layout = k_marker_layouts.get(version);
  if (!layout) {
    throw new DatamineError(`unsupported datamine version ${version}`);
  }
  return { byte_order, layout };
}

// Whether the start of a file is a datamine file's, going by as little as there is. The marker
// 0xFFFE is stored in the file's own byte order, then comes the major version. A UTF-16 text
// file opens with the same two bytes, but its next unit is a character rather than 1 to 3.
export function data_mine_head_detect(head: Uint8Array): boolean {
  if (head.length < 2) {
    return false;
  }
  const byte_order = data_mine_byte_order_from_marker(head[0], head[1]);
  if (!byte_order) {
    return data_mine_layout_halo2_detect(head) !== undefined;
  }
  if (head.length < 4) {
    return true;
  }
  const major =
    byte_order === "little"
      ? head[2] | (head[3] << 8)
      : (head[2] << 8) | head[3];
  return major >= 1 && major <= k_marker_major_version_maximum;
}

export function data_mine_layout_detect(
  buffer: Uint8Array
): s_data_mine_layout_detected {
  if (buffer.length < k_marker_prefix_size) {
    throw new DatamineError("datamine file is too short for a header");
  }
  const detected = marker_layout_detect(buffer);
  if (!detected) {
    // halo2 has no marker; it is known by its header making sense.
    const byte_order = data_mine_layout_halo2_detect(buffer);
    if (byte_order) {
      return { byte_order, layout: "halo2" };
    }
    throw new DatamineError(
      `datamine file has no byte order marker (starts ${buffer[0].toString(16)} ${buffer[1].toString(16)})`
    );
  }
  return detected;
}
