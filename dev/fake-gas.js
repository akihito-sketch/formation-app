// GASのうちこのアプリが使う部分だけを真似る。手元の確認とテスト用。
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

class Sheet {
  constructor() { this.v = []; this.max = 1000; }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  getMaxColumns() { return 26; }
  deleteRow(n) { this.v.splice(n - 1, 1); }
  deleteRows(n, k) { this.v.splice(n - 1, k); }
  setFrozenRows() {}
  getLastRow() { let n = this.v.length; while (n && !this.v[n - 1].some(c => c)) n--; return n; }
  getDataRange() {
    const w = Math.max(1, ...this.v.map(r => r.length));
    const rows = this.v.slice(0, Math.max(1, this.getLastRow()));
    return { getDisplayValues: () => rows.map(r => Array.from({ length: w }, (_, i) => r[i] || '')) };
  }
  getRange(r, c) {
    const put = (i, j, x) => { (this.v[r - 1 + i] = this.v[r - 1 + i] || [])[c - 1 + j] = String(x).replace(/^'/, ''); };
    return {
      setNumberFormat() {},
      setValue: x => put(0, 0, x),
      setValues: rows => rows.forEach((row, i) => row.forEach((x, j) => put(i, j, x)))
    };
  }
}

module.exports = function load() {
  const props = {}, books = {};
  const open = id => {
    if (books[id]) return books[id];
    const sheets = {};
    return (books[id] = {
      sheets, name: 'テスト記録', getName() { return this.name; }, getId: () => id, getUrl: () => id, getSheetByName: n => sheets[n] || null,
      insertSheet: n => (sheets[n] = new Sheet())
    });
  };
  const ctx = vm.createContext({
    console: { log() {}, warn() {} },
    SpreadsheetApp: { openById: open, create: () => open('first'), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep() {}, getUuid: () => crypto.randomUUID(), formatDate: d => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ') }
  });
  const src = path.join(__dirname, '../gas');
  fs.readdirSync(src).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(src, f), 'utf8'), ctx, { filename: f }));
  ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) };
  ctx.book = open('first');
  ctx.sheets = open('first').sheets;
  ctx.props = props;
  // 画面と同じく、合言葉つきで窓口を通す
  ctx.post = (key, fn, ...args) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ key, fn, args }) } }).text);
  ctx.call = (fn, ...args) => {
    const r = ctx.post(props.EDIT_KEY, fn, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  return ctx;
};
