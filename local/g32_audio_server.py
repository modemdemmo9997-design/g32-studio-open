#!/usr/bin/env python3
"""เสียงพากย์และเพลงบนคอมของคุณเอง สำหรับ G32 Studio (ฟรี ไม่ต้องใช้คีย์)

พากย์  VoxCPM2 (Apache-2.0) พูดไทยได้  ต้องมีการ์ดจอ NVIDIA แรมการ์ดประมาณ 8 GB และ Python 3.10-3.12
เพลง   ACE-Step 1.5 (MIT)  เปิดแยกอีกหน้าต่างด้วยคำสั่ง  uv run acestep-api

ใช้งาน
  python g32_audio_server.py --install   ติดตั้งตัวพากย์ (ทำครั้งเดียว โหลดหลาย GB)
  python g32_audio_server.py             ใช้กับแอปบนคอมเครื่องนี้
  python g32_audio_server.py --lan       ให้มือถือในวง Wi-Fi เดียวกันใช้ด้วย
แล้วคัดลอกที่อยู่และโทเคนที่ขึ้นบนจอ ไปใส่ในหน้าต่าง "เสียงจาก AI" ของแอป
"""
import argparse
import base64
import importlib.util
import io
import json
import os
import queue
import secrets
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

jobs = {}
waiting = queue.Queue()
lock = threading.Lock()
voice_model = None


def speak(text, style):
    global voice_model
    try:
        import soundfile
        from voxcpm import VoxCPM
    except ImportError:
        raise RuntimeError("ยังไม่ได้ติดตั้งตัวพากย์ ให้รัน python g32_audio_server.py --install ก่อน")
    if voice_model is None:
        print("กำลังโหลดโมเดลพากย์ (ครั้งแรกใช้เวลานาน)")
        voice_model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False)
    style = style.replace("(", " ").replace(")", " ").strip()
    wave = voice_model.generate(text=f"({style}){text}" if style else text, cfg_value=2.0, inference_timesteps=10)
    out = io.BytesIO()
    soundfile.write(out, wave, voice_model.tts_model.sample_rate, format="WAV", subtype="PCM_16")
    return "audio/wav", out.getvalue()


def compose(ace, ace_key, prompt, lyrics, seconds):
    headers = {"content-type": "application/json"}
    if ace_key:
        headers["authorization"] = "Bearer " + ace_key

    def call(path, body):
        request = urllib.request.Request(ace + path, json.dumps(body).encode(), headers)
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.load(response)["data"]
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"ACE-Step ตอบ {e.code}")
        except OSError:
            raise RuntimeError("ต่อ ACE-Step ไม่ได้ เปิดด้วยคำสั่ง uv run acestep-api ก่อน")

    body = {"prompt": prompt, "lyrics": lyrics or "[Instrumental]", "audio_duration": seconds, "batch_size": 1, "audio_format": "mp3"}
    if any("\u0e00" <= ch <= "\u0e7f" for ch in lyrics):
        body["vocal_language"] = "th"
    task = call("/release_task", body)["task_id"]
    end = time.time() + 900
    while time.time() < end:
        time.sleep(2)
        state = call("/query_result", {"task_id_list": [task]})[0]
        if state["status"] == 2:
            raise RuntimeError("ACE-Step สร้างเพลงไม่สำเร็จ ดูข้อความในหน้าต่างของ ACE-Step")
        if state["status"] == 1:
            result = json.loads(state["result"])
            path = (result[0] if isinstance(result, list) else result)["file"]
            if not path.startswith("/v1/audio?"):
                raise RuntimeError("ACE-Step ส่งที่อยู่ไฟล์ที่ไม่รู้จัก")
            request = urllib.request.Request(ace + path, headers=headers)
            with urllib.request.urlopen(request, timeout=120) as response:
                return "audio/mpeg", response.read()
    raise RuntimeError("ACE-Step ใช้เวลานานเกินไป")


def work(args):
    while True:
        job_id, kind, data = waiting.get()
        with lock:
            if job_id not in jobs:  # ถูกยกเลิกไปแล้ว
                continue
        try:
            if kind == "voice":
                mime, audio = speak(data["text"], data["style"])
            else:
                mime, audio = compose(args.ace, args.ace_key, data["prompt"], data["lyrics"], data["seconds"])
            done = {"status": "done", "mime": mime, "audio": audio}
        except Exception as e:  # ส่งข้อความผิดพลาดกลับไปให้แอป
            print("ผิดพลาด:", e)
            done = {"status": "error", "error": str(e)[:300]}
        with lock:
            if job_id in jobs:
                jobs[job_id] = done


def music_ready(ace):
    try:
        urllib.request.urlopen(ace + "/health", timeout=3)
    except urllib.error.HTTPError:
        return True
    except OSError:
        return False
    return True


class Handler(BaseHTTPRequestHandler):
    args = None
    token = ""

    def log_message(self, *ignored):
        pass

    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        # แอปเรียกจากโค้ดฝั่งเครื่อง ไม่มี Origin ส่วนหน้าเว็บในเบราว์เซอร์จะมี จึงปฏิเสธ
        given = self.headers.get("authorization", "")
        if not self.headers.get("origin") and secrets.compare_digest(given.encode(), ("Bearer " + self.token).encode()):
            return True
        self.reply(401, {"error": "โทเคนไม่ถูกต้อง"})
        return False

    def do_GET(self):
        if not self.allowed():
            return
        if self.path == "/health":
            return self.reply(200, {"voice": importlib.util.find_spec("voxcpm") is not None, "music": music_ready(self.args.ace)})
        job_id = self.path.rpartition("/")[2]
        with lock:
            job = jobs.get(job_id) if self.path.startswith("/job/") else None
            if job and job["status"] != "working":
                del jobs[job_id]
        if not job:
            return self.reply(404, {"error": "ไม่พบงานนี้"})
        if job["status"] == "done":
            return self.reply(200, {"status": "done", "mime": job["mime"], "audio": base64.b64encode(job["audio"]).decode()})
        self.reply(200, job)

    def do_DELETE(self):
        if not self.allowed():
            return
        with lock:
            jobs.pop(self.path.rpartition("/")[2], None)
        self.reply(200, {})

    def do_POST(self):
        if not self.allowed():
            return
        try:
            size = int(self.headers.get("content-length", 0))
            if not 0 < size <= 100_000:
                raise ValueError
            body = json.loads(self.rfile.read(size))
            if self.path == "/voice":
                data = {"text": str(body["text"]).strip()[:2000], "style": str(body.get("style", ""))[:200]}
                if not data["text"]:
                    raise ValueError
            elif self.path == "/music":
                data = {"prompt": str(body["prompt"]).strip()[:1000], "lyrics": str(body.get("lyrics", ""))[:3000],
                        "seconds": min(600, max(10, int(body.get("seconds", 30))))}
                if not data["prompt"]:
                    raise ValueError
            else:
                return self.reply(404, {"error": "ไม่มีคำสั่งนี้"})
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.reply(400, {"error": "ข้อมูลที่ส่งมาไม่ถูกต้อง"})
        job_id = secrets.token_hex(8)
        with lock:
            while len(jobs) >= 20:  # ทิ้งงานเก่าที่แอปไม่ได้มารับ
                del jobs[next(iter(jobs))]
            jobs[job_id] = {"status": "working"}
        waiting.put((job_id, self.path[1:], data))
        self.reply(200, {"job": job_id})


def load_token():
    path = Path.home() / ".g32_audio_token"
    if not path.exists():
        path.write_text(secrets.token_urlsafe(24))
        os.chmod(path, 0o600)
    return path.read_text().strip()


def lan_address():
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("10.255.255.255", 1))
        return probe.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        probe.close()


def install(torch_index):
    if not (3, 10) <= sys.version_info < (3, 13):
        sys.exit("ตัวพากย์ต้องใช้ Python 3.10, 3.11 หรือ 3.12")
    pip = [sys.executable, "-m", "pip", "install"]
    if sys.platform != "darwin":  # pip ปกติบน Windows จะได้ตัวที่ใช้การ์ดจอไม่ได้
        subprocess.check_call(pip + ["torch", "torchaudio", "--index-url", torch_index])
    subprocess.check_call(pip + ["voxcpm", "soundfile"])
    print("ติดตั้งเสร็จแล้ว รัน python g32_audio_server.py ได้เลย")


def main():
    parser = argparse.ArgumentParser(description="เสียงพากย์และเพลงสำหรับ G32 Studio")
    parser.add_argument("--install", action="store_true", help="ติดตั้งตัวพากย์")
    parser.add_argument("--torch-index", default="https://download.pytorch.org/whl/cu126")
    parser.add_argument("--lan", action="store_true", help="ให้เครื่องอื่นในวง Wi-Fi เดียวกันใช้ได้")
    parser.add_argument("--port", type=int, default=8808)
    parser.add_argument("--ace", default="http://127.0.0.1:8001", help="ที่อยู่ของ ACE-Step")
    parser.add_argument("--ace-key", default=os.environ.get("ACESTEP_API_KEY", ""))
    args = parser.parse_args()
    sys.stdout.reconfigure(errors="replace")  # หน้าต่างคำสั่งบางเครื่องแสดงไทยไม่ได้ ห้ามให้โปรแกรมล้ม
    if args.install:
        return install(args.torch_index)
    Handler.args, Handler.token = args, load_token()
    server = ThreadingHTTPServer(("0.0.0.0" if args.lan else "127.0.0.1", args.port), Handler)
    threading.Thread(target=work, args=(args,), daemon=True).start()
    print(f"ที่อยู่  http://{lan_address() if args.lan else '127.0.0.1'}:{args.port}")
    print(f"โทเคน  {Handler.token}")
    print("กด Ctrl+C เพื่อปิด")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
