/**
 * Reads and writes plain text lines in a Slack canvas with the user's session, the way Slack's own
 * editor does. The public canvases.* methods reject that session. See docs/canvas.md.
 */
import type { SlackApi } from "./api";
import { encodeBase64, Message, type Field } from "./protobuf";

export interface CanvasRef {
  /** Slack file ID. Realtime events use it. */
  file: string;
  /** Quip thread and document IDs. The canvas endpoints use them. */
  thread: string;
  document: string;
}

/** One line. `key` (up to 25 hex digits) identifies it; lines are shown in order of `order`. */
export interface CanvasLine {
  key: string;
  /** Lowercase letters. */
  order: string;
  text: string;
  /** The canvas's title, which is a line too. */
  title?: boolean;
}

const HEX = "0123456789abcdef";
/** The first three characters of an ID are its shard, 5 bits each. The server rejects others. */
const SHARD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef";
const random = (alphabet: string, n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => alphabet[b % alphabet.length]).join("");

/** The same key always gives the same section, so two people adding a line at once can't duplicate it. */
const sectionId = (c: CanvasRef, key: string) => `temp:C:${c.thread.slice(0, 3)}${key.padStart(25, "0")}`;

export const titleLine = (text: string): CanvasLine => ({ key: "f".repeat(25), order: "aaa", text, title: true });

function section(c: CanvasRef, line: CanvasLine, op: string): Field[] {
  return [
    [1, sectionId(c, line.key)],
    [2, 0],
    [3, 0],
    [8, `${line.order}:temp`],
    [9, line.title ? 64 : 0],
    [10, line.title ? 48 : 0],
    [11, 0],
    [12, [[line.title ? 58 : 1, [[1, line.text]]]]],
    [13, ""],
    [16, [[4, 0]]],
    [19, 1],
    [20, 1],
    [21, `${line.order}:temp`],
    [29, 0],
    [33, op],
    [35, 0],
    [39, 0],
  ];
}

/** Adds lines, or replaces the ones with the same key. `title` is the canvas's title. */
export async function writeLines(api: SlackApi, c: CanvasRef, title: string, lines: CanvasLine[]) {
  const session = random(HEX, 12);
  await api.canvas("edit-document", {
    thread: c.thread,
    document: c.document,
    retry_count: "0",
    session,
    sequence: "1",
    title,
    data_binary: encodeBase64(lines.map((l): Field => [1, section(c, l, `${session}-0`)])),
  });
}

/** Every line of the canvas, in no particular order. */
export async function readLines(api: SlackApi, c: CanvasRef): Promise<string[]> {
  const body = await api.canvas("load-data/editor/1", {
    request_binary: encodeBase64([[1, c.thread], [3, [[1, 1], [2, c.thread]]], [5, "editor"], [6, 1]]),
  });
  const out: string[] = [];
  for (const a of new Message(body).messages(2)) {
    for (const b of a.messages(2)) {
      for (const s of b.messages(7)) {
        const text = s.message(12)?.message(1)?.string(1);
        if (text && !s.number(3)) out.push(text);
      }
    }
  }
  return out;
}

/** Creates a canvas with these lines that everyone in the workspace can edit. */
export async function createCanvas(api: SlackApi, title: string, lines: CanvasLine[]): Promise<CanvasRef> {
  const tempThread = `temp:A:${random(SHARD, 3)}${random(HEX, 32)}`;
  const tempDocument = `temp:B${random(HEX, 32)}`;
  const body = await api.canvas("call-handler/create-collab-document", {
    handler: "167",
    secret_paths: "{}",
    request_binary: encodeBase64([[1, title], [3, tempThread], [4, tempDocument], [8, 1]]),
  });
  // Field 2.3 maps each temporary ID to the real one.
  const ids = new Map((new Message(body).message(2)?.messages(3) ?? []).map((m) => [m.string(1), m.string(2)]));
  const thread = ids.get(tempThread);
  const document = ids.get(tempDocument);
  if (!thread || !document) throw new Error("Slack didn't create the canvas");
  const { file_id: file } = await api.call<{ file_id: string }>("quip.lookupFileId", { quip_thread_id: thread });
  const canvas = { file, thread, document };
  await writeLines(api, canvas, title, [titleLine(title), ...lines]);
  await api.call("files.enableCrossWorkspaceLinkSharing", {
    file_id: file,
    entity_type: "workspace",
    entity_id: api.teamId,
    access_level: "write",
    run_precheck: true,
  });
  return canvas;
}
