// 読み込んだスプシの写しを、GASのスプレッドシートと同じ書き方で扱う。変更は ops にためて、最後に窓口へ送る。

var BOOK_ = null;

function LocalSheet_(book, name, values) {
  this.book = book;
  this.name = name;
  this.v = values.map(function (r) { return r.slice(); });
}
LocalSheet_.prototype = {
  getLastRow: function () {
    var n = this.v.length;
    while (n && !this.v[n - 1].some(function (c) { return c; })) n--;
    return n;
  },
  getDataRange: function () {
    var rows = this.v.slice(0, Math.max(1, this.getLastRow()));
    var w = Math.max.apply(null, [1].concat(rows.map(function (r) { return r.length; })));
    return { getDisplayValues: function () {
      return (rows.length ? rows : [[]]).map(function (r) { return Array.from({ length: w }, function (_, i) { return r[i] || ''; }); });
    } };
  },
  deleteRow: function (n) {
    this.v.splice(n - 1, 1);
    var last = this.book.ops[this.book.ops.length - 1];
    if (last && last[0] === 'del' && last[1] === this.name && last[2] === n + 1) { last[2] = n; last[3]++; }   // 続いた行は、まとめて消す
    else this.book.ops.push(['del', this.name, n, 1]);
  },
  getRange: function (r, c) {
    var sheet = this;
    var put = function (rows) {
      rows = rows.map(function (row) { return row.map(String); });
      rows.forEach(function (row, i) {
        var at = r - 1 + i;
        while (sheet.v.length <= at) sheet.v.push([]);
        while (sheet.v[at].length < c - 1) sheet.v[at].push('');
        row.forEach(function (x, j) { sheet.v[at][c - 1 + j] = x.replace(/^'/, ''); });
      });
      sheet.book.ops.push(['set', sheet.name, r, c, rows]);
    };
    return { setValue: function (x) { put([[x]]); }, setValues: put };
  }
};

function LocalBook_(snap) {
  var book = this;
  this.ops = [];
  this.title = snap.title;
  this.sheets = {};
  Object.keys(snap.sheets).forEach(function (n) { book.sheets[n] = new LocalSheet_(book, n, snap.sheets[n]); });
}
LocalBook_.prototype = {
  getName: function () { return this.title; },
  getSheetByName: function (n) { return this.sheets[n] || null; },
  insertSheet: function (n) {
    this.ops.push(['sheet', n]);
    return (this.sheets[n] = new LocalSheet_(this, n, []));
  }
};

function book_() { return BOOK_; }
function withBook_(fn) { return fn(BOOK_); }

// 番号など、画面で決めた設定
function setting_(key) {
  if (!book_().getSheetByName(SHEETS_.settings.name)) return '';
  var r = rows_(book_(), 'settings').filter(function (x) { return x['項目'] === key; })[0];
  return r ? r['値'] : '';
}

function saveSetting_(key, value) {
  if (setting_(key) === value) return;
  ensureSheets_(book_());
  var sheet = sheet_(book_(), 'settings');
  var r = rows_(book_(), 'settings').filter(function (x) { return x['項目'] === key; })[0];
  if (r) setCell_(sheet, r, '値', value);
  else append_(sheet, [[key, value]]);
}

function newId_() {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}

// 日本時間の「2026-12-25 09:30」
function nowText_() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}

// 写しの上で1つの操作を行い、答えと、窓口に送る変更を返す。途中で失敗すれば何も送らない。
// before は、まだ送り終わっていない操作 [{fn, args}]。先に行ったものとして計算し、ops には混ぜない
function run_(snap, role, fn, args, before) {
  if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error('知らない操作です');
  if (API_[fn] && role !== 'edit') throw new Error('見るだけの人は変更できません');
  BOOK_ = new LocalBook_(snap);
  (before || []).forEach(function (b) { apiTable_()[b.fn].apply(null, b.args); });
  BOOK_.ops.length = 0;
  var value = apiTable_()[fn].apply(null, fn === 'apiLoad' ? [role] : args || []);
  return { value: value, ops: BOOK_.ops };
}
