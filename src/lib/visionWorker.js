// 视觉编码器推理 Worker：每个 Worker 持有一个 onnxruntime-web 会话（CLIP 或 SigLIP），
// 两个 Worker 并行执行，使双编码器集成推理耗时从两者串行之和降到约单模型耗时。
import * as ort from 'onnxruntime-web';

let session = null;
let inputName = '';
let outputName = '';

function normalizePixels(raw, mean, std, size) {
  const plane = size * size;
  const out = new Float32Array(raw.length);
  for (let c = 0; c < 3; c += 1) {
    const m = mean[c];
    const s = std[c];
    const base = c * plane;
    for (let i = 0; i < plane; i += 1) out[base + i] = (raw[base + i] - m) / s;
  }
  return out;
}

self.onmessage = async (event) => {
  const { id, type } = event.data;
  try {
    if (type === 'init') {
      const { buffer, wasmPaths, threads } = event.data;
      ort.env.wasm.wasmPaths = wasmPaths;
      ort.env.wasm.numThreads = threads || 1;
      session = await ort.InferenceSession.create(buffer, { executionProviders: ['wasm'] });
      inputName = session.inputNames[0];
      outputName = session.outputNames[0];
      self.postMessage({ id, ok: true });
      return;
    }
    if (type === 'run') {
      const { raw, mean, std, size } = event.data;
      const input = normalizePixels(raw, mean, std, size);
      const tensor = new ort.Tensor('float32', input, [1, 3, size, size]);
      const outputs = await session.run({ [inputName]: tensor });
      const data = outputs[outputName].data;
      let norm = 0;
      for (let i = 0; i < data.length; i += 1) norm += data[i] ** 2;
      const length = Math.sqrt(norm) || 1;
      const vector = new Float32Array(data.length);
      for (let i = 0; i < data.length; i += 1) vector[i] = data[i] / length;
      self.postMessage({ id, ok: true, vector }, [vector.buffer]);
      return;
    }
    self.postMessage({ id, ok: false, error: `unknown message type: ${type}` });
  } catch (error) {
    self.postMessage({ id, ok: false, error: String(error?.message || error) });
  }
};
