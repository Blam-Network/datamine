// What is known of the records of layout halo2: the fields of each data type, and the events of
// Halo 2 with the data type each one carries. A file names its own events and data types in its
// header, so these tables only add what the file doesn't say.

// Field kinds: a number is a char[n]. "map" is char[256] in the Xbox builds and wchar_t[256]
// in the 2007 PC ones, under the same type name; the size in the file tells which.
export type t_data_mine_field_kind =
  | number
  | "long"
  | "real"
  | "qword"
  | "byte"
  | "map"
  | "pad";
export type t_data_mine_field = readonly [
  name: string,
  kind: t_data_mine_field_kind,
];

export const k_data_mine_map_length = 256;

function position(prefix: string): t_data_mine_field[] {
  return [
    [`${prefix}_x`, "real"],
    [`${prefix}_y`, "real"],
    [`${prefix}_z`, "real"],
  ];
}

function longs(...names: string[]): t_data_mine_field[] {
  return names.map((name): t_data_mine_field => [name, "long"]);
}

function sp_player_options(player: string): t_data_mine_field[] {
  return [
    [`${player}_name`, 32],
    [`${player}_primary_color_index`, "long"],
    [`${player}_button_preset`, "byte"],
    [`${player}_joystick_preset`, "byte"],
    [`${player}_look_sensitivity`, "byte"],
    ["", "pad"],
    [`${player}_invert_look`, "byte"],
    [`${player}_vibration_disabled`, "byte"],
    [`${player}_flight_stick_aircraft_controls`, "byte"],
    [`${player}_autocenter`, "byte"],
  ];
}

const k_mission_fields: t_data_mine_field[] = [
  ["sp_mission_segment", 64],
  ["sp_user_experience", 64],
];

const k_player_weapon_fields: t_data_mine_field[] = [
  ["player_index", "long"],
  ["weapon_1", 32],
  ...longs("ammo_1_loaded", "ammo_1_total"),
  ["weapon_2", 32],
  ...longs(
    "ammo_2_loaded",
    "ammo_2_total",
    "grenade_count_1",
    "grenade_count_2"
  ),
];

const k_sp_player_status_fields: t_data_mine_field[] = [
  ...k_mission_fields,
  ...k_player_weapon_fields,
  ...position("position"),
  ["health", "real"],
  ["shields", "real"],
];

export const k_data_mine_network_event_name = "_event_network_event_gamma";
export const k_data_mine_network_event_type = "_data_type_network_event_gamma";

// By data type name, in struct order and in the order of Halo 2's own table. The names are
// those of the game's member table. Another build's types are more rows here.
export const k_data_mine_data_type_fields = new Map<
  string,
  readonly t_data_mine_field[]
>([
  ["_data_type_position", position("position")],
  ["_data_type_stab", [["tag", 256], ...position("position")]],
  ["_data_type_text_location", [["text", 128], ...position("position")]],
  [
    "_data_type_actor_behavior",
    [["behavior", 32], ["actor_name", 32], ...position("position")],
  ],
  [
    "_data_type_multiplayer_death",
    [
      ["weapon", 32],
      ["killer_name", 32],
      ["dead_name", 32],
      ...position("killer_position"),
      ...position("dead_position"),
    ],
  ],
  [
    "_data_type_multiplayer_game_options",
    [
      ["variant", 32],
      ...longs("player_count", "box_count"),
      ...longs(...Array.from({ length: 16 }, (_, box) => `box_${box + 1}`)),
    ],
  ],
  [
    "_data_type_multiplayer_statistics",
    [
      ...longs("team_game", "player_count"),
      ["player_name", 32],
      ...longs(
        "team_index",
        "player_index",
        "kills",
        "deaths",
        "assists",
        "place"
      ),
    ],
  ],
  ["_data_type_text_buffer", [["buffer", 512]]],
  [
    "_data_type_sp_game_options_3",
    [
      ...k_mission_fields,
      ...sp_player_options("player_1"),
      ...sp_player_options("player_2"),
      ["campaign_difficulty", "long"],
      ["campaign_is_cooperative", "byte"],
      ["", "pad"],
      ["", "pad"],
      ["", "pad"],
      ["map", "map"],
    ],
  ],
  [
    "_data_type_player_positions_3",
    [
      ...k_mission_fields,
      ...position("player_1_position"),
      ...position("player_2_position"),
    ],
  ],
  [
    "_data_type_no_data",
    [
      ["", "pad"],
      ["", "pad"],
      ["", "pad"],
      ["", "pad"],
    ],
  ],
  [
    "_data_type_sp_player_death_3",
    [
      ...k_mission_fields,
      ...k_player_weapon_fields,
      ...position("player_position"),
      ["killer", 32],
      ["killer_weapon", 32],
      ...position("killer_position"),
    ],
  ],
  [
    "_data_type_sp_actor_death_by_player_3",
    [
      ...k_mission_fields,
      ["actor_name", 32],
      ["killer_player_index", "long"],
      ["killer_weapon", 32],
      ...position("actor_position"),
      ...position("killer_position"),
    ],
  ],
  ["_data_type_sp_player_status_3", k_sp_player_status_fields],
  [
    "_data_type_sp_audio_3",
    [
      ...k_mission_fields,
      ["sound_name", 128],
      ["source_object_name", 128],
      ["scale", "real"],
      ...position("player_1_position"),
      ...position("player_2_position"),
    ],
  ],
  [
    "_data_type_player_status_object_3",
    [["player_name", 32], ...k_sp_player_status_fields, ["object", 32]],
  ],
  [
    k_data_mine_network_event_type,
    [
      ["event_level", "byte"],
      ["text", 512],
    ],
  ],
  [
    "_data_type_qos_service_new",
    longs(
      "probes_sent",
      "probes_received",
      "ping_msec_minimum",
      "ping_msec_median",
      "bandwidth_upstream_bps",
      "bandwidth_downstream_bps",
      "nat_type"
    ),
  ],
  ["_data_type_map_loaded", [["map", "map"]]],
  [
    "_data_type_file_upload_2",
    [
      ["id_2", 256],
      ["map", "map"],
      ...position("position"),
      ["file_path", 256],
    ],
  ],
  [
    "_data_type_matchmaking_player_result",
    [
      ["game_instance", "qword"],
      ...longs(
        "host_index",
        "peer_index",
        "hopper",
        "score",
        "standing",
        "player_experience",
        "player_experience_delta",
        "player_skill_level",
        "player_games_played_increment",
        "player_games_completed_increment",
        "player_games_won_increment",
        "team_index",
        "team_score",
        "team_standing"
      ),
      ["xuid", 64],
      ["gamertag", 64],
    ],
  ],
  [
    "_data_type_sp_unit_dialogue",
    [
      ...longs(
        "unit_index",
        "actor_type",
        "vocalization_index",
        "permutation_index"
      ),
      ["skip_fraction", "real"],
      ["spoken", "long"],
      ["unit_description", 64],
      ["vocalization_name", 64],
      ["sound_def_name", 64],
      ["permutation_name", 64],
    ],
  ],
]);

export function data_mine_field_size(
  kind: t_data_mine_field_kind,
  map_character_size: number
): number {
  switch (kind) {
    case "long":
    case "real":
      return 4;
    case "qword":
      return 8;
    case "byte":
    case "pad":
      return 1;
    case "map":
      return k_data_mine_map_length * map_character_size;
    default:
      return kind;
  }
}

export function data_mine_fields_size(
  fields: readonly t_data_mine_field[],
  map_character_size: number
): number {
  return fields.reduce(
    (size, [, kind]) => size + data_mine_field_size(kind, map_character_size),
    0
  );
}

// Halo 2's events in the order of its table, each with the data type of its records.
export const k_data_mine_events: readonly (readonly [
  event: string,
  data_type: string,
])[] = [
  ["_event_texture_stab", "_data_type_stab"],
  ["_event_generic_text_location", "_data_type_text_location"],
  ["_event_actor_behavior_change", "_data_type_actor_behavior"],
  ["_event_multiplayer_death", "_data_type_multiplayer_death"],
  ["_event_multiplayer_game_start", "_data_type_multiplayer_game_options"],
  ["_event_multiplayer_game_finish", "_data_type_multiplayer_game_options"],
  ["_event_multiplayer_statistics", "_data_type_multiplayer_statistics"],
  ["_event_game_crash", "_data_type_text_buffer"],
  ["_event_sp_game_start", "_data_type_sp_game_options_3"],
  ["_event_sp_game_finish", "_data_type_sp_game_options_3"],
  ["_event_sp_game_map_reset", "_data_type_sp_game_options_3"],
  ["_event_sp_game_level_completed", "_data_type_sp_game_options_3"],
  ["_event_sp_game_checkpoint_save", "_data_type_sp_player_status_3"],
  ["_event_sp_game_checkpoint_load", "_data_type_player_positions_3"],
  ["_event_sp_game_player_death", "_data_type_sp_player_death_3"],
  [
    "_event_sp_game_actor_death_by_player",
    "_data_type_sp_actor_death_by_player_3",
  ],
  ["_event_sp_game_player_status", "_data_type_sp_player_status_3"],
  ["_event_sp_debug_menu_prompt", "_data_type_sp_player_status_3"],
  ["_event_sp_audio_scripted_sound_start", "_data_type_sp_audio_3"],
  ["_event_sp_audio_scripted_sound_stop", "_data_type_sp_audio_3"],
  ["_event_sp_audio_scripted_looping_sound_start", "_data_type_sp_audio_3"],
  ["_event_sp_audio_scripted_looping_sound_stop", "_data_type_sp_audio_3"],
  ["_event_sp_audio_unit_speech", "_data_type_sp_audio_3"],
  ["_event_sp_game_equipment_pickup", "_data_type_player_status_object_3"],
  ["_event_sp_game_weapon_pickup", "_data_type_player_status_object_3"],
  ["_event_sp_game_ammo_pickup", "_data_type_player_status_object_3"],
  ["_event_sp_game_grenade_pickup", "_data_type_player_status_object_3"],
  ["_event_sp_game_weapon_reload", "_data_type_player_status_object_3"],
  ["_event_sp_game_weapon_switch", "_data_type_player_status_object_3"],
  ["_event_sp_unit_dialogue", "_data_type_sp_unit_dialogue"],
  [k_data_mine_network_event_name, k_data_mine_network_event_type],
  ["_event_qos_service_new", "_data_type_qos_service_new"],
  ["_event_map_loaded", "_data_type_map_loaded"],
  ["_event_file_upload", "_data_type_file_upload_2"],
  ["_event_matchmaking_player_result", "_data_type_matchmaking_player_result"],
];

export const k_data_mine_event_data_types = new Map<string, string>(
  k_data_mine_events.map(([event, data_type]) => [event, data_type])
);
