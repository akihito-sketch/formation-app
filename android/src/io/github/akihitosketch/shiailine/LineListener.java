package io.github.akihitosketch.shiailine;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/** LINEの通知のうち、決めたグループのものだけを順番待ちに入れる。ほかの通知は見ずに捨てる。 */
public class LineListener extends NotificationListenerService {
    static final String LINE = "jp.naver.line.android";

    @Override public void onNotificationPosted(StatusBarNotification sbn) { if (swap(sbn)) return; if (take(sbn)) Post.flushSoon(this); }

    /** 記録アプリの出場の通知を、歓声つきのものに差し替える。お知らせを出せないスマホでは、元の通知を残す */
    boolean swap(StatusBarNotification sbn) {
        if (sbn == null) return false;
        String[] t = Cheer.fromPage(sbn.getPackageName(), sbn.getTag(), sbn.getNotification());
        if (t == null || !getSystemService(NotificationManager.class).areNotificationsEnabled()) return false;
        if (System.currentTimeMillis() - sbn.getPostTime() > 3600000L) return true;
        try { cancelNotification(sbn.getKey()); } catch (RuntimeException e) { /* 消せなくても鳴らす */ }
        Cheer.ring(this, t[0], t[1]);
        return true;
    }

    /** つながったとき(再起動のあとなど)は、まだ出ている通知も見る */
    @Override public void onListenerConnected() {
        try {
            StatusBarNotification[] now = getActiveNotifications();
            if (now != null) for (StatusBarNotification n : now) take(n);
        } catch (RuntimeException e) { /* 許可が切れた直後など。次の通知から受け取る */ }
        Post.flushSoon(this);
    }

    @Override public void onListenerDisconnected() { requestRebind(new ComponentName(this, LineListener.class)); }

    boolean take(StatusBarNotification sbn) {
        if (sbn == null || !LINE.equals(sbn.getPackageName()) || !Post.ready(this)) return false;
        Notification n = sbn.getNotification();
        if ((n.flags & (Notification.FLAG_GROUP_SUMMARY | Notification.FLAG_ONGOING_EVENT)) != 0) return false;
        SharedPreferences s = Post.store(this);
        Note note = Note.of(n, s.getString("group", ""));
        // 名前や文は残さず、数だけ数える(グループ名の書きまちがいに気づけるように)
        s.edit().putInt(note == null ? "other" : "hit", s.getInt(note == null ? "other" : "hit", 0) + 1).commit();
        if (note == null || !Post.add(this, note, sbn.getPostTime())) return false;
        try { Cheer.look(this, note, sbn.getPostTime()); } catch (RuntimeException e) { /* お知らせに失敗しても、連絡は送る */ }
        return true;
    }
}
