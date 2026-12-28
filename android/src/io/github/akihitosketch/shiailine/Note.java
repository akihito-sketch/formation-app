package io.github.akihitosketch.shiailine;

import android.app.Notification;
import android.os.Bundle;
import android.os.Parcelable;
import java.text.Normalizer;

/** 通知から、グループ名が合うかを見て、送る文を取り出す。 */
final class Note {
    final String who, text, big;

    private Note(String who, String text, String big) { this.who = who; this.text = text; this.big = big; }

    static String flat(String s) {
        return s == null ? "" : Normalizer.normalize(s, Normalizer.Form.NFKC).replaceAll("[\\s\\u3000\\p{Cf}]", "").toLowerCase();
    }

    private static String str(Bundle b, String key) {
        CharSequence c = b.getCharSequence(key);
        return c == null ? "" : c.toString().trim();
    }

    /** 題名などにグループ名がある通知だけを返す。ほかのトークの通知は null */
    static Note of(Notification n, String group) {
        Bundle b = n.extras;
        String want = flat(group);
        if (b == null || want.isEmpty()) return null;
        String title = str(b, Notification.EXTRA_TITLE);
        String[] places = { title, str(b, Notification.EXTRA_CONVERSATION_TITLE), str(b, Notification.EXTRA_SUB_TEXT), str(b, Notification.EXTRA_SUMMARY_TEXT) };
        boolean hit = false;
        for (String p : places) if (flat(p).contains(want)) hit = true;
        if (!hit) return null;

        String text = str(b, Notification.EXTRA_TEXT), big = str(b, Notification.EXTRA_BIG_TEXT), who = "";
        // 会話の形の通知は、最後の発言を使う
        Parcelable[] talk = b.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (talk != null && talk.length > 0 && talk[talk.length - 1] instanceof Bundle) {
            Bundle last = (Bundle) talk[talk.length - 1];
            String said = str(last, "text");
            if (text.isEmpty()) text = said; else if (said.length() > big.length()) big = said;
            who = str(last, "sender");
        }
        if (text.isEmpty()) {
            CharSequence[] lines = b.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null && lines.length > 0 && lines[lines.length - 1] != null) text = lines[lines.length - 1].toString().trim();
        }
        if (text.isEmpty()) text = big;
        if (text.isEmpty()) return null;
        // 題名がグループ名でなければ、送った人の名前
        if (who.isEmpty() && !flat(title).contains(want)) who = title;
        return new Note(who.replaceAll("\\s+", " "), text, big);
    }

    /** 窓口に送る形。設定ファイル(MacroDroid)で送っていた形と同じ */
    static String body(String key, String group, String who, String text, String big) {
        String head = who.isEmpty() || text.startsWith(who) ? "" : who + ": ";
        return "NOTE\n@@key\n" + key + "\n@@title\n" + group + "\n@@text\n" + (text.isEmpty() ? "" : head + text) + "\n@@big\n" + (big.isEmpty() ? "" : head + big) + "\n@@lines\n\n@@end";
    }
}
