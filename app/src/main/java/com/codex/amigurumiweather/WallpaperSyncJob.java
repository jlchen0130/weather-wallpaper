package com.codex.amigurumiweather;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Background sync: resolves the current scene and changes the wallpaper when it is a new one. */
public class WallpaperSyncJob extends JobService {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public boolean onStartJob(JobParameters params) {
        EXECUTOR.execute(() -> {
            boolean done = syncNow(getApplicationContext());
            WallpaperSyncReceiver.schedulePeriodAlarm(getApplicationContext());
            jobFinished(params, !done);
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    /** Returns false when the sync should be retried. */
    static boolean syncNow(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(AppConfig.PREFS, Context.MODE_PRIVATE);
        String result;
        boolean done = false;
        try {
            WeatherScene scene = SceneResolver.resolve(context);
            Bitmap bitmap = ServerWallpaperClient.fetchOrCreate(context, scene, true);
            if (bitmap != null) {
                boolean dynamicEnabled = prefs.getBoolean(AppConfig.KEY_DYNAMIC_ENABLED, false);
                if (WallpaperApply.needsStatic(context, dynamicEnabled)) WallpaperApply.applyIfChanged(context, bitmap);
                prefs.edit().putLong(AppConfig.KEY_LAST_SYNC_MS, System.currentTimeMillis()).apply();
                done = true;
                result = "成功，" + scene.cityLocal + "、" + scene.weather;
            } else {
                done = ServerWallpaperClient.lastNotModified();
                result = (done ? "沒有對應的新桌布：" : "失敗，稍後重試：") + ServerWallpaperClient.lastError();
            }
        } catch (Exception error) {
            result = "失敗，稍後重試：" + error.getMessage();
        }
        prefs.edit()
            .putLong(AppConfig.KEY_LAST_BACKGROUND_MS, System.currentTimeMillis())
            .putString(AppConfig.KEY_LAST_BACKGROUND_RESULT, result)
            .apply();
        return done;
    }
}
