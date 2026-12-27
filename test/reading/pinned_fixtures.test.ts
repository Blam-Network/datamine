// Pins what the readers make of every fixture file, so moving code around can't change it
// unseen. The big files are pinned by a digest of their entries, the small ones whole.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { c_log_text_parser } from "../../src/log_text/log_text_parser.ts";
import {
  log_entries_from_datamine,
  read_datamine_file,
} from "../../src/reading/index.ts";
import type { s_log_entry } from "../../src/reading/log_entry.ts";

const k_fixtures = join(import.meta.dirname, "../fixtures");

// Dates as the file has them: a binary record's is absolute, a text line's is local time, so
// the first is pinned as UTC and the second by its text alone.
function stable(entries: s_log_entry[], binary: boolean): unknown[] {
  return entries.map(({ date, date_text, ...rest }) =>
    binary ? { ...rest, date: date?.toISOString() } : { ...rest, date_text }
  );
}

function json(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    typeof item === "bigint" ? `${item}n` : item
  );
}

function digest(value: unknown): string {
  return createHash("sha256").update(json(value)).digest("hex");
}

function files_in(folder: string, extension: string): string[] {
  return readdirSync(join(k_fixtures, folder))
    .filter((name) => name.endsWith(extension))
    .sort();
}

describe("halo 2 datamine files", () => {
  it.each(files_in("halo2", ".dmd"))("%s", (name) => {
    const file = read_datamine_file(
      readFileSync(join(k_fixtures, "halo2", name))
    );
    const entries = stable(log_entries_from_datamine(file), true);
    expect({
      header: json({ ...file.header, data_types: undefined }),
      truncated_at: file.truncated_at,
      entries: entries.length,
      digest: digest(entries),
      first: entries.slice(0, 3),
    }).toMatchSnapshot();
  });
});

describe("halo 2 text logs", () => {
  it.each(files_in("halo2", ".txt"))("%s", (name) => {
    const parser = new c_log_text_parser();
    const text = readFileSync(join(k_fixtures, "halo2", name), "utf8");
    const entries = [...parser.push(text), ...parser.finish()];
    expect({
      format: parser.format,
      entries: stable(entries, false),
    }).toMatchSnapshot();
  });
});
