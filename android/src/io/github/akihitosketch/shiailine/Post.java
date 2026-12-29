package io.github.akihitosketch.shiailine;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 送る順番待ちと、窓口への送信。送り終えた文は端末に残さない。 */
final class Post {
    static final String PAGE = "https://akihito-sketch.github.io/formation-app/";
    static final long LATE = 6 * 3600000L;

    interface Sender { String send(String url, String body) throws IOException; }
    static Sender sender = new Sender() { @Override public String send(String url, String body) throws IOException { return http(url, body); } };

    static SharedPreferences store(Context c) { return c.getSharedPreferences("s", Context.MODE_PRIVATE); }
    static boolean ready(Context c) { return !store(c).getString("key", "").isEmpty(); }

    /** 送り先は、スプシの窓口(Googleのスクリプト)だけ */
    static boolean goodUrl(String u) { return u != null && u.matches("https://script\\.google\\.com/macros/s/[A-Za-z0-9_-]+/exec"); }

    /** 順番待ちに足す。同じ通知(同じ文と時刻)は1度だけ */
    static synchronized boolean add(Context c, Note n, long at) {
        SharedPreferences s = store(c);
        String mark = Integer.toHexString((n.who + "\n" + n.text + "\n" + n.big).hashCode()) + "@" + at, seen = s.getString("seen", "");
        if ((" " + seen + " ").contains(" " + mark + " ")) return false;
        String[] old = seen.split(" ");
        StringBuilder keep = new StringBuilder();
        for (int i = Math.max(0, old.length - 80); i < old.length; i++) keep.append(old[i]).append(' ');
        JSONArray q = queue(s);
        try { q.put(new JSONObject().put("at", at).put("who", n.who).put("text", n.text).put("big", n.big)); } catch (JSONException e) { return false; }
        s.edit().putString("queue", q.toString()).putString("seen", keep.append(mark).toString()).commit();
        return true;
    }

    static JSONArray queue(SharedPreferences s) {
        try { return new JSONArray(s.getString("queue", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static String day(long t) {
        SimpleDateFormat f = new SimpleDateFormat("yyyyMMdd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Tokyo"));
        return f.format(new Date(t));
    }

    /** 順番待ちを古いものから送る。電波がなければ false を返し、つながったときに送り直す */
    static boolean flush(Context c) {
        synchronized (Post.class) {
            SharedPreferences s = store(c);
            while (true) {
                JSONArray q = queue(s);
                JSONObject one = q.optJSONObject(0);
                if (q.length() == 0 || !ready(c)) return true;
                long at = one == null ? 0 : one.optLong("at"), now = System.currentTimeMillis();
                // 窓口は届いた日を試合の日とみなすので、日をまたいだ文や古い文は送らず、人に貼ってもらう
                if (one != null && now - at < LATE && day(now).equals(day(at))) {
                    String reply;
                    try {
                        reply = sender.send(s.getString("url", ""), Note.body(s.getString("key", ""), s.getString("group", ""), one.optString("who"), one.optString("text"), one.optString("big")));
                    } catch (IOException e) {
                        s.edit().putString("last", "まだ送れていない連絡が" + q.length() + "件あります。つながったら送り直します").putLong("lastAt", now).commit();
                        later(c);
                        return false;
                    }
                    s.edit().putString("last", reply.equals("OK") ? "保護者会の連絡を送りました" : reply).putLong("lastAt", now).commit();
                    if (!reply.equals("OK")) tell(c, reply);
                } else {
                    String m = "送れないまま時間がたった連絡があります。LINEの文を記録アプリに貼ってください";
                    s.edit().putString("last", m).putLong("lastAt", now).commit();
                    tell(c, m);
                }
                JSONArray rest = new JSONArray();
                for (int i = 1; i < q.length(); i++) rest.put(q.opt(i));
                s.edit().putString("queue", rest.toString()).commit();
            }
        }
    }

    /** アプリの名前。作るときに決める */
    static String label(Context c) { return String.valueOf(c.getApplicationInfo().loadLabel(c.getPackageManager())); }

    static void flushSoon(Context c) {
        final Context app = c.getApplicationContext();
        if (!store(c).getString("news", "").isEmpty()) new Thread(new Runnable() { @Override public void run() { if (!Push.flush(app)) later(app); } }).start();   // 家族への知らせは、スプシに送るのを待たない
        new Thread(new Runnable() { @Override public void run() { flush(app); } }).start();
    }

    static void later(Context c) {
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(1, new ComponentName(c, RetryJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_LINEAR).setMinimumLatency(15000).build());
    }

    static void tell(Context c, String text) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("alert", "確かめてほしい連絡", NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(PAGE)), PendingIntent.FLAG_IMMUTABLE);
        m.notify((int) (System.currentTimeMillis() / 1000), new Notification.Builder(c, "alert").setSmallIcon(R.drawable.bell).setContentTitle(label(c))
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build());
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setInstanceFollowRedirects(false); h.setConnectTimeout(20000); h.setReadTimeout(60000);
        return h;
    }

    /** 窓口は、受け取ったあと別の場所(Google)に返事を置く。そこを読みに行く */
    static String http(String url, String body) throws IOException {
        String reply = http(url, body, 100000);
        // 窓口の言い方は、前の仕組み(設定ファイル)のもの
        return reply.contains("設定ファイル") ? "つなぎ直しが必要です。記録アプリの「取込」から「つなぐ」を押してください" : reply;
    }
    static String http(String url, String body, int max) throws IOException {
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        HttpURLConnection h = open(url);
        try {
            h.setRequestMethod("POST"); h.setDoOutput(true); h.setFixedLengthStreamingMode(raw.length);
            h.setRequestProperty("Content-Type", "text/plain; charset=utf-8");
            h.getOutputStream().write(raw);
            int code = h.getResponseCode();
            for (int i = 0; i < 5 && code >= 300 && code < 400; i++) {
                String to = h.getHeaderField("Location");
                h.disconnect();
                if (to == null || !to.startsWith("https://")) throw new IOException("redirect");
                h = open(to);
                code = h.getResponseCode();
            }
            if (code != 200) throw new IOException("HTTP " + code);
            InputStream in = h.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0 && out.size() < max; ) out.write(buf, 0, n);
            String reply = new String(out.toByteArray(), StandardCharsets.UTF_8).trim();
            if (reply.isEmpty() || reply.startsWith("<")) throw new IOException("reply");   // Googleの混雑などの画面
            return reply;
        } finally { h.disconnect(); }
    }

    private Post() {}
}
