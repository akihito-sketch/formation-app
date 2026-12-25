// 窓口(gas/)と画面側の処理(app/)を、GASの模擬につないで動かす。手元の確認とテスト用。
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

class Sheet {
  constructor(name) { this.name = name; this.v = []; this.rows = 1000; this.cols = 26; }
  getName() { return this.name; }
  getMaxRows() { return this.rows; }
  getMaxColumns() { return this.cols; }
  insertRowsAfter(_, n) { this.rows += n; }
  insertColumnsAfter(_, n) { this.cols += n; }
  deleteRows(n, k) { this.v.splice(n - 1, k); this.rows -= k; }
  setFrozenRows() {}
  getLastRow() { let n = this.v.length; while (n && !this.v[n - 1].some(c => c)) n--; return n; }
  getDataRange() {
    const w = Math.max(1, ...this.v.map(r => r.length));
    const rows = this.v.slice(0, Math.max(1, this.getLastRow()));
    return { getDisplayValues: () => (rows.length ? rows : [[]]).map(r => Array.from({ length: w }, (_, i) => r[i] || '')) };
  }
  getRange(r, c, h, w) {
    if (r + h - 1 > this.rows || c + w - 1 > this.cols) throw new Error('範囲がシートの外です');
    return {
      setNumberFormat() {},
      setValues: rows => {
        if (rows.length !== h || rows.some(x => x.length !== w)) throw new Error('値の数が範囲と合いません');
        rows.forEach((row, i) => row.forEach((x, j) => { (this.v[r - 1 + i] = this.v[r - 1 + i] || [])[c - 1 + j] = String(x).replace(/^'/, ''); }));
      }
    };
  }
}

const read = dir => fs.readdirSync(path.join(__dirname, '..', dir)).filter(f => f.endsWith('.js')).map(f => [f, fs.readFileSync(path.join(__dirname, '..', dir, f), 'utf8')]);

module.exports = function load() {
  const props = { SPREADSHEET_ID: 'first' }, sheets = {};
  const shared = { owner: 'owner@example.com', editors: ['editor@example.com'], viewers: ['viewer@example.com'] };
  const user = e => ({ getEmail: () => e });
  const book = {
    getName: () => 'テスト記録', getSheets: () => Object.values(sheets), getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet(n)),
    getOwner: () => user(shared.owner), getEditors: () => [shared.owner, ...shared.editors].map(user), getViewers: () => [shared.owner, ...shared.editors, ...shared.viewers].map(user)
  };
  const b64 = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const page = t => ({ text: t, setMimeType() { return this; }, setTitle() { return this; }, addMetaTag() { return this; } });
  const gas = vm.createContext({
    SpreadsheetApp: { openById: () => book, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty(k, v) { props[k] = v; return this; }, deleteProperty(k) { delete props[k]; return this; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Session: { getActiveUser: () => user(gas.who.active), getEffectiveUser: () => user(gas.who.effective) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: page }, HtmlService: { createHtmlOutput: page },
    Utilities: {
      getUuid: () => crypto.randomUUID(), base64EncodeWebSafe: b64, base64Encode: b => Buffer.from(b).toString('base64'),
      base64DecodeWebSafe: s => Buffer.from(s, 'base64url'), newBlob: b => ({ getDataAsString: () => b.toString() }),
      computeHmacSha256Signature: (t, k) => crypto.createHmac('sha256', k).update(t).digest(),
      computeDigest: (_, t) => crypto.createHash('sha256').update(t).digest(), DigestAlgorithm: {}, Charset: {}
    }
  });
  gas.who = { active: '', effective: shared.owner };   // データ用の窓口を知らない人が開いた状態
  read('gas').forEach(([f, src]) => vm.runInContext(src, gas, { filename: f }));

  const ctx = vm.createContext({ crypto: crypto.webcrypto, Uint8Array });
  read('app').forEach(([f, src]) => vm.runInContext(src, ctx, { filename: f }));
  Object.assign(ctx, { gas, props, shared, sheets });
  ctx.login = email => { gas.who = { active: email, effective: email }; const t = gas.doGet().text; gas.who = { active: '', effective: shared.owner }; return (t.match(/#t=([\w.-]+)/) || [])[1]; };
  ctx.post = (t, body) => JSON.parse(gas.doPost({ postData: { contents: JSON.stringify({ t, ...body }) } }).text);
  // 画面と同じ順に、読み込み→操作→保存を行う
  ctx.as = (email, fn, ...args) => {
    const t = ctx.login(email), snap = ctx.post(t, { fn: 'load' });
    if (!snap.ok) throw new Error(snap.error);
    const r = JSON.parse(JSON.stringify(ctx.run_(snap, snap.role, fn, JSON.parse(JSON.stringify(args)))));
    if (r.ops.length) { const s = ctx.post(t, { fn: 'save', rev: snap.rev, ops: r.ops }); if (!s.ok) throw new Error(s.error); }
    return r.value;
  };
  ctx.call = (fn, ...args) => ctx.as(shared.owner, fn, ...args);
  ctx.setup = () => ctx.call('apiInit');
  return ctx;
};
