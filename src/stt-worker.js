import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('./ort/', self.location.href).href;
let asr, loaded;

async function load(model, device) {
  const progress_callback = p => { if (p.status === 'progress' && p.total > 1e6) postMessage({ status: `กำลังดาวน์โหลดตัวถอดเสียง ${Math.round(p.progress)}% (ครั้งแรกครั้งเดียว)` }); };
  const dtype = /small|turbo/.test(model) ? 'q8' : { encoder_model: 'fp32', decoder_model_merged: 'q4' };
  asr = await pipeline('automatic-speech-recognition', model, { device, dtype, progress_callback });
  loaded = { model, device };
}
async function hasGpu() {
  try {
    const adapter = self.navigator.gpu && await self.navigator.gpu.requestAdapter();
    return !!adapter && !adapter.info?.isFallbackAdapter;
  } catch (e) { return false; }
}

self.onmessage = async ({ data: { samples, model, language } }) => {
  const run = async () => {
    postMessage({ status: 'กำลังถอดเสียงในเครื่อง คลิปยาวจะใช้เวลานาน' });
    const out = await asr(samples, { language, task: 'transcribe', return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
    postMessage({ chunks: out.chunks });
  };
  try {
    if (loaded?.model !== model) {
      try { await load(model, await hasGpu() ? 'webgpu' : 'wasm'); }
      catch (e) { await load(model, 'wasm'); }
    }
    try { await run(); }
    catch (e) {
      if (loaded.device !== 'webgpu') throw e;
      await load(model, 'wasm');
      await run();
    }
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};
