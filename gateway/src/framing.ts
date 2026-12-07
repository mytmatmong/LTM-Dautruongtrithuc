export const FRAME_BYTES = 65536;
const utf8 = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

function check(bytes: Buffer) {
  const json: unknown = JSON.parse(utf8.decode(bytes));
  if (!json || typeof json !== 'object' || Array.isArray(json) ||
      !('type' in json) || typeof json.type !== 'string' || !json.type)
    throw new Error('Invalid JSON object');
}

export function requestFrame(bytes: Buffer) {
  if (bytes.length >= FRAME_BYTES || bytes.includes(10)) throw new Error('Invalid frame length or LF');
  check(bytes);
  return Buffer.concat([bytes, Buffer.from('\n')]);
}

export class FrameReader {
  private partial?: Buffer;
  private used = 0;

  push(chunk: Buffer, emit: (frame: Buffer) => boolean) {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const part = chunk.subarray(start, end < 0 ? chunk.length : end);
      if (this.used + part.length >= FRAME_BYTES) throw new Error('Frame too large');
      if (end < 0) {
        this.partial ??= Buffer.allocUnsafe(FRAME_BYTES - 1);
        part.copy(this.partial, this.used);
        this.used += part.length;
        return;
      }
      const frame = this.used ? Buffer.concat([this.partial!.subarray(0, this.used), part]) : part;
      this.used = 0;
      check(frame);
      if (!emit(frame)) return;
      start = end + 1;
    }
  }
  end() {
    if (this.used) throw new Error('Truncated frame');
  }
}
