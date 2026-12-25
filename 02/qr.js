/**
 * Pure JavaScript ISO/IEC 18004 QR Code Generator (Versions 1-20, Byte Mode / UTF-8)
 * Zero dependencies. Works offline and via file:// protocol.
 */
(function (global) {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      EXP[i + 255] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(ecCount) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < ecCount; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Alignment pattern center coordinates for Versions 1..20
  const ALIGNMENT_POS = [
    [],
    [], // v1
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74],
    [6, 30, 54, 78],
    [6, 30, 56, 82],
    [6, 30, 58, 86],
    [6, 34, 62, 90]
  ];

  // EC Table for Versions 1..20: [ecPerBlock, g1Blocks, g1DataCW, g2Blocks, g2DataCW]
  // Order: L, M, Q, H
  const EC_LEVELS = { L: 0, M: 1, Q: 2, H: 3 };
  const EC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  const EC_TABLE = [
    null,
    // v1
    [[7, 1, 19, 0, 0], [10, 1, 16, 0, 0], [13, 1, 13, 0, 0], [17, 1, 9, 0, 0]],
    // v2
    [[10, 1, 34, 0, 0], [16, 1, 28, 0, 0], [22, 1, 22, 0, 0], [28, 1, 16, 0, 0]],
    // v3
    [[15, 1, 55, 0, 0], [26, 1, 44, 0, 0], [18, 2, 17, 0, 0], [22, 2, 13, 0, 0]],
    // v4
    [[20, 1, 80, 0, 0], [18, 2, 32, 0, 0], [26, 2, 24, 0, 0], [16, 4, 9, 0, 0]],
    // v5
    [[26, 1, 108, 0, 0], [24, 2, 43, 0, 0], [18, 2, 15, 2, 16], [22, 2, 11, 2, 12]],
    // v6
    [[18, 2, 68, 0, 0], [16, 4, 27, 0, 0], [24, 4, 19, 0, 0], [28, 4, 15, 0, 0]],
    // v7
    [[20, 2, 78, 0, 0], [18, 4, 31, 0, 0], [18, 2, 14, 4, 15], [26, 4, 13, 1, 14]],
    // v8
    [[24, 2, 97, 0, 0], [22, 2, 38, 2, 39], [22, 4, 18, 2, 19], [26, 4, 14, 2, 15]],
    // v9
    [[30, 2, 116, 0, 0], [22, 3, 36, 2, 37], [20, 4, 16, 4, 17], [24, 4, 12, 4, 13]],
    // v10
    [[18, 2, 68, 2, 69], [26, 4, 43, 1, 44], [24, 6, 19, 2, 20], [28, 6, 15, 2, 16]],
    // v11
    [[20, 4, 81, 0, 0], [30, 1, 50, 4, 51], [28, 4, 22, 4, 23], [24, 3, 12, 8, 13]],
    // v12
    [[24, 2, 92, 2, 93], [22, 6, 36, 2, 37], [26, 4, 20, 6, 21], [28, 7, 14, 4, 15]],
    // v13
    [[26, 4, 107, 0, 0], [22, 8, 37, 1, 38], [24, 8, 20, 4, 21], [22, 12, 11, 4, 12]],
    // v14
    [[30, 3, 115, 1, 116], [24, 4, 40, 5, 41], [20, 11, 16, 5, 17], [24, 11, 12, 5, 13]],
    // v15
    [[22, 5, 87, 1, 88], [24, 5, 41, 5, 42], [30, 5, 24, 7, 25], [24, 11, 12, 7, 13]],
    // v16
    [[24, 5, 98, 1, 99], [28, 7, 45, 3, 46], [24, 15, 19, 2, 20], [30, 3, 15, 13, 16]],
    // v17
    [[28, 1, 107, 5, 108], [28, 10, 46, 1, 47], [28, 1, 22, 15, 23], [28, 2, 14, 17, 15]],
    // v18
    [[30, 5, 120, 1, 121], [26, 9, 43, 4, 44], [28, 17, 22, 1, 23], [28, 2, 14, 19, 15]],
    // v19
    [[28, 3, 113, 4, 114], [26, 3, 44, 11, 45], [26, 17, 21, 4, 22], [26, 9, 13, 16, 14]],
    // v20
    [[28, 3, 107, 5, 108], [26, 3, 41, 13, 42], [30, 15, 24, 5, 25], [28, 15, 15, 10, 16]]
  ];

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(bytes);
  }

  function getTotalDataCW(ecInfo) {
    return ecInfo[1] * ecInfo[2] + ecInfo[3] * ecInfo[4];
  }

  function selectVersion(byteLen, ecLevelIdx) {
    for (let v = 1; v <= 20; v++) {
      const ecInfo = EC_TABLE[v][ecLevelIdx];
      const totalDataCW = getTotalDataCW(ecInfo);
      const countBits = v <= 9 ? 8 : 16;
      // 4 bits mode + countBits + 8 * byteLen <= totalDataCW * 8
      const totalBitsNeeded = 4 + countBits + byteLen * 8;
      if (totalBitsNeeded <= totalDataCW * 8) {
        return v;
      }
    }
    throw new Error('입력 텍스트가 너무 깁니다. (최대 지원 크기 초과)');
  }

  class BitBuffer {
    constructor() {
      this.bytes = [];
      this.bitLen = 0;
    }
    put(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        const bit = (val >>> i) & 1;
        const byteIdx = this.bitLen >>> 3;
        if (byteIdx >= this.bytes.length) this.bytes.push(0);
        if (bit) this.bytes[byteIdx] |= 0x80 >>> (this.bitLen & 7);
        this.bitLen++;
      }
    }
  }

  function encodeData(bytes, version, ecLevelIdx) {
    const ecInfo = EC_TABLE[version][ecLevelIdx];
    const totalDataCW = getTotalDataCW(ecInfo);
    const totalDataBits = totalDataCW * 8;
    const buf = new BitBuffer();

    // Byte mode indicator: 0100
    buf.put(0b0100, 4);
    buf.put(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) {
      buf.put(bytes[i], 8);
    }

    // Terminator (up to 4 zero bits)
    const remaining = totalDataBits - buf.bitLen;
    if (remaining > 0) {
      buf.put(0, Math.min(4, remaining));
    }

    // Pad to byte boundary
    while (buf.bitLen & 7) {
      buf.put(0, 1);
    }

    // Pad codewords 0xEC, 0x11
    let padToggle = 0;
    while (buf.bytes.length < totalDataCW) {
      buf.put(padToggle === 0 ? 0xec : 0x11, 8);
      padToggle ^= 1;
    }

    const dataCW = new Uint8Array(buf.bytes);

    // Split into blocks & compute EC
    const [ecPerBlock, g1Blocks, g1DataCW, g2Blocks, g2DataCW] = ecInfo;
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (let b = 0; b < g1Blocks; b++) {
      const slice = dataCW.slice(offset, offset + g1DataCW);
      offset += g1DataCW;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEC(slice, ecPerBlock));
    }
    for (let b = 0; b < g2Blocks; b++) {
      const slice = dataCW.slice(offset, offset + g2DataCW);
      offset += g2DataCW;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEC(slice, ecPerBlock));
    }

    // Interleave data codewords, then EC codewords
    const result = [];
    const maxDataLen = Math.max(g1DataCW, g2DataCW);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        result.push(ecBlocks[b][i]);
      }
    }
    return new Uint8Array(result);
  }

  function createMatrix(size) {
    const modules = Array.from({ length: size }, () => new Int8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    return { size, modules, isFunc };
  }

  function setFunc(mat, r, c, dark) {
    if (r >= 0 && r < mat.size && c >= 0 && c < mat.size) {
      mat.modules[r][c] = dark ? 1 : 0;
      mat.isFunc[r][c] = 1;
    }
  }

  function drawFinderPattern(mat, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= mat.size || c < 0 || c >= mat.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const inBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(mat, r, c, inOuter && (inBorder || inCenter));
      }
    }
  }

  function drawAlignmentPattern(mat, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(mat, cr + dr, cc + dc, dist !== 1);
      }
    }
  }

  function drawFunctionPatterns(mat, version) {
    const n = mat.size;
    // Finder patterns + separators
    drawFinderPattern(mat, 0, 0);
    drawFinderPattern(mat, 0, n - 7);
    drawFinderPattern(mat, n - 7, 0);

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
      const dark = i % 2 === 0;
      setFunc(mat, 6, i, dark);
      setFunc(mat, i, 6, dark);
    }

    // Dark module
    setFunc(mat, 4 * version + 9, 8, true);

    // Alignment patterns
    const pos = ALIGNMENT_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const r = pos[i];
        const c = pos[j];
        // Skip if overlapping with finder patterns
        if ((r <= 8 && c <= 8) || (r <= 8 && c >= n - 9) || (r >= n - 9 && c <= 8)) {
          continue;
        }
        drawAlignmentPattern(mat, r, c);
      }
    }

    // Reserve format info areas
    for (let i = 0; i <= 8; i++) {
      if (!mat.isFunc[8][i]) setFunc(mat, 8, i, false);
      if (!mat.isFunc[i][8]) setFunc(mat, i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      setFunc(mat, 8, n - 1 - i, false);
      if (i < 7) setFunc(mat, n - 1 - i, 8, false);
    }

    // Version info for version >= 7
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) {
        rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      }
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const dark = ((bits >>> i) & 1) === 1;
        const a = n - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(mat, b, a, dark);
        setFunc(mat, a, b, dark);
      }
    }
  }

  function placeDataBits(mat, codewords) {
    const n = mat.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // skip vertical timing column
      for (let step = 0; step < n; step++) {
        const r = upward ? n - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (!mat.isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            mat.modules[r][c] = dark ? 1 : 0;
          }
        }
      }
      upward = !upward;
    }
  }

  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMask(mat, mask) {
    const n = mat.size;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!mat.isFunc[r][c] && maskCondition(mask, r, c)) {
          mat.modules[r][c] ^= 1;
        }
      }
    }
  }

  function drawFormatInfo(mat, ecFormatBits, mask) {
    const n = mat.size;
    const data = (ecFormatBits << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    const bits = ((data << 10) | rem) ^ 0x5412;

    // Around top-left finder
    for (let i = 0; i <= 5; i++) setFunc(mat, 8, i, ((bits >>> i) & 1) === 1);
    setFunc(mat, 8, 7, ((bits >>> 6) & 1) === 1);
    setFunc(mat, 8, 8, ((bits >>> 7) & 1) === 1);
    setFunc(mat, 7, 8, ((bits >>> 8) & 1) === 1);
    for (let i = 9; i < 15; i++) setFunc(mat, 14 - i, 8, ((bits >>> i) & 1) === 1);

    // Bottom-left and top-right
    for (let i = 0; i < 8; i++) setFunc(mat, 8, n - 1 - i, ((bits >>> (14 - i)) & 1) === 1);
    for (let i = 0; i < 7; i++) setFunc(mat, n - 1 - i, 8, ((bits >>> i) & 1) === 1);
  }

  function computePenalty(mat) {
    const n = mat.size;
    const m = mat.modules;
    let penalty = 0;

    // Rule 1: 5+ same color in row/col
    for (let r = 0; r < n; r++) {
      let runColor = m[r][0];
      let runLen = 1;
      for (let c = 1; c < n; c++) {
        if (m[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = m[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let c = 0; c < n; c++) {
      let runColor = m[0][c];
      let runLen = 1;
      for (let r = 1; r < n; r++) {
        if (m[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = m[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }

    // Rule 2: 2x2 same color blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }

    // Rule 3: 1:1:3:1:1 finder-like patterns
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c <= n - 11; c++) {
        let match1 = true, match2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r][c + k] !== pat1[k]) match1 = false;
          if (m[r][c + k] !== pat2[k]) match2 = false;
        }
        if (match1 || match2) penalty += 40;
      }
    }
    for (let c = 0; c < n; c++) {
      for (let r = 0; r <= n - 11; r++) {
        let match1 = true, match2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r + k][c] !== pat1[k]) match1 = false;
          if (m[r + k][c] !== pat2[k]) match2 = false;
        }
        if (match1 || match2) penalty += 40;
      }
    }

    // Rule 4: Dark ratio deviation from 50%
    let darkCount = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (m[r][c]) darkCount++;
      }
    }
    const percent = (darkCount * 100) / (n * n);
    const prev5 = Math.floor(percent / 5) * 5;
    const next5 = prev5 + 5;
    penalty += Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) * 2;

    return penalty;
  }

  function generate(text, ecLevel) {
    const levelKey = (ecLevel || 'M').toUpperCase();
    const ecLevelIdx = EC_LEVELS[levelKey] !== undefined ? EC_LEVELS[levelKey] : 1;
    const ecFormatBits = EC_FORMAT_BITS[levelKey] !== undefined ? EC_FORMAT_BITS[levelKey] : 0;

    const bytes = utf8Bytes(String(text));
    const version = selectVersion(bytes.length, ecLevelIdx);
    const codewords = encodeData(bytes, version, ecLevelIdx);
    const size = 17 + 4 * version;

    let bestMask = 0;
    let bestPenalty = Infinity;
    let bestMatrix = null;

    for (let mask = 0; mask < 8; mask++) {
      const mat = createMatrix(size);
      drawFunctionPatterns(mat, version);
      placeDataBits(mat, codewords);
      applyMask(mat, mask);
      drawFormatInfo(mat, ecFormatBits, mask);
      const pen = computePenalty(mat);
      if (pen < bestPenalty) {
        bestPenalty = pen;
        bestMask = mask;
        bestMatrix = mat;
      }
    }

    return {
      version,
      size,
      mask: bestMask,
      ecLevel: levelKey,
      modules: bestMatrix.modules.map((row) => Array.from(row, (v) => v === 1))
    };
  }

  global.QRCodeEngine = { generate };
})(window);
