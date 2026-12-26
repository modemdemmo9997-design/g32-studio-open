import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('./ort/', self.location.href).href;
let asr, loaded;

self.onmessage = async ({ data: { samples, model, language } }) => {
  try {
    if (loaded !== model) {
      const progress_callback = p => { if (p.status === 'progress' && p.total > 1e6) postMessage({ status: `กำลังดาวน์โหลดตัวถอดเสียง ${Math.round(p.progress)}% (ครั้งแรกครั้งเดียว)` }); };
      // q8 บน CPU ใช้หน่วยความจำน้อยและทำงานเหมือนกันทุกเครื่อง
      asr = await pipeline('automatic-speech-recognition', model, { device: 'wasm', dtype: 'q8', progress_callback });
      loaded = model;
    }
    postMessage({ status: 'กำลังถอดเสียงในเครื่อง คลิปยาวจะใช้เวลานาน' });
    // รุ่น distill ต้องแบ่งท่อนสั้น ไม่งั้นเสียงยาวจะวนซ้ำ
    const short = /distill/.test(model);
    const out = await asr(samples, { language, task: 'transcribe', return_timestamps: true, chunk_length_s: short ? 15 : 30, stride_length_s: short ? 3 : 5 });
    postMessage({ chunks: out.chunks });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};
