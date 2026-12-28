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
    MainActivity open(String url) {
        Uri u = new Uri.Builder().scheme("shiailine").authority("setup").appendQueryParameter("u", url).appendQueryParameter("k", "KEY").appendQueryParameter("g", G).build();
        return Robolectric.buildActivity(MainActivity.class, new Intent(Intent.ACTION_VIEW, u)).setup().get();
    }
}
