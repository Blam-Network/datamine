// Tells what a file is from its name and its first bytes.

import {
  data_mine_head_detect,
  k_data_mine_file_extensions,
} from "../data_mine_file/data_mine_layouts.ts";
import {
  log_html_report_break_lines,
  log_html_report_starts,
  log_html_report_text,
} from "../log_text/log_html.ts";
import {
  log_detect_line,
  log_detect_text_format,
} from "../log_text/log_text_styles.ts";
import type { t_log_source_format } from "./log_entry.ts";

const k_upload_entry_name = "compressed.dat";

function bytes_have_zip_signature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function bytes_contain_text(bytes: Uint8Array, text: string): boolean {
  const first = text.charCodeAt(0);
  for (
    let start = bytes.indexOf(first);
    start >= 0;
    start = bytes.indexOf(first, start + 1)
  ) {
    let matched = true;
    for (let offset = 1; offset < text.length; offset++) {
      if (bytes[start + offset] !== text.charCodeAt(offset)) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return true;
    }
  }
  return false;
}

// Tells the formats apart from the file name and the first bytes of the file. 64 KiB is plenty
// for text; a zip only needs its first local header.
export function log_detect_format(
  file_name: string,
  head: Uint8Array
): t_log_source_format | undefined {
  if (data_mine_head_detect(head)) {
    return "datamine_binary";
  }
  if (
    bytes_have_zip_signature(head) &&
    bytes_contain_text(head, k_upload_entry_name)
  ) {
    return "datamine_upload";
  }
  const text = new TextDecoder("utf-8").decode(head);
  // An HTML report is a text log wrapped up, so what is inside has to be one. A report whose
  // start was trimmed off has no head, but its log lines still follow a <br>.
  const is_html = log_html_report_starts(text)
    ? log_detect_text_format(log_html_report_text(text)) !== undefined
    : log_html_report_break_lines(text).some(
        (line) => log_detect_line(line) !== undefined
      );
  if (is_html) {
    return "html_log";
  }
  const text_format = log_detect_text_format(text);
  if (text_format) {
    return text_format;
  }
  const name = file_name.toLowerCase();
  if (
    k_data_mine_file_extensions.some((extension) => name.endsWith(extension))
  ) {
    return "datamine_binary";
  }
}
