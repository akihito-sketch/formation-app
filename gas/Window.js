// 窓口。画面(GitHub Pages)の代わりに、スプシを読み書きするだけ。判定や集計は画面側(app/)にあるので、ふだんは貼り直さなくてよい。
//
// 同じコードを2つデプロイする。
//  1. ログイン用: 実行=アクセスしているユーザー → 開いた人のメールアドレスを確かめ、署名した通行証を渡す
//  2. データ用  : 実行=自分、アクセス=全員     → 合言葉が合った人か、スプシの共有に入っている人だけが読み書きできる
// 名前の末尾が _ でない関数は外から呼べるので、doGet と doPost のほかに増やさない。

var RETURN_ = 'https://akihito-sketch.github.io/formation-app/';
var DAYS_ = 90;
var HIDDEN_ = ['個人記録', '出場履歴', '設定', 'LINE履歴', 'LINE通知'];   // 閲覧者には渡さないシート
var SEED_ = null;   // 最初に1回だけ入れる記録。公開リポジトリには書かない

function doGet() {
  // データ用の窓口を他人が開いても、active が空か別人になるので、通行証は出ない
  var email = clean_(Session.getActiveUser().getEmail());
  if (!email || email !== clean_(Session.getEffectiveUser().getEmail())) {
    return ContentService.createTextOutput('窓口は動いています。画面はGitHub Pagesのリンクから開いてください。');
  }
  var pass = sign_(email);
  return HtmlService.createHtmlOutput(
    '<body style="font:16px/1.7 sans-serif;max-width:480px;margin:32px auto;padding:0 16px">' +
    '<p><b>' + esc_(email) + '</b> でログインします</p>' +
    '<p><a target="_top" href="' + RETURN_ + '#t=' + pass + '" style="display:block;background:#c4256a;color:#fff;text-align:center;padding:14px;border-radius:8px;text-decoration:none;font-weight:bold">アプリを開く</a></p>' +
    '<details><summary>ホーム画面のアプリに戻らないとき</summary><p>下の文字を全部コピーして、アプリの「ログインコード」に貼ってください。ほかの人には見せないでください。</p>' +
    '<textarea readonly rows="5" style="width:100%">' + pass + '</textarea></details></body>'
  ).setTitle('ログイン').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  var out;
  if (/^NOTE\n/.test(e.postData.contents)) return ContentService.createTextOutput(note_(e.postData.contents));
  try {
    var req = JSON.parse(e.postData.contents);
    var email = req.fn === 'enter' ? '' : verify_(req.t);
    if (req.fn === 'enter') out = enter_(req.word);
    else if (!email) out = { ok: false, code: 'login', error: 'ログインしてください' };
    else {
      var book = book_();
      var role = roleOf_(book, email);
      if (!role && isWord_(email)) out = { ok: false, code: 'login', error: '合言葉が変わりました。新しい合言葉を入れてください' };
      else if (!role) out = { ok: false, code: 'login', error: email + ' には共有されていません。スプシの「共有」にこのアドレスを追加してもらってください' };
      else if (req.fn === 'load') out = read_(book, role);
      else if (req.fn === 'save') out = save_(book, role, req);
      else if (req.fn === 'noteKey') out = noteKey_(role);
      else if (req.fn === 'setWord') out = setWord_(role, email, req.word);
      else throw new Error('知らない操作です');
    }
  } catch (err) {
    out = { ok: false, error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s) { return String(s || '').trim().toLowerCase(); }
function esc_(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

// ---- 通行証: メールアドレスと期限に署名したもの ----
function secret_() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('SIGN_KEY');
  if (key) return key;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    key = props.getProperty('SIGN_KEY');
    if (!key) props.setProperty('SIGN_KEY', key = Utilities.getUuid() + Utilities.getUuid());
    return key;
  } finally {
    lock.releaseLock();
  }
}

function mac_(body) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret_())).replace(/=+$/, '');
}

function sign_(email, until) {
  var body = Utilities.base64EncodeWebSafe(email + '|' + (until || Date.now() + DAYS_ * 86400000)).replace(/=+$/, '');
  return body + '.' + mac_(body);
}

function verify_(pass) {
  var p = typeof pass === 'string' ? pass.trim().split('.') : [];
  if (p.length !== 2 || !p[0] || mac_(p[0]) !== p[1]) return '';
  var body = p[0];
  while (body.length % 4) body += '=';
  var v = Utilities.newBlob(Utilities.base64DecodeWebSafe(body)).getDataAsString().split('|');
  return Number(v[1]) > Date.now() ? v[0] : '';
}

// ---- 合言葉: 長さは自由。変えると、前の合言葉で入った端末はすべて入り直しになる ----
function isWord_(who) { return who.indexOf('word:') === 0; }
function wordMac_(word) {
  // 全角と半角、大文字と小文字、前後の空白の違いでは外さない
  return mac_('word|' + String(word || '').normalize('NFKC').trim().toLowerCase());
}

function setWord_(role, email, word) {
  if (role !== 'edit' || isWord_(email)) throw new Error('合言葉は、Googleでログインした端末で変えてください');
  if (!String(word || '').trim()) throw new Error('合言葉を入れてください');
  PropertiesService.getScriptProperties().setProperty('WORD', wordMac_(word)).setProperty('WORD_ID', Utilities.getUuid()).deleteProperty('WORD_MISS');
  return { ok: true };
}

// 短い合言葉でも総当たりされないよう、10回まちがえるごとに待ち時間を延ばす(10分から最長1日)。入れている端末には影響しない
function enter_(word) {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!props.getProperty('WORD')) return { ok: false, error: '合言葉がまだ決まっていません。Googleでログインした端末で決めてください' };
    var miss = (props.getProperty('WORD_MISS') || '0|0').split('|').map(Number);
    if (miss[1] > Date.now()) return { ok: false, error: 'まちがいが続いたので止めています。' + Math.ceil((miss[1] - Date.now()) / 60000) + '分後にやり直してください' };
    if (wordMac_(word) !== props.getProperty('WORD')) {
      var n = miss[0] + 1;
      props.setProperty('WORD_MISS', n + '|' + (n % 10 ? 0 : Date.now() + Math.min(1440, 10 * Math.pow(2, n / 10 - 1)) * 60000));
      return { ok: false, error: '合言葉が違います' };
    }
    if (miss[0]) props.deleteProperty('WORD_MISS');
    return { ok: true, pass: sign_('word:' + props.getProperty('WORD_ID'), 9999999999999) };
  } finally {
    lock.releaseLock();
  }
}

// ---- LINEの通知: スマホの MacroDroid が、決めたグループの通知だけを送ってくる ----
// この鍵では「LINE通知」シートに足すことだけができ、読むことはできない
function noteKey_(role) {
  if (role !== 'edit') throw new Error('見るだけの人は設定できません');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('NOTE_ID')) props.setProperty('NOTE_ID', Utilities.getUuid());
  return { ok: true, key: sign_('note:' + props.getProperty('NOTE_ID'), 9999999999999) };
}

// 返事が OK でなければ、スマホがその文を知らせる。文面は改行も「"」もそのまま届くので、JSONにはしない
function note_(body) {
  try {
    var id = PropertiesService.getScriptProperties().getProperty('NOTE_ID');
    var part = {}, name = '';
    body.slice(0, 20000).replace(/\r\n?/g, '\n').split('\n').slice(1).forEach(function (l) {
      var m = l.match(/^@@(key|title|text|big|lines|end)$/);
      if (m) { name = m[1]; part[name] = []; } else if (name) part[name].push(l);
    });
    var get = function (k) { var t = (part[k] || []).join('\n').trim(); return /^[{\[]not[a-z_]*[}\]]$/.test(t) ? '' : t; };
    if (!id || verify_(get('key')) !== 'note:' + id) return '設定が古くなっています。アプリで設定ファイルを作り直してください';
    var text = get('text'), big = get('big'), title = get('title');
    if (!text && !big) text = get('lines').split('\n').pop();
    if (big.length > text.length && (!text || cut_(text) || big.indexOf(text.slice(0, 15)) >= 0)) text = big;
    if (!text) return '試しの送信が届きました。設定は大丈夫です';
    var flat = text.normalize('NFKC');
    var run = /(^|\D)\d{1,2}([\s.,、。・]+\d{1,2}){2,}(?!\d)/.test(flat);
    var game = run || /(^|[^a-z])vs|🆚|得点|ゴール|失点|前半|後半|本目|試合終了|スタメン|(^|[^a-z])(in|out)[^a-z]*\d|(イン|アウト)\s*\d/i.test(flat);
    if (/https?:/.test(flat) || flat.length > 600 || (!game && !(flat.length <= 30 && /(^|\D)\d{1,2}(\D|$)/.test(flat)))) return 'OK';   // 試合以外の連絡は残さない
    var cut = cut_(flat), few = few_(flat);
    var now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
    var lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      var book = book_(), sheet = book.getSheetByName('LINE通知');
      if (!sheet) { sheet = book.insertSheet('LINE通知'); sheet.getRange(1, 1, 1, 4).setValues([['受信日時', 'グループ', '文面', '状態']]); }
      var had = sheet.getDataRange().getDisplayValues(), at = Date.parse(now.replace(' ', 'T') + 'Z');
      if (had.length > 3000) return '通知がたまりすぎています。アプリを開いてください';
      // 同じ通知が出し直されただけなら、足さない
      if (had.slice(-10).some(function (r) { return r[1] === title && r[2] === text && at - Date.parse(r[0].replace(' ', 'T') + 'Z') < 60000; })) return 'OK';
      var row = had.length + 1;
      if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
      var range = sheet.getRange(row, 1, 1, 4);
      range.setNumberFormat('@');
      range.setValues([[now, title.slice(0, 200), text, cut ? '途中' : '']].map(function (r) { return r.map(function (c) { return /^[=+]/.test(c) ? "'" + c : c; }); }));
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    if (cut) return '連絡が途中で切れています。LINEの文をアプリに貼ってください';
    return few ? 'メンバーが' + few + '人しか読めませんでした。LINEの文を確かめてください' : 'OK';
  } catch (err) {
    return '保存できませんでした。LINEの文をアプリに貼ってください(' + err.message + ')';
  }
}

function cut_(t) { return /(…|\.{3,})\s*$/.test(t); }
// 背番号が並ぶ行を数え、7人以上11人未満ならその人数を返す
function few_(t) {
  var n = 0, all = 0;
  t.split('\n').forEach(function (l) {
    var p = l.replace(/\d{1,2}:\d{2}/g, ' ').replace(/^\D+/, '').split(/[\s.,、。・]+/).filter(String), k = p.filter(function (x) { return /^\d{1,2}\D{0,3}$/.test(x); }).length;
    if (k * 2 > p.length && k > 1) { n += k; all += p.length; }
  });
  return n >= 7 && all < 11 ? all : 0;
}

// ---- スプシ ----
function book_() {
  var v = (PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '').trim();
  var m = v.match(/\/d\/([\w-]+)/);
  if (!v) throw new Error('スクリプト プロパティに SPREADSHEET_ID がありません');
  return SpreadsheetApp.openById(m ? m[1] : v);
}

// 共有を外すと、次の操作から入れなくなる。「リンクを知っている全員」は数えない。
function roleOf_(book, email) {
  if (isWord_(email)) return email === 'word:' + PropertiesService.getScriptProperties().getProperty('WORD_ID') ? 'edit' : '';
  var has = function (users) { return users.some(function (u) { return clean_(u.getEmail()) === email; }); };
  var owner = book.getOwner();
  if ((owner && has([owner])) || has(book.getEditors())) return 'edit';
  return has(book.getViewers()) ? 'view' : '';
}

function read_(book, role) {
  var sheets = {};
  book.getSheets().forEach(function (s) { sheets[s.getName()] = s.getDataRange().getDisplayValues(); });
  var rev = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(sheets), Utilities.Charset.UTF_8));
  if (role !== 'edit') HIDDEN_.forEach(function (n) { delete sheets[n]; });
  var out = { ok: true, role: role, title: book.getName(), sheets: sheets, rev: rev };
  if (role === 'edit' && SEED_ && !PropertiesService.getScriptProperties().getProperty('SEEDED')) out.seed = SEED_;
  return out;
}

// ops は順に ['sheet', 名前] / ['set', 名前, 行, 列, 値の表] / ['del', 名前, 行, 行数]。
// rev が合わなければ、ほかの人が先に変えているので何もしない。
function save_(book, role, req) {
  if (role !== 'edit') throw new Error('見るだけの人は変更できません');
  var ops = req.ops;
  if (!Array.isArray(ops) || !ops.every(okOp_)) throw new Error('保存の内容が正しくありません');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('ほかの人が保存中です。少し待ってやり直してください');
  try {
    var now = read_(book, role);
    if (now.rev !== req.rev) { now.ok = false; now.code = 'stale'; now.error = 'ほかの人が先に変えています'; return now; }
    ops.forEach(function (op) {
      if (op[0] === 'sheet') {
        if (!book.getSheetByName(op[1])) book.insertSheet(op[1]).setFrozenRows(1);
        return;
      }
      var sheet = book.getSheetByName(op[1]);
      if (op[0] === 'del') { sheet.deleteRows(op[2], op[3]); return; }
      var rows = op[4];
      var lastRow = op[2] + rows.length - 1;
      var lastCol = op[3] + rows[0].length - 1;
      if (lastRow > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), lastRow - sheet.getMaxRows());
      if (lastCol > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), lastCol - sheet.getMaxColumns());
      var range = sheet.getRange(op[2], op[3], rows.length, rows[0].length);
      range.setNumberFormat('@');   // 「0-0」などが日付に変わらないようにする
      range.setValues(rows);
    });
    SpreadsheetApp.flush();
    if (req.seeded) PropertiesService.getScriptProperties().setProperty('SEEDED', '1');
    return read_(book, role);
  } finally {
    lock.releaseLock();
  }
}

function okOp_(op) {
  var n = function (x) { return typeof x === 'number' && x >= 1 && x <= 20000 && x % 1 === 0; };
  if (!Array.isArray(op) || typeof op[1] !== 'string' || !op[1]) return false;
  if (op[0] === 'sheet') return op[1].length <= 50;
  if (op[0] === 'del') return n(op[2]) && op[2] > 1 && n(op[3]);
  return op[0] === 'set' && n(op[2]) && n(op[3]) && Array.isArray(op[4]) && op[4].length > 0 && op[4].every(function (r) {
    return Array.isArray(r) && r.length > 0 && r.length === op[4][0].length && r.every(function (c) { return typeof c === 'string' && !/^[=+]/.test(c); });
  });
}
