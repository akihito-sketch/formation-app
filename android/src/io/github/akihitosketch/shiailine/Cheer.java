package io.github.akihitosketch.shiailine;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 注目選手が試合に出ると分かったら、歓声つきで知らせる。1試合に1回だけ。番号と名前は「つなぐ」で受け取る。 */
final class Cheer {
    private static final Pattern VS = Pattern.compile("(?:vs|対戦相手|🆚)[\\s.:]*([^\\s\\d.:][^\\n]{0,24})"), VS_MARK = Pattern.compile("vs|🆚");
    private static final Pattern PART = Pattern.compile("(?<![a-z])(in|out)(?![a-z])|\\d+");
    private static final Pattern NUMBER = Pattern.compile("(?<![\\d:\\-])\\d{1,3}(?![\\d:\\-]|本|分|対|点|人|月|日|年|回|位)");
    private static final long SAME = 100 * 60000L;

    static String plain(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFKC).toLowerCase().replaceAll("[‐−–ー]", "-").replace("イン", "in").replace("アウト", "out");
    }

    /** 先発などのメンバー。番号が並んだ行だけを見る。7人に満たなければ空 */
    static List<String> lineup(String text) {
        List<String> out = new ArrayList<>();
        for (String line : plain(text).split("\n")) {
            if (Pattern.compile("(?<![a-z])(in|out)(?![a-z])|得点|失点|アシスト|訂正").matcher(line).find()) continue;
            List<String> n = numbers(line);
            if (n.size() >= 5 || line.matches("[\\d\\s.,、・()gk]+")) out.addAll(n);
        }
        return out.size() >= 7 ? out : new ArrayList<String>();
    }

    private static List<String> numbers(String line) {
        List<String> out = new ArrayList<>();
        Matcher m = NUMBER.matcher(line);
        while (m.find()) out.add(String.valueOf(Integer.parseInt(m.group())));
        return out;
    }

    /** 途中から入る番号。「in 5」「5in」「in(改行)5」のどれでもよい */
    static List<String> entering(String text) {
        List<String> out = new ArrayList<>();
        String open = "";
        for (String line : plain(text).split("\n")) {
            Matcher m = PART.matcher(line);
            List<String> wait = new ArrayList<>();
            boolean marked = false;
            while (m.find()) {
                String t = m.group();
                if (!Character.isDigit(t.charAt(0))) {
                    if (!marked && !wait.isEmpty()) { if (t.equals("in")) out.addAll(wait); wait.clear(); open = ""; }   // 番号が先の書き方
                    else open = t;
                    marked = true;
                } else if (t.length() <= 3) {
                    if (marked && !open.isEmpty()) { if (open.equals("in")) out.add(String.valueOf(Integer.parseInt(t))); }
                    else wait.add(String.valueOf(Integer.parseInt(t)));
                }
            }
            if (!marked) {
                if (open.equals("in") && line.matches("[\\d\\s.,、・]+")) out.addAll(wait);
                if (!wait.isEmpty() || !line.trim().isEmpty()) open = "";
            }
        }
        return out;
    }

    /** 「始まり_終わり_その選手の番号_1.2.3」を「|」でつないだ大会の番号表から、その日のものを選ぶ。番号が全部その大会のものなら大会の番号とみる */
    static String numberFor(String usual, String cups, String day, List<String> used) {
        for (String c : cups.split("\\|")) {
            String[] p = c.split("_", -1);
            if (p.length == 4 && p[0].compareTo(day) <= 0 && day.compareTo(p[1]) <= 0 && new HashSet<>(Arrays.asList(p[3].split("\\."))).containsAll(used)) return p[2];
        }
        return usual;
    }

    /** 知らせる文。知らせないときは null */
    static String[] check(SharedPreferences s, String text, long at) {
        String usual = s.getString("no", ""), name = s.getString("name", ""), cups = s.getString("cups", ""), day = Post.day(at);
        if (usual.isEmpty() || name.isEmpty()) return null;
        String flat = plain(text);
        List<String> list = lineup(text), in = entering(text);
        boolean near = at - s.getLong("gameAt", 0) < SAME && day.equals(s.getString("gameDay", ""));
        Matcher v = VS.matcher(flat);
        String foe = v.find() ? v.group(1).trim() : "";
        Matcher raw = Pattern.compile("(?i)(?:vs|ｖｓ|ＶＳ|🆚)[\\s　.:]*([^\\s　\\d.:][^\\n]{0,24})").matcher(text);
        String shown = raw.find() ? raw.group(1).trim() : "";
        SharedPreferences.Editor e = s.edit();
        boolean first = false;
        if (!list.isEmpty()) {
            Set<String> set = new HashSet<>(list);
            String key = new java.util.TreeSet<>(set).toString();
            // 「後半」「2本目」のメンバーと、同じ並びの送り直しは、前と同じ試合
            boolean later = Pattern.compile("後半|[2-9]本目").matcher(flat).find() || (key.equals(s.getString("gameList", "")) && at - s.getLong("gameAt", 0) < 20 * 60000L) || (!VS_MARK.matcher(flat).find() && !flat.contains("trm"));
            first = !(near && later);
            if (first) e.putBoolean("cheered", false).putString("gameFoe", "");
            e.putLong("gameAt", at).putString("gameDay", day).putString("gameList", key).putString("gameNo", numberFor(usual, cups, day, list));
        }
        if (!foe.isEmpty()) e.putString("gameFoe", (shown.isEmpty() ? foe : shown).replaceAll("[\\s　]+(前半|後半|TRM|試合開始|[0-9]本目).*$", ""));
        e.commit();
        if (s.getBoolean("cheered", false) && near && !first) return null;
        String no = !list.isEmpty() || near ? s.getString("gameNo", usual) : numberFor(usual, cups, day, in);
        if (no.isEmpty() || !(list.contains(no) || in.contains(no))) return null;
        if (list.isEmpty() && !near) s.edit().putLong("gameAt", at).putString("gameDay", day).putString("gameNo", no).putString("gameList", "").commit();
        s.edit().putBoolean("cheered", true).commit();
        String against = s.getString("gameFoe", "");
        return new String[] { "🎉 " + name + "さんが" + (first || (list.contains(no) && !near) ? "試合出場します！" : "途中から出場します！"), against.isEmpty() ? "試合の連絡が届きました" : "vs " + against };
    }

    static void look(Context c, Note n, long at) {
        if (System.currentTimeMillis() - at > 3600000L) return;   // 古い通知では鳴らさない
        String[] t = check(Post.store(c), n.big.length() > n.text.length() ? n.big : n.text, at);
        if (t == null) return;
        ring(c, t[0], t[1]);
        Push.later(c, t[0], t[1]);
    }

    /** 同じ知らせで2度は鳴らさない */
    static boolean ring(Context c, String title, String text) {
        SharedPreferences s = Push.keys(c);
        String mark = title + "\n" + text;
        long now = System.currentTimeMillis();
        if (mark.equals(s.getString("rang", "")) && Math.abs(now - s.getLong("rangAt", 0)) < SAME) return false;
        s.edit().putString("rang", mark).putLong("rangAt", now).commit();
        show(c, title, text);
        return true;
    }

    /** 記録アプリ(ブラウザ)が出した出場の通知なら、{題名, 本文}。家族のスマホでは、これを歓声つきに差し替える */
    static String[] fromPage(String pkg, String tag, Notification n) {
        boolean app = pkg.startsWith("org.chromium.webapk."), web = pkg.equals("com.android.chrome") || pkg.equals("com.sec.android.app.sbrowser") || pkg.equals("com.microsoft.emmx");
        if (!app && !web || n.extras == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return null;
        CharSequence t = n.extras.getCharSequence(Notification.EXTRA_TITLE), b = n.extras.getCharSequence(Notification.EXTRA_TEXT), sub = n.extras.getCharSequence(Notification.EXTRA_SUB_TEXT);
        String title = t == null ? "" : t.toString(), site = Uri.parse(Post.PAGE).getHost();
        if (!title.startsWith("🎉 ") || !title.contains("出場") || !(app || (tag + " " + sub).contains(site))) return null;
        return new String[] { title, b == null ? "" : b.toString() };
    }

    static void show(Context c, String title, String text) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel("cheer1", "試合出場のお知らせ(歓声)", NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/raw/cheer"), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        ch.enableVibration(true);
        m.createNotificationChannel(ch);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(Post.PAGE)), PendingIntent.FLAG_IMMUTABLE);
        m.notify("cheer", 1, new Notification.Builder(c, "cheer1").setSmallIcon(R.drawable.bell).setColor(MainActivity.PINK).setContentTitle(title)
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build());
    }

    private Cheer() {}
}
