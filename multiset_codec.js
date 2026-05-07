// Компактная сериализация мультимножества чисел из диапазона 1..300 в ASCII (Base64).
// Форматы:
// - LIST: tag + uint16 BE n + n значений по 9 бит
// - FREQ: tag + 16 бит n + 300 счётчиков по 10 бит
// Итоговая строка: "M1:" + base64("M1" + payload)

const MAGIC = new Uint8Array([0x4d, 0x31]); // "M1"
const FMT_LIST = 0x01;
const FMT_FREQ = 0x02;
const FMT_SHORT = 0x03;
const MIN_N = 5;
const MAX_N = 1000;
const MIN_VALUE = 1;
const MAX_VALUE = 300;
const VALUE_SPACE = 300;
const BASE91_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789" +
  "!#$%&()*+,./:;<=>?@[]^_`{|}~\"";
const BASE91_DECODER = (() => {
  const map = new Map();
  for (let i = 0; i < BASE91_ALPHABET.length; i++) {
    map.set(BASE91_ALPHABET[i], i);
  }
  return map;
})();

function concatBytes(parts) {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function packBits(words, widths) {
  const buf = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const width = widths[i];
    if (w < 0 || w >= 1 << width) {
      throw new Error(`value ${w} out of range for ${width} bits`);
    }
    acc |= w << bits;
    bits += width;
    while (bits >= 8) {
      buf.push(acc & 0xff);
      acc >>>= 8;
      bits -= 8;
    }
  }
  if (bits > 0) buf.push(acc & 0xff);
  return new Uint8Array(buf);
}

function unpackBits(data, widths) {
  const out = [];
  let acc = 0;
  let bits = 0;
  let pos = 0;
  for (const width of widths) {
    while (bits < width) {
      if (pos >= data.length) throw new Error("truncated bit stream");
      acc |= data[pos] << bits;
      bits += 8;
      pos += 1;
    }
    const mask = (1 << width) - 1;
    out.push(acc & mask);
    acc >>>= width;
    bits -= width;
  }
  return out;
}

function u16Be(n) {
  return new Uint8Array([(n >>> 8) & 0xff, n & 0xff]);
}

function encodeBase91(bytes) {
  let b = 0;
  let n = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    b |= bytes[i] << n;
    n += 8;
    if (n > 13) {
      let v = b & 8191;
      if (v > 88) {
        b >>>= 13;
        n -= 13;
      } else {
        v = b & 16383;
        b >>>= 14;
        n -= 14;
      }
      out += BASE91_ALPHABET[v % 91] + BASE91_ALPHABET[Math.floor(v / 91)];
    }
  }
  if (n) {
    out += BASE91_ALPHABET[b % 91];
    if (n > 7 || b > 90) out += BASE91_ALPHABET[Math.floor(b / 91)];
  }
  return out;
}

function decodeBase91(str) {
  let v = -1;
  let b = 0;
  let n = 0;
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    const d = BASE91_DECODER.get(c);
    if (d === undefined) throw new Error("invalid base91");
    if (v < 0) {
      v = d;
    } else {
      v += d * 91;
      b |= v << n;
      n += (v & 8191) > 88 ? 13 : 14;
      while (n >= 8) {
        out.push(b & 255);
        b >>>= 8;
        n -= 8;
      }
      v = -1;
    }
  }
  if (v >= 0) out.push((b | (v << n)) & 255);
  return new Uint8Array(out);
}

function encodeVarUint(value) {
  if (value < 0) throw new Error("varint must be non-negative");
  const out = [];
  let x = value >>> 0;
  while (x >= 0x80) {
    out.push((x & 0x7f) | 0x80);
    x >>>= 7;
  }
  out.push(x);
  return out;
}

function decodeVarUint(data, pos) {
  let shift = 0;
  let value = 0;
  let index = pos;
  while (true) {
    if (index >= data.length) throw new Error("truncated varint");
    const byte = data[index++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 28) throw new Error("varint too large");
  }
  return [value, index];
}

function encodePayloadList(nums) {
  const n = nums.length;
  if (n < MIN_N || n > MAX_N) throw new Error("n must be in [5, 1000]");
  const widths = Array(n).fill(9);
  const body = packBits(nums, widths);
  return concatBytes([new Uint8Array([FMT_LIST]), u16Be(n), body]);
}

function decodePayloadList(payload) {
  if (!payload.length || payload[0] !== FMT_LIST) throw new Error("not a LIST payload");
  const rest = payload.subarray(1);
  if (rest.length < 2) throw new Error("truncated");
  const n = (rest[0] << 8) | rest[1];
  if (n < MIN_N || n > MAX_N) throw new Error("invalid n");
  const widths = Array(n).fill(9);
  const nums = unpackBits(rest.subarray(2), widths);
  if (nums.length !== n) throw new Error("length mismatch");
  return nums;
}

function encodePayloadFreq(counts) {
  if (counts.length !== VALUE_SPACE) throw new Error("need 300 counts");
  const s = counts.reduce((a, b) => a + b, 0);
  if (s < MIN_N || s > MAX_N) throw new Error("sum of counts must be in [5, 1000]");
  const words = [s, ...counts];
  const widths = [16, ...Array(VALUE_SPACE).fill(10)];
  return concatBytes([new Uint8Array([FMT_FREQ]), packBits(words, widths)]);
}

function decodePayloadFreq(payload) {
  if (!payload.length || payload[0] !== FMT_FREQ) throw new Error("not a FREQ payload");
  const rest = payload.subarray(1);
  const words = unpackBits(rest, [16, ...Array(VALUE_SPACE).fill(10)]);
  const n = words[0];
  const counts = words.slice(1);
  if (counts.length !== VALUE_SPACE) throw new Error("bad counts");
  const sum = counts.reduce((a, b) => a + b, 0);
  if (sum !== n) throw new Error("checksum mismatch: sum(counts) != n");
  const out = [];
  for (let v = MIN_VALUE; v <= MAX_VALUE; v++) {
    const c = counts[v - 1];
    for (let k = 0; k < c; k++) out.push(v);
  }
  return out;
}

function encodePayloadShort(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const out = [FMT_SHORT, ...encodeVarUint(sorted.length)];
  let prev = 0;
  for (const x of sorted) {
    const delta = x - prev;
    out.push(...encodeVarUint(delta));
    prev = x;
  }
  return new Uint8Array(out);
}

function decodePayloadShort(payload) {
  if (!payload.length || payload[0] !== FMT_SHORT) throw new Error("not a SHORT payload");
  let pos = 1;
  const [n, posAfterN] = decodeVarUint(payload, pos);
  pos = posAfterN;
  if (n < MIN_N || n > MAX_N) throw new Error("invalid n");
  const out = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const [delta, nextPos] = decodeVarUint(payload, pos);
    pos = nextPos;
    const x = prev + delta;
    if (x < MIN_VALUE || x > MAX_VALUE) throw new Error("value out of range");
    out.push(x);
    prev = x;
  }
  if (pos !== payload.length) throw new Error("trailing data");
  return out;
}

export function naiveSerialize(nums) {
  return [...nums]
    .sort((a, b) => a - b)
    .map(String)
    .join(",");
}

export function serialize(nums) {
  if (!nums.length) throw new Error("empty");
  for (const x of nums) {
    if (x < MIN_VALUE || x > MAX_VALUE) throw new Error("values must be in 1..300");
  }
  const n = nums.length;
  if (n < MIN_N || n > MAX_N) throw new Error("count must be in [5, 1000]");

  const sortedNums = [...nums].sort((a, b) => a - b);
  const counts = Array(VALUE_SPACE).fill(0);
  for (const x of nums) counts[x - 1] += 1;

  const candList = concatBytes([MAGIC, encodePayloadList(sortedNums)]);
  const candFreq = concatBytes([MAGIC, encodePayloadFreq(counts)]);
  const shortPayload = encodePayloadShort(nums);

  const b64List = bytesToBase64(candList);
  const b64Freq = bytesToBase64(candFreq);
  const encodedShort = "S1:" + encodeBase91(shortPayload);

  const encodedList = "M1:" + b64List;
  const encodedFreq = "M1:" + b64Freq;
  if (encodedShort.length <= encodedList.length && encodedShort.length <= encodedFreq.length) {
    return encodedShort;
  }
  return encodedList.length <= encodedFreq.length ? encodedList : encodedFreq;
}

export function deserialize(s) {
  if (s.startsWith("S1:")) {
    const payload = decodeBase91(s.slice(3));
    return decodePayloadShort(payload);
  }
  if (!s.startsWith("M1:")) throw new Error("expected M1: or S1: prefix");
  const raw = base64ToBytes(s.slice(3));
  if (raw.length < 2 || raw[0] !== MAGIC[0] || raw[1] !== MAGIC[1]) {
    throw new Error("bad magic");
  }
  const body = raw.subarray(2);
  const tag = body[0];
  if (tag === FMT_LIST) {
    const nums = decodePayloadList(body);
    for (const x of nums) {
      if (x < MIN_VALUE || x > MAX_VALUE) throw new Error("value out of range");
    }
    return nums;
  }
  if (tag === FMT_FREQ) {
    return decodePayloadFreq(body);
  }
  throw new Error("unknown format tag");
}

export function compressionRatio(naive, compact) {
  return compact.length ? naive.length / compact.length : Infinity;
}
