import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { filetime_from_date } from "../../src/blam/cseries/cseries_time.ts";
import {
  e_event_level,
  k_event_level_none,
} from "../../src/blam/cseries/event_levels.ts";
import {
  e_datamine_parameter_type,
  type s_datamine_record,
} from "../../src/blam/data_mining/data_mining.ts";
import {
  c_datamine_file_reader,
  read_datamine_file,
} from "../../src/data_mine_file/data_mine_file_reader.ts";
import type {
  s_data_mine_header,
  s_datamine_file,
  s_datamine_file_record,
} from "../../src/data_mine_file/data_mine_file_types.ts";
import { encode_datamine_file } from "../../src/data_mine_file/data_mine_file_writer.ts";
import {
  data_mine_layout_detect,
  k_data_mine_header_maximum_size,
} from "../../src/data_mine_file/data_mine_layouts.ts";
import {
  data_mine_fields_size,
  k_data_mine_data_type_fields,
  k_data_mine_events,
} from "../../src/data_mine_file/layout_halo2_tables.ts";
import { DatamineError } from "../../src/datamine_error.ts";
import {
  log_entries_from_datamine,
  log_header_from_datamine,
} from "../../src/reading/log_datamine.ts";
import { log_detect_format } from "../../src/reading/log_detect.ts";

// Synthetic, written by the decompiled game's own insert and flush code built for 32 bit x86.
// Strings hold their field's name; numbers count up with the field's place in the game's table.
function fixture(name: string): Uint8Array {
  return new Uint8Array(
    readFileSync(new URL(`../fixtures/halo2/${name}.dmd`, import.meta.url))
  );
}

const k_map = "scenarios\\multi\\lockout\\lockout";
const k_header_size = 4772;
const {
  float: k_float,
  int64: k_int64,
  long: k_long,
  string: k_string,
} = e_datamine_parameter_type;
const k_date = filetime_from_date(new Date(Date.UTC(2026, 11, 27, 12, 0, 0)));

function make_header(
  overrides: Partial<s_data_mine_header> = {}
): s_data_mine_header {
  return {
    layout: "halo2",
    byte_order: "little",
    sessionid: "session_a",
    build_string: "02.09.27.09809__debug",
    build_number: 9809,
    systemid: "system_c",
    title: "title_d",
    session_start_date: 0n,
    ...overrides,
  };
}

function make_record(
  overrides: Partial<s_datamine_record> = {}
): s_datamine_record {
  return {
    priority: e_event_level.warning,
    event_name: "networking:hello %s %d",
    parameter_signature: "%s, %d",
    event_index: 7,
    game_info: { game_instance: 0n, map: "" },
    event_date: k_date,
    categories: ["networking", "hello"],
    parameters: [
      { name: "", type: k_string, value: "bob" },
      { name: "", type: k_long, value: 5 },
    ],
    ...overrides,
  };
}

function file_of(
  records: s_datamine_record[],
  header = make_header()
): s_datamine_file {
  return {
    header,
    encoding: "utf8",
    records: records.map((record) => ({ kind: "event", record })),
  };
}

function records_of(file: s_datamine_file): s_datamine_record[] {
  return file.records.flatMap((item) =>
    item.kind === "definition" ? [] : [item.record]
  );
}

describe.each(["9809", "11122"])("layout halo2 file %s", (name) => {
  const bytes = fixture(name);
  const file = read_datamine_file(bytes);
  const records = records_of(file);

  it("reads the header and every record", () => {
    expect(file.header).toMatchObject({
      layout: "halo2",
      byte_order: "little",
      build_number: Number(name),
      record_count: 44,
      sessionid: "Sun_12272026_120000synthetic_system",
      session_start_date: 0n,
      systemid: "synthetic_system",
      title: "halo2_synthetic",
    });
    expect(file.header.event_names).toHaveLength(35);
    expect(file.header.data_types).toHaveLength(22);
    expect(records).toHaveLength(44);
    expect(file.truncated_at).toBeUndefined();
  });

  it("is detected by its contents", () => {
    expect(data_mine_layout_detect(bytes)).toEqual({
      layout: "halo2",
      byte_order: "little",
    });
    expect(log_detect_format("whatever.bin", bytes)).toBe("datamine_binary");
    expect(log_detect_format("cut.dmd", bytes.subarray(0, 4000))).toBe(
      "datamine_binary"
    );
    expect(() => data_mine_layout_detect(bytes.subarray(0, 4000))).toThrow(
      DatamineError
    );
    expect(() => data_mine_layout_detect(new Uint8Array(10_000))).toThrow(
      DatamineError
    );
  });

  it("reads a network event as a level and a text", () => {
    expect(records[0]).toMatchObject({
      priority: e_event_level.message,
      event_name: "lifecycle: STARTUP",
      parameter_signature: "",
      event_index: -1,
      categories: [],
    });
    expect(records.slice(1, 7).map((record) => record.priority)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    // The game cut the 700 characters into two records.
    expect(records[7].event_name.length + records[8].event_name.length).toBe(
      700
    );
  });

  it("reads the record header as the parameters the later games' bridge adds", () => {
    expect(records[0].parameters.map((parameter) => parameter.name)).toEqual([
      "squad session id",
      "squad session timestamp",
      "target session id",
      "target session timestamp",
      "group session id",
      "group session timestamp",
      "session time",
      "game time",
    ]);
    // No session yet: zero, as the later layouts have it.
    expect(records[0].parameters[0]).toEqual({
      name: "squad session id",
      type: k_int64,
      value: 0n,
    });
    expect(records[0].game_info.game_instance).toBe(0n);
    const qos = records[9];
    expect(qos.parameters.at(-8)?.value).toBe(0x08_07_06_05_04_03_02_01n);
    expect(qos.parameters.at(-7)?.value).toBeGreaterThan(0);
    const map_loaded = records[10];
    expect(map_loaded.game_info.game_instance).toBe(0x11_22_33_44_55_66_77_88n);
  });

  it("reads any other record as its event, its data type and its fields", () => {
    expect(records[9]).toMatchObject({
      priority: k_event_level_none,
      event_name: "_event_qos_service_new",
      parameter_signature: "_data_type_qos_service_new",
    });
    expect(records[9].parameters.slice(0, 2)).toEqual([
      { name: "probes_sent", type: k_long, value: 8 },
      { name: "probes_received", type: k_long, value: 7 },
    ]);
    expect(records[10].parameters[0]).toEqual({
      name: "map",
      type: k_string,
      value: k_map,
    });
  });

  it("decodes every field of every data type at its place", () => {
    const seen = new Set<string>();
    // The generator filled these from the member table; the others went through the game's inserts.
    const generated = records.filter(
      (record) =>
        record.parameter_signature !== "" &&
        !["qos_service_new", "map_loaded"].some((type) =>
          record.parameter_signature.endsWith(type)
        )
    );
    for (const record of generated) {
      seen.add(record.parameter_signature);
      for (const field of record.parameters.slice(0, -8)) {
        if (field.type === k_string) {
          // The generator only wrote a path into the wide one.
          const wide = name === "11122" && field.name === "map";
          expect(field.value).toBe(wide ? k_map : field.name);
        } else if (field.type === k_float) {
          expect((field.value as number) % 1).toBe(0.5);
        }
      }
    }
    // No event uses position or no_data, and three types were left out above.
    expect(seen.size).toBe(22 - 3 - 2);
  });

  it("shows as log lines", () => {
    const entries = log_entries_from_datamine(file);
    expect(entries).toHaveLength(45);
    expect(entries[0].kind).toBe("session");
    expect(entries[0].date).toBeUndefined();
    expect(entries[1]).toMatchObject({
      category_path: "lifecycle",
      level: e_event_level.message,
      level_text: "message",
      message: "STARTUP",
      text: "lifecycle: STARTUP",
    });
    expect(entries[1].event_index).toBeUndefined();
    expect(entries[1].date?.getUTCFullYear()).toBe(2026);
    expect(entries[2].category_path).toBe("networking:test");
    const qos = entries[10];
    expect(qos.level).toBeUndefined();
    expect(qos.level_text).toBe("");
    expect(qos.text).toBe(
      "qos_service_new: probes_sent=8, probes_received=7, ping_msec_minimum=20, ping_msec_median=35, bandwidth_upstream_bps=256000, bandwidth_downstream_bps=1500000, nat_type=1"
    );
    // The name its text opens with is the event's, not a category.
    expect(qos.categories).toEqual([]);
    expect(qos.category_path).toBe("");
    expect(qos.message).toBe(qos.text);
    expect(entries[11].text).toBe(`map_loaded: map=${k_map}`);
    // Only network events have one.
    const categorised = entries.filter(
      (entry) => entry.category_path.length > 0
    );
    expect(categorised.length).toBeGreaterThan(5);
    expect(categorised.every((entry) => entry.level !== undefined)).toBe(true);
    expect(log_header_from_datamine(file.header)).toMatchObject({
      layout: "halo2",
      build_number: Number(name),
    });
  });

  it("writes every record back as the game wrote it", () => {
    const again = encode_datamine_file(file);
    expect(again).toHaveLength(bytes.length);
    // The game leaves its pointer to the data in each record; that is all that differs.
    const expected = bytes.slice();
    for (
      let offset = k_header_size;
      offset < expected.length;
      offset +=
        88 +
        (file.header.data_types?.[view_i32(expected, offset + 4)]?.size ?? 0)
    ) {
      expected.fill(0, offset + 80, offset + 84);
    }
    expect(Buffer.from(again).equals(Buffer.from(expected))).toBe(true);
    expect(read_datamine_file(again)).toEqual(file);
  });

  it("reads the same in pieces as whole", () => {
    const reader = new c_datamine_file_reader(
      bytes.subarray(0, k_data_mine_header_maximum_size)
    );
    expect(reader.header_size).toBe(k_header_size);
    for (const chunk_size of [1000, 4096, 100_000]) {
      const found: s_datamine_file_record[] = [];
      let offset = reader.header_size;
      let want = chunk_size;
      while (offset < bytes.length) {
        const read = reader.read(bytes.subarray(offset, offset + want));
        found.push(...read.records.map((record) => record.item));
        expect(read.stop).not.toBe("malformed");
        offset += read.end;
        // A record longer than the piece: take as much as it says it needs.
        want = Math.max(chunk_size, read.need);
      }
      expect(found).toEqual(file.records);
    }
  });

  it("stops at a cut record", () => {
    const cut = read_datamine_file(bytes.subarray(0, -1));
    expect(cut.records).toHaveLength(43);
    expect(cut.truncated_at).toBe(bytes.length - 88 - 513);
    const reader = new c_datamine_file_reader(bytes);
    expect(reader.read(bytes.subarray(k_header_size, -1))).toMatchObject({
      stop: "partial",
      need: 88 + 513,
    });
  });

  it("stops at a record with indices outside the tables", () => {
    const broken = bytes.slice();
    broken[k_header_size] = 200;
    const read = read_datamine_file(broken);
    expect(read.records).toHaveLength(0);
    expect(read.truncated_at).toBe(k_header_size);
  });

  it("keeps the bytes of a data type it doesn't know", () => {
    const other = bytes.slice();
    const text = new TextDecoder("latin1").decode(other);
    other[text.indexOf("_data_type_qos_service_new") + 25] = 0x7a;
    const unknown = read_datamine_file(other);
    const item = unknown.records[9];
    expect(item.kind === "event" && item.unresolved_values).toHaveLength(28);
    expect(log_entries_from_datamine(unknown)[10].text).toBe(
      "qos_service_new: (_data_type_qos_service_nez)"
    );
    expect(read_datamine_file(encode_datamine_file(unknown))).toEqual(unknown);
  });
});

function view_i32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getInt32(offset, true);
}

describe("the tables of layout halo2", () => {
  const xbox = read_datamine_file(fixture("9809"));
  const pc = read_datamine_file(fixture("11122"));

  it("has the game's events in the game's order", () => {
    const names = k_data_mine_events.map(([event]) => event);
    expect(xbox.header.event_names).toEqual(names);
    expect(pc.header.event_names).toEqual(names);
  });

  it("has the game's data types, with the size of either build", () => {
    for (const [file, map_character_size] of [
      [xbox, 1],
      [pc, 2],
    ] as const) {
      expect(file.header.data_types).toEqual(
        [...k_data_mine_data_type_fields].map(([name, fields]) => ({
          name,
          size: data_mine_fields_size(fields, map_character_size),
        }))
      );
    }
  });

  it("pairs every event with the data type the game gives it", () => {
    const pairs = new Map(k_data_mine_events);
    for (const record of records_of(xbox)) {
      if (record.parameter_signature !== "") {
        expect(pairs.get(record.event_name)).toBe(record.parameter_signature);
      }
    }
  });
});

describe("writing layout halo2", () => {
  it.each([
    "little",
    "big",
  ] as const)("writes an event as a network event and reads it back (%s endian)", (byte_order) => {
    const header = make_header({ byte_order });
    const bytes = encode_datamine_file(file_of([make_record()], header));
    const file = read_datamine_file(bytes);
    expect(file.header).toMatchObject({
      layout: "halo2",
      byte_order,
      record_count: 1,
      sessionid: "session_a",
      build_string: "02.09.27.09809__debug",
      systemid: "system_c",
      title: "title_d",
    });
    expect(file.truncated_at).toBeUndefined();
    expect(records_of(file)).toEqual([
      expect.objectContaining({
        priority: e_event_level.warning,
        event_name: "networking:hello bob 5",
        parameter_signature: "",
        event_date: k_date,
      }),
    ]);
    expect(log_entries_from_datamine(file)[1]).toMatchObject({
      category_path: "networking",
      level: e_event_level.warning,
      message: "hello bob 5",
    });
  });

  it("keeps a percent sign through reading and writing", () => {
    const record = make_record({ event_name: "ui: 50%% done", parameters: [] });
    const first = read_datamine_file(encode_datamine_file(file_of([record])));
    expect(records_of(first)[0].event_name).toBe("ui: 50%% done");
    expect(log_entries_from_datamine(first)[1].text).toBe("ui: 50% done");
    const second = read_datamine_file(encode_datamine_file(first));
    expect(second).toEqual(first);
  });

  it("splits a long text over records of 511 bytes, as the game does", () => {
    const text = "x".repeat(1200);
    const record = make_record({ event_name: text, parameters: [] });
    const file = read_datamine_file(encode_datamine_file(file_of([record])));
    expect(file.header.record_count).toBe(3);
    expect(records_of(file).map((part) => part.event_name.length)).toEqual([
      511, 511, 178,
    ]);
    const empty = make_record({ event_name: "", parameters: [] });
    expect(
      read_datamine_file(encode_datamine_file(file_of([empty]))).records
    ).toHaveLength(1);
  });

  it("writes the sessions, the clocks and the game into the record header", () => {
    const record = make_record({
      game_info: { game_instance: 9n, map: "" },
      parameters: [
        { name: "squad session id", type: k_int64, value: 77n },
        { name: "squad session timestamp", type: k_long, value: 1234 },
        { name: "group session id", type: k_int64, value: 0n },
        { name: "session time", type: k_long, value: 5000 },
        { name: "", type: k_string, value: "bob" },
        { name: "", type: k_long, value: 5 },
      ],
    });
    const [read] = records_of(
      read_datamine_file(encode_datamine_file(file_of([record])))
    );
    expect(read.game_info.game_instance).toBe(9n);
    expect(read.parameters.map((parameter) => parameter.value)).toEqual([
      77n,
      1234,
      0n,
      0,
      0n,
      0,
      5000,
      // The game time is the session time when nothing says otherwise.
      5000,
    ]);
  });

  it("takes the session time from the dates when the header has a start", () => {
    const header = make_header({ session_start_date: k_date - 25_000_000n });
    const [read] = records_of(
      read_datamine_file(encode_datamine_file(file_of([make_record()], header)))
    );
    expect(read.parameters.at(-2)).toEqual({
      name: "session time",
      type: k_long,
      value: 2500,
    });
  });

  it("writes one of the game's own events as its struct", () => {
    const record = make_record({
      priority: k_event_level_none,
      event_name: "_event_map_loaded",
      parameter_signature: "",
      parameters: [{ name: "map", type: k_string, value: k_map }],
    });
    const file = read_datamine_file(encode_datamine_file(file_of([record])));
    expect(records_of(file)[0]).toMatchObject({
      priority: k_event_level_none,
      event_name: "_event_map_loaded",
      parameter_signature: "_data_type_map_loaded",
    });
    expect(records_of(file)[0].parameters[0].value).toBe(k_map);
    expect(file.records).toHaveLength(1);
  });

  it("refuses a data type whose fields it doesn't know", () => {
    const record = make_record({
      event_name: "_event_map_loaded",
      parameter_signature: "_data_type_something_else",
    });
    expect(() => encode_datamine_file(file_of([record]))).toThrow(
      DatamineError
    );
  });
});
