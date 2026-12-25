const test = require('node:test'), assert = require('node:assert/strict');
const load = require('../dev/fake-gas');
const fs = require('fs'), path = require('path');
const EXAMPLE = `11:47 連絡者 3位決定戦　vs〇〇高校
42.48.80.37.58.18.96.33.34
43.39
12:16 連絡者 前半終了　0-0
12:21 連絡者 後半開始
44.80.43.96.39.34.37.33.58
42.18
12:21 連絡者がメッセージの送信を取り消しました
12:29 連絡者 得点43
12:39 連絡者 in  27.54
out  44.58`;
const plain = x => JSON.parse(JSON.stringify(x));
const parse = t => plain(load().parseMessage_(t));
const CSV = fs.readFileSync(path.join(__dirname, '../dev/players.sample.csv'), 'utf8');
function app() { const g = load(); g.setup(); g.call('apiImportCsv', CSV); return g; }
const at = (list, slot) => list.find(a => a.slotId === slot);
const player = (v, n) => v.players.find(p => p.number === n);

test('例の文面を解析する', () => {
  const r = parse(EXAMPLE);
  assert.deepEqual(r.first, '42 48 80 37 58 18 96 33 34 43 39'.split(' '));
  assert.deepEqual(r.second, '44 80 43 96 39 34 37 33 58 42 18'.split(' '));
  assert.equal(r.title, '3位決定戦');
  assert.equal(r.opponent, '〇〇高校');
  assert.equal(r.halfScore, '0-0');
  assert.deepEqual(r.goals, [{ time: '12:29', number: '43' }]);
  assert.deepEqual(r.subs, [{ time: '12:39', half: 'second', in: ['27', '54'], out: ['44', '58'] }]);
  assert.deepEqual(r.warnings, []);
});

test('全角でも同じ結果になる', () => {
  const wide = EXAMPLE.replace(/[0-9.:]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, '　');
  assert.deepEqual(parse(wide), parse(EXAMPLE));
});

test('おかしな文面は警告になる', () => {
  const w = parse('11:00 連絡者 TRM vsA高校\n1.2.3.3\n11:30 連絡者 in 9.10 out 8').warnings.join('\n');
  for (const s of ['同じ番号', '11人ではありません(3人)', '人数が合いません', '出場していない番号があります: 8']) assert.ok(w.includes(s), s);
});

test('日付の行と、1行のin/outを読む', () => {
  const r = parse('2026.12.25(金)\n11:00 連絡者 TRM vsA高校 1.2.3.4.5.6.7.8.9.10.11\n11:30 連絡者 out 8 in 12');
  assert.equal(r.date, '2026-12-25');
  assert.equal(r.first.length, 11);
  assert.deepEqual([r.subs[0].in, r.subs[0].out], [['12'], ['8']]);
});

test('配置を引き継ぎ、出た選手の枠に入れる', () => {
  const v = app().call('apiCreate', EXAMPLE, '2026-12-25');
  assert.deepEqual(at(v.stages.first, 'DMF'), { slotId: 'DMF', number: '48', guessed: false });
  assert.ok(v.stages.first.every(a => a.number && !a.guessed));
  assert.deepEqual(at(v.stages.second, 'DMF'), { slotId: 'DMF', number: '44', guessed: true });
  assert.equal(at(v.stages.after, 'DMF').number, '27');
  assert.equal(at(v.stages.after, 'LSB').number, '54');
  assert.deepEqual(v.warnings, []);
});

test('交代はポジションの合う枠を優先する', () => {
  const g = app();
  g.call('apiImportCsv', '背番号,基本ポジション\n27,SB\n');
  const v = g.call('apiCreate', EXAMPLE, '2026-12-25');
  assert.deepEqual(at(v.stages.after, 'LSB'), { slotId: 'LSB', number: '27', guessed: false });
  assert.equal(at(v.stages.after, 'DMF').number, '54');
});

test('入れ替えは保存され、ほかの区分は変わらず、元に戻せる', () => {
  const g = app();
  const v = g.call('apiCreate', EXAMPLE, '2026-12-25');
  const id = v.match.id;
  const s = g.call('apiSwap', id, 'first', { slotId: 'LWG', number: '43' }, { slotId: 'CF', number: '96' }, null);
  assert.equal(at(s.stages.first, 'CF').number, '43');
  assert.equal(player(s, '43').saved, 'CF');
  assert.equal(player(s, '43').basic, '左WG');
  assert.deepEqual(s.stages.second, v.stages.second);
  const next = g.call('apiCreate', EXAMPLE, '2026-12-26');
  assert.equal(at(next.stages.first, 'CF').number, '43');
  const u = g.call('apiSwap', id, 'first', { slotId: 'LWG', number: '96' }, { slotId: 'CF', number: '43' }, s.undo);
  assert.deepEqual(u.stages, v.stages);
  assert.deepEqual(u.players, v.players);
});

test('控えと交代して元に戻すと、推測の印も戻る', () => {
  const g = app();
  const v = g.call('apiCreate', EXAMPLE, '2026-12-25');
  const s = g.call('apiSwap', v.match.id, 'second', { slotId: '', number: '27' }, { slotId: 'DMF', number: '44' }, null);
  assert.deepEqual(at(s.stages.second, 'DMF'), { slotId: 'DMF', number: '27', guessed: false });
  const u = g.call('apiSwap', v.match.id, 'second', { slotId: '', number: '44' }, { slotId: 'DMF', number: '27' }, s.undo);
  assert.deepEqual(u.stages, v.stages);
  assert.deepEqual(u.players, v.players);
});

test('ほかの人が先に変えた配置は上書きしない', () => {
  const g = app();
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.call('apiSwap', id, 'first', { slotId: 'LWG', number: '43' }, { slotId: 'CF', number: '96' }, null);
  assert.throws(() => g.call('apiSwap', id, 'first', { slotId: 'LWG', number: '43' }, { slotId: 'RWG', number: '37' }, null), /ほかの人/);
});

test('同じ文面は二重に登録しない', () => {
  const g = app();
  const a = g.call('apiCreate', EXAMPLE, '2026-12-25');
  assert.equal(g.call('apiCreate', EXAMPLE, '2026-12-25').match.id, a.match.id);
});

test('シートの直接編集を反映し、名簿の再取込で保存ポジションを消さない', () => {
  const g = app();
  g.sheets['選手'].v[1][8] = 'CF';   // 80番の保存ポジションを手で書き換える
  g.call('apiImportCsv', CSV);
  const v = g.call('apiCreate', EXAMPLE, '2026-12-25');
  assert.equal(at(v.stages.first, 'CF').number, '80');
  assert.equal(new Set(v.stages.first.map(a => a.number)).size, 11);
});

test('データ用シートを差し替えられる', () => {
  const g = app();
  const old = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.props.SPREADSHEET_ID = 'https://docs.google.com/spreadsheets/d/personal_1-a/edit#gid=0';
  g.setup();
  assert.equal(g.props.SPREADSHEET_ID, 'personal_1-a');
  assert.deepEqual(g.call('apiLoad').matches, []);
  g.props.SPREADSHEET_ID = 'first';
  assert.equal(g.call('apiOpen', old).match.id, old);
});

const NAMES = '名前,区分,グループ\n見本 甲,GK,Blue\n見本 乙,DF,White\n';
const numbersOnly = () => { const g = load(); g.setup(); g.call('apiImportCsv', '背番号,基本ポジション\n80,GK\n58,左SB\n'); return g; };

test('背番号のない名簿を取り込み、あとで番号を付けると初期ポジションとまとまる', () => {
  const g = numbersOnly();
  assert.deepEqual(g.call('apiImportCsv', NAMES), { added: 2, updated: 0, skipped: 0 });
  assert.equal(g.call('apiImportCsv', NAMES).added, 0);
  const p = g.call('apiLoad').players.find(x => x.name === '見本 甲');
  const input = { 背番号: '80', 名前: '見本 甲', 区分: 'GK', グループ: 'Blue' };
  const d = g.call('apiSavePlayer', { row: p.row, number: '', name: p.name }, input);
  assert.equal(d.players.length, 3);
  const q = d.players.find(x => x.number === '80');
  assert.deepEqual([q.name, q.basic, q.group], ['見本 甲', 'GK', 'Blue']);
  const other = d.players.find(x => x.name === '見本 乙');
  assert.throws(() => g.call('apiSavePlayer', other, { 背番号: '80', 名前: '見本 乙' }), /使っています/);
});

test('番号入りの名簿をCSVで入れてもまとまる', () => {
  const g = numbersOnly();
  g.call('apiImportCsv', NAMES);
  g.call('apiImportCsv', '背番号,名前\n58,見本　乙\n80,見本甲\n');
  const ps = g.call('apiLoad').players;
  assert.deepEqual(ps.map(p => [p.number, p.basic, p.group]).sort(), [['58', '左SB', 'White'], ['80', 'GK', 'Blue']]);
});

test('グループを移せる。古い画面からの変更と、ないグループは断る', () => {
  const g = app();
  const [a, b] = g.call('apiLoad').players;
  const d = g.call('apiMoveGroup', [a, b], 'White');
  assert.deepEqual(d.players.slice(0, 2).map(p => p.group), ['White', 'White']);
  assert.throws(() => g.call('apiMoveGroup', [{ ...a, row: b.row }], 'Blue'), /ほかの人/);
  assert.throws(() => g.call('apiMoveGroup', [a], 'Green'), /シートにありません/);
});

test('前の版のシートは、setupで列が増えてデータが残る', () => {
  const g = load();
  g.setup();
  g.sheets['選手'].v = [['背番号', '名前', 'ふりがな', '学年', '基本ポジション', '保存ポジション'], ['80', '見本 甲', '', '3', 'GK', 'CF']];
  delete g.sheets['グループ'];
  g.setup();
  g.setup();
  const p = g.call('apiMoveGroup', [{ row: 2, number: '80', name: '見本 甲' }], 'Blue').players[0];
  assert.deepEqual([p.basic, p.saved, p.group], ['GK', 'CF', 'Blue']);
  assert.equal(g.sheets['選手'].v[0].length, 9);
});

test('グループの変更は、移動・編集・CSVのどれでも履歴に残る', () => {
  const g = numbersOnly();
  delete g.sheets['グループ履歴'];   // 前の版で作ったシート
  assert.deepEqual(g.call('apiLoad').history, []);
  g.call('apiImportCsv', NAMES);
  g.call('apiImportCsv', NAMES);
  const a = g.call('apiLoad').players.find(p => p.name === '見本 甲');
  g.call('apiMoveGroup', [a], 'White');
  g.call('apiMoveGroup', [a], 'White');
  g.call('apiSavePlayer', a, { 背番号: '80', 名前: a.name, グループ: '' });
  const h = g.call('apiLoad').history;
  assert.match(h[0].time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.deepEqual(h.map(x => [x.number, x.name, x.from, x.to].join('|')), [
    '80|見本 甲|White|未分類', '|見本 甲|Blue|White', '|見本 乙|未分類|White', '|見本 甲|未分類|Blue'
  ]);
});

test('タイトルはスプレッドシートの名前になる', () => {
  const g = load();
  g.setup();
  g.book.name = '新しい名前';
  assert.equal(g.call('apiLoad').title, '新しい名前');
});

test('合言葉がないと、どの操作もデータを返さない', () => {
  const g = app();
  for (const key of ['', undefined, null, 'wrong-wrong', g.props.EDIT_KEY.slice(0, 11), {}, ['x']]) {
    for (const fn of Object.keys(g.API_)) {
      delete g.props.FAILS;
      const r = g.post(key, fn, 'M1');
      assert.equal(r.ok, false);
      assert.equal(r.code, 'bad_key');
      assert.equal(r.value, undefined);
    }
  }
  g.props.EDIT_KEY = '';
  delete g.props.VIEW_KEY;
  delete g.props.FAILS;
  assert.equal(g.post('', 'apiLoad').code, 'bad_key');
  assert.equal(g.post('　 ', 'apiLoad').code, 'bad_key');
  g.props.EDIT_KEY = '7';
  assert.equal(g.post('7', 'apiLoad').role, 'edit');
});

test('短い合言葉で入れ、まちがいが続くと正しい合言葉でも止まる', () => {
  const g = app();
  g.props.EDIT_KEY = 'abc123';
  assert.equal(g.post('abc123', 'apiLoad').role, 'edit');
  for (let i = 0; i < 10; i++) assert.equal(g.post('zzz' + (100 + i), 'apiLoad').code, 'bad_key');
  for (const key of ['abc123', 'zzz999', g.props.VIEW_KEY]) {
    const r = g.post(key, 'apiLoad');
    assert.equal(r.code, 'locked');
    assert.equal(r.value, undefined);
  }
  g.props.FAILS = JSON.stringify({ since: Date.now() - 3601000, count: 10 });
  assert.equal(g.post('abc123', 'apiLoad').role, 'edit');
});

test('見るだけの合言葉では変更できない', () => {
  const g = app();
  assert.equal(g.post(g.props.VIEW_KEY, 'apiLoad').role, 'view');
  for (const fn of Object.keys(g.API_).filter(k => g.API_[k])) assert.match(g.post(g.props.VIEW_KEY, fn).error, /見るだけ/);
  for (const fn of ['setup', 'constructor', 'book_', 'toString']) assert.match(g.post(g.props.EDIT_KEY, fn).error, /知らない操作/);
});

test('setupは合言葉を作り、2回目は変えない', () => {
  const g = load();
  g.setup();
  const { EDIT_KEY, VIEW_KEY } = g.props;
  assert.match(EDIT_KEY, /^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  assert.notEqual(EDIT_KEY, VIEW_KEY);
  g.setup();
  assert.deepEqual([g.props.EDIT_KEY, g.props.VIEW_KEY], [EDIT_KEY, VIEW_KEY]);
});

test('窓口は画面を返さず、外から呼べる関数を増やさない', () => {
  const src = fs.readdirSync(path.join(__dirname, '../gas')).filter(f => f.endsWith('.js'))
    .map(f => fs.readFileSync(path.join(__dirname, '../gas', f), 'utf8')).join('\n');
  assert.ok(!/HtmlService\./.test(src));
  const open = [...src.matchAll(/^function (\w+)/gm)].map(m => m[1]).filter(n => !n.endsWith('_'));
  assert.deepEqual(open.sort(), ['doGet', 'doPost', 'setup']);
});

const focusOf = (g, n) => g.call('apiSetFocus', n).focus.matches[0];

test('注目選手の出場をまとめる', () => {
  const g = app();
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.call('apiSaveRecord', id, '58', { ハーフの長さ: '35' });
  let m = focusOf(g, '58');   // 後半12:21開始、12:39に交代
  assert.deepEqual([m.status, m.slots, m.minutes], ['先発・途中交代', { first: '左SB', second: '左SB', after: '' }, 53]);
  g.call('apiSaveRecord', id, '27', { ハーフの長さ: '35' });
  m = focusOf(g, '27');
  assert.deepEqual([m.status, m.minutes, m.events], ['途中出場', 17, [{ type: 'IN', time: '12:39', half: 'second' }]]);
  g.call('apiSaveRecord', id, '43', { ハーフの長さ: '35' });
  m = focusOf(g, '43');
  assert.deepEqual([m.status, m.minutes, m.goals], ['フル出場', 70, 1]);
  assert.equal(focusOf(g, '48').status, '先発・途中交代');   // ハーフタイムで交代
  assert.deepEqual([focusOf(g, '99').status, focusOf(g, '99').played], ['出場なし', false]);
});

test('個人の記録は上書きされ、行が増えない', () => {
  const g = app();
  delete g.sheets['個人記録'];
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.call('apiSaveRecord', id, '43', { 評価: '4', 良かったところ: '=よく走った', アシスト: '1' });
  g.call('apiSaveRecord', id, '43', { 評価: '５', 良かったところ: '=よく走った', 出場時間: '60' });
  assert.equal(g.sheets['個人記録'].v.length, 2);
  const m = focusOf(g, '43');
  assert.deepEqual([m.rating, m.assists, m.good, m.minutes, m.estimated], ['5', '', '=よく走った', 60, false]);
  assert.throws(() => g.call('apiSaveRecord', id, '43', { 評価: '6' }), /評価/);
  assert.throws(() => g.call('apiSaveRecord', 'Mない', '43', {}), /見つかりません/);
});

test('見るだけの合言葉には、注目選手の番号も記録も返さない', () => {
  const g = app();
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.call('apiSetFocus', '43');
  g.call('apiSaveRecord', id, '43', { 良かったところ: 'ひみつのメモ' });
  for (const args of [[], ['edit'], ['edit', 'edit']]) {
    const r = g.post(g.props.VIEW_KEY, 'apiLoad', ...args);
    assert.equal(r.value.focus, null);
    assert.ok(!JSON.stringify(r).includes('ひみつ'));
  }
  assert.ok(!JSON.stringify(g.post(g.props.VIEW_KEY, 'apiOpen', id)).includes('ひみつ'));
});
