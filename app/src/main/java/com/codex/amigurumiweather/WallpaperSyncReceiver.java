package com.codex.amigurumiweather;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * Keeps the background sync scheduled. A periodic job picks up weather changes and an alarm just
 * after each time-of-day boundary starts a one-off job. The work itself runs in
 * {@link WallpaperSyncJob}, which only starts with a network and is retried when it fails.
 */
public class WallpaperSyncReceiver extends BroadcastReceiver {
    static final String ACTION_SYNC = "com.codex.amigurumiweather.SYNC_WALLPAPER";
    static final int JOB_PERIODIC = 3302;
    static final int JOB_NOW = 3303;
    private static final long WEATHER_INTERVAL_MS = 30L * 60L * 1000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        // Period alarm, boot, app update or clock change: all of them may need a new wallpaper.
        schedule(context);
        if (!context.getPackageName().endsWith(".admin")) runSoon(context);
    }

    static void schedule(Context context) {
        if (context.getPackageName().endsWith(".admin")) return;
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null) {
            JobInfo pending = jobs.getPendingJob(JOB_PERIODIC);
            // Scheduling again would restart the interval, so an already pending job is left alone.
            if (pending == null || pending.getIntervalMillis() != WEATHER_INTERVAL_MS) {
                jobs.schedule(job(context, JOB_PERIODIC)
                    .setPeriodic(WEATHER_INTERVAL_MS)
                    .setPersisted(true)
                    .build());
            }
        }
        schedulePeriodAlarm(context);
    }

    /** Same PendingIntent as the hourly alarm of older versions, so this also replaces that one. */
    static void schedulePeriodAlarm(Context context) {
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        if (alarm == null) return;
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,
            System.currentTimeMillis() + Rules.nextPeriodCheckDelayMillis(), pendingIntent(context));
    }

    private static void runSoon(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && jobs.schedule(job(context, JOB_NOW).setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) {
            return;
        }
        jobs.schedule(job(context, JOB_NOW).build());
    }

    private static JobInfo.Builder job(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, WallpaperSyncJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    private static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, WallpaperSyncReceiver.class);
        intent.setAction(ACTION_SYNC);
        return PendingIntent.getBroadcast(context, 3301, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
