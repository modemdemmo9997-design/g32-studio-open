package com.g32.studio;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "G32Download")
public class G32DownloadPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private boolean updated = false;

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.matches("^https?://\\S+$")) {
            call.reject("ลิงก์ไม่ถูกต้อง");
            return;
        }
        worker.execute(() -> {
            try {
                Context context = getContext().getApplicationContext();
                YoutubeDL.getInstance().init(context);
                FFmpeg.getInstance().init(context);
                if (!updated) {
                    try {
                        YoutubeDL.getInstance().updateYoutubeDL(context, YoutubeDL.UpdateChannel._STABLE);
                        updated = true;
                    } catch (Exception e) {
                        Logger.warn("yt-dlp update failed: " + e.getMessage());
                    }
                }
                File[] old = context.getCacheDir().listFiles((dir, name) -> name.startsWith("link-"));
                if (old != null) for (File folder : old) remove(folder);
                File dir = new File(context.getCacheDir(), "link-" + System.currentTimeMillis());
                if (!dir.mkdirs()) throw new Exception("สร้างโฟลเดอร์ไม่ได้");
                YoutubeDLRequest request = new YoutubeDLRequest(url);
                request.addOption("--no-playlist");
                request.addOption("-f", "bv*[height<=1920]+ba/b");
                request.addOption("-S", "vcodec:h264,acodec:aac");
                request.addOption("--merge-output-format", "mp4");
                request.addOption("-o", new File(dir, "clip.%(ext)s").getAbsolutePath());
                YoutubeDL.getInstance().execute(request);
                File[] files = dir.listFiles();
                if (files == null || files.length == 0) throw new Exception("ไม่ได้ไฟล์กลับมา");
                JSObject result = new JSObject();
                result.put("path", files[0].getAbsolutePath());
                result.put("name", files[0].getName());
                call.resolve(result);
            } catch (Exception e) {
                String message = String.valueOf(e.getMessage());
                call.reject(message.substring(Math.max(0, message.length() - 300)));
            }
        });
    }

    private void remove(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) remove(child);
        file.delete();
    }
}
