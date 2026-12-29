package io.github.akihitosketch.shiailine;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.job.JobScheduler;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.UserHandle;
import android.service.notification.StatusBarNotification;
import android.widget.TextView;
import android.view.View;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlertDialog;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 27, manifest = Config.NONE)
public class ListenerTest {
    static final String G = "2030 見本の会　見本高校サッカー部", URL = "https://script.google.com/macros/s/abc_DEF-1/exec";
    Context c; LineListener l; List<String> sent = new ArrayList<>(); String reply = "OK"; boolean down;

    @Before public void up() {
        l = Robolectric.buildService(LineListener.class).get(); c = l;
        Post.store(c).edit().clear().putString("url", URL).putString("key", "K").putString("group", G).commit();
        Post.sender = new Post.Sender() { @Override public String send(String u, String b) throws IOException { if (down) throw new IOException(); assertEquals(URL, u); sent.add(b); return reply; } };
    }
    Notification.Builder n(String title, String text) { return new Notification.Builder(c, "x").setContentTitle(title).setContentText(text); }
    boolean in(String pkg, Notification x, long at) { return l.take(new StatusBarNotification(pkg, pkg, 1, "t", 1, 1, 0, x, UserHandle.getUserHandleForUid(0), at)); }
    boolean line(Notification x) { return in(LineListener.LINE, x, System.currentTimeMillis()); }

    @Test public void 決めたグループのLINEだけ() {
        assertFalse(in("com.example.mail", n(G, "前半 1 2 3").build(), 1));
        assertFalse(line(n("山田 花子", "ひみつの話").build()));
        assertFalse(line(n("別の会", G + "の話ですが").build()));
        assertFalse(line(n(G, "まとめ").setGroup("g").setGroupSummary(true).build()));
        assertTrue(line(n("2030  見本の会 見本高校サッカー部 (3)", "山田花子: 前半 1 2 3").build()));
        assertTrue(line(n("山田 花子", "後半 4 5 6").setSubText(G).build()));
        Post.flush(c);
        assertEquals(2, sent.size());
        assertTrue(sent.get(0), sent.get(0).contains("\n@@title\n" + G + "\n@@text\n山田花子: 前半 1 2 3\n"));
        assertTrue(sent.get(1), sent.get(1).contains("\n@@text\n山田 花子: 後半 4 5 6\n"));
        SharedPreferences s = Post.store(c);
        assertEquals("[]", s.getString("queue", "")); assertEquals(2, s.getInt("hit", 0)); assertEquals(2, s.getInt("other", 0));
        for (Object v : s.getAll().values()) assertFalse(v.toString().contains("ひみつ") || v.toString().contains("前半"));
    }
    @Test public void 長い文と会話の形() throws Exception {
        assertTrue(line(n(G, "前半 1 2…").setStyle(new Notification.BigTextStyle().bigText("前半 1 2 3 4\n後半 5 6 7")).build()));
        assertTrue(line(new Notification.Builder(c, "x").setStyle(new Notification.MessagingStyle("自分").setConversationTitle(G).addMessage("前の話", 1, "佐藤").addMessage("1本目 1 2 3 4 5 6 7 8 9 10 11\n得点 9", 2, "山田")).build()));
        Post.flush(c);
        assertTrue(sent.get(0), sent.get(0).contains("@@big\n前半 1 2 3 4\n後半 5 6 7\n"));
        assertTrue(sent.get(1), sent.get(1).contains("山田: 1本目 1 2 3") && !sent.get(1).contains("前の話"));
        String out = System.getProperty("bodies");
        if (out != null) Files.write(new File(out).toPath(), String.join("\0", sent).getBytes("UTF-8"));
    }
    @Test public void 同じ通知は1度だけ() {
        long now = System.currentTimeMillis();
        assertTrue(in(LineListener.LINE, n(G, "前半 1 2 3").build(), now)); assertFalse(in(LineListener.LINE, n(G, "前半 1 2 3").build(), now));
    }
    @Test public void 電波がなければ残して送り直す() {
        down = true; line(n(G, "前半 1 2 3").build()); line(n(G, "後半 1 2 3").build());
        assertFalse(Post.flush(c)); assertEquals(1, c.getSystemService(JobScheduler.class).getAllPendingJobs().size());
        down = false; assertTrue(Post.flush(c)); assertEquals(2, sent.size()); assertTrue(sent.get(0).contains("前半"));
    }
    @Test public void 日をまたいだ文は送らず知らせる() {
        in(LineListener.LINE, n(G, "前半 1 2 3").build(), System.currentTimeMillis() - 86400000L);
        Post.flush(c); assertEquals(0, sent.size()); assertEquals(1, shadowOf(c.getSystemService(NotificationManager.class)).size());
    }
    @Test public void 読めない返事は知らせる() {
        reply = "連絡が途中で切れています"; line(n(G, "前半 1 2…").build()); Post.flush(c);
        Notification x = shadowOf(c.getSystemService(NotificationManager.class)).getAllNotifications().get(0);
        assertEquals(reply, x.extras.getCharSequence(Notification.EXTRA_TEXT).toString());
    }
    @Test public void つなぐ画面() {
        Post.store(c).edit().clear().commit();
        MainActivity a = open("https://evil.example/exec"); shadowOf(ShadowAlertDialog.getLatestAlertDialog()); assertFalse(Post.ready(c));
        a = open(URL); AlertDialog d = ShadowAlertDialog.getLatestAlertDialog();
        assertTrue(shadowOf(d).getMessage().toString().contains(G)); assertFalse(Post.ready(c));
        d.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        assertTrue(Post.ready(c)); assertEquals(G, Post.store(c).getString("group", ""));
        ArrayList<View> v = new ArrayList<>(); a.getWindow().getDecorView().findViewsWithText(v, "試し送信", View.FIND_VIEWS_WITH_TEXT); assertEquals(1, v.size());
    }
    // ---- 出場のお知らせ ----
    String said(String text, long at) { String[] r = Cheer.check(Post.store(c), text, at); return r == null ? null : r[0] + "/" + r[1]; }
    long noon(int day, int min) { return 1798254000000L + day * 86400000L + min * 60000L; }   // 2026-12-26 12:00(日本)
    void who(String cups) { Post.store(c).edit().putString("no", "58").putString("name", "見本").putString("cups", cups).commit(); }
    static final String A = "80.33.42.34.48.39.18.43.96.75", CUP = "20261227_20270110_7_1.2.3.4.5.6.7.8.9.10.11.12.13";
    @Test public void 先発なら1試合に1回知らせる() {
        who("");
        assertEquals("🎉 見本さんが試合出場します！/vs 見本高校", said("TRM\nvs見本高校\n" + A + ".58", noon(0, 0)));
        assertNull(said("TRM\nvs見本高校\n58." + A, noon(0, 1)));
        assertNull(said("前半終了\n1-0", noon(0, 35)));
        assertNull(said("後半開始\n" + A + ".58", noon(0, 45)));
        assertNull(said("in 58\nout 33", noon(0, 50)));
        assertEquals("🎉 見本さんが試合出場します！/vs 別の高校", said("🆚別の高校\n58、" + A.replace('.', '、'), noon(0, 120)));
    }
    @Test public void 途中から入るときと出ないとき() {
        who("");
        assertNull(said("リーグ vs見本高校\n" + A + ".71", noon(0, 0)));
        assertNull(said("得点58", noon(0, 5))); assertNull(said("out 58\nin 33", noon(0, 6))); assertNull(said("58アウト\n33イン", noon(0, 7))); assertNull(said("70アウト 3イン", noon(0, 8)));
        assertEquals("🎉 見本さんが途中から出場します！/vs 見本高校", said("in  27.58\nout  44.33", noon(0, 50)));
        assertNull(said("後半58分 得点33", noon(0, 58)));
        for (String t : new String[] { "10.58イン\n33.34アウト", "OUT 33\nIN　58", "アウト33\nイン58", "in\n58\nout\n33", "OUT　3.4\nIN 58", "58in\n33out", "ＩＮ ５８" }) { Post.store(c).edit().putBoolean("cheered", false).commit(); assertNotNull(t, said(t, noon(0, 60))); }
        for (String t : new String[] { "おつかれさまでした58", "12:58 集合です", "駐車場は58番です", "out\n58\nin\n33", "in 33\n58 out" }) { Post.store(c).edit().putBoolean("cheered", false).commit(); assertNull(t, said(t, noon(0, 61))); }
    }
    @Test public void 大会の番号でも知らせる() {
        who(CUP);
        assertNotNull(said("選手権 vs見本高校\n1.2.3.4.5.6.7.8.9.10.11", noon(1, 0)));
        assertNull(said("TRM vs別の高校\n7." + A, noon(1, 120)));                    // 大会にない番号が混ざれば名簿の背番号
        assertNotNull(said("TRM vs三つ目\n58." + A, noon(1, 240)));
        assertNull(said("選手権 vs見本高校\n1.2.3.4.5.6.8.9.10.11.12", noon(2, 0)));
        assertNotNull(said("in 7\nout 9", noon(2, 60)));
        who(CUP.replace("_7_", "__"));                                              // 大会に登録のない選手
        assertNull(said("選手権 vs見本高校\n1.2.3.4.5.6.7.8.9.10.11", noon(3, 0)));
        assertNull(said("in 12\nout 9", noon(3, 60)));
    }
    @Test public void 通知から歓声つきのお知らせまで() {
        who(""); line(n(G, "vs見本高校\n58." + A).build());
        List<Notification> all = shadowOf(c.getSystemService(NotificationManager.class)).getAllNotifications();
        assertEquals(1, all.size()); assertEquals("cheer1", all.get(0).getChannelId());
        assertTrue(c.getSystemService(NotificationManager.class).getNotificationChannel("cheer1").getSound().toString().endsWith("/raw/cheer"));
    }
    // ---- 家族のスマホ ----
    static final class Fake implements Push.Net {
        List<String> saved = new ArrayList<>(), urls = new ArrayList<>(), auths = new ArrayList<>(); List<byte[]> bodies = new ArrayList<>(); int code = 201; boolean ok = true; String rows = "";
        @Override public String load(String u, String b) {
            assertEquals(URL, u); assertTrue(b.contains("\"t\":\"PASS.x\""));
            if (!ok) return "{\"ok\":false,\"code\":\"login\",\"error\":\"x\"}";
            if (b.contains("\"save\"")) { saved.add(b); return "{\"ok\":true}"; }
            return "{\"ok\":true,\"rev\":\"R1\",\"sheets\":{\"設定\":[[\"項目\",\"値\"],[\"READ\",\"3|*\"]" + rows + "]}}";
        }
        @Override public int push(String u, String a, byte[] b) { urls.add(u); auths.add(a); bodies.add(b); return code; }
    }
    static String to(String id, String place, String pub, String auth) { return ",[\"PUSH_TO_" + id + "\",\"{\\\"endpoint\\\":\\\"" + place + "\\\",\\\"p256dh\\\":\\\"" + pub + "\\\",\\\"auth\\\":\\\"" + auth + "\\\"}\"]"; }
    @Test public void 家族のスマホへ暗号で送る() throws Exception {
        Fake f = new Fake(); Push.net = f; Post.store(c).edit().putString("pass", "PASS.x").commit();
        assertTrue(Push.announce(c));
        assertTrue(f.saved.get(0), f.saved.get(0).contains("[\"set\",\"設定\",3,1,[[\"PUSH\"") && f.saved.get(0).contains(Push.publicKey(c)) && !f.saved.get(0).contains(Push.keys(c).getString("priv", "!")));
        String key = System.getProperty("pushkey", ""); String[] k = key.isEmpty() ? new String[] { Push.publicKey(c), "AAAAAAAAAAAAAAAAAAAAAA" } : key.split(",");
        f.rows = to("aaaaaaaa", "https://fcm.googleapis.com/fcm/send/abc", k[0], k[1]) + ",[\"PUSH_TO_bbbbbbbb\",\"\"]" + to("cccccccc", "https://evil.example.com/x", k[0], k[1]);
        Post.store(c).edit().putString("no", "58").putString("name", "見本").commit();
        Cheer.look(c, Note.of(n(G, "vs見本高校\n58." + A).build(), G), System.currentTimeMillis());
        assertTrue(Push.flush(c));
        assertEquals(1, f.urls.size()); assertEquals("https://fcm.googleapis.com/fcm/send/abc", f.urls.get(0));
        assertTrue(f.saved.get(1), f.saved.get(1).contains("[\"set\",\"設定\",5,2,[[\"\"]]]"));     // 知らない配達所の端末は外す
        assertEquals("", Post.store(c).getString("news", "")); assertEquals(1, Post.store(c).getInt("sent", 0));
        String out = System.getProperty("bodies");
        if (out != null) { Files.write(new File(out + ".push").toPath(), f.bodies.get(0)); Files.write(new File(out + ".auth").toPath(), f.auths.get(0).getBytes("UTF-8")); }
        // 混んでいるときは残して送り直し、消えた端末は外す
        Push.later(c, "🎉 A", "B"); f.code = 503; assertFalse(Push.flush(c)); assertFalse(Post.store(c).getString("news", "").isEmpty());
        f.code = 410; assertTrue(Push.flush(c)); assertTrue(f.saved.get(f.saved.size() - 1).contains("5,2,[[\"\"]]") || f.saved.get(f.saved.size() - 1).contains("4,2") || f.saved.get(f.saved.size() - 1).contains("3,2"));
        Push.later(c, "🎉 A", "B"); f.ok = false; assertTrue(Push.flush(c)); assertTrue(Post.store(c).getString("family", "").contains("つなぎ直し"));
        String pub = Push.publicKey(c); Post.store(c).edit().clear().commit(); assertEquals(pub, Push.publicKey(c));       // つなぎ直しても鍵は同じ
    }
    @Test public void 記録アプリの通知を歓声に差し替える() {
        Post.store(c).edit().clear().commit();
        String t = "🎉 見本さんが試合出場します！";
        StatusBarNotification a = new StatusBarNotification("org.chromium.webapk.a1", "x", 1, "p#cheer", 1, 1, 0, n(t, "vs 見本高校").build(), UserHandle.getUserHandleForUid(0), System.currentTimeMillis());
        assertTrue(l.swap(a)); assertTrue(l.swap(a));
        List<Notification> all = shadowOf(c.getSystemService(NotificationManager.class)).getAllNotifications();
        assertEquals(1, all.size()); assertEquals("cheer1", all.get(0).getChannelId()); assertEquals(t, all.get(0).extras.getString("android.title"));
        assertNull(Cheer.fromPage("com.android.chrome", "p#https://other.example#0x", n(t, "x").build()));
        assertNotNull(Cheer.fromPage("com.android.chrome", "p#https://akihito-sketch.github.io#0cheer", n(t, "x").build()));
        assertNull(Cheer.fromPage("org.chromium.webapk.a1", "t", n("ほかの知らせ", "x").build()));
        assertNull(Cheer.fromPage("com.example.mail", "t", n(t, "x").build()));
    }
    MainActivity open(String url) {
        Uri u = new Uri.Builder().scheme("shiailine").authority("setup").appendQueryParameter("u", url).appendQueryParameter("k", "KEY").appendQueryParameter("g", G).build();
        return Robolectric.buildActivity(MainActivity.class, new Intent(Intent.ACTION_VIEW, u)).setup().get();
    }
}
