/**
 * Pure Client-Side In-Memory PDF Compressor
 * - Zero external libraries or network calls.
 * - Runs strictly on ArrayBuffer / Uint8Array / Canvas / CompressionStream in browser memory.
 */
(() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("latin1");

  function indexOfBytes(haystack, needleBytes, fromIndex = 0) {
    const first = needleBytes[0];
    const limit = haystack.length - needleBytes.length;
    for (let i = fromIndex; i <= limit; i++) {
      if (haystack[i] !== first) continue;
      let match = true;
      for (let j = 1; j < needleBytes.length; j++) {
        if (haystack[i + j] !== needleBytes[j]) {
          match = false;
          break;
        }
      }
      if (match) return i;
    }
    return -1;
  }

  function concatUint8Arrays(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  async function deflateBytes(bytes) {
    if (typeof CompressionStream === "undefined") return null;
    const cs = new CompressionStream("deflate");
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function inflateBytes(bytes) {
    if (typeof DecompressionStream === "undefined") return null;
    for (const fmt of ["deflate", "deflate-raw"]) {
      try {
        const ds = new DecompressionStream(fmt);
        const writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const buf = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(buf);
      } catch {
        // try next format
      }
    }
    return null;
  }

  function findMatchingDictEnd(str, startIdx) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < str.length - 1; i++) {
      const ch = str[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === ")") {
          inString = false;
        }
        continue;
      }
      if (ch === "(") {
        inString = true;
      } else if (ch === "<" && str[i + 1] === "<") {
        depth++;
        i++;
      } else if (ch === ">" && str[i + 1] === ">") {
        depth--;
        i++;
        if (depth === 0) return i + 1;
      }
    }
    return -1;
  }

  function parseDictInt(dictStr, key, objects) {
    const re = new RegExp(`/${key}\\s+(\\d+)(?!\\s+\\d+\\s+R)\\b`);
    const m = dictStr.match(re);
    if (m) return Number(m[1]);
    if (objects) {
      const refRe = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`);
      const rm = dictStr.match(refRe);
      if (rm) {
        const refObj = objects.get(Number(rm[1]));
        if (refObj && refObj.rawBody) {
          const val = decoder.decode(refObj.rawBody).trim();
          if (/^\d+$/.test(val)) return Number(val);
        }
      }
    }
    return null;
  }

  function parseDictRef(dictStr, key) {
    const re = new RegExp(`/${key}\\s+(\\d+\\s+\\d+\\s+R)`);
    const m = dictStr.match(re);
    return m ? m[1] : null;
  }

  function resolveColorComponents(dictStr, objects) {
    if (/\/ColorSpace\s*\/DeviceRGB\b/.test(dictStr) || /\/ColorSpace\s*\[\s*\/CalRGB\b/.test(dictStr)) return 3;
    if (/\/ColorSpace\s*\/DeviceGray\b/.test(dictStr) || /\/ColorSpace\s*\[\s*\/CalGray\b/.test(dictStr)) return 1;
    if (/\/ColorSpace\s*\/DeviceCMYK\b/.test(dictStr)) return 4;

    const iccMatch = dictStr.match(/\/ColorSpace\s*(?:\[\s*\/ICCBased\s+)?(\d+)\s+\d+\s+R/);
    if (iccMatch && objects) {
      const refObj = objects.get(Number(iccMatch[1]));
      if (refObj) {
        if (refObj.dictStr) {
          const n = parseDictInt(refObj.dictStr, "N", objects);
          if (n === 1 || n === 3 || n === 4) return n;
        } else if (refObj.rawBody) {
          const bodyStr = decoder.decode(refObj.rawBody);
          if (/\/DeviceRGB\b|\/CalRGB\b/.test(bodyStr)) return 3;
          if (/\/DeviceGray\b|\/CalGray\b/.test(bodyStr)) return 1;
          if (/\/DeviceCMYK\b/.test(bodyStr)) return 4;
          const nestedIcc = bodyStr.match(/\/ICCBased\s+(\d+)\s+\d+\s+R/);
          if (nestedIcc) {
            const iccObj = objects.get(Number(nestedIcc[1]));
            if (iccObj && iccObj.dictStr) {
              const n = parseDictInt(iccObj.dictStr, "N", objects);
              if (n === 1 || n === 3 || n === 4) return n;
            }
          }
        }
      }
    }
    return null;
  }

  async function expandIndexedImage(rawIndices, width, height, dictStr, objects) {
    let csStr = null;
    const inlineIdx = dictStr.match(/\/ColorSpace\s*(\[\s*\/Indexed\b[\s\S]*?\])/);
    if (inlineIdx) {
      csStr = inlineIdx[1];
    } else {
      const refIdx = dictStr.match(/\/ColorSpace\s*(\d+)\s+\d+\s+R/);
      if (refIdx && objects) {
        const refObj = objects.get(Number(refIdx[1]));
        if (refObj && refObj.rawBody) {
          const s = decoder.decode(refObj.rawBody);
          if (/\/Indexed\b/.test(s)) csStr = s;
        }
      }
    }
    if (!csStr) return null;

    let baseComp = 3;
    if (/\/DeviceGray\b|\/CalGray\b/.test(csStr)) baseComp = 1;
    else if (/\/DeviceCMYK\b/.test(csStr)) baseComp = 4;
    else {
      const iccRef = csStr.match(/\/ICCBased\s+(\d+)\s+\d+\s+R/);
      if (iccRef && objects) {
        const iccObj = objects.get(Number(iccRef[1]));
        if (iccObj && iccObj.dictStr) {
          baseComp = parseDictInt(iccObj.dictStr, "N", objects) || 3;
        }
      }
    }

    let lookupBytes = null;
    const lookupRef = csStr.match(/(\d+)\s+\d+\s+R\s*\]\s*$/);
    if (lookupRef && objects) {
      const lObj = objects.get(Number(lookupRef[1]));
      if (lObj && lObj.streamData) {
        lookupBytes = /\/FlateDecode\b/.test(lObj.dictStr || "")
          ? await inflateBytes(lObj.streamData)
          : lObj.streamData;
      }
    } else {
      const hexMatch = csStr.match(/<([0-9A-Fa-f\s]+)>\s*\]\s*$/);
      if (hexMatch) {
        const hex = hexMatch[1].replace(/\s+/g, "");
        lookupBytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < lookupBytes.length; i++) {
          lookupBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
      }
    }

    if (!lookupBytes) return null;
    const total = width * height;
    if (rawIndices.length < total) return null;
    const expanded = new Uint8Array(total * baseComp);
    for (let i = 0; i < total; i++) {
      const idx = rawIndices[i] * baseComp;
      const out = i * baseComp;
      for (let c = 0; c < baseComp; c++) {
        expanded[out + c] = lookupBytes[idx + c] ?? 0;
      }
    }
    return { pixels: expanded, components: baseComp };
  }

  function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }

  function unfilterImageBytes(raw, width, height, components, dictStr, objects) {
    let predictor = 1;
    let columns = width;
    let colors = components;
    let bpc = 8;

    let parmsStr = null;
    const inlineParms = dictStr.match(/\/DecodeParms\s*(?:\[\s*)?(<<[\s\S]*?>>)/);
    if (inlineParms) {
      parmsStr = inlineParms[1];
    } else {
      const refParms = dictStr.match(/\/DecodeParms\s*(?:\[\s*)?(\d+)\s+\d+\s+R/);
      if (refParms && objects) {
        const pObj = objects.get(Number(refParms[1]));
        if (pObj && pObj.dictStr) parmsStr = pObj.dictStr;
      }
    }

    if (parmsStr) {
      predictor = parseDictInt(parmsStr, "Predictor", objects) || 1;
      columns = parseDictInt(parmsStr, "Columns", objects) || width;
      colors = parseDictInt(parmsStr, "Colors", objects) || components;
      bpc = parseDictInt(parmsStr, "BitsPerComponent", objects) || 8;
    }

    if (bpc !== 8) return null;
    if (predictor === 1) return raw;

    const bpp = colors;
    const rowBytes = columns * colors;

    // TIFF Predictor 2 (horizontal differencing)
    if (predictor === 2) {
      if (raw.length < rowBytes * height) return null;
      const out = new Uint8Array(rowBytes * height);
      for (let y = 0; y < height; y++) {
        const rowStart = y * rowBytes;
        for (let x = 0; x < rowBytes; x++) {
          const left = x >= bpp ? out[rowStart + x - bpp] : 0;
          out[rowStart + x] = (raw[rowStart + x] + left) & 0xff;
        }
      }
      return out;
    }

    // PNG Predictors (10..15)
    if (predictor >= 10 && predictor <= 15) {
      const stride = rowBytes + 1;
      if (raw.length < stride * height) return null;
      const out = new Uint8Array(rowBytes * height);
      for (let y = 0; y < height; y++) {
        const inRow = y * stride;
        const outRow = y * rowBytes;
        const prevRow = (y - 1) * rowBytes;
        const filterType = raw[inRow];

        for (let x = 0; x < rowBytes; x++) {
          const val = raw[inRow + 1 + x];
          const a = x >= bpp ? out[outRow + x - bpp] : 0;
          const b = y > 0 ? out[prevRow + x] : 0;
          const c = y > 0 && x >= bpp ? out[prevRow + x - bpp] : 0;

          let decoded = val;
          if (filterType === 1) decoded = (val + a) & 0xff;
          else if (filterType === 2) decoded = (val + b) & 0xff;
          else if (filterType === 3) decoded = (val + ((a + b) >> 1)) & 0xff;
          else if (filterType === 4) decoded = (val + paethPredictor(a, b, c)) & 0xff;
          out[outRow + x] = decoded;
        }
      }
      return out;
    }

    return null;
  }

  function updateDictEntry(dictStr, key, valueStr) {
    const re = new RegExp(`/${key}\\s+(?:\\d+\\s+\\d+\\s+R|\\[[^\\]]*\\]|/[A-Za-z0-9_.-]+|\\d+(?:\\.\\d+)?)`);
    if (re.test(dictStr)) {
      return dictStr.replace(re, `/${key} ${valueStr}`);
    }
    return dictStr.replace(/>>\s*$/, ` /${key} ${valueStr} >>`);
  }

  function removeDictEntry(dictStr, key) {
    const nestedRe = new RegExp(`/${key}\\s*<<[\\s\\S]*?>>`, "g");
    let out = dictStr.replace(nestedRe, "");
    const simpleRe = new RegExp(`/${key}\\s+(?:\\[[^\\]]*\\]|/[A-Za-z0-9_.-]+|\\d+\\s+\\d+\\s+R|\\d+)`, "g");
    out = out.replace(simpleRe, "");
    return out;
  }

  /**
   * Parses top-level indirect objects (`id gen obj ... endobj`) safely,
   * respecting stream lengths so binary streams are never misparsed.
   */
  function parseTopLevelObjects(bytes) {
    const objects = new Map();
    const text = decoder.decode(bytes);
    const objHeaderRe = /(\d+)\s+(\d+)\s+obj\b/g;
    const endstreamBytes = encoder.encode("endstream");
    const endobjBytes = encoder.encode("endobj");

    let trailerDict = null;
    let xrefRootRef = null;
    let xrefInfoRef = null;

    let cursor = 0;
    while (cursor < bytes.length) {
      objHeaderRe.lastIndex = cursor;
      const match = objHeaderRe.exec(text);
      if (!match) break;

      const id = Number(match[1]);
      const gen = Number(match[2]);
      const bodyStart = match.index + match[0].length;

      // Skip whitespace after `obj`
      let pos = bodyStart;
      while (pos < bytes.length && (bytes[pos] === 32 || bytes[pos] === 10 || bytes[pos] === 13 || bytes[pos] === 9)) {
        pos++;
      }

      // Check if object starts with a dictionary `<<`
      let dictStr = null;
      let streamData = null;
      let objEndIdx = -1;

      if (bytes[pos] === 60 && bytes[pos + 1] === 60) {
        const dictEnd = findMatchingDictEnd(text, pos);
        if (dictEnd !== -1) {
          dictStr = text.slice(pos, dictEnd);
          let afterDict = dictEnd;
          while (afterDict < bytes.length && (bytes[afterDict] === 32 || bytes[afterDict] === 10 || bytes[afterDict] === 13 || bytes[afterDict] === 9)) {
            afterDict++;
          }

          if (text.slice(afterDict, afterDict + 6) === "stream") {
            let streamStart = afterDict + 6;
            if (bytes[streamStart] === 13 && bytes[streamStart + 1] === 10) {
              streamStart += 2;
            } else if (bytes[streamStart] === 10 || bytes[streamStart] === 13) {
              streamStart += 1;
            }

            const declaredLen = parseDictInt(dictStr, "Length");
            let streamEnd = -1;
            if (declaredLen !== null && streamStart + declaredLen <= bytes.length) {
              const checkIdx = indexOfBytes(bytes, endstreamBytes, streamStart + declaredLen);
              if (checkIdx !== -1 && checkIdx - (streamStart + declaredLen) <= 4) {
                streamEnd = streamStart + declaredLen;
              }
            }
            if (streamEnd === -1) {
              const foundEnd = indexOfBytes(bytes, endstreamBytes, streamStart);
              if (foundEnd !== -1) {
                streamEnd = foundEnd;
                if (bytes[streamEnd - 1] === 10) streamEnd--;
                if (bytes[streamEnd - 1] === 13) streamEnd--;
              }
            }

            if (streamEnd !== -1) {
              streamData = bytes.slice(streamStart, streamEnd);
              const foundEndObj = indexOfBytes(bytes, endobjBytes, streamEnd);
              objEndIdx = foundEndObj !== -1 ? foundEndObj + endobjBytes.length : streamEnd + 9;
            }
          }
        }
      }

      if (objEndIdx === -1) {
        const foundEndObj = indexOfBytes(bytes, endobjBytes, pos);
        if (foundEndObj === -1) break;
        objEndIdx = foundEndObj + endobjBytes.length;
        const rawBody = bytes.slice(pos, foundEndObj);
        objects.set(id, { id, gen, dictStr, streamData, rawBody });
      } else {
        if (dictStr && /\/Type\s*\/XRef\b/.test(dictStr)) {
          xrefRootRef = xrefRootRef || parseDictRef(dictStr, "Root");
          xrefInfoRef = xrefInfoRef || parseDictRef(dictStr, "Info");
        } else {
          objects.set(id, { id, gen, dictStr, streamData, rawBody: null });
        }
      }

      cursor = objEndIdx;
    }

    // Extract classic trailer dictionary if present
    const trailerIdx = text.lastIndexOf("trailer");
    if (trailerIdx !== -1) {
      const dictStart = text.indexOf("<<", trailerIdx);
      if (dictStart !== -1) {
        const dictEnd = findMatchingDictEnd(text, dictStart);
        if (dictEnd !== -1) {
          trailerDict = text.slice(dictStart, dictEnd);
        }
      }
    }

    return { objects, trailerDict, xrefRootRef, xrefInfoRef };
  }

  /**
   * Expands PDF 1.5+ `/Type /ObjStm` compressed object streams into regular objects.
   */
  async function expandObjectStreams(objects) {
    const toDelete = [];
    for (const [id, obj] of objects.entries()) {
      if (!obj.dictStr || !obj.streamData) continue;
      if (!/\/Type\s*\/ObjStm\b/.test(obj.dictStr)) continue;

      const n = parseDictInt(obj.dictStr, "N");
      const first = parseDictInt(obj.dictStr, "First");
      if (!n || first === null) continue;

      const inflated = await inflateBytes(obj.streamData);
      if (!inflated) continue;

      const fullText = decoder.decode(inflated);
      const headerNums = fullText.slice(0, first).trim().split(/\s+/).map(Number);
      if (headerNums.length < n * 2) continue;

      for (let i = 0; i < n; i++) {
        const innerId = headerNums[i * 2];
        const relOffset = headerNums[i * 2 + 1];
        const nextRelOffset = i + 1 < n ? headerNums[(i + 1) * 2 + 1] : inflated.length - first;
        const start = first + relOffset;
        const end = first + nextRelOffset;
        const slice = inflated.slice(start, end);
        if (!objects.has(innerId)) {
          objects.set(innerId, {
            id: innerId,
            gen: 0,
            dictStr: null,
            streamData: null,
            rawBody: slice
          });
        }
      }
      toDelete.push(id);
    }

    for (const id of toDelete) {
      objects.delete(id);
    }
  }

  async function reencodeJpegBlob(blob, quality, maxDim) {
    if (typeof createImageBitmap === "undefined") return null;
    try {
      const bitmap = await createImageBitmap(blob);
      let { width, height } = bitmap;
      if (maxDim > 0 && (width > maxDim || height > maxDim)) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();

      const outBlob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality)
      );
      if (!outBlob) return null;
      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      return { bytes: outBytes, width, height };
    } catch {
      return null;
    }
  }

  async function reencodeRawPixelsAsJpeg(rawPixels, width, height, components, quality, maxDim) {
    try {
      const srcCanvas = document.createElement("canvas");
      srcCanvas.width = width;
      srcCanvas.height = height;
      const srcCtx = srcCanvas.getContext("2d");
      const imgData = srcCtx.createImageData(width, height);
      const dst = imgData.data;
      const total = width * height;

      if (components === 3) {
        if (rawPixels.length < total * 3) return null;
        for (let i = 0, p = 0; i < total; i++, p += 3) {
          const d = i * 4;
          dst[d] = rawPixels[p];
          dst[d + 1] = rawPixels[p + 1];
          dst[d + 2] = rawPixels[p + 2];
          dst[d + 3] = 255;
        }
      } else if (components === 1) {
        if (rawPixels.length < total) return null;
        for (let i = 0; i < total; i++) {
          const d = i * 4;
          const v = rawPixels[i];
          dst[d] = v;
          dst[d + 1] = v;
          dst[d + 2] = v;
          dst[d + 3] = 255;
        }
      } else if (components === 4) {
        if (rawPixels.length < total * 4) return null;
        for (let i = 0, p = 0; i < total; i++, p += 4) {
          const d = i * 4;
          const c = rawPixels[p] / 255;
          const m = rawPixels[p + 1] / 255;
          const y = rawPixels[p + 2] / 255;
          const k = rawPixels[p + 3] / 255;
          dst[d] = Math.round(255 * (1 - c) * (1 - k));
          dst[d + 1] = Math.round(255 * (1 - m) * (1 - k));
          dst[d + 2] = Math.round(255 * (1 - y) * (1 - k));
          dst[d + 3] = 255;
        }
      } else {
        return null;
      }

      srcCtx.putImageData(imgData, 0, 0);

      let outW = width;
      let outH = height;
      let targetCanvas = srcCanvas;
      if (maxDim > 0 && (width > maxDim || height > maxDim)) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        outW = Math.max(1, Math.round(width * ratio));
        outH = Math.max(1, Math.round(height * ratio));
        targetCanvas = document.createElement("canvas");
        targetCanvas.width = outW;
        targetCanvas.height = outH;
        const tCtx = targetCanvas.getContext("2d");
        tCtx.drawImage(srcCanvas, 0, 0, outW, outH);
      }

      const outBlob = await new Promise((resolve) =>
        targetCanvas.toBlob(resolve, "image/jpeg", quality)
      );
      if (!outBlob) return null;
      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      return { bytes: outBytes, width: outW, height: outH };
    } catch {
      return null;
    }
  }

  function buildPdfBytes(objects, rootRef, infoRef) {
    const chunks = [];
    chunks.push(encoder.encode("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n"));
    let offset = chunks[0].length;

    const sortedIds = Array.from(objects.keys()).sort((a, b) => a - b);
    const maxId = sortedIds.length ? sortedIds[sortedIds.length - 1] : 0;
    const offsets = new Map();

    for (const id of sortedIds) {
      const obj = objects.get(id);
      offsets.set(id, offset);

      const header = encoder.encode(`${id} ${obj.gen} obj\n`);
      chunks.push(header);
      offset += header.length;

      if (obj.streamData !== null && obj.dictStr !== null) {
        const finalDict = updateDictEntry(obj.dictStr, "Length", String(obj.streamData.length));
        const dictBytes = encoder.encode(`${finalDict}\nstream\n`);
        const endStreamBytes = encoder.encode("\nendstream\nendobj\n");
        chunks.push(dictBytes, obj.streamData, endStreamBytes);
        offset += dictBytes.length + obj.streamData.length + endStreamBytes.length;
      } else if (obj.rawBody !== null) {
        const footer = encoder.encode("\nendobj\n");
        chunks.push(obj.rawBody, footer);
        offset += obj.rawBody.length + footer.length;
      } else if (obj.dictStr !== null) {
        const body = encoder.encode(`${obj.dictStr}\nendobj\n`);
        chunks.push(body);
        offset += body.length;
      }
    }

    const xrefOffset = offset;
    const xrefLines = [`xref\n0 ${maxId + 1}\n0000000000 65535 f \n`];
    for (let id = 1; id <= maxId; id++) {
      if (offsets.has(id)) {
        const posStr = String(offsets.get(id)).padStart(10, "0");
        const genStr = String(objects.get(id).gen).padStart(5, "0");
        xrefLines.push(`${posStr} ${genStr} n \n`);
      } else {
        xrefLines.push("0000000000 65535 f \n");
      }
    }

    let trailer = `trailer\n<< /Size ${maxId + 1}`;
    if (rootRef) trailer += ` /Root ${rootRef}`;
    if (infoRef) trailer += ` /Info ${infoRef}`;
    trailer += ` >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    chunks.push(encoder.encode(xrefLines.join("") + trailer));
    return concatUint8Arrays(chunks);
  }

  /**
   * Compresses a PDF Uint8Array strictly in memory.
   */
  window.compressPdfInMemory = async function compressPdfInMemory(inputBuffer, options, onProgress) {
    const inputBytes = new Uint8Array(inputBuffer);
    const originalSize = inputBytes.length;
    const report = (pct, msg) => {
      if (typeof onProgress === "function") onProgress(pct, msg);
    };

    report(8, "PDF 구조 분석 중...");
    const { objects, trailerDict, xrefRootRef, xrefInfoRef } = parseTopLevelObjects(inputBytes);

    if (objects.size === 0) {
      throw new Error("유효한 PDF 객체를 찾을 수 없습니다.");
    }

    if (trailerDict && /\/Encrypt\b/.test(trailerDict)) {
      throw new Error("암호화된 PDF는 압축할 수 없습니다.");
    }
    for (const obj of objects.values()) {
      if (obj.dictStr && /\/Encrypt\b/.test(obj.dictStr)) {
        throw new Error("암호화된 PDF는 압축할 수 없습니다.");
      }
    }

    let rootRef = trailerDict ? parseDictRef(trailerDict, "Root") : xrefRootRef;
    let infoRef = trailerDict ? parseDictRef(trailerDict, "Info") : xrefInfoRef;
    if (!rootRef) {
      for (const obj of objects.values()) {
        if (obj.dictStr && /\/Type\s*\/Catalog\b/.test(obj.dictStr)) {
          rootRef = `${obj.id} ${obj.gen} R`;
          break;
        }
      }
    }
    if (!rootRef) {
      throw new Error("PDF 루트(/Catalog)를 찾지 못했습니다.");
    }

    report(20, "압축된 객체 스트림 해제 중...");
    await expandObjectStreams(objects);

    let foundImages = 0;
    let optimizedImages = 0;
    let compressedStreams = 0;
    let strippedMeta = 0;
    const skipReasons = {
      jpxDecode: 0,
      ccittOrJbig2: 0,
      otherFilter: 0,
      jpegDecodeFail: 0,
      alreadySmaller: 0,
      unsupportedColorSpace: 0,
      inflateFail: 0,
      unfilterFail: 0
    };

    const allObjs = Array.from(objects.values());
    const total = allObjs.length;

    for (let idx = 0; idx < total; idx++) {
      const obj = allObjs[idx];
      if (idx % 10 === 0) {
        const pct = 25 + Math.round((idx / total) * 65);
        report(pct, `객체 최적화 중 (${idx + 1}/${total})...`);
      }

      if (!obj.dictStr || !obj.streamData) continue;

      // 1. Optional XMP Metadata stripping
      if (options.stripMetadata && /\/Type\s*\/Metadata\b/.test(obj.dictStr)) {
        obj.streamData = new Uint8Array(0);
        obj.dictStr = removeDictEntry(obj.dictStr, "Filter");
        strippedMeta++;
        continue;
      }

      // 2. Image recompression
      if (options.recompressImages && /\/Subtype\s*\/Image\b/.test(obj.dictStr) && !/\/ImageMask\s+true\b/.test(obj.dictStr)) {
        foundImages++;
        const hasSMask = /\/SMask\b/.test(obj.dictStr);
        const effectiveMaxDim = hasSMask ? 0 : options.maxDim;
        const hasFilter = /\/Filter\b/.test(obj.dictStr);
        const isJpeg = /\/Filter\s*(?:\[\s*)?\/DCTDecode\b/.test(obj.dictStr);
        const isFlate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(obj.dictStr);
        const isJpx = /\/Filter\s*(?:\[\s*)?\/JPXDecode\b/.test(obj.dictStr);
        const isMonoFax = /\/Filter\s*(?:\[\s*)?\/(?:CCITTFaxDecode|JBIG2Decode)\b/.test(obj.dictStr);

        if (isJpeg) {
          const res = await reencodeJpegBlob(
            new Blob([obj.streamData], { type: "image/jpeg" }),
            options.quality,
            effectiveMaxDim
          );
          if (!res) {
            skipReasons.jpegDecodeFail++;
          } else if (res.bytes.length >= obj.streamData.length) {
            skipReasons.alreadySmaller++;
          } else {
            obj.streamData = res.bytes;
            obj.dictStr = updateDictEntry(obj.dictStr, "Width", String(res.width));
            obj.dictStr = updateDictEntry(obj.dictStr, "Height", String(res.height));
            obj.dictStr = updateDictEntry(obj.dictStr, "ColorSpace", "/DeviceRGB");
            obj.dictStr = updateDictEntry(obj.dictStr, "BitsPerComponent", "8");
            obj.dictStr = updateDictEntry(obj.dictStr, "Filter", "/DCTDecode");
            obj.dictStr = removeDictEntry(obj.dictStr, "DecodeParms");
            optimizedImages++;
            continue;
          }
        } else if (isFlate || !hasFilter) {
          const width = parseDictInt(obj.dictStr, "Width", objects);
          const height = parseDictInt(obj.dictStr, "Height", objects);
          const bpc = parseDictInt(obj.dictStr, "BitsPerComponent", objects) || 8;
          let components = resolveColorComponents(obj.dictStr, objects);

          const inflated = isFlate ? await inflateBytes(obj.streamData) : obj.streamData;
          if (!inflated) {
            skipReasons.inflateFail++;
          } else if (!width || !height || bpc !== 8) {
            skipReasons.unsupportedColorSpace++;
          } else {
            let rawPixels = null;
            if (components) {
              rawPixels = isFlate
                ? unfilterImageBytes(inflated, width, height, components, obj.dictStr, objects)
                : inflated;
            } else {
              const idxResult = await expandIndexedImage(inflated, width, height, obj.dictStr, objects);
              if (idxResult) {
                rawPixels = idxResult.pixels;
                components = idxResult.components;
              }
            }

            if (!components) {
              skipReasons.unsupportedColorSpace++;
            } else if (!rawPixels) {
              skipReasons.unfilterFail++;
            } else {
              const res = await reencodeRawPixelsAsJpeg(
                rawPixels,
                width,
                height,
                components,
                options.quality,
                effectiveMaxDim
              );
              if (!res) {
                skipReasons.jpegDecodeFail++;
              } else if (res.bytes.length >= obj.streamData.length) {
                skipReasons.alreadySmaller++;
              } else {
                obj.streamData = res.bytes;
                obj.dictStr = updateDictEntry(obj.dictStr, "Width", String(res.width));
                obj.dictStr = updateDictEntry(obj.dictStr, "Height", String(res.height));
                obj.dictStr = updateDictEntry(obj.dictStr, "ColorSpace", "/DeviceRGB");
                obj.dictStr = updateDictEntry(obj.dictStr, "BitsPerComponent", "8");
                obj.dictStr = updateDictEntry(obj.dictStr, "Filter", "/DCTDecode");
                obj.dictStr = removeDictEntry(obj.dictStr, "DecodeParms");
                optimizedImages++;
                continue;
              }
            }
          }
        } else if (isJpx) {
          skipReasons.jpxDecode++;
        } else if (isMonoFax) {
          skipReasons.ccittOrJbig2++;
        } else {
          skipReasons.otherFilter++;
        }
      }

      // 3. Uncompressed stream Flate compression
      if (options.compressStreams && !/\/Filter\b/.test(obj.dictStr) && obj.streamData.length > 64) {
        const deflated = await deflateBytes(obj.streamData);
        if (deflated && deflated.length < obj.streamData.length) {
          obj.streamData = deflated;
          obj.dictStr = updateDictEntry(obj.dictStr, "Filter", "/FlateDecode");
          compressedStreams++;
        }
      }
    }

    report(94, "PDF 파일 재조립 중...");
    const outputBytes = buildPdfBytes(objects, rootRef, infoRef);
    report(100, "완료");

    const keptOriginal = outputBytes.length >= originalSize;
    return {
      bytes: keptOriginal ? inputBytes : outputBytes,
      originalSize,
      compressedSize: keptOriginal ? originalSize : outputBytes.length,
      keptOriginal,
      stats: {
        mode: "structural",
        foundImages,
        optimizedImages,
        compressedStreams,
        strippedMeta,
        skipReasons
      }
    };
  };

  function buildJpegPagesPdfBytes(pages) {
    const chunks = [];
    chunks.push(encoder.encode("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n"));
    let offset = chunks[0].length;
    const offsets = [];

    const writeObj = (id, contentChunks) => {
      offsets[id] = offset;
      const head = encoder.encode(`${id} 0 obj\n`);
      chunks.push(head);
      offset += head.length;
      for (const c of contentChunks) {
        chunks.push(c);
        offset += c.length;
      }
      const tail = encoder.encode("\nendobj\n");
      chunks.push(tail);
      offset += tail.length;
    };

    const pageObjIds = pages.map((_, i) => 3 + i * 3 + 2);
    writeObj(1, [encoder.encode("<< /Type /Catalog /Pages 2 0 R >>")]);
    writeObj(2, [encoder.encode(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`)]);

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const imgId = 3 + i * 3;
      const contentId = imgId + 1;
      const pageId = imgId + 2;

      const imgDict = encoder.encode(
        `<< /Type /XObject /Subtype /Image /Width ${p.pixelWidth} /Height ${p.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
      );
      writeObj(imgId, [imgDict, p.jpegBytes, encoder.encode("\nendstream")]);

      const contentStr = `q ${p.ptWidth.toFixed(2)} 0 0 ${p.ptHeight.toFixed(2)} 0 0 cm /Im0 Do Q`;
      const contentBytes = encoder.encode(contentStr);
      writeObj(contentId, [
        encoder.encode(`<< /Length ${contentBytes.length} >>\nstream\n`),
        contentBytes,
        encoder.encode("\nendstream")
      ]);

      writeObj(pageId, [
        encoder.encode(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.ptWidth.toFixed(2)} ${p.ptHeight.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
        )
      ]);
    }

    const totalObjs = 2 + pages.length * 3;
    const xrefOffset = offset;
    const xrefLines = [`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`];
    for (let id = 1; id <= totalObjs; id++) {
      xrefLines.push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    }
    const trailer = `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    chunks.push(encoder.encode(xrefLines.join("") + trailer));
    return concatUint8Arrays(chunks);
  }

  /**
   * High-ratio compression by rendering pages in memory using local pdf.js
   * (supports JPXDecode / JPEG2000, heavy vector charts, and embedded fonts).
   */
  window.compressPdfByRasterizing = async function compressPdfByRasterizing(inputBuffer, options, onProgress) {
    if (typeof window.pdfjsLib === "undefined") {
      throw new Error("로컬 pdf.js 엔진을 불러오지 못했습니다.");
    }

    const isFileProtocol = window.location.protocol === "file:";
    if (!isFileProtocol) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.js";
    }

    const inputBytes = new Uint8Array(inputBuffer);
    const originalSize = inputBytes.length;
    const report = (pct, msg) => {
      if (typeof onProgress === "function") onProgress(pct, msg);
    };

    report(4, "PDF 페이지 분석 중...");
    const loadingTask = window.pdfjsLib.getDocument({
      data: inputBytes.slice(),
      disableWorker: isFileProtocol
    });
    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;
    const renderedPages = [];

    for (let i = 1; i <= numPages; i++) {
      const pct = 6 + Math.round((i / numPages) * 86);
      report(pct, `페이지 압축 중 (${i}/${numPages})...`);

      const page = await pdfDoc.getPage(i);
      const origViewport = page.getViewport({ scale: 1.0 });
      const viewport = page.getViewport({ scale: options.scale || 1.1 });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;

      if (options.grayscale) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let p = 0; p < d.length; p += 4) {
          const gray = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
          d[p] = gray;
          d[p + 1] = gray;
          d[p + 2] = gray;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", options.quality || 0.6)
      );
      if (!blob) {
        throw new Error(`${i}페이지 JPEG 변환에 실패했습니다.`);
      }
      const jpegBytes = new Uint8Array(await blob.arrayBuffer());

      renderedPages.push({
        jpegBytes,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        ptWidth: origViewport.width,
        ptHeight: origViewport.height
      });

      page.cleanup();
    }

    await pdfDoc.destroy();

    report(95, "압축 PDF 생성 중...");
    const outputBytes = buildJpegPagesPdfBytes(renderedPages);
    report(100, "완료");

    const keptOriginal = outputBytes.length >= originalSize;
    return {
      bytes: keptOriginal ? inputBytes : outputBytes,
      originalSize,
      compressedSize: keptOriginal ? originalSize : outputBytes.length,
      keptOriginal,
      stats: {
        mode: "raster",
        numPages,
        scale: options.scale || 1.1
      }
    };
  };
})();
