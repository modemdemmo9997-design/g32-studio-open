"""soundfile ปลอม เขียน WAV ด้วยไลบรารีมาตรฐาน"""
import wave, struct
def write(f, data, rate, format, subtype):
    w = wave.open(f, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
    w.writeframes(b"".join(struct.pack("<h", int(v * 32767)) for v in data)); w.close()
