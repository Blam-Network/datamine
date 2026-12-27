// The styles of text log there are, and which one a text is.

import type { t_event_line_style } from "../config/data_mine_options.ts";
import type { t_log_text_format } from "../reading/log_entry.ts";
import type { s_log_text_style } from "./log_text_style.ts";
import { k_log_text_style_datamine_text } from "./style_datamine_text.ts";
import { k_log_text_style_destiny } from "./style_destiny.ts";
import { k_log_text_style_halo2 } from "./style_halo2.ts";
import { k_log_text_style_halo3 } from "./style_halo3.ts";

// In the order they are tried on a line, tightest first: a Halo 3 style line also fits the datamine
// text pattern, and any line that opens with a short date fits Halo 2's.
export const k_log_text_styles: readonly s_log_text_style[] = [
  k_log_text_style_destiny,
  k_log_text_style_halo3,
  k_log_text_style_datamine_text,
  k_log_text_style_halo2,
];

// The formats that are lines of text, which c_log_text_parser can read.
export const k_log_text_formats: readonly t_log_text_format[] =
  k_log_text_styles.map((style) => style.format);

export function log_text_style(
  format: string | undefined
): s_log_text_style | undefined {
  return k_log_text_styles.find((style) => style.format === format);
}

export function log_text_style_of_line_style(
  line_style: t_event_line_style
): s_log_text_style {
  const found = k_log_text_styles.find(
    (style) => style.line_style === line_style
  );
  if (!found) {
    throw new Error(`no text style writes ${line_style} lines`);
  }
  return found;
}

export const k_banner_rule_regex = /^={20,}\s*$/;
const k_line_break_regex = /\r?\n/;
const k_byte_order_mark = "\u{feff}";

export function log_detect_line(line: string): s_log_text_style | undefined {
  return (
    k_log_text_styles.find((style) => style.banner_line_detect?.(line)) ??
    k_log_text_styles.find((style) => style.line_detect(line))
  );
}

// Banner only: the width of its rules tells some styles apart.
export function log_detect_banner_rule(
  lines: readonly string[]
): s_log_text_style | undefined {
  for (const line of lines) {
    if (k_banner_rule_regex.test(line)) {
      const length = line.trimEnd().length;
      return k_log_text_styles.find(
        (style) => style.banner_rule_length === length
      );
    }
  }
}

// Looks for the datamine banner or the first line that fits a format, skipping what doesn't
// (a head cut mid-line starts with garbage). Falls back to the width of the banner rule.
export function log_detect_text_format(
  head: string
): t_log_text_format | undefined {
  const lines = head.replace(k_byte_order_mark, "").split(k_line_break_regex);
  for (const line of lines) {
    const style = log_detect_line(line);
    if (style) {
      return style.format;
    }
  }
  return log_detect_banner_rule(lines)?.format;
}
