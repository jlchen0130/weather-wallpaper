package com.codex.amigurumiweather;

import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.Context;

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
}
