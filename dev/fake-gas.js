// GASのうちこのアプリが使う部分だけを真似る。手元の確認とテスト用。
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

let ctx;

class Sheet {
  constructor() { this.v = []; this.max = 1000; }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  getMaxColumns() { return 26; }
  deleteRow(n) { this.v.splice(n - 1, 1); }
  setFrozenRows() {}
  getLastRow() { let n = this.v.length; while (n && !this.v[n - 1].some(c => c)) n--; return n; }
  getDataRange() {
    const w = Math.max(1, ...this.v.map(r => r.length));
    const rows = this.v.slice(0, Math.max(1, this.getLastRow()));
    return { getDisplayValues: () => rows.map(r => Array.from({ length: w }, (_, i) => r[i] || '')) };
  }
  getRange(r, c) {
    const canEdit = () => ctx.shared[ctx.user.effective] === 'edit';
    const put = (i, j, x) => { (this.v[r - 1 + i] = this.v[r - 1 + i] || [])[c - 1 + j] = String(x).replace(/^'/, ''); };
    return {
      setNumberFormat() {}, canEdit,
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
  ctx = vm.createContext({
    console: { log() {}, warn() {} },
    SpreadsheetApp: { openById: id => { if (!ctx.shared[ctx.user.effective]) throw new Error('権限がありません'); return open(id); }, create: () => open('first'), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep() {}, getUuid: () => crypto.randomUUID(), formatDate: d => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ') }
  });
  const src = path.join(__dirname, '../gas');
  fs.readdirSync(src).filter(f => f.endsWith('.js')).forEach(f => vm.runInContext(fs.readFileSync(path.join(src, f), 'utf8'), ctx, { filename: f }));
  ctx.HtmlService = { createHtmlOutputFromFile: () => ({ setTitle(t) { this.title = t; return this; }, addMetaTag() { return this; } }) };
  // active=開いた人、effective=動かしている人。shared はスプシの共有相手
  ctx.user = { active: 'owner@example.com', effective: 'owner@example.com' };
  ctx.shared = { 'owner@example.com': 'edit' };
  ctx.Session = { getActiveUser: () => ({ getEmail: () => ctx.user.active }), getEffectiveUser: () => ({ getEmail: () => ctx.user.effective }) };
  ctx.as = email => { ctx.user = { active: email, effective: email }; };
  ctx.book = open('first');
  ctx.sheets = open('first').sheets;
  ctx.props = props;
  // GASと同じく、値はコピーで受け渡す
  ctx.request = (fn, ...args) => JSON.parse(JSON.stringify(ctx.apiCall(fn, JSON.parse(JSON.stringify(args)))));
  ctx.call = (fn, ...args) => {
    return ctx.request(fn, ...args).value;
  };
  return ctx;
};
