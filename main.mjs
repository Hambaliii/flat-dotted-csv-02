import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const inName = readdirSync(inputDir).find((n) => n.endsWith('.in'));
const id = inName.slice(0, -3);
const buf = readFileSync(join(inputDir, inName));

// ---- shared trie of columns ----
function makeNode(name) {
  return { children: new Map(), name, colId: -1, lastRow: -1, lastTriple: null };
}
const root = makeNode(null);
const colNames = [];
const rows = [];
let curRow = null;
let curRowIdx = -1;

function descend(node, key) {
  if (key.indexOf('.') === -1) {
    let child = node.children.get(key);
    if (child === undefined) {
      child = makeNode(node.name === null ? key : node.name + '.' + key);
      node.children.set(key, child);
    }
    return child;
  }
  const segs = key.split('.');
  let n = node;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    let child = n.children.get(seg);
    if (child === undefined) {
      child = makeNode(n.name === null ? seg : n.name + '.' + seg);
      n.children.set(seg, child);
    }
    n = child;
  }
  return n;
}

function recordLeaf(node, text, kind) {
  if (node.colId < 0) {
    node.colId = colNames.length;
    colNames.push(node.name);
  }
  if (node.lastRow === curRowIdx) {
    node.lastTriple[1] = text;
    node.lastTriple[2] = kind;
  } else {
    const t = [node.colId, text, kind];
    curRow.push(t);
    node.lastRow = curRowIdx;
    node.lastTriple = t;
  }
}

// ---- scanner front-end (byte length <= 1500000) ----
let pos = 0;
const len = buf.length;

function skipWs() {
  while (pos < len) {
    const b = buf[pos];
    if (b === 32 || b === 9 || b === 10 || b === 13) pos++;
    else break;
  }
}

function hexVal(b) {
  if (b >= 48 && b <= 57) return b - 48;
  if (b >= 65 && b <= 70) return b - 55;
  return b - 87;
}

function decodeEscaped(start, end) {
  let out = '';
  let i = start;
  while (i < end) {
    const bs = buf.indexOf(92, i);
    if (bs === -1 || bs >= end) {
      out += buf.toString('utf8', i, end);
      break;
    }
    if (bs > i) out += buf.toString('utf8', i, bs);
    const e = buf[bs + 1];
    if (e === 117) {
      const code =
        (hexVal(buf[bs + 2]) << 12) |
        (hexVal(buf[bs + 3]) << 8) |
        (hexVal(buf[bs + 4]) << 4) |
        hexVal(buf[bs + 5]);
      out += String.fromCharCode(code);
      i = bs + 6;
    } else {
      out +=
        e === 34 ? '"' :
        e === 92 ? '\\' :
        e === 47 ? '/' :
        e === 98 ? '\b' :
        e === 102 ? '\f' :
        e === 110 ? '\n' :
        e === 114 ? '\r' : '\t';
      i = bs + 2;
    }
  }
  return out;
}

// Bounds of the most recently scanned string token (avoids a per-string array).
let sbStart = 0;
let sbEnd = 0;
let sbHas = false;

function scanStringBounds() {
  const start = pos + 1;
  let i = start;
  let has = false;
  for (;;) {
    const q = buf.indexOf(34, i);
    const bs = buf.indexOf(92, i);
    if (bs !== -1 && bs < q) {
      has = true;
      i = bs + 2;
      continue;
    }
    sbStart = start;
    sbEnd = q;
    sbHas = has;
    pos = q + 1;
    return;
  }
}

const keyCache = new Map();

function parseKey() {
  scanStringBounds();
  const raw = buf.toString('utf8', sbStart, sbEnd);
  let v = keyCache.get(raw);
  if (v === undefined) {
    v = sbHas ? decodeEscaped(sbStart, sbEnd) : raw;
    keyCache.set(raw, v);
  }
  return v;
}

function parseStringValue() {
  scanStringBounds();
  return sbHas ? decodeEscaped(sbStart, sbEnd) : buf.toString('utf8', sbStart, sbEnd);
}

function parseArrayText() {
  const start = pos;
  let i = pos;
  let depth = 0;
  let inStr = false;
  let seg = start;
  let parts = null;
  while (i < len) {
    const b = buf[i];
    if (inStr) {
      const q = buf.indexOf(34, i);
      const bs = buf.indexOf(92, i);
      if (bs !== -1 && bs < q) {
        i = bs + 2;
      } else {
        inStr = false;
        i = q + 1;
      }
      continue;
    }
    if (b === 34) {
      inStr = true;
      i++;
    } else if (b === 91 || b === 123) {
      depth++;
      i++;
    } else if (b === 93 || b === 125) {
      depth--;
      i++;
      if (depth === 0) break;
    } else if (b === 32 || b === 9 || b === 10 || b === 13) {
      if (parts === null) parts = [];
      if (i > seg) parts.push(buf.toString('utf8', seg, i));
      i++;
      seg = i;
    } else {
      i++;
    }
  }
  pos = i;
  if (parts === null) return buf.toString('utf8', start, i);
  if (i > seg) parts.push(buf.toString('utf8', seg, i));
  return parts.join('');
}

function parseValue(node) {
  const b = buf[pos];
  if (b === 123) {
    parseObject(node);
  } else if (b === 91) {
    recordLeaf(node, parseArrayText(), 2);
  } else if (b === 34) {
    recordLeaf(node, parseStringValue(), 1);
  } else if (b === 116) {
    pos += 4;
    recordLeaf(node, 'true', 0);
  } else if (b === 102) {
    pos += 5;
    recordLeaf(node, 'false', 0);
  } else if (b === 110) {
    pos += 4;
    recordLeaf(node, '', 0);
  } else {
    const s = pos;
    while (pos < len) {
      const c = buf[pos];
      if ((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46 || c === 101 || c === 69) pos++;
      else break;
    }
    recordLeaf(node, buf.toString('utf8', s, pos), 0);
  }
}

function parseObject(node) {
  pos++; // '{'
  skipWs();
  if (buf[pos] === 125) {
    pos++;
    return;
  }
  for (;;) {
    skipWs();
    const key = parseKey();
    skipWs();
    pos++; // ':'
    skipWs();
    parseValue(descend(node, key));
    skipWs();
    if (buf[pos] === 44) {
      pos++;
      continue;
    }
    pos++; // '}'
    return;
  }
}

function scanAll() {
  skipWs();
  pos++; // '['
  skipWs();
  if (buf[pos] === 93) {
    pos++;
    return;
  }
  for (;;) {
    skipWs();
    curRow = [];
    curRowIdx = rows.length;
    rows.push(curRow);
    parseObject(root);
    skipWs();
    if (buf[pos] === 44) {
      pos++;
      continue;
    }
    pos++; // ']'
    return;
  }
}

// ---- parse front-end (byte length > 1500000) ----
function walkObject(obj, node) {
  for (const k in obj) {
    const v = obj[k];
    const child = descend(node, k);
    if (v !== null && typeof v === 'object') {
      if (Array.isArray(v)) recordLeaf(child, JSON.stringify(v), 2);
      else walkObject(v, child);
    } else if (typeof v === 'string') {
      recordLeaf(child, v, 1);
    } else if (typeof v === 'number') {
      recordLeaf(child, String(v), 0);
    } else if (typeof v === 'boolean') {
      recordLeaf(child, v ? 'true' : 'false', 0);
    } else {
      recordLeaf(child, '', 0);
    }
  }
}

function parseAll() {
  const data = JSON.parse(buf.toString('utf8'));
  for (let i = 0; i < data.length; i++) {
    curRow = [];
    curRowIdx = rows.length;
    rows.push(curRow);
    walkObject(data[i], root);
  }
}

// ---- collect, then emit ----
if (buf.length <= 1500000) scanAll();
else parseAll();

const colCount = colNames.length;
const sorted = colNames.slice().sort();
const rankOf = new Array(colCount);
{
  const byName = new Map();
  for (let r = 0; r < sorted.length; r++) byName.set(sorted[r], r);
  for (let i = 0; i < colCount; i++) rankOf[i] = byName.get(colNames[i]);
}

const QUOTE_RE = /[",\n\r]/;
const QUOTE_G = /"/g;
function quoteText(text) {
  return QUOTE_RE.test(text) ? '"' + text.replace(QUOTE_G, '""') + '"' : text;
}

// Comma runs are reused across all rows instead of being rebuilt per cell.
const commaCache = [''];
function commas(n) {
  let c = commaCache[n];
  if (c === undefined) {
    c = ','.repeat(n);
    commaCache[n] = c;
  }
  return c;
}

const lines = new Array(rows.length + 1);
lines[0] = sorted.map(quoteText).join(',');
for (let ri = 0; ri < rows.length; ri++) {
  const row = rows[ri];
  if (colCount === 0) {
    lines[ri + 1] = '';
    continue;
  }
  row.sort((a, b) => rankOf[a[0]] - rankOf[b[0]]);
  let line = '';
  let prev = -1;
  for (let i = 0; i < row.length; i++) {
    const t = row[i];
    const r = rankOf[t[0]];
    line += commas(prev < 0 ? r : r - prev);
    line += t[2] === 0 ? t[1] : quoteText(t[1]);
    prev = r;
  }
  line += commas(prev < 0 ? colCount - 1 : colCount - 1 - prev);
  lines[ri + 1] = line;
}

writeFileSync(join(outputDir, id + '.out'), lines.join('\n') + '\n');
