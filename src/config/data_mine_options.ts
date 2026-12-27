// The options data_mine_initialize takes, with their defaults, and what the header layout
// decides for the rest.
import type { t_text_encoding } from "../blam/cseries/cseries_strings.ts";
import type { t_datamine_args_mode } from "../blam/data_mining/data_mining.ts";
import type {
  s_http_header,
  t_http_header_quoting,
} from "../blam/networking/tools/http_stream.ts";
import type { t_data_mine_header_layout } from "../data_mine_file/data_mine_file_types.ts";
import type { t_byte_order } from "../struct_io.ts";
import type {
  s_http_response,
  t_http_version,
} from "../transport/http_transport.ts";

export const k_data_mine_file_extension = ".datamine";
export const k_data_mine_layout_halo2_file_extension = ".dmd";
export const k_data_mine_directory_default = "datamine";

// What an upload says it is. Destiny sends the second one when its datamine is flagged as
// coming from automation, so a server can keep test runs apart from players.
export const k_data_mine_upload_content_type = "application/x-bungie-datamine";
export const k_data_mine_upload_content_type_automation =
  "application/x-bungie-datamine-automation";
// Every game posts its files as HTTP/1.0.
export const k_data_mine_upload_http_version: t_http_version = "1.0";

// Bungie's loop can reach 17 with a root category; the table holds 16.
export const k_data_mine_bridge_maximum_categories = 16;
export const k_data_mine_bridge_category_name_size = 32;

// Header fields that only some layouts carry.
export interface s_data_mine_header_extra {
  source_flag?: number;
  version_minor?: number;
}

// How a finished file is sent. The same defaults for every layout.
export interface s_data_mine_upload_settings {
  // Level 0 to 9 of the zip. Default 3.
  compression_level?: number;
  // Default "application/x-bungie-datamine", or "application/x-bungie-datamine-automation"
  // with the automation option.
  content_type?: string;
  // Name of the one file inside the zip. Default "compressed.dat".
  entry_name?: string;
  // Default none.
  extra_headers?: readonly s_http_header[];
  // Whether extra header values are written in quotes. Default "plain".
  header_quoting?: t_http_header_quoting;
  // Filename in the multipart part. Default "upload_temp.zip".
  multipart_filename?: string;
  // Tries per file. Default 3.
  retry_count?: number;
  // Default 0, no pause between tries.
  retry_delay_ms?: number;
  // How long the whole upload, all retries included, may take. Default 30 minutes.
  timeout_ms?: number;
}

// What a build without a build number reports. Its files are written, but never uploaded.
export const k_untracked_build_string = "untracked version";
export const k_untracked_build_number = -1;

// What a file is named after, besides chance.
export interface s_data_mine_file_name_context {
  // Counts up from 0 with every file of the session.
  index: number;
  session_id: string;
}

export type t_data_mine_file_name = (
  rand: () => number,
  file: s_data_mine_file_name_context
) => string;

export interface s_data_mine_config_options {
  // Lenient also accepts printf flags and 64 bit specifiers the original skips. Default
  // "lenient".
  args_mode?: t_datamine_args_mode;
  // Marks the datamine as coming from an automated run, not from a player. An upload then says
  // so in its content type, as Destiny's does. Default false.
  automation?: boolean;
  // Default k_untracked_build_number. Only tracked builds may upload.
  build_number?: number;
  // Default k_untracked_build_string.
  build_string?: string;
  // Default "big".
  byte_order?: t_byte_order;
  // Relative to the root. Default "datamine".
  directory?: string;
  // %04x%04x%04x%04x.datamine, with rand() handing out 15 bit values like the C runtime. Layout
  // halo2 numbers its files instead: <session id>_<index>.dmd.
  file_name?: t_data_mine_file_name;
  header_extra?: s_data_mine_header_extra;
  // "halo2" is Halo 2's, "1.1" Halo 3's, "2.1" Halo: Reach's, "3.1" Destiny's. It also decides
  // how events and uploads are written, see data_mine_layout_behaviour. Default "3.1".
  layout?: t_data_mine_header_layout;
  // Default "utf8".
  text_encoding?: t_text_encoding;
  // The title in the header, the application name in 3.1. Default "datamine".
  title?: string;
  upload?: s_data_mine_upload_settings;
}

// How the text logs and the console write a line, see format_event_for_log.
export type t_event_line_style = "destiny" | "halo3" | "halo2";

// What the layout decides, so none of it is an option of its own. Destiny behaviour goes with
// 3.1, Halo 3 behaviour with 1.1 and 2.1, and halo2 is Halo 2's file with Halo 3 behaviour where
// it has nothing of its own:
//
//                               3.1                    1.1 and 2.1              halo2
//   log line style              Destiny: date, game    Halo 3: date, index,     Halo 2: date, NET,
//                               time, thread, level    game time and frame,     severity, clocks,
//                               padded to 8, text      netbuf, severity, text,  game time, text
//                                                      context
//   console level text          lower case             upper case severities    as 1.1
//   first event index           0                      1                        records have none
//   event signature             keeps the trailing     drops the trailing ", "  records have none
//                               ", "
//   registered events           ids from 1, at most    none, every record       none
//                               0x2000                 stands alone
//   event bridge root category  none                   "root"                   none
//   event bridge parameters     the printf arguments   session ids and          as 1.1: they are
//                               only                   timestamps, the          the record header
//                                                      context, then the
//                                                      arguments
//   session id                  ends with _000001      no sequence              as 1.1
//   file name                   16 random hex digits   as 3.1                   <session id>_<n>.dmd
//                               .datamine
//   upload accepted             status 200 to 299      status 200 and the body  as 1.1
//                                                      DONE
export interface s_data_mine_layout_behaviour {
  bridge_root_category: string | undefined;
  bridge_session_parameters: boolean;
  event_index_start: number;
  file_extension: string;
  // Files are numbered within the session instead of getting a random name.
  file_name_sequence: boolean;
  first_definition_id: number;
  line_style: t_event_line_style;
  maximum_registered_events: number;
  session_id_sequence: boolean;
  signature_strip_trailing_separator: boolean;
  upload_success: (response: s_http_response) => boolean;
}

// Destiny takes any status from 200 to 299 and doesn't look at the body.
function http_status_success(response: s_http_response): boolean {
  return response.status >= 200 && response.status <= 299;
}

function http_status_ok_done(response: s_http_response): boolean {
  return response.status === 200 && response.body.toString("latin1") === "DONE";
}

function line_style_of(layout: t_data_mine_header_layout): t_event_line_style {
  if (layout === "3.1") {
    return "destiny";
  }
  return layout === "halo2" ? "halo2" : "halo3";
}

export function data_mine_layout_behaviour(
  layout: t_data_mine_header_layout
): s_data_mine_layout_behaviour {
  const destiny = layout === "3.1";
  const first = layout === "halo2";
  return {
    line_style: line_style_of(layout),
    event_index_start: destiny ? 0 : 1,
    signature_strip_trailing_separator: !destiny,
    // One counter shared by every event site in the game, starting at 1.
    first_definition_id: 1,
    maximum_registered_events: 0x20_00,
    bridge_root_category: destiny || first ? undefined : "root",
    bridge_session_parameters: !destiny,
    session_id_sequence: destiny,
    file_extension: first
      ? k_data_mine_layout_halo2_file_extension
      : k_data_mine_file_extension,
    file_name_sequence: first,
    upload_success: destiny ? http_status_success : http_status_ok_done,
  };
}

// How an event becomes a datamine record.
export interface s_data_mine_bridge_config {
  category_name_size: number;
  maximum_categories: number;
  root_category: string | undefined;
  session_parameters: boolean;
}

export interface s_data_mine_upload_config {
  compression_level: number;
  content_type: string;
  entry_name: string;
  extra_headers: readonly s_http_header[];
  header_quoting: t_http_header_quoting;
  http_version: t_http_version;
  multipart_filename: string;
  retry_count: number;
  retry_delay_ms: number;
  success: (response: s_http_response) => boolean;
  timeout_ms: number;
}

// The options with every default filled in and the layout's behaviour applied.
export interface s_data_mine_config {
  automation: boolean;
  behaviour: s_data_mine_layout_behaviour;
  bridge: s_data_mine_bridge_config;
  build_number: number;
  build_string: string;
  byte_order: t_byte_order;
  directory: string;
  file_name: t_data_mine_file_name;
  header_extra: s_data_mine_header_extra | undefined;
  layout: t_data_mine_header_layout;
  text_encoding: t_text_encoding;
  title: string;
  upload: s_data_mine_upload_config;
}

function file_name_from_rand(rand: () => number): string {
  const group = () => (rand() & 0x7f_ff).toString(16).padStart(4, "0");
  return `${group()}${group()}${group()}${group()}${k_data_mine_file_extension}`;
}

function file_name_from_sequence(
  _rand: () => number,
  file: s_data_mine_file_name_context
): string {
  return `${file.session_id}_${file.index}${k_data_mine_layout_halo2_file_extension}`;
}

// http_version picks the request writer: the games' HTTP/1.0 one when it is left out.
export function data_mine_config_resolve(
  options: s_data_mine_config_options,
  http_version?: t_http_version
): s_data_mine_config {
  const { upload } = options;
  const layout = options.layout ?? "3.1";
  const behaviour = data_mine_layout_behaviour(layout);
  const automation = options.automation ?? false;
  return {
    layout,
    behaviour,
    automation,
    // The halo2 files there are come from x86; every later layout defaults to the consoles' order.
    byte_order: options.byte_order ?? (layout === "halo2" ? "little" : "big"),
    text_encoding: options.text_encoding ?? "utf8",
    directory: options.directory ?? k_data_mine_directory_default,
    file_name:
      options.file_name ??
      (behaviour.file_name_sequence
        ? file_name_from_sequence
        : file_name_from_rand),
    title: options.title ?? "datamine",
    build_string: options.build_string ?? k_untracked_build_string,
    build_number: options.build_number ?? k_untracked_build_number,
    header_extra: options.header_extra,
    bridge: {
      root_category: behaviour.bridge_root_category,
      session_parameters: behaviour.bridge_session_parameters,
      maximum_categories: k_data_mine_bridge_maximum_categories,
      category_name_size: k_data_mine_bridge_category_name_size,
    },
    upload: {
      content_type:
        upload?.content_type ??
        (automation
          ? k_data_mine_upload_content_type_automation
          : k_data_mine_upload_content_type),
      multipart_filename: upload?.multipart_filename ?? "upload_temp.zip",
      entry_name: upload?.entry_name ?? "compressed.dat",
      compression_level: upload?.compression_level ?? 3,
      header_quoting: upload?.header_quoting ?? "plain",
      extra_headers: upload?.extra_headers ?? [],
      http_version: http_version ?? k_data_mine_upload_http_version,
      success: behaviour.upload_success,
      retry_count: upload?.retry_count ?? 3,
      timeout_ms: upload?.timeout_ms ?? 1_800_000,
      retry_delay_ms: upload?.retry_delay_ms ?? 0,
    },
  };
}
