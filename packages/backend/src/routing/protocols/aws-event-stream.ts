import { crc32 } from 'node:zlib';

/**
 * AWS event stream framing (`application/vnd.amazon.eventstream`): total
 * length, headers length and their CRC32, the headers, the payload and the
 * CRC32 of everything before it. All integers are big-endian.
 */
const STRING_HEADER = 7;

function encodeHeaders(headers: Record<string, string>): Buffer {
  return Buffer.concat(
    Object.entries(headers).map(([name, value]) => {
      const key = Buffer.from(name, 'utf8');
      const data = Buffer.from(value, 'utf8');
      const out = Buffer.alloc(1 + key.length + 3 + data.length);
      out.writeUInt8(key.length, 0);
      key.copy(out, 1);
      out.writeUInt8(STRING_HEADER, 1 + key.length);
      out.writeUInt16BE(data.length, 2 + key.length);
      data.copy(out, 4 + key.length);
      return out;
    }),
  );
}

function frame(headers: Record<string, string>, payload: unknown): Buffer {
  const head = encodeHeaders(headers);
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const out = Buffer.alloc(12 + head.length + body.length + 4);
  out.writeUInt32BE(out.length, 0);
  out.writeUInt32BE(head.length, 4);
  out.writeUInt32BE(crc32(out.subarray(0, 8)), 8);
  head.copy(out, 12);
  body.copy(out, 12 + head.length);
  out.writeUInt32BE(crc32(out.subarray(0, out.length - 4)), out.length - 4);
  return out;
}

export const eventFrame = (eventType: string, payload: unknown): Buffer =>
  frame(
    {
      ':event-type': eventType,
      ':content-type': 'application/json',
      ':message-type': 'event',
    },
    payload,
  );

export const exceptionFrame = (exceptionType: string, message: string): Buffer =>
  frame(
    {
      ':exception-type': exceptionType,
      ':content-type': 'application/json',
      ':message-type': 'exception',
    },
    { message },
  );
