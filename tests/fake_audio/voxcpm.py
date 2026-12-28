"""VoxCPM2 ปลอมสำหรับทดสอบบนเครื่องที่ไม่มีการ์ดจอ: คืนเสียงบี๊บ 2 วินาที"""
import math
class _T: sample_rate = 48000
class VoxCPM:
    tts_model = _T()
    @classmethod
    def from_pretrained(cls, name, load_denoiser=False):
        assert name == "openbmb/VoxCPM2"; return cls()
    def generate(self, text, cfg_value, inference_timesteps):
        assert text
        return [0.3 * math.sin(i / 20) for i in range(48000 * 2)]
