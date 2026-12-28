"""เปิด local/g32_audio_server.py ตัวจริง โดยใช้ตัวพากย์และ ACE-Step ปลอม (ใช้ในการทดสอบเท่านั้น)"""
import io
import json
import runpy
import struct
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))  # voxcpm.py และ soundfile.py ปลอม
sys.dont_write_bytecode = True

song = io.BytesIO()
with wave.open(song, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(8000)
    w.writeframes(b"".join(struct.pack("<h", (i % 40) * 300) for i in range(8000 * 30)))


class Ace(BaseHTTPRequestHandler):
    """ตอบตามเอกสาร API ของ ACE-Step 1.5"""

    def log_message(self, *ignored):
        pass

    def send(self, body, kind="application/json"):
        self.send_response(200)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/v1/audio?path="):
            return self.send(song.getvalue(), "audio/mpeg")
        self.send(b"{}")

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if self.path == "/release_task":
            assert body["prompt"] and body["lyrics"] and body["audio_duration"]
            data = {"task_id": "t1", "status": "queued"}
        else:
            assert body == {"task_id_list": ["t1"]}
            data = [{"task_id": "t1", "status": 1, "result": json.dumps([{"file": "/v1/audio?path=%2Ftmp%2Fsong.mp3"}])}]
        self.send(json.dumps({"data": data, "code": 200}).encode())


ace = ThreadingHTTPServer(("127.0.0.1", 8001), Ace)
threading.Thread(target=ace.serve_forever, daemon=True).start()
sys.argv = ["g32_audio_server.py", *sys.argv[1:]]
runpy.run_path(str(here.parent.parent / "local" / "g32_audio_server.py"), run_name="__main__")
