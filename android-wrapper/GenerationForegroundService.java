package io.github.xbu080675.chatdemo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.Map;

/** User-started network transfers only. No service while idle, no automatic resend. */
public class GenerationForegroundService extends Service {
  private static final String CHANNEL = "generation";
  private static final int NOTIFICATION = 301;
  private static final Map<String, Runnable> active = new HashMap<>();
  private static final Handler main = new Handler(Looper.getMainLooper());
  private static GenerationForegroundService instance;
  private PowerManager.WakeLock wake;
  private boolean stopping;

  static synchronized boolean begin(Context context, String id, Runnable cancel) {
    active.put(id, cancel);
    try {
      Intent intent = new Intent(context, GenerationForegroundService.class);
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
      else context.startService(intent);
      return true;
    } catch (RuntimeException failure) {
      active.remove(id);
      return false;
    }
  }

  static synchronized void finish(String id) {
    active.remove(id);
    main.post(() -> { if (instance != null) instance.refresh(); });
  }

  private static synchronized int count() { return active.size(); }
  static synchronized boolean hasActiveTasks(){return !active.isEmpty();}
  private static void cancelActive() {
    ArrayList<Runnable> tasks;
    synchronized (GenerationForegroundService.class) {
      tasks = new ArrayList<>(active.values());
      active.clear();
    }
    for (Runnable task : tasks) task.run();
  }

  @Override public void onCreate() {
    super.onCreate();
    instance = this;
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel channel = new NotificationChannel(CHANNEL, "AI 生成任务 / AI generation", NotificationManager.IMPORTANCE_LOW);
      channel.setShowBadge(false);
      getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
  }

  private Notification notification(int count) {
    Intent open = new Intent(this, MainActivity.class);
    open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    boolean zh = (Build.VERSION.SDK_INT >= 24 ? getResources().getConfiguration().getLocales().get(0) : getResources().getConfiguration().locale).getLanguage().equals("zh");
    return builder.setSmallIcon(R.drawable.chat_demo_icon)
      .setContentTitle(zh ? "AI 正在接收回复" : "AI response in progress")
      .setContentText(zh ? "正在接收的任务：" + count + " · 点击返回" : count + " active request(s) · Tap to return")
      .setContentIntent(tap).setOnlyAlertOnce(true).setOngoing(true)
      .setVisibility(Notification.VISIBILITY_PRIVATE).setProgress(0, 0, true).build();
  }

  @Override public int onStartCommand(Intent intent, int flags, int startId) {
    stopping = false;
    try {
      Notification notice = notification(count());
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
      else startForeground(NOTIFICATION, notice);
      refresh();
    } catch (RuntimeException error) {
      cancelActive();
      stopSelf();
    }
    return START_NOT_STICKY;
  }

  private void refresh() {
    if (stopping) return;
    synchronized (GenerationForegroundService.class) {
      int count = active.size();
      if (count == 0) {
        stopping = true;
        releaseWake();
        removeForeground();
        stopSelf();
        return;
      }
      try {
        if (wake == null) {
          PowerManager manager = (PowerManager) getSystemService(POWER_SERVICE);
          wake = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ChatDemo:Generation");
          wake.setReferenceCounted(false);
        }
        if (!wake.isHeld()) wake.acquire(6L * 60 * 60 * 1000);
        getSystemService(NotificationManager.class).notify(NOTIFICATION, notification(count));
      } catch (RuntimeException error) {
        // A notification/wake-lock failure must not crash the application.
      }
    }
  }

  private void removeForeground() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
    else stopForeground(true);
  }

  private void releaseWake() {
    if (wake != null && wake.isHeld()) wake.release();
    wake = null;
  }

  @Override public void onTimeout(int startId, int fgsType) {
    cancelActive();
    stopping = true;
    releaseWake();
    removeForeground();
    stopSelf();
  }

  @Override public void onDestroy() {
    if (instance == this) {
      instance = null;
      // A normal idle stop has no active tasks; unexpected destruction cancels transfers.
      if (!stopping) cancelActive();
    }
    releaseWake();
    super.onDestroy();
  }

  @Override public IBinder onBind(Intent intent) { return null; }
}
