package com.g32.studio;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import java.io.File;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.io.FileInputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.Timer;
import java.util.TimerTask;

// เทอร์มินัลในพื้นที่ของแอปเอง การเปิดใช้และคำสั่งจาก AI ต้องผ่านกล่องยืนยันของ Android
@CapacitorPlugin(name = "G32Terminal")
public class G32TerminalPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile Process process;
    private volatile boolean running = false;
    private String cwd;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("g32-terminal", Context.MODE_PRIVATE);
    }

    private File home() {
        File dir = new File(getContext().getFilesDir(), "terminal");
        dir.mkdirs();
        return dir;
    }

    private JSObject state() {
        boolean enabled = prefs().getBoolean("enabled", false);
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        result.put("ai", enabled && prefs().getBoolean("ai", false));
        result.put("cwd", cwd == null ? home().getAbsolutePath() : cwd);
        return result;
    }

    private void confirm(String title, String message, String ok, Runnable yes, Runnable no) {
        getActivity().runOnUiThread(() -> new AlertDialog.Builder(getActivity())
            .setTitle(title)
            .setMessage(message)
            .setCancelable(false)
            .setNegativeButton("ยกเลิก", (d, w) -> no.run())
            .setPositiveButton(ok, (d, w) -> yes.run())
            .show());
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void set(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        Boolean ai = call.getBoolean("ai");
        Runnable done = () -> call.resolve(state());
        if (Boolean.FALSE.equals(enabled)) {
            prefs().edit().putBoolean("enabled", false).putBoolean("ai", false).apply();
        } else if (Boolean.FALSE.equals(ai)) {
            prefs().edit().putBoolean("ai", false).apply();
        } else if (Boolean.TRUE.equals(enabled) && !prefs().getBoolean("enabled", false)) {
            confirm("เปิดใช้เทอร์มินัล?", "คำสั่งในเทอร์มินัลแก้และลบไฟล์ในพื้นที่ของแอปได้จริง", "เปิดใช้", () -> {
                prefs().edit().putBoolean("enabled", true).apply();
                done.run();
            }, done);
            return;
        } else if (Boolean.TRUE.equals(ai) && prefs().getBoolean("enabled", false) && !prefs().getBoolean("ai", false)) {
            confirm("ให้ AI เสนอคำสั่งได้?", "แอปจะแสดงคำสั่งให้คุณอนุญาตก่อนรันทุกครั้ง", "อนุญาต", () -> {
                prefs().edit().putBoolean("ai", true).apply();
                done.run();
            }, done);
            return;
        }
        done.run();
    }

    @PluginMethod
    public void run(PluginCall call) {
        String cmd = call.getString("cmd", "");
        boolean byUser = "user".equals(call.getString("source"));
        if (!prefs().getBoolean("enabled", false)) {
            call.reject("เทอร์มินัลปิดอยู่");
            return;
        }
        if (running) {
            call.reject("มีคำสั่งกำลังรันอยู่");
            return;
        }
        running = true;
        Runnable start = () -> worker.execute(() -> execute(call, cmd));
        if (byUser) {
            start.run();
            return;
        }
        Runnable refuse = () -> {
            running = false;
            call.reject("ผู้ใช้ไม่อนุญาต");
        };
        // ไม่รับคำสั่งจาก AI ที่ยาวจนแสดงในกล่องยืนยันไม่หมด
        if (!prefs().getBoolean("ai", false) || cmd.length() > 1500) refuse.run();
        else confirm("AI ขอรันคำสั่งนี้", cmd, "รัน", start, refuse);
    }

    private static String slurp(File file) throws Exception {
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] data = new byte[(int) file.length()];
            int n = in.read(data);
            return new String(data, 0, Math.max(0, n), StandardCharsets.UTF_8).trim();
        }
    }

    private static String quote(String s) {
        return "'" + s.replace("'", "'\\''") + "'";
    }

    private void execute(PluginCall call, String cmd) {
        try {
            Context context = getContext().getApplicationContext();
            String tools = "";
            try {
                YoutubeDL.getInstance().init(context);
                FFmpeg.getInstance().init(context);
                String bin = context.getApplicationInfo().nativeLibraryDir;
                File base = new File(context.getNoBackupFilesDir(), "youtubedl-android");
                String ffmpegLib = new File(base, "packages/ffmpeg/usr/lib").getAbsolutePath();
                File python = new File(base, "packages/python/usr");
                String libs = quote(python.getAbsolutePath() + "/lib:" + ffmpegLib);
                tools = "ffmpeg() { LD_LIBRARY_PATH=" + libs + " " + quote(bin + "/libffmpeg.so") + " \"$@\"; }\n"
                    + "ffprobe() { LD_LIBRARY_PATH=" + libs + " " + quote(bin + "/libffprobe.so") + " \"$@\"; }\n"
                    + "yt-dlp() { LD_LIBRARY_PATH=" + libs + " PYTHONHOME=" + quote(python.getAbsolutePath())
                    + " SSL_CERT_FILE=" + quote(python.getAbsolutePath() + "/etc/tls/cert.pem")
                    + " HOME=" + quote(home().getAbsolutePath()) + " " + quote(bin + "/libpython.so") + " "
                    + quote(new File(base, "yt-dlp/yt-dlp").getAbsolutePath()) + " --ffmpeg-location " + quote(bin + "/libffmpeg.so") + " \"$@\"; }\n";
            } catch (Exception e) {
                Logger.warn("terminal tools: " + e.getMessage());
            }
            if (cwd == null || !new File(cwd).isDirectory()) cwd = home().getAbsolutePath();
            File where = new File(context.getCacheDir(), "term-cwd");
            File pid = new File(context.getCacheDir(), "term-pid");
            where.delete();
            String script = "echo $$ > " + quote(pid.getAbsolutePath()) + "\ntrap \"pwd > " + quote(where.getAbsolutePath()) + "\" EXIT\n"
                + tools + "cd " + quote(cwd) + "\n" + cmd;
            ProcessBuilder builder = new ProcessBuilder("/system/bin/sh", "-c", script).redirectErrorStream(true);
            builder.directory(new File(cwd));
            builder.environment().put("HOME", home().getAbsolutePath());
            builder.environment().put("TMPDIR", context.getCacheDir().getAbsolutePath());
            process = builder.start();
            process.getOutputStream().close();
            Process current = process;
            StringBuilder output = new StringBuilder();
            Thread reader = new Thread(() -> {
                try (Reader in = new InputStreamReader(current.getInputStream(), StandardCharsets.UTF_8)) {
                    char[] buffer = new char[4096];
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        String text = new String(buffer, 0, n);
                        synchronized (output) {
                            output.append(text);
                            if (output.length() > 60000) output.delete(0, output.length() - 60000);
                        }
                        JSObject data = new JSObject();
                        data.put("text", text);
                        notifyListeners("data", data);
                    }
                } catch (Exception e) {
                    Logger.warn("terminal output: " + e.getMessage());
                }
            });
            reader.start();
            Timer limit = new Timer();
            limit.schedule(new TimerTask() {
                @Override
                public void run() {
                    kill();
                }
            }, 30 * 60 * 1000L);
            current.waitFor();
            limit.cancel();
            reader.join(2000);
            if (where.exists()) cwd = slurp(where);
            JSObject result = new JSObject();
            result.put("code", current.exitValue());
            synchronized (output) {
                result.put("output", output.toString());
            }
            result.put("cwd", cwd);
            call.resolve(result);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        } finally {
            process = null;
            running = false;
        }
    }

    private void kill() {
        Process current = process;
        if (current == null) return;
        try {
            File pid = new File(getContext().getCacheDir(), "term-pid");
            String id = slurp(pid);
            if (id.matches("\\d+")) new ProcessBuilder("/system/bin/sh", "-c", "pkill -9 -P " + id).start().waitFor();
        } catch (Exception e) {
            Logger.warn("terminal stop: " + e.getMessage());
        }
        current.destroy();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        kill();
        call.resolve();
    }
}
