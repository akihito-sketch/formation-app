// 窓口。画面(GitHub Pages)の代わりに、スプシを読み書きするだけ。判定や集計は画面側(app/)にあるので、ふだんは貼り直さなくてよい。
//
// 同じコードを2つデプロイする。
//  1. ログイン用: 実行=アクセスしているユーザー → 開いた人のメールアドレスを確かめ、署名した通行証を渡す
//  2. データ用  : 実行=自分、アクセス=全員     → 通行証の人がスプシの共有に入っているときだけ読み書きする
// 名前の末尾が _ でない関数は外から呼べるので、doGet と doPost のほかに増やさない。

var RETURN_ = 'https://akihito-sketch.github.io/formation-app/';
var DAYS_ = 90;
var HIDDEN_ = ['個人記録', '出場履歴', '設定'];   // 閲覧者には渡さないシート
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
    '<p><a target="_top" href="' + RETURN_ + '#t=' + pass + '" style="display:block;background:#14613a;color:#fff;text-align:center;padding:14px;border-radius:8px;text-decoration:none;font-weight:bold">アプリを開く</a></p>' +
    '<details><summary>ホーム画面のアプリに戻らないとき</summary><p>下の文字を全部コピーして、アプリの「ログインコード」に貼ってください。ほかの人には見せないでください。</p>' +
    '<textarea readonly rows="5" style="width:100%">' + pass + '</textarea></details></body>'
  ).setTitle('ログイン').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var email = verify_(req.t);
    if (!email) out = { ok: false, code: 'login', error: 'ログインしてください' };
    else {
      var book = book_();
      var role = roleOf_(book, email);
      if (!role) out = { ok: false, code: 'login', error: email + ' には共有されていません。スプシの「共有」にこのアドレスを追加してもらってください' };
      else if (req.fn === 'load') out = read_(book, role);
      else if (req.fn === 'save') out = save_(book, role, req);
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

function sign_(email) {
  var body = Utilities.base64EncodeWebSafe(email + '|' + (Date.now() + DAYS_ * 86400000)).replace(/=+$/, '');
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

// ---- スプシ ----
function book_() {
  var v = (PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '').trim();
  var m = v.match(/\/d\/([\w-]+)/);
  if (!v) throw new Error('スクリプト プロパティに SPREADSHEET_ID がありません');
  return SpreadsheetApp.openById(m ? m[1] : v);
}

// 共有を外すと、次の操作から入れなくなる。「リンクを知っている全員」は数えない。
function roleOf_(book, email) {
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
