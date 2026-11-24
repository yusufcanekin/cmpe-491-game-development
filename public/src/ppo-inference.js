// Zero-dependency pure-JS forward pass for exported MaskablePPO actor weights (public/src/ppo-model.js).
import {SIZE} from './engine.js';

const CANONICAL_IDS = [];
for (let a = 0; a < SIZE * SIZE; a++) {
  if (a % SIZE < SIZE - 1) CANONICAL_IDS.push(`${a}-${a + 1}`);
  if (a < SIZE * (SIZE - 1)) CANONICAL_IDS.push(`${a}-${a + SIZE}`);
}
export const SWAP_TO_INDEX = Object.fromEntries(CANONICAL_IDS.map((id, i) => [id, i]));

function decodeF32(b64) {
  let bytes;
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } else {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  }
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}

function conv2d3x3Pad1(input, w, b, inC, outC, relu) {
  const area = SIZE * SIZE;
  const out = new Float32Array(outC * area);
  for (let oc = 0; oc < outC; oc++) {
    const bias = b[oc];
    const outOff = oc * area;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        let sum = bias;
        for (let ic = 0; ic < inC; ic++) {
          const inOff = ic * area;
          const wOff = (oc * inC + ic) * 9;
          for (let kr = 0; kr < 3; kr++) {
            const ir = r + kr - 1;
            if (ir < 0 || ir >= SIZE) continue;
            const rowOff = inOff + ir * SIZE;
            const wk = wOff + kr * 3;
            for (let kc = 0; kc < 3; kc++) {
              const icCol = c + kc - 1;
              if (icCol < 0 || icCol >= SIZE) continue;
              sum += w[wk + kc] * input[rowOff + icCol];
            }
          }
        }
        out[outOff + r * SIZE + c] = relu && sum < 0 ? 0 : sum;
      }
    }
  }
  return out;
}

function linear(input, w, b, inF, outF, relu) {
  const out = new Float32Array(outF);
  for (let o = 0; o < outF; o++) {
    let sum = b[o];
    const off = o * inF;
    for (let i = 0; i < inF; i++) sum += w[off + i] * input[i];
    out[o] = relu && sum < 0 ? 0 : sum;
  }
  return out;
}

/** Compile a model JSON/export object once for fast repeated inference. */
export function compileActor(modelData) {
  const layers = modelData.layers.map(l => ({
    ...l,
    wArr: decodeF32(l.w),
    bArr: decodeF32(l.b),
  }));

  return {
    meta: modelData.meta,
    parity: modelData.parity,
    /** Compute raw 84-dim action logits from board color indices (7x7), movesRemaining, blueRemaining. */
    logits(boardIndices, movesRemaining, blueRemaining) {
      let x = new Float32Array(7 * SIZE * SIZE);
      const area = SIZE * SIZE;
      const mVal = Math.min(Math.max(movesRemaining, 0), 40) / 30.0;
      const bVal = Math.min(Math.max(blueRemaining, 0), 80) / 50.0;
      for (let r = 0; r < SIZE; r++) {
        const row = boardIndices[r];
        for (let c = 0; c < SIZE; c++) {
          const cell = r * SIZE + c;
          x[row[c] * area + cell] = 1.0;
          x[5 * area + cell] = mVal;
          x[6 * area + cell] = bVal;
        }
      }
      for (const l of layers) {
        x = l.type === 'conv2d'
          ? conv2d3x3Pad1(x, l.wArr, l.bArr, l.inC, l.outC, l.relu)
          : linear(x, l.wArr, l.bArr, l.inF, l.outF, l.relu);
      }
      return x;
    },
  };
}
