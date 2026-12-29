package io.github.akihitosketch.shiailine;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 許可と設定の画面。上から順に押せば終わる。 */
public class MainActivity extends Activity {
    static final int PINK = Color.rgb(196, 37, 106), INK = Color.rgb(43, 26, 34), SUB = Color.rgb(110, 90, 100);
    private LinearLayout page;
    private boolean testing;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(PINK);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.rgb(253, 243, 247));
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(18), dp(18), dp(18), dp(40));
        scroll.addView(page);
        setContentView(scroll);
        if (b == null) setup(getIntent());
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); setup(i); }
    @Override protected void onResume() { super.onResume(); draw(); if (Post.ready(this)) Post.flushSoon(this); }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { draw(); }

    /** 記録アプリの「つなぐ」から開かれたとき。中身を見せて、OKで決める */
    void setup(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !"shiailine".equals(u.getScheme())) return;
        final String url = u.getQueryParameter("u"), key = u.getQueryParameter("k"), group = u.getQueryParameter("g"), no = part(u, "n"), name = part(u, "w"), cups = part(u, "c");
        setIntent(new Intent());
        if (!Post.goodUrl(url) || key == null || key.isEmpty() || Note.flat(group).length() < 2) {
            new AlertDialog.Builder(this).setMessage("設定を読めませんでした。記録アプリの「取込」から、もう一度「つなぐ」を押してください").setPositiveButton("閉じる", null).show();
            return;
        }
        new AlertDialog.Builder(this).setTitle("この設定でつなぎますか?")
            .setMessage("送る通知\nLINEの「" + group.trim() + "」だけ\n\n送り先\n試合記録のスプシ\n\n" + (name.isEmpty() ? "" : "出場のお知らせ\n" + name + "さん(" + no + "番)\n\n") + "記録アプリの「つなぐ」を自分で押したときだけ、OKを押してください。")
            .setNegativeButton("やめる", null)
            .setPositiveButton("OK", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) {
                Post.store(MainActivity.this).edit().clear().putString("url", url).putString("key", key).putString("group", group.trim()).putString("no", no).putString("name", name).putString("cups", cups).commit();
                draw();
            } }).show();
    }

    private static String part(Uri u, String key) { String v = u.getQueryParameter(key); return v == null ? "" : v.trim(); }

    boolean canRead() {
        String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(getPackageName() + "/");
    }
    boolean canTell() { return getSystemService(NotificationManager.class).areNotificationsEnabled(); }
    boolean free() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }

    void draw() {
        final SharedPreferences s = Post.store(this);
        page.removeAllViews();
        text("試合の通知係", 24, INK, true);
        boolean all = canRead() && canTell() && free() && Post.ready(this);
        text(all ? "✓ 準備は全部終わっています。この画面は閉じて大丈夫です。" : "上から順に押してください。✓が全部付いたら終わりです。", 15, all ? Color.rgb(10, 122, 60) : SUB, all);

        step(canRead(), "1. 通知を読む許可", "LINEの保護者会の通知だけを使います。ほかの通知は送りません。", "許可の画面を開く", new Runnable() { @Override public void run() { openListener(); } });
        if (!canRead()) {
            text("「制限付き設定」と出て押せないときは、下を押し、右上の「︙」→「制限付き設定を許可」を選んでから、もう一度上を押してください。", 13, SUB, false);
            button("アプリ情報を開く", false, new Runnable() { @Override public void run() { openInfo(); } });
        }
        step(canTell(), "2. お知らせを出す許可", "試合に出るときと、読めない連絡があったときに、お知らせします。", "許可する", new Runnable() { @Override public void run() {
            if (Build.VERSION.SDK_INT >= 33 && !shouldAskElsewhere()) requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 1);
            else go(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } });
        step(free(), "3. 電池の制限を外す", "スマホに途中で止められないようにします。", "許可する", new Runnable() { @Override public void run() {
            go(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
        } });
        step(Post.ready(this), "4. 記録アプリとつなぐ", Post.ready(this) ? "読むグループ: " + s.getString("group", "") : "記録アプリの「取込」→「LINEの通知を自動で受け取る」→「つなぐ」を押します。", "記録アプリを開く", new Runnable() { @Override public void run() {
            go(new Intent(Intent.ACTION_VIEW, Uri.parse(Post.PAGE)));
        } });

        if (!Post.ready(this)) return;
        text("動きの確認", 18, INK, true);
        button(testing ? "送信中…" : "試し送信", true, new Runnable() { @Override public void run() { test(); } });
        final String name = s.getString("name", "");
        if (!name.isEmpty()) button("出場のお知らせを試す(歓声が鳴ります)", false, new Runnable() { @Override public void run() { Cheer.show(MainActivity.this, "🎉 " + name + "さんが試合出場します！", "これは試しのお知らせです"); } });
        long at = s.getLong("lastAt", 0);
        text(at == 0 ? "まだ何も送っていません" : new SimpleDateFormat("M/d H:mm", Locale.JAPAN).format(new Date(at)) + "  " + s.getString("last", ""), 15, INK, false);
        text("受け取ったLINEの通知: 保護者会 " + s.getInt("hit", 0) + "件、ほか " + s.getInt("other", 0) + "件(送っていません)", 13, SUB, false);
    }

    /** 前に断られていると許可の窓が出ないので、設定の画面を開く */
    private boolean shouldAskElsewhere() {
        SharedPreferences p = getSharedPreferences("ui", MODE_PRIVATE);
        boolean asked = p.getBoolean("asked", false) && !shouldShowRequestPermissionRationale("android.permission.POST_NOTIFICATIONS");
        p.edit().putBoolean("asked", true).apply();
        return asked;
    }

    void test() {
        if (testing) return;
        testing = true; draw();
        final SharedPreferences s = Post.store(this);
        new Thread(new Runnable() { @Override public void run() {
            String r;
            try { r = Post.sender.send(s.getString("url", ""), Note.body(s.getString("key", ""), s.getString("group", ""), "", "", "")); }
            catch (IOException e) { r = "送れませんでした。電波を確かめて、もう一度押してください"; }
            s.edit().putString("last", r).putLong("lastAt", System.currentTimeMillis()).commit();
            runOnUiThread(new Runnable() { @Override public void run() { testing = false; draw(); } });
        } }).start();
    }

    private void openListener() {
        if (Build.VERSION.SDK_INT >= 30) try {
            startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new android.content.ComponentName(this, LineListener.class).flattenToString()));
            return;
        } catch (ActivityNotFoundException | SecurityException e) { /* 一覧のほうを開く */ }
        go(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
    }
    private void openInfo() { go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
    private void go(Intent i) { try { startActivity(i); } catch (ActivityNotFoundException e) { if (!Settings.ACTION_APPLICATION_DETAILS_SETTINGS.equals(i.getAction())) openInfo(); } }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private void step(boolean ok, String title, String note, String label, Runnable run) {
        text((ok ? "✓ " : "") + title, 18, ok ? Color.rgb(10, 122, 60) : INK, true);
        text(note, 14, SUB, false);
        if (!ok) button(label, true, run);
    }
    private void text(String t, int size, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(t); v.setTextSize(size); v.setTextColor(color); v.setPadding(0, dp(size > 16 ? 20 : 6), 0, 0);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        page.addView(v);
    }
    private void button(String t, boolean main, final Runnable run) {
        Button v = new Button(this);
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(10)); g.setColor(main ? PINK : Color.WHITE);
        if (!main) g.setStroke(dp(1), Color.rgb(230, 205, 216));
        v.setBackground(g); v.setText(t); v.setAllCaps(false); v.setTextSize(17); v.setTextColor(main ? Color.WHITE : INK); v.setMinHeight(dp(52));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(10);
        v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View w) { run.run(); } });
        page.addView(v, p);
    }
}
