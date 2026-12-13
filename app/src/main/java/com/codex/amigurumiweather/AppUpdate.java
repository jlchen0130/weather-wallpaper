package com.codex.amigurumiweather;

import org.json.JSONArray;
import org.json.JSONObject;

/** Finds a newer APK among the GitHub releases. The Google Play build updates through Play instead. */
final class AppUpdate {
    static final String LATEST_RELEASE = "https://api.github.com/repos/jlchen0130/weather-wallpaper/releases/latest";

    final String version;
    final String apkUrl;

    private AppUpdate(String version, String apkUrl) {
        this.version = version;
        this.apkUrl = apkUrl;
    }

    /** Null when the installed version is already the latest one or the release has no APK for this flavor. */
    static AppUpdate parse(String json, String installed, String flavor) throws Exception {
        JSONObject release = new JSONObject(json);
        String version = release.getString("tag_name").replaceFirst("^[vV]", "");
        if (!isNewer(version, installed)) return null;
        String suffix = "galaxyZFold5".equals(flavor) ? "-galaxy-z-fold5.apk" : "-universal.apk";
        JSONArray assets = release.getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (asset.getString("name").endsWith(suffix)) {
                return new AppUpdate(version, asset.getString("browser_download_url"));
            }
        }
        return null;
    }

    static boolean isNewer(String candidate, String installed) {
        String[] a = candidate.split("[^0-9]+");
        String[] b = installed.split("[^0-9]+");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int left = i < a.length && !a[i].isEmpty() ? Integer.parseInt(a[i]) : 0;
            int right = i < b.length && !b[i].isEmpty() ? Integer.parseInt(b[i]) : 0;
            if (left != right) return left > right;
        }
        return false;
    }
}
