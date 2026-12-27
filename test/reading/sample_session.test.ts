// A made up game session, in the record shapes a Halo 3 build writes: what the reader, the
// writer and the log view make of it.
import { describe, expect, it } from "vitest";
import { date_from_filetime } from "../../src/blam/cseries/cseries_time.ts";
import { e_datamine_parameter_type } from "../../src/blam/data_mining/data_mining.ts";
import {
  read_datamine_file,
  read_datamine_upload,
} from "../../src/data_mine_file/data_mine_file_reader.ts";
import { encode_datamine_file } from "../../src/data_mine_file/data_mine_file_writer.ts";
import {
  datamine_record_format_text,
  log_entries_from_datamine,
} from "../../src/reading/log_datamine.ts";
import { zip_create_single_entry } from "../../src/transport/zip_writer.ts";
import { buffer_of } from "../support/buffers.ts";
import {
  sample_session_file,
  sample_session_records,
} from "../support/datamine_files.ts";

const k_record_count = 60;

describe.each([
  ["1.1", "little"],
  ["1.1", "big"],
  ["2.1", "big"],
] as const)("a %s session, %s endian", (layout, byte_order) => {
  const written = sample_session_file(layout, byte_order, k_record_count);
  const bytes = buffer_of(encode_datamine_file(written));
  const file = read_datamine_file(bytes);
  const records = file.records.map((entry) => {
    if (entry.kind === "definition") {
      throw new Error("a definition in a file that has none");
    }
    return entry.record;
  });

  it("reads the header", () => {
    expect(file.header).toMatchObject({
      layout,
      byte_order,
      sessionid: "Mon_09072026_000114@x64@pc@win@testbox",
      build_string: "untracked version",
      build_number: -1,
      systemid: "x64@pc@win@testbox",
      title: "sample",
    });
    expect(
      date_from_filetime(file.header.session_start_date).toISOString()
    ).toBe("2026-09-07T00:01:14.889Z");
  });

  it("reads every record as it was written", () => {
    expect(file.truncated_at).toBeUndefined();
    expect(records).toEqual(sample_session_records(k_record_count));
    expect(records.at(-1)?.event_index).toBe(k_record_count);
    for (const record of records) {
      expect(record.event_date).toBeGreaterThan(file.header.session_start_date);
    }
  });

  it("writes the same bytes again", () => {
    expect(buffer_of(encode_datamine_file(file)).equals(bytes)).toBe(true);
  });

  it("formats an event with its unnamed parameters", () => {
    expect(records[0].categories).toEqual(["root", "networking", "session"]);
    expect(records[0].parameters[8]).toEqual({
      name: "",
      type: e_datamine_parameter_type.int64,
      value: 0x12_34_56_78_9a_bcn,
    });
    expect(datamine_record_format_text(records[0])).toBe(
      "networking:session: peer 0 has the id 123456789ABC, ready=1"
    );
    expect(datamine_record_format_text(records[1])).toBe(
      "design:script: line 1 line 1"
    );
  });

  it("keeps the named parameters of a record the game wrote itself", () => {
    const start = records[2];
    expect(start.event_name).toBe("game start");
    expect(start.categories).toEqual(["main"]);
    expect(start.parameters.map((parameter) => parameter.name)).toEqual([
      "camera.x",
      "camera.y",
      "camera.z",
      "mission segment",
    ]);
    expect(start.parameters[1]?.value).toBe(-2.25);
    expect(start.parameters[3]?.value).toBe("mission_start");
    expect(records[6].game_info.map).toBe("maps\\example");
  });

  it("turns into log entries", () => {
    // The session row, then one per record.
    expect(log_entries_from_datamine(file)).toHaveLength(k_record_count + 1);
  });

  it("stops at a record that is cut, and keeps what is before it", () => {
    const cut = read_datamine_file(bytes.subarray(0, -100));
    expect(cut.records).toHaveLength(k_record_count - 1);
    expect(cut.truncated_at).toBeLessThan(bytes.length - 100);
    const again = buffer_of(encode_datamine_file(cut));
    expect(again.equals(bytes.subarray(0, cut.truncated_at))).toBe(true);
  });

  it("reads the same out of the zip of an upload", async () => {
    const zip = await zip_create_single_entry("compressed.dat", bytes);
    expect(read_datamine_upload(zip)).toEqual(file);
  });
});
