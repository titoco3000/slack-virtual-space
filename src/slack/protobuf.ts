/** Just enough protobuf for Slack's canvas endpoints: varints, strings and nested messages. */

export type Field = [number, number | string | Field[]];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
}

export function encode(fields: Field[]): number[] {
  const out: number[] = [];
  for (const [field, value] of fields) {
    if (typeof value === "number") {
      out.push(...varint(field * 8), ...varint(value));
      continue;
    }
    const data = typeof value === "string" ? encoder.encode(value) : encode(value);
    out.push(...varint(field * 8 + 2), ...varint(data.length));
    for (const b of data) out.push(b);
  }
  return out;
}

/** base64, as the canvas endpoints want their messages. */
export const encodeBase64 = (fields: Field[]) => btoa(encode(fields).map((b) => String.fromCharCode(b)).join(""));

/** One decoded message. Fields can repeat. */
export class Message {
  private fields = new Map<number, (number | Uint8Array)[]>();

  constructor(bytes: Uint8Array) {
    let i = 0;
    const read = () => {
      let value = 0;
      let scale = 1;
      for (;;) {
        const b = bytes[i++];
        if (b === undefined) throw new Error("Truncated protobuf");
        value += (b & 127) * scale;
        if (b < 128) return value;
        scale *= 128;
      }
    };
    while (i < bytes.length) {
      const key = read();
      const wire = key & 7;
      let value: number | Uint8Array;
      if (wire === 0) value = read();
      else {
        const size = wire === 2 ? read() : wire === 1 ? 8 : wire === 5 ? 4 : -1;
        if (size < 0 || i + size > bytes.length) throw new Error("Invalid protobuf");
        value = bytes.subarray(i, i + size);
        i += size;
      }
      const field = Math.floor(key / 8);
      this.fields.set(field, [...(this.fields.get(field) ?? []), value]);
    }
  }

  private bytes = (field: number) => (this.fields.get(field) ?? []).filter((v): v is Uint8Array => typeof v !== "number");

  messages = (field: number) => this.bytes(field).map((b) => new Message(b));
  message = (field: number): Message | undefined => this.messages(field)[0];
  string = (field: number) => decoder.decode(this.bytes(field)[0]);
  number = (field: number) => (this.fields.get(field) ?? []).find((v) => typeof v === "number") ?? 0;
}
