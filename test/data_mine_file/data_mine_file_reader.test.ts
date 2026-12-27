import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  e_datamine_parameter_type,
  type s_datamine_record,
} from "../../src/blam/data_mining/data_mining.ts";
import {
  c_datamine_file_reader,
  read_datamine_file,
} from "../../src/data_mine_file/data_mine_file_reader.ts";
import type { s_datamine_file_record } from "../../src/data_mine_file/data_mine_file_types.ts";
import {
  encode_data_mine_header,
  encode_datamine_file,
} from "../../src/data_mine_file/data_mine_file_writer.ts";
import { k_data_mine_header_maximum_size } from "../../src/data_mine_file/data_mine_layouts.ts";
import {
  c_datamine_definition_file_state,
  c_datamine_definition_registry,
} from "../../src/data_mine_file/layout_3_definitions.ts";
import { buffer_of } from "../support/buffers.ts";
import { sample_session_file } from "../support/datamine_files.ts";

const k_halo2_fixtures = join(import.meta.dirname, "../fixtures/halo2");

// A file of each kind of layout whose records are read on their own: made up sessions for 1.1
// and 2.1, one of them cut inside its last record, and the halo2 files the game's code wrote.
function files_to_read(): [string, Uint8Array][] {
  const little = buffer_of(
    encode_datamine_file(sample_session_file("1.1", "little", 150))
  );
  const big = buffer_of(
    encode_datamine_file(sample_session_file("2.1", "big", 150))
  );
  return [
    ["a 1.1 file, little endian", little],
    ["a 1.1 file cut inside a record", little.subarray(0, -700)],
    ["a 2.1 file, big endian", big],
    ...readdirSync(k_halo2_fixtures)
      .filter((name) => name.endsWith(".dmd"))
      .map((name): [string, Uint8Array] => [
        `halo2 ${name}`,
        readFileSync(join(k_halo2_fixtures, name)),
      ]),
  ];
}

// Reads a file the way a viewer does: the header from its start, then pieces of a size, each
// starting where the last one stopped.
function read_in_pieces(
  bytes: Uint8Array,
  piece_size: number
): { records: s_datamine_file_record[]; stopped_at: number } {
  const reader = new c_datamine_file_reader(
    bytes.subarray(0, k_data_mine_header_maximum_size)
  );
  const records: s_datamine_file_record[] = [];
  let offset = reader.header_size;
  let want = piece_size;
  while (offset < bytes.length) {
    const read = reader.read(bytes.subarray(offset, offset + want));
    for (const record of read.records) {
      records.push(record.item);
      // What a viewer keeps of a record is enough to read it again on its own.
      const [again] = reader.read(
        bytes.subarray(
          offset + record.offset,
          offset + record.offset + record.size
        )
      ).records;
      expect(again.item).toEqual(record.item);
    }
    offset += read.end;
    if (read.stop === "malformed" || offset + read.need > bytes.length) {
      break;
    }
    // A record longer than the piece: take as much as it says it needs.
    want = Math.max(piece_size, read.need);
  }
  return { records, stopped_at: offset };
}

describe("reading a file in pieces", () => {
  it.each(
    files_to_read()
  )("gives what reading %s whole gives", (_name, bytes) => {
    const whole = read_datamine_file(bytes);
    expect(whole.records.length).toBeGreaterThan(3);
    for (const piece_size of [1500, 4096, 65_536]) {
      const pieces = read_in_pieces(bytes, piece_size);
      expect(pieces.records).toEqual(whole.records);
      expect(pieces.stopped_at).toBe(whole.truncated_at ?? bytes.length);
    }
  });

  it("stops where a file is cut", () => {
    const [, [, cut]] = files_to_read();
    const whole = read_datamine_file(cut);
    expect(whole.records).toHaveLength(149);
    expect(whole.truncated_at).toBeLessThan(cut.length);
  });

  it("remembers a 3.1 definition for the occurrences in later pieces", () => {
    const record: s_datamine_record = {
      priority: 3,
      event_name: "networking:hello %s %d",
      parameter_signature: "%s, %d, ",
      event_index: 0,
      game_info: { game_instance: 0n, map: "" },
      event_date: 0x01_dd_00_00_aa_bb_cc_ddn,
      categories: ["networking"],
      parameters: [
        { name: "", type: e_datamine_parameter_type.string, value: "bob" },
        { name: "", type: e_datamine_parameter_type.long, value: 5 },
      ],
    };
    const registry = new c_datamine_definition_registry({
      first_definition_id: 50,
    });
    const state = new c_datamine_definition_file_state();
    const parts = [
      encode_data_mine_header({
        layout: "3.1",
        byte_order: "big",
        sessionid: "session_a",
        build_string: "build_b",
        build_number: 1,
        systemid: "system_c",
        title: "title_d",
        session_start_date: 0n,
      }),
    ];
    for (let event_index = 0; event_index < 40; event_index++) {
      parts.push(
        ...state.encode_record_v3({ ...record, event_index }, registry, "big")
      );
    }
    const bytes = Buffer.concat(parts);
    const whole = read_datamine_file(bytes);
    expect(whole.records).toHaveLength(41);

    // The definition is over a kilobyte and every occurrence a few bytes.
    const pieces = read_in_pieces(bytes, 64);
    expect(pieces.records).toEqual(whole.records);
    expect(
      pieces.records.every(
        (item) => item.kind !== "occurrence" || !item.unresolved_values
      )
    ).toBe(true);
  });
});
