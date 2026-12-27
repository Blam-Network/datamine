import {
  e_datamine_parameter_type,
  type s_datamine_record,
} from "../../src/blam/data_mining/data_mining.ts";
import type { s_data_mine_config_options } from "../../src/config/data_mine_options.ts";
import type { s_datamine_file } from "../../src/data_mine_file/data_mine_file_types.ts";
import type { t_byte_order } from "../../src/struct_io.ts";

// Halo 3's file and Destiny's, the two kinds of layout behaviour.
export const k_layout_1_1: s_data_mine_config_options = {
  layout: "1.1",
  byte_order: "little",
};
export const k_layout_3_1: s_data_mine_config_options = { layout: "3.1" };

export function occurrences(file: s_datamine_file) {
  return file.records.filter((entry) => entry.kind !== "definition");
}

const k_sample_session_parameters: s_datamine_record["parameters"] = [
  ...["squad", "target", "group"].flatMap((session) => [
    {
      name: `${session} session id`,
      type: e_datamine_parameter_type.int64,
      value: 0n,
    },
    {
      name: `${session} session timestamp`,
      type: e_datamine_parameter_type.long,
      value: 0,
    },
  ]),
  { name: "context", type: e_datamine_parameter_type.string, value: "" },
];
const k_sample_session_signature = "%I64d, %d, %I64d, %d, %I64d, %d, %s";
const k_sample_start_date = 0x01_dd_3e_5c_00_00_00_00n;
const k_sample_game = {
  game_instance: 0x0e_9d_24_11_78_d2_d8_09n,
  map: "maps\\example",
};

// The records of a made up game session, in the shapes a Halo 3 build writes: events that came
// through the event system open with the session parameters and the context, and records the
// game wrote itself have named parameters only. Every parameter type is in them, and they
// differ in length.
export function sample_session_records(count: number): s_datamine_record[] {
  const records: s_datamine_record[] = [];
  for (let index = 0; index < count; index++) {
    const shared = {
      event_index: index + 1,
      event_date: k_sample_start_date + BigInt(index + 1) * 10_000n,
      game_info: index < 4 ? { game_instance: 0n, map: "" } : k_sample_game,
    };
    const shape = index % 4;
    if (shape === 0) {
      records.push({
        ...shared,
        priority: 2,
        event_name: "networking:session: peer %d has the id %0I64X, ready=%d",
        parameter_signature: `${k_sample_session_signature}, %d, %I64d, %d`,
        categories: ["root", "networking", "session"],
        parameters: [
          ...k_sample_session_parameters,
          { name: "", type: e_datamine_parameter_type.long, value: index },
          {
            name: "",
            type: e_datamine_parameter_type.int64,
            value: 0x12_34_56_78_9a_bcn + BigInt(index),
          },
          { name: "", type: e_datamine_parameter_type.long, value: 1 },
        ],
      });
    } else if (shape === 1) {
      records.push({
        ...shared,
        priority: 5,
        event_name: "design:script: %s",
        parameter_signature: `${k_sample_session_signature}, %s`,
        categories: ["root", "design", "script"],
        parameters: [
          ...k_sample_session_parameters,
          {
            name: "",
            type: e_datamine_parameter_type.string,
            value: `line ${index} `.repeat(1 + (index % 9)).trimEnd(),
          },
        ],
      });
    } else if (shape === 2) {
      records.push({
        ...shared,
        priority: 0,
        event_name: "game start",
        parameter_signature: "%f, %f, %f, %s",
        categories: ["main"],
        parameters: [
          {
            name: "camera.x",
            type: e_datamine_parameter_type.float,
            value: 1.5,
          },
          {
            name: "camera.y",
            type: e_datamine_parameter_type.float,
            value: -2.25,
          },
          { name: "camera.z", type: e_datamine_parameter_type.float, value: 0 },
          {
            name: "mission segment",
            type: e_datamine_parameter_type.string,
            value: "mission_start",
          },
        ],
      });
    } else {
      records.push({
        ...shared,
        priority: 3,
        event_name: "audio: volume is %f",
        parameter_signature: `${k_sample_session_signature}, %f`,
        categories: ["root", "audio"],
        parameters: [
          ...k_sample_session_parameters,
          { name: "", type: e_datamine_parameter_type.float, value: 0.5 },
        ],
      });
    }
  }
  return records;
}

// A whole file of those records, for the layouts whose records describe themselves.
export function sample_session_file(
  layout: "1.1" | "2.1",
  byte_order: t_byte_order,
  count: number
): s_datamine_file {
  return {
    encoding: "utf8",
    header: {
      layout,
      byte_order,
      sessionid: "Mon_09072026_000114@x64@pc@win@testbox",
      build_string: "untracked version",
      build_number: -1,
      systemid: "x64@pc@win@testbox",
      title: "sample",
      session_start_date: k_sample_start_date,
    },
    records: sample_session_records(count).map((record) => ({
      kind: "event",
      record,
    })),
  };
}
