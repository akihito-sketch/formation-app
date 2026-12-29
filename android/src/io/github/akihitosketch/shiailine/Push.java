package io.github.akihitosketch.shiailine;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.math.BigInteger;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 家族のスマホの記録アプリへ知らせる(Web Push)。受け取る端末の一覧はスプシの「設定」にあり、中身はその端末でしか読めない暗号にして送る。 */
final class Push {
    static final String SHEET = "設定", TO = "PUSH_TO_";
    static final long LIFE = 3600000L;

    interface Net { String load(String url, String body) throws IOException; int push(String url, String auth, byte[] body) throws IOException; }
    static Net net = new Net() {
        @Override public String load(String url, String body) throws IOException { return Post.http(url, body, 30000000); }
        @Override public int push(String url, String auth, byte[] body) throws IOException {
            HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
            try {
                h.setInstanceFollowRedirects(false); h.setConnectTimeout(20000); h.setReadTimeout(20000);
                h.setRequestMethod("POST"); h.setDoOutput(true); h.setFixedLengthStreamingMode(body.length);
                h.setRequestProperty("Authorization", auth); h.setRequestProperty("Content-Encoding", "aes128gcm"); h.setRequestProperty("Content-Type", "application/octet-stream");
                h.setRequestProperty("TTL", "3600"); h.setRequestProperty("Urgency", "high");
                h.getOutputStream().write(body);
                return h.getResponseCode();
            } finally { h.disconnect(); }
        }
    };

    static String b64(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
    static byte[] un64(String s) { return Base64.getUrlDecoder().decode(s.replace("=", "").replace('+', '-').replace('/', '_')); }

    /** 送り先は、ブラウザの通知の配達所だけ */
    static boolean goodPlace(String u) { return u != null && u.matches("https://(fcm\\.googleapis\\.com|[a-z0-9.-]+\\.push\\.services\\.mozilla\\.com|web\\.push\\.apple\\.com|[a-z0-9.-]+\\.notify\\.windows\\.com)/[\\x21-\\x7e]+"); }

    // ---- 送る側の鍵。つなぎ直しても変えない(変えると、家族の登録がやり直しになる)。秘密の側はこの端末から出さない ----
    static SharedPreferences keys(Context c) { return c.getSharedPreferences("push", Context.MODE_PRIVATE); }
    static synchronized String publicKey(Context c) throws GeneralSecurityException {
        SharedPreferences s = keys(c);
        if (s.getString("pub", "").isEmpty()) {
            KeyPair k = pair();
            s.edit().putString("pub", b64(raw((ECPublicKey) k.getPublic()))).putString("priv", b64(k.getPrivate().getEncoded())).commit();
        }
        return s.getString("pub", "");
    }
    static KeyPair pair() throws GeneralSecurityException {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"), new SecureRandom());
        return g.generateKeyPair();
    }
    static byte[] fit(BigInteger v) { byte[] b = v.toByteArray(), o = new byte[32]; int n = Math.min(32, b.length); System.arraycopy(b, b.length - n, o, 32 - n, n); return o; }
    static byte[] join(byte[]... all) { int n = 0; for (byte[] b : all) n += b.length; byte[] o = new byte[n]; n = 0; for (byte[] b : all) { System.arraycopy(b, 0, o, n, b.length); n += b.length; } return o; }
    static byte[] raw(ECPublicKey k) { return join(new byte[] { 4 }, fit(k.getW().getAffineX()), fit(k.getW().getAffineY())); }

    /** 送り主の証明(VAPID) */
    static String auth(Context c, String endpoint, long now) throws GeneralSecurityException, IOException {
        URL u = new URL(endpoint);
        String pub = publicKey(c), body = b64("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8)) + "."
            + b64(("{\"aud\":\"https://" + u.getHost() + "\",\"exp\":" + (now / 1000 + 43200) + ",\"sub\":\"" + Post.PAGE + "\"}").getBytes(StandardCharsets.UTF_8));
        PrivateKey k = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(un64(keys(c).getString("priv", ""))));
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initSign(k); s.update(body.getBytes(StandardCharsets.UTF_8));
        byte[] d = s.sign();                                  // 30 長さ 02 長さ r 02 長さ s
        int at = 4, n = d[3];
        byte[] r = Arrays.copyOfRange(d, at, at + n); at += n + 2;
        byte[] t = Arrays.copyOfRange(d, at, at + d[at - 1]);
        return "vapid t=" + body + "." + b64(join(fit(new BigInteger(1, r)), fit(new BigInteger(1, t)))) + ", k=" + pub;
    }

    private static byte[] mac(byte[] key, byte[] data) throws GeneralSecurityException { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(data); }
    private static byte[] ascii(String s) { return s.getBytes(StandardCharsets.US_ASCII); }

    /** RFC 8291(aes128gcm)の暗号 */
    static byte[] seal(byte[] theirs, byte[] secret, byte[] text) throws GeneralSecurityException {
        if (theirs.length != 65 || theirs[0] != 4 || secret.length != 16) throw new GeneralSecurityException("key");
        KeyPair mine = pair();
        byte[] pub = raw((ECPublicKey) mine.getPublic()), salt = new byte[16], one = { 1 };
        new SecureRandom().nextBytes(salt);
        ECParameterSpec curve = ((ECPublicKey) mine.getPublic()).getParams();
        ECPoint w = new ECPoint(new BigInteger(1, Arrays.copyOfRange(theirs, 1, 33)), new BigInteger(1, Arrays.copyOfRange(theirs, 33, 65)));
        KeyAgreement a = KeyAgreement.getInstance("ECDH");
        a.init(mine.getPrivate()); a.doPhase(KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(w, curve)), true);
        byte[] ikm = mac(mac(secret, a.generateSecret()), join(ascii("WebPush: info\0"), theirs, pub, one)), prk = mac(salt, ikm);
        byte[] key = Arrays.copyOf(mac(prk, join(ascii("Content-Encoding: aes128gcm\0"), one)), 16), nonce = Arrays.copyOf(mac(prk, join(ascii("Content-Encoding: nonce\0"), one)), 12);
        Cipher g = Cipher.getInstance("AES/GCM/NoPadding");
        g.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
        return join(salt, new byte[] { 0, 0, 16, 0, 65 }, pub, g.doFinal(join(text, new byte[] { 2 })));
    }

    // ---- スプシの「設定」 ----
    private static JSONObject load(SharedPreferences s) throws IOException, JSONException {
        JSONObject r = new JSONObject(net.load(s.getString("url", ""), new JSONObject().put("t", s.getString("pass", "")).put("fn", "load").toString()));
        if (!r.optBoolean("ok")) throw new Refused("login".equals(r.optString("code")) ? "つなぎ直しが必要です。記録アプリの「取込」から「つなぐ」を押してください" : r.optString("error"));
        return r;
    }
    private static final class Refused extends IOException { Refused(String m) { super(m); } }
    private static JSONArray rows(JSONObject r) { JSONObject all = r.optJSONObject("sheets"); JSONArray a = all == null ? null : all.optJSONArray(SHEET); return a == null ? new JSONArray() : a; }
    private static JSONArray op(int row, int col, String... v) { JSONArray line = new JSONArray(); for (String x : v) line.put(x); return new JSONArray().put("set").put(SHEET).put(row).put(col).put(new JSONArray().put(line)); }
    private static boolean save(SharedPreferences s, JSONObject r, JSONArray ops) throws IOException, JSONException {
        return new JSONObject(net.load(s.getString("url", ""), new JSONObject().put("t", s.getString("pass", "")).put("fn", "save").put("rev", r.optString("rev")).put("ops", ops).toString())).optBoolean("ok");
    }

    /** 家族のスマホが登録に使う公開鍵を、スプシに書く。書けたら true */
    static synchronized boolean announce(Context c) {
        SharedPreferences s = Post.store(c);
        if (s.getString("pass", "").isEmpty()) return false;
        try {
            String want = new JSONObject().put("key", publicKey(c)).toString();
            for (int i = 0; i < 4; i++) {
                JSONObject r = load(s);
                JSONArray a = rows(r);
                int row = a.length() + 1;
                String had = null;
                for (int k = 1; k < a.length(); k++) if ("PUSH".equals(a.getJSONArray(k).optString(0))) { row = k + 1; had = a.getJSONArray(k).optString(1); }
                if (a.length() == 0) return false;
                if (want.equals(had) || save(s, r, new JSONArray().put(op(row, 1, "PUSH", want)))) { s.edit().putBoolean("told", true).putString("family", "").commit(); return true; }
            }
        } catch (IOException | JSONException | GeneralSecurityException e) { s.edit().putString("family", e instanceof Refused ? e.getMessage() : "家族へのお知らせの準備がまだです。電波のよい所で、このアプリを開き直してください").commit(); }
        return false;
    }

    /** 知らせる文を預かる。届くまで、1時間はやり直す */
    static void later(Context c, String title, String text) {
        SharedPreferences s = Post.store(c);
        if (s.getString("pass", "").isEmpty()) return;
        try { s.edit().putString("news", new JSONObject().put("t", title).put("b", text).put("at", System.currentTimeMillis()).toString()).remove("newsDone").commit(); } catch (JSONException e) { /* 起きない */ }
    }

    /** 預かっている文を全部の端末に送る。送り直しが要るときだけ false */
    static synchronized boolean flush(Context c) {
        SharedPreferences s = Post.store(c);
        String news = s.getString("news", "");
        if (news.isEmpty()) return true;
        try {
            JSONObject n = new JSONObject(news);
            if (System.currentTimeMillis() - n.optLong("at") > LIFE) { s.edit().remove("news").commit(); return true; }
            byte[] text = n.toString().getBytes(StandardCharsets.UTF_8);
            JSONObject r = load(s);
            JSONArray a = rows(r), gone = new JSONArray();
            Set<String> done = new HashSet<>(s.getStringSet("newsDone", new HashSet<String>()));
            boolean again = false;
            int sent = 0;
            for (int k = 1; k < a.length(); k++) {
                String id = a.getJSONArray(k).optString(0), v = a.getJSONArray(k).optString(1);
                if (!id.startsWith(TO) || v.isEmpty() || done.contains(id)) continue;
                try {
                    JSONObject to = new JSONObject(v);
                    String place = to.optString("endpoint");
                    int code = goodPlace(place) ? net.push(place, auth(c, place, System.currentTimeMillis()), seal(un64(to.optString("p256dh")), un64(to.optString("auth")), text)) : 410;
                    if (code == 404 || code == 410) gone.put(op(k + 1, 2, ""));       // もう使われていない端末
                    else if (code == 429 || code >= 500) { again = true; continue; }
                    else if (code >= 300) { s.edit().putString("family", "届かない家族のスマホがあります(" + code + ")。そのスマホで記録アプリを開いてください").commit(); }
                    else sent++;
                    done.add(id);
                } catch (JSONException | GeneralSecurityException | IllegalArgumentException e) { gone.put(op(k + 1, 2, "")); done.add(id); }
                catch (IOException e) { again = true; }
            }
            s.edit().putStringSet("newsDone", done).putInt("sent", sent).commit();
            if (gone.length() > 0) try { save(s, r, gone); } catch (IOException e) { /* 次に送るときに片付ける */ }
            if (again) return false;
            if (news.equals(s.getString("news", ""))) s.edit().remove("news").remove("newsDone").commit();
            return true;
        } catch (Refused e) { s.edit().remove("news").putString("family", e.getMessage()).commit(); Post.tell(c, "家族へのお知らせを送れませんでした。" + e.getMessage()); return true; }
        catch (IOException e) { return false; }
        catch (JSONException e) { s.edit().remove("news").commit(); return true; }
    }

    private Push() {}
}
