// The HTML reports of Halo 2's PC tools of 2007. They are the text reports wrapped up: a head
// before each run's banner, <br> where a line ends, and &#x...; for a character that isn't
// ASCII. Nothing else is escaped, so a "<" in a message is just that. Taking the wrapping off
// leaves a text log in whatever line style it was written in, and putting it on makes a report
// of a log of any style.

// Tags are told from text that merely has a "<" in it by being one of these.
const k_tag_regex = /<(?:br\s*\/?|html|\/html|title|\/title|meta\b[^>]*)>/gi;
const k_line_break_tag_regex = /^<br/i;
// Where one run's document ends or the next one starts.
const k_document_tag_regex = /^<\/?html/i;
const k_head_open_regex = /<head>/i;
const k_head_close_regex = /<\/head>/i;
const k_entity_regex = /&#(?:x(?<hex>[0-9a-f]{1,6})|(?<decimal>\d{1,7}));/gi;
const k_html_start_regex = /^\s*<html>/i;
const k_line_break_split_regex = /<br\s*\/?>/i;

const k_line_ending = "\r\n";
const k_line_break_regex = /\r?\n/;
const k_not_ascii_regex = /[^\p{ASCII}]/gu;

const k_head =
  '<HTML><HEAD><meta http-equiv="content-type" content="text-html; charset=utf-8">';
const k_line_break = "<br>";
// The line the tools write under the banner: two characters that aren't ASCII.
const k_banner_characters = "\u{38f} \u{221e}";
const k_text_extension_regex = /\.txt$/i;

// What a tool that exits ends each report with: a line of its own that is empty but for the
// two spaces after the date it doesn't have, then the closing tag.
export const k_log_html_report_end = "  </HTML>";
export const k_log_html_report_extension = ".html";

// The longest thing that can be cut in two by the end of a chunk: the head's meta tag.
const k_held_maximum_length = 128;
const k_code_point_maximum = 0x10_ff_ff;

function entity_decode(text: string): string {
  return text.replace(k_entity_regex, (entity, hex, decimal) => {
    const code_point = hex
      ? Number.parseInt(hex, 16)
      : Number.parseInt(decimal, 10);
    return code_point <= k_code_point_maximum
      ? String.fromCodePoint(code_point)
      : entity;
  });
}

// Takes an HTML report a chunk at a time and gives back the text report inside it.
export class c_log_html_decoder {
  // The end of the last chunk, when it may be the start of a tag or an entity.
  private m_held = "";
  private m_in_head = false;
  // Whether the text given back so far stops inside a line.
  private m_line_open = false;

  push(chunk: string): string {
    const text = this.m_held + chunk;
    const cut = this.held_from(text);
    this.m_held = text.slice(cut);
    return this.decode(text.slice(0, cut));
  }

  finish(): string {
    const text = this.m_held;
    this.m_held = "";
    return this.decode(text);
  }

  // Where the text stops being safe to decode: at a "<" or "&" near the end that nothing closes yet.
  private held_from(text: string): number {
    const tag = text.lastIndexOf("<");
    const entity = text.lastIndexOf("&");
    const tag_open = tag >= 0 && !text.includes(">", tag);
    const entity_open = entity >= 0 && !text.includes(";", entity);
    let from = text.length;
    if (tag_open) {
      from = Math.min(from, tag);
    }
    if (entity_open) {
      from = Math.min(from, entity);
    }
    return text.length - from < k_held_maximum_length ? from : text.length;
  }

  private decode(html: string): string {
    let text = html;
    let out = "";
    // The head holds a title and nothing of the log.
    while (text.length > 0) {
      if (this.m_in_head) {
        const close = k_head_close_regex.exec(text);
        if (!close) {
          return out;
        }
        text = text.slice(close.index + close[0].length);
        this.m_in_head = false;
      }
      const open = k_head_open_regex.exec(text);
      out += this.body_decode(open ? text.slice(0, open.index) : text);
      if (!open) {
        break;
      }
      text = text.slice(open.index + open[0].length);
      this.m_in_head = true;
    }
    return out;
  }

  // Text outside a head. A run that ended, or one that starts, also ends the line before it:
  // a tool that exits leaves "  </HTML>" behind, and the next run's banner follows at once.
  private body_decode(body: string): string {
    let out = "";
    let from = 0;
    const add = (text: string) => {
      if (text.length > 0) {
        this.m_line_open = !text.endsWith("\n");
        out += text;
      }
    };
    for (const tag of body.matchAll(k_tag_regex)) {
      add(entity_decode(body.slice(from, tag.index)));
      from = tag.index + tag[0].length;
      const ends_line =
        k_line_break_tag_regex.test(tag[0]) ||
        (this.m_line_open && k_document_tag_regex.test(tag[0]));
      if (ends_line) {
        add(k_line_ending);
      }
    }
    add(entity_decode(body.slice(from)));
    return out;
  }
}

// The text report inside a whole HTML report.
export function log_html_report_text(html: string): string {
  const decoder = new c_log_html_decoder();
  return decoder.push(html) + decoder.finish();
}

// Whether a text opens as an HTML report does.
export function log_html_report_starts(text: string): boolean {
  return k_html_start_regex.test(text);
}

// The lines of a report that come straight after a <br>. A report whose start was trimmed off
// has no head, but its log lines are still these; a text log with a "<br>" in a message has no
// log line after it.
export function log_html_report_break_lines(html: string): string[] {
  return html
    .split(k_line_break_split_regex)
    .slice(1)
    .map((piece) => entity_decode(piece.split("\n", 1)[0].trimEnd()));
}

function characters_encode(text: string): string {
  return text.replace(
    k_not_ascii_regex,
    (character) =>
      `&#x${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()};`
  );
}

// A log line as it goes into an HTML report: its line ending becomes <br> and a character that
// isn't ASCII a numbered one. A line break inside the text stays as it is, and so do "<" and
// "&", as in the tools' reports.
export function log_html_report_line(line: string): string {
  let ending = 0;
  if (line.endsWith(k_line_ending)) {
    ending = k_line_ending.length;
  } else if (line.endsWith("\n")) {
    ending = 1;
  }
  return ending > 0
    ? characters_encode(line.slice(0, -ending)) + k_line_break
    : characters_encode(line);
}

// What a run opens an HTML report with: the head, titled with the file's name, the lines of
// the text banner without the blank ones around them, a blank line and the tools' line of two
// characters.
export function log_html_report_banner(title: string, banner: string): string {
  const lines = banner.split(k_line_break_regex);
  while (lines.length > 0 && lines[0].trim().length === 0) {
    lines.shift();
  }
  while (lines.length > 0 && (lines.at(-1) ?? "").trim().length === 0) {
    lines.pop();
  }
  const body = [...lines, "", k_banner_characters]
    .map((line) => characters_encode(line) + k_line_break)
    .join("");
  return `${k_head}<TITLE>${characters_encode(title)}</TITLE></HEAD>${body}`;
}

// The name of a report file that is written as HTML: debug.html for debug.txt.
export function log_html_report_file_name(name: string): string {
  return name.replace(k_text_extension_regex, k_log_html_report_extension);
}
