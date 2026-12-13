package com.codex.amigurumiweather;

import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;

/**
 * Decides whether a sync must write a static wallpaper. "Dynamic wallpaper" being checked is not
 * enough: the phone may never have applied our live wallpaper (picker cancelled, launcher or
 * security app reset it), in which case only a static wallpaper changes what the user sees.
 */
final class WallpaperApply {
    private WallpaperApply() {
    }

    /** True when our DynamicWallpaperService is the phone's current home-screen wallpaper. */
    static boolean liveActive(Context context) {
        try {
            WallpaperInfo info = WallpaperManager.getInstance(context).getWallpaperInfo();
            return info != null
                && context.getPackageName().equals(info.getPackageName())
                && DynamicWallpaperService.class.getName().equals(info.getServiceName());
        } catch (Exception error) {
            return false;
        }
    }

    static boolean needsStatic(Context context, boolean dynamicEnabled) {
        return !(dynamicEnabled && liveActive(context));
    }

    static void apply(Context context, Bitmap bitmap) throws java.io.IOException {
        WallpaperManager manager = WallpaperManager.getInstance(context);
        manager.setBitmap(bitmap);
        SharedPreferences prefs = prefs(context);
        prefs.edit()
            .putString(AppConfig.KEY_APPLIED_FILE, imageKey(prefs))
            .putInt(AppConfig.KEY_APPLIED_ID, manager.getWallpaperId(WallpaperManager.FLAG_SYSTEM))
            .apply();
    }

    /** Background syncs skip an image that is already on screen, so the home screen doesn't flicker. */
    static void applyIfChanged(Context context, Bitmap bitmap) throws java.io.IOException {
        SharedPreferences prefs = prefs(context);
        boolean shown = imageKey(prefs).equals(prefs.getString(AppConfig.KEY_APPLIED_FILE, ""))
            && WallpaperManager.getInstance(context).getWallpaperId(WallpaperManager.FLAG_SYSTEM)
                == prefs.getInt(AppConfig.KEY_APPLIED_ID, -1);
        if (!shown) apply(context, bitmap);
    }

    /** File name plus content, because a redrawn wallpaper is uploaded under the same name. */
    private static String imageKey(SharedPreferences prefs) {
        return prefs.getString(AppConfig.KEY_LAST_SERVER_FILE, "") + "#" + prefs.getInt(AppConfig.KEY_LAST_IMAGE_HASH, 0);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(AppConfig.PREFS, Context.MODE_PRIVATE);
    }
}
