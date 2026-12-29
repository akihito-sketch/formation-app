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

test('GKの選手は、書かれた順によらずGKの枠に入る', () => {
  const { buildStages_ } = load();
  const slots = ['GK', 'LSB', 'LCB', 'RCB'].map(id => ({ id, name: id }));
  const ps = [['1', 'GK'], ['2', 'GK'], ['3', 'DF'], ['4', 'DF'], ['5', 'MF'], ['6', 'FW']].map(([number, line]) => ({ number, line, basic: '', saved: '' }));
  const run = (first, second, subs) => plain(buildStages_({ first, second: second || [], hasSecond: !!second, subs: subs || [] }, ps, slots));
  const gk = l => { const a = l.find(x => x.slotId === 'GK'); return [a.number, a.guessed]; }, all = l => l.map(a => a.number).sort().join('');
  let s = run(['3', '4', '5', '1'], ['2', '3', '6', '4'], [{ half: 'second', in: ['5', '1'], out: ['3', '2'] }]);
  assert.deepEqual([gk(s.first), gk(s.second), gk(s.after)], [['1', false], ['2', false], ['1', false]]);
  assert.deepEqual([all(s.first), all(s.second), all(s.after)], ['1345', '2346', '1456']);
  s = run(['3', '1', '2', '4']);            // 2人いるときは推測の印を付ける
  assert.deepEqual(gk(s.first), ['1', true]);
  assert.deepEqual(gk(run(['3', '4', '5', '6']).first), ['3', true]);
  assert.deepEqual(gk(run(['3', '4', '99', '6']).first), ['99', true]);   // 名簿にない番号がいれば、その人
});

test('名簿にない2けたの番号は取り込み、つながった3けたの番号は止める', () => {
  const go = no => {
    const g = app(), nums = ['80', '58', '33', '42', '34', '48', '39', '18', '43', '96', no];
    const id = g.call('apiTalkAdd', '[LINE] 見本の会のトーク履歴\n保存日時：2026/12/26 10:00\n\n2026/12/20(日)\n10:00\t連絡者\t"TRM vs見本高\n' + nums.join('.') + '"\n10:40\t連絡者\t前半終了 0-0\n', '見本');
    const r = g.call('apiTalk', id, 8);
    return [r.made.length, r.list[0].hold || '', r.made[0] && g.call('apiOpen', r.made[0])];
  };
  const [n, hold, v] = go('73');
  assert.deepEqual([n, hold], [1, '']);
  assert.ok(v.stages.first.some(a => a.number === '73'));
  assert.match(v.warnings.join(), /名簿にない番号があります: 73/);
  assert.match(go('730')[1], /番号がつながっています: 730/);
  assert.equal(go('730')[0], 0);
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
  assert.throws(() => g.call('apiMoveGroup', [a], 'Green'), /というカテゴリはありません/);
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
  assert.equal(g.sheets['選手'].v[0].length, 10);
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

test('通行証がない・書き換えた・期限切れなら、何も返さない', () => {
  const g = app(), good = g.login('owner@example.com');
  const [body, mac] = good.split('.');
  const other = Buffer.from('owner@example.com|9999999999999').toString('base64url');
  for (const t of ['', undefined, null, {}, ['x'], 'x.y', body, body + '.', '.' + mac, other + '.' + mac, body + '.' + mac.slice(0, -1)]) {
    for (const fn of ['load', 'save', 'setup']) {
      const r = g.post(t, { fn, ops: [] });
      assert.deepEqual([r.ok, r.code, r.sheets], [false, 'login', undefined]);
    }
  }
  assert.equal(g.post(good, { fn: 'load' }).ok, true);
  g.gas.DAYS_ = -1;
  assert.equal(g.post(g.login('owner@example.com'), { fn: 'load' }).code, 'login');
});

test('共有した人だけが読め、外すとすぐ読めなくなる', () => {
  const g = app();
  assert.throws(() => g.as('stranger@example.com', 'apiLoad'), /共有されていません/);
  const t = g.login('editor@example.com');
  assert.equal(g.post(t, { fn: 'load' }).role, 'edit');
  g.shared.editors = [];
  assert.equal(g.post(t, { fn: 'load' }).sheets, undefined);
  g.shared.viewers.push('editor@example.com');
  assert.equal(g.post(t, { fn: 'load' }).role, 'view');
});

test('データ用の窓口を他人が開いても、通行証は出ない', () => {
  const g = app();
  for (const active of ['', 'stranger@example.com']) {
    g.gas.who = { active, effective: 'owner@example.com' };
    assert.ok(!g.gas.doGet().text.includes('#t='));
  }
});

test('閲覧者は変更できず、注目選手のシートも届かない', () => {
  const g = app();
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  g.call('apiSetFocus', '43');
  g.call('apiSaveRecord', id, '43', { 良かったところ: 'ひみつのメモ' });
  const t = g.login('viewer@example.com'), r = g.post(t, { fn: 'load' });
  assert.equal(r.role, 'view');
  assert.ok(!JSON.stringify(r).includes('ひみつ'));
  assert.deepEqual(['個人記録', '出場履歴', '設定'].filter(n => r.sheets[n]), []);
  assert.match(g.post(t, { fn: 'save', rev: r.rev, ops: [['set', '選手', 2, 1, [['1']]]] }).error, /見るだけ/);
  for (const fn of Object.keys(g.API_).filter(k => g.API_[k])) assert.throws(() => g.as('viewer@example.com', fn), /見るだけ/);
  assert.equal(g.as('viewer@example.com', 'apiLoad').focus, null);
  assert.ok(g.as('viewer@example.com', 'apiOpen', id).stages.first);
});

test('ほかの人が先に変えていたら保存しない。おかしな内容も断る', () => {
  const g = app(), t = g.login('owner@example.com'), snap = g.post(t, { fn: 'load' });
  const op = ['set', '選手', 2, 2, [['書き換え']]];
  g.sheets['選手'].v[3][1] = '手で直した';
  const r = g.post(t, { fn: 'save', rev: snap.rev, ops: [op] });
  assert.deepEqual([r.ok, r.code, r.sheets['選手'][3][1]], [false, 'stale', '手で直した']);
  assert.ok(!JSON.stringify(g.sheets['選手'].v).includes('書き換え'));
  for (const bad of [['set', '選手', 2, 1, [['=1+1']]], ['set', '選手', 0, 1, [['a']]], ['del', '選手', 1, 1], ['set', '選手', 2, 1, [['a'], ['a', 'b']]], ['drop', '選手'], 'x']) {
    assert.match(g.post(t, { fn: 'save', rev: r.rev, ops: [bad] }).error, /正しくありません/);
  }
  assert.equal(g.post(t, { fn: 'save', rev: r.rev, ops: [op] }).sheets['選手'][1][1], '書き換え');
});

test('最初の記録は1回だけ取り込む', () => {
  const g = app(), t = g.login('owner@example.com');
  g.gas.SEED_ = { focus: '58', history: '学年,日付,相手,出場時間帯\n1,2025/5/3,A高校,3本目\n' };
  assert.equal(g.post(g.login('viewer@example.com'), { fn: 'load' }).seed, undefined);
  const snap = g.post(t, { fn: 'load' });
  const { ops } = g.run_(snap, 'edit', 'apiSeed', [snap.seed]);
  assert.equal(g.post(t, { fn: 'save', rev: snap.rev, ops, seeded: true }).seed, undefined);
  const f = g.call('apiLoad').focus;
  assert.deepEqual([f.number, f.matches.length], ['58', 1]);
});

test('準備は何度しても、2回目は何も変えない', () => {
  const g = app(), t = g.login('owner@example.com');
  assert.deepEqual(plain(g.run_(g.post(t, { fn: 'load' }), 'edit', 'apiInit', []).ops), []);
});

test('外から呼べる関数を増やさず、公開するファイルに個別の情報を書かない', () => {
  const src = fs.readFileSync(path.join(__dirname, '../gas/Window.js'), 'utf8');
  const open = [...src.matchAll(/^function (\w+)/gm)].map(m => m[1]).filter(n => !n.endsWith('_'));
  assert.deepEqual(open.sort(), ['doGet', 'doPost']);
  assert.match(src, /var SEED_ = null;/);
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
  g.call('apiSavePlayer', null, { 背番号: '99', 名前: '見本 控' });
  assert.deepEqual([focusOf(g, '99').status, focusOf(g, '99').played], ['出場なし', false]);
  assert.throws(() => focusOf(g, '98'), /名簿にありません/);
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

// ---- 名前の中継と公式戦の番号 ----
const NAMED = [['80', '山田 花', 'やまだ はな', 3], ['58', '髙木 空', 'たかぎ そら', 2], ['33', '清水 凛', 'しみず りん', 2], ['42', '林 桃', 'はやし もも', 1],
  ['34', '森 葵', 'もり あおい', 1], ['48', '小川 結', 'おがわ ゆい', 2], ['39', '石井 楓', 'いしい かえで', 3], ['18', '原 澪', 'はら みお', 2],
  ['43', '佐藤 光', 'さとう ひかり', 1], ['96', '佐藤 咲', 'さとう さき', 2], ['37', '長谷川 蘭', 'はせがわ らん', 1], ['27', '岡 詩', 'おか うた', 1], ['54', '中村 紬', 'なかむら つむぎ', 2]];
function named() {
  const g = load(); g.setup();
  g.call('apiImportCsv', '背番号,名前,ふりがな,学年\n' + NAMED.map(r => r.join(',')).join('\n'));
  return g;
}
const NAME_TEXT = `11:47 清水 準決勝 vs森高校
やまだ、高木、シミズ、林、森、小川
石井.原.佐藤①.佐藤咲.ハセガワ
12:16 清水 前半終了 0-0
12:21 清水 後半開始
12:29 清水 得点 ひかり
12:35 清水 がんばれ！
12:39 清水 in 岡
out はやし`;

test('漢字・ひらがな・カタカナの名前の中継を読む', () => {
  const g = named();
  const v = g.call('apiCreate', NAME_TEXT, '2026-12-25');
  assert.ok(!v.need, JSON.stringify(v.need));
  assert.deepEqual(v.stages.first.map(a => a.number).sort(), ['18', '33', '34', '37', '39', '42', '43', '48', '58', '80', '96']);
  assert.equal(v.match.opponent, '森高校');   // 相手の名前と連絡者は選手にしない
  assert.deepEqual(v.goals, [{ time: '12:29', number: '43' }]);
  assert.deepEqual(v.subs.map(s => [s.in, s.out]), [[['27'], ['42']]]);
  assert.ok(!v.warnings.join().includes('11人'));
  assert.equal(g.call('apiCreate', NAME_TEXT, '2026-12-25').match.id, v.match.id);
});

test('決められない名前は保存せずに聞き、次からは前の答えを出す', () => {
  const g = named();
  const text = NAME_TEXT.replace('佐藤①', '佐藤').replace('ハセガワ', 'らんちん');
  const r = g.call('apiCreate', text, '2026-12-25');
  assert.deepEqual(r.need.map(n => [n.token, n.hits.sort(), n.pick]), [['佐藤', ['43', '96'], ''], ['らんちん', [], '']]);
  assert.equal(g.call('apiLoad').matches.length, 0);
  const map = { [r.need[0].key]: '43', [r.need[1].key]: '37' };
  assert.ok(g.call('apiCreate', text, '2026-12-25', { map }).match);
  const again = g.call('apiCreate', text, '2026-12-26');
  assert.deepEqual(again.need.map(n => n.pick), ['43', '37']);
  assert.throws(() => g.call('apiCreate', text, '2026-12-26', { map: { ...map, [r.need[0].key]: '999' } }), /名簿にありません/);
});

test('公式戦の番号を、いつもの背番号に読み替える', () => {
  const g = named();
  const text = '10:00 連絡者 決勝 vsA高校\n1.2.3.4.5.6.7.8.9.10.11\n10:40 連絡者 前半終了 1-0\n10:50 連絡者 後半開始\n11:00 連絡者 9番ゴール！2-0\n11:05 連絡者 in 12 out 2';
  const r = g.call('apiCreate', text, '2026-12-25', { official: true });
  assert.equal(r.need.length, 12);
  const map = Object.fromEntries(r.need.map((n, i) => [n.key, NAMED[Number(n.token) - 1][0]]));
  assert.throws(() => g.call('apiCreate', text, '2026-12-25', { official: true, map: { ...map, '番号:1': '58' } }), /同じ選手/);
  const v = g.call('apiCreate', text, '2026-12-25', { official: true, map });
  assert.deepEqual(v.goals, [{ time: '11:00', number: '43' }]);
  assert.deepEqual([v.subs[0].in, v.subs[0].out], [['27'], ['58']]);
  const next = g.call('apiCreate', text, '2026-12-27', { official: true });
  assert.ok(next.need.every(n => n.pick === map[n.key]));
  const focus = g.call('apiSetFocus', '58').focus.matches[0];
  assert.deepEqual([focus.status, focus.slots.first !== ''], ['先発・途中交代', true]);
});

test('番号だけの文面は、読み替えの前後で変わらない', () => {
  const g = app();
  const players = g.call('apiLoad').players;
  assert.equal(g.translate_(EXAMPLE, players, {}).text, g.normalizeText_(EXAMPLE));
});

// ---- 新学年 ----
test('新学年に切り替えても、過去の試合の名前は変わらない', () => {
  const g = named();
  delete g.sheets['過去の名簿'];
  const old = g.call('apiCreate', NAME_TEXT, '2027-03-20').match.id;
  g.call('apiSetFocus', '58');
  g.call('apiSaveRecord', old, '58', { 評価: '4' });
  g.today_ = () => '2027-03-31';
  assert.equal(g.call('apiLoad').newYear, false);
  assert.throws(() => g.call('apiNewYear', 2026), /4月1日/);
  g.today_ = () => '2027-04-01';
  assert.equal(g.call('apiLoad').newYear, true);
  const d = g.call('apiNewYear', 2026);
  assert.deepEqual([d.year, d.newYear, d.players.length], [2027, false, 11]);
  assert.deepEqual(['58', '43'].map(n => d.players.find(p => p.number === n).grade), ['3', '2']);   // 背番号はそのまま
  assert.ok(!d.players.some(p => p.number === '80'));
  assert.throws(() => g.call('apiNewYear', 2026), /もう切り替わって/);

  // 卒業した人の番号を新入生が使う
  assert.equal(g.call('apiImportCsv', '背番号,名前,学年\n80,新人 一,1\n58,別人 二,1\n').conflicts[0], '58');
  assert.equal(player(g.call('apiOpen', old), '80').name, '山田 花');
  assert.equal(player(g.call('apiOpen', old), '58').grade, '2');
  const now = g.call('apiCreate', '10:00 連絡者 TRM vsB高校\n80.58.33.42.34.48.18.43.96.37.27', '2027-04-10');
  assert.equal(player(now, '80').name, '新人 一');

  // 過去の試合を直しても、今の保存ポジションは変わらない
  const s = g.call('apiSwap', old, 'first', { slotId: 'GK', number: at(g.call('apiOpen', old).stages.first, 'GK').number }, { slotId: 'CF', number: at(g.call('apiOpen', old).stages.first, 'CF').number }, null);
  assert.ok(s.match);
  assert.ok(g.call('apiLoad').players.every(p => p.saved === ''));

  // 注目選手は年度をまたいで続き、卒業しても番号を継いだ人に入れ替わらない
  assert.deepEqual(g.call('apiLoad').focus.matches.map(m => [m.grade, m.rating]), [['3', ''], ['2', '4']]);
  g.today_ = () => '2028-04-02';
  g.call('apiNewYear', 2027);
  g.call('apiImportCsv', '背番号,名前,学年\n58,新人 三,1\n');
  const f = g.call('apiLoad').focus;
  assert.deepEqual([f.number, f.name, f.matches.length], ['', '髙木 空', 2]);
  assert.equal(g.call('apiSetFocus', '80').focus.matches.length, 1);   // 途中から入った人に、前の年度の試合は出ない
});

// ---- アプリより前の記録 ----
test('前の記録を取り込み、学年ごとに出す', () => {
  const g = named();
  delete g.sheets['出場履歴'];
  const csv = '学年,日付,相手,出場時間帯,ポジション,記録,リンク\n1,2025/5/3,A高校,3本目,,,https://example.com/x\n1,2025/11/2,B高校,フル出場？,左WG,GOOL!!\n' +
    '2,2026/6/1,C高校,前半～後半途中まで,,アシスト\n2,2026/6/2,D高校,68:40～,,アシスト？\n2,2026/6/3,E高校,,,\n2,2026/12/25,森高校,前半,,\n2,あした,F高校,前半,,\n';
  assert.throws(() => g.call('apiImportHistory', csv), /先に/);
  g.call('apiSetFocus', '58');
  assert.deepEqual(g.call('apiImportHistory', csv), { added: 6, updated: 0, same: 0, skipped: 1 });
  assert.deepEqual(g.call('apiImportHistory', csv), { added: 0, updated: 0, same: 6, skipped: 1 });
  g.call('apiCreate', NAME_TEXT, '2026-12-25');   // 履歴にもある試合。アプリの記録だけを出す
  let f = g.call('apiLoad').focus;
  assert.deepEqual(f.matches.map(m => [m.grade, m.status, m.goals, m.assists, m.started]), [
    ['2', 'フル出場', 0, '', true], ['2', '不明', 0, '', false], ['2', '途中出場', 0, '', false],
    ['2', '先発・途中交代', 0, '1', true], ['1', 'フル出場', 1, '', true], ['1', '出場', 0, '', false]]);
  assert.ok(!JSON.stringify(g.sheets['出場履歴'].v).includes('http'));
  assert.equal(g.call('apiSetFocus', '43').focus.matches.length, 1);   // ほかの選手には混ざらない
  g.call('apiSetFocus', '58');
  g.today_ = () => '2027-04-01';
  f = g.call('apiNewYear', 2026).focus;
  assert.deepEqual([f.grade, f.matches.length], ['3', 6]);
});

test('取り込んだ記録を直せる', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '学年,日付,相手,出場時間帯\n2,2026-12-12,A高校,フル出場\n');
  const m = g.call('apiLoad').focus.matches[0], v = { 日付: m.date, 相手: 'B大学(決勝)', 出場時間帯: m.time, 記録: 'ゴール' };
  assert.throws(() => g.call('apiSaveOld', m, { ...v, 日付: '' }), /入れてください/);
  g.call('apiSaveOld', m, v);
  const n = g.call('apiLoad').focus.matches;
  assert.deepEqual([n.length, n[0].title, n[0].status, n[0].goals], [1, 'B大学(決勝)', 'フル出場', 1]);
  assert.throws(() => g.call('apiSaveOld', m, v), /変わっています/);
});

test('スプシの行を貼り直すと、同じ試合は直り、二重にならない', () => {
  const g = app();
  g.call('apiSetFocus', '58');   // 2年生
  const line = (...c) => c.join('\t');
  const first = [line('', '2年生'), line('', '年', '月', '日', '相手', '出場時間帯'), line('1', '2026', '12', '12', 'A高校', 'フル出場'), line('2', '2026', '12', '19', 'TRM'),
    line('3', '2026', '12', '23', 'Cup'), line('4', '2026', '12', '25', '', '3本目', '', '', '"https://example.com/a\nhttps://example.com/b"'), line('5', '2025', '3', '30', 'B高校', '前半', '', 'ゴール')].join('\n');
  assert.deepEqual(g.call('apiImportHistory', first), { added: 5, updated: 0, same: 0, skipped: 0 });
  const later = [line('1', '2026', '12', '12', 'C大学', 'フル出場'), line('3', '2026', '12', '23', 'D高校(Cup)', '後半途中交代'), line('4', '2026', '12', '25', 'E高校'), line('6', '2026', '12', '25', 'F高校')].join('\n');
  assert.deepEqual(g.call('apiImportHistory', later), { added: 2, updated: 2, same: 0, skipped: 0 });   // 25日は2件あり、どちらか決められない
  const ms = g.call('apiLoad').focus.matches;
  assert.deepEqual(ms.map(m => [m.date, m.title, m.status, m.grade]).sort(), [['2025-03-30', 'B高校', '先発', '1'], ['2026-12-12', 'C大学', 'フル出場', '2'], ['2026-12-19', 'TRM', '不明', '2'],
    ['2026-12-23', 'D高校(Cup)', '先発・途中交代', '2'], ['2026-12-25', '', '出場', '2'], ['2026-12-25', 'E高校', '不明', '2'], ['2026-12-25', 'F高校', '不明', '2']].sort());
  assert.ok(!JSON.stringify(g.sheets['出場履歴'].v).includes('http'));
});

test('試合を手で足し、消せる。相手は空でもよい', () => {
  const g = app();
  assert.throws(() => g.call('apiSaveOld', null, { 日付: '2026-12-26' }), /先に/);
  g.call('apiSetFocus', '58');
  g.call('apiSaveOld', null, { 日付: '2026-12-26', 出場時間帯: '前半', 記録: 'ゴール' });
  g.call('apiSaveOld', null, { 日付: '2025-06-01', 相手: 'A高校' });
  let ms = g.call('apiLoad').focus.matches;
  assert.deepEqual(ms.map(m => [m.title, m.grade, m.goals]), [['', '2', 1], ['A高校', '1', 0]]);
  g.call('apiDeleteOld', ms[0]);
  ms = g.call('apiLoad').focus.matches;
  assert.deepEqual(ms.map(m => m.title), ['A高校']);
});

test('画面のファイルを変えたら、版の印も変わっている', () => {
  assert.ok(fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8').includes("'" + require('../dev/stamp')() + "'"), 'npm run stamp を実行してください');
  const ver = (f, re) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').match(re)[1];
  assert.equal(ver('sw.js', /const V = '(.+?)'/), ver('index.html', /const VERSION = '(.+?)'/));
});

test('途中交代は先発して下がったこと、途中出場は途中から入ったこと', () => {
  const g = app();
  const f = t => { const p = g.historyPlace_(t); return [p.status, p.started, p.played]; };
  for (const t of ['後半途中交代', '前半途中交代', '途中交代', '後半途中で交代', '前半～後半途中まで']) assert.deepEqual(f(t), ['先発・途中交代', true, true], t);
  for (const t of ['途中出場', '後半途中出場', '前半途中出場', '後半', '後半途中から', '64:06～', '途中出場、途中交代']) assert.deepEqual(f(t), ['途中出場', false, true], t);
  assert.deepEqual(f('3本目途中'), ['出場', false, true]);
  assert.deepEqual(f('フル出場'), ['フル出場', true, true]);
});

test('載っている行はすべて出場に数える。同じ日のアプリの試合に隠れない', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiCreate', EXAMPLE, '2026-12-25');
  g.call('apiImportHistory', '日付,相手,出場時間帯\n2026/12/25,,\n2026/12/25,別の相手,\n2026/12/19,TRM,不明\n');
  const old = g.call('apiLoad').focus.matches.filter(m => m.old);
  assert.deepEqual(old.map(m => [m.title, m.status, m.played, m.started]).sort(), [['', '不明', true, false], ['TRM', '不明', true, false], ['別の相手', '不明', true, false]].sort());
});

test('その試合のときのチームを残せる。列がない古いシートにも足す', () => {
  const g = app();
  g.sheets['出場履歴'].v[0] = g.sheets['出場履歴'].v[0].filter(h => h !== 'チーム');
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '日付,相手,記録\n2026/10/31,A高校,イエロー昇格！\n2026/11/1,TRM,\n2026/11/8,TRM,\n2026/12/6,TRM,イエローカード\n');
  assert.deepEqual(g.call('apiImportHistory', '日付,相手,チーム\n2026/11/1,TRM,セカンド\n2026/11/8,TRM,Yellow'), { added: 0, updated: 2, same: 0, skipped: 0 });
  const teams = () => g.call('apiLoad').focus.matches.map(m => m.team || '');
  assert.deepEqual(teams(), ['', 'イエロー', 'イエロー', 'イエロー']);
  const m = g.call('apiLoad').focus.matches[0];
  g.call('apiSaveOld', m, { 日付: m.date, 相手: m.title, チーム: 'ホワイト' });
  assert.equal(teams()[0], 'ホワイト');
});

test('送り主の名前に空白があっても、試合名に混ざらない', () => {
  const two = EXAMPLE.replace(/連絡者/g, '山田 花');
  assert.deepEqual([parse(two).title, parse(two).opponent], ['3位決定戦', '〇〇高校']);
  assert.deepEqual(parse(two).goals, parse(EXAMPLE).goals);
  assert.equal(parse(EXAMPLE.replace(/連絡者/g, '山田　花').replace('3位決定戦', '御前カップ 準決勝')).title, '御前カップ 準決勝');
  assert.equal(parse('10:00 連絡者 ○○カップ vsA高校\n1.2\n10:30 連絡者 前半終了').title, '○○カップ');
  assert.equal(parse('10:00 連絡者 ○○カップ vsA高校\n1.2').title, '○○カップ');
  // 前の版で保存した試合も、開けば直って見える
  const g = app(), id = g.call('apiCreate', two, '2026-12-25').match.id;
  g.sheets['試合'].v[1][2] = '花 3位決定戦';
  assert.equal(g.call('apiOpen', id).match.title, '3位決定戦');
  assert.equal(g.call('apiLoad').matches[0].title, '3位決定戦');
  const m = g.call('apiRename', id, '冬の大会 3位決定戦', 'B高校').match;
  assert.deepEqual([m.title, m.opponent], ['冬の大会 3位決定戦', 'B高校']);
  assert.throws(() => g.call('apiRename', id, ' ', ''), /入れてください/);
});

test('ユニフォームの色を試合ごとに残せる', () => {
  const g = app(), id = g.call('apiCreate', EXAMPLE, '2026-12-25').match.id;
  assert.equal(g.call('apiOpen', id).match.kit, '白');
  g.sheets['試合'].v = g.sheets['試合'].v.map(r => r.slice(0, 6));   // 列がない前の版のシート
  assert.equal(g.call('apiKit', id, 'ピンク').match.kit, 'ピンク');
  assert.equal(g.as('viewer@example.com', 'apiOpen', id).match.kit, 'ピンク');
  assert.throws(() => g.call('apiKit', id, '黒'), /ありません/);
});

test('写真のカテゴリ分けを、表の日付で保存する。古い表を後から入れても今のカテゴリは変わらない', () => {
  const g = app();
  g.sheets['グループ履歴'].v = g.sheets['グループ履歴'].v.slice(0, 1).map(r => r.slice(0, 5));   // 「日付」の列がない前の版から
  const ps = g.call('apiLoad').players, by = n => ps.find(p => p.number === n), ref = p => ({ row: p.row, number: p.number, name: p.name });
  const put = (date, a, b, lim) => g.call('apiSetGroups', [{ ref: ref(by('58')), group: a, limited: !!lim }, { ref: ref(by('48')), group: b, limited: false }], date);
  const now = (d, n) => { const p = d.players.find(x => x.number === n); return [p.group, p.limited]; };
  const log = (d, n) => plain(d.history.filter(h => h.number === n && !h.same).map(h => [h.date, h.from, h.to]).reverse());
  let d = put('2026-10-10', 'Blue', 'Yellow', true);
  assert.deepEqual([now(d, '58'), now(d, '48')], [['Blue', true], ['Yellow', false]]);
  d = put('2026-08-01', 'Yellow', 'Yellow');   // 古い表
  assert.deepEqual([now(d, '58'), now(d, '48')], [['Blue', true], ['Yellow', false]]);
  assert.deepEqual(log(d, '58').slice(-1), [['2026-10-10', 'Yellow', 'Blue']]);
  assert.deepEqual([g.groupAt_(d.history, by('58'), '2026-09-01'), g.groupAt_(d.history, by('58'), '2026-12-01'), g.groupAt_(d.history, by('58'), '2026-07-01')], ['Yellow', 'Blue', null]);
  const n = g.sheets['グループ履歴'].v.length;
  put('2026-08-01', 'Yellow', 'Yellow');
  assert.equal(g.sheets['グループ履歴'].v.length, n);   // 同じ表は二重に残さない
  d = put('2026-08-01', 'Blue', 'Yellow');   // 直して入れると、後のほうを採る
  assert.equal(g.groupAt_(d.history, by('58'), '2026-08-01'), 'Blue');
  assert.throws(() => put('2026-10-11', 'ない', 'Blue'), /ありません/);
  assert.throws(() => put('', 'Blue', 'Blue'), /日付/);
  assert.throws(() => put('2026-02-30', 'Blue', 'Blue'), /日付/);
  assert.throws(() => g.call('apiSetGroups', [{ ref: { ...ref(by('80')), name: '別人' }, group: 'Blue' }], '2026-10-11'), /やり直して/);
  assert.throws(() => put('2025-10-11', 'Blue', 'Blue'), /やり直して/);   // その年度の名簿にいない
});

test('写真の日付を読む。「/」を「7」と読んでも直し、決められなければ空にする', () => {
  const g = load(), f = t => g.scanDate_(t, '2026-12-28');
  assert.deepEqual(['2026/12/8', '2026 年 9 月 6 日', '2026710720', '202571179', '12月8日'].map(f), ['2026-12-08', '2026-09-06', '2026-10-20', '2025-11-09', '2026-12-08']);
  assert.equal(g.scanDate_('12/8', '2026-04-01'), '2025-12-08');
  assert.deepEqual(['2026/12/98', '2026', '2026年度', '', '99/99'].map(f), ['', '', '', '', '']);
});

test('写真の文字を名簿に照らし合わせ、怪しいものは確信しない', () => {
  const g = load();
  const ps = [['山田 花子', 'やまだ はなこ', '3'], ['山田 花江', 'やまだ はなえ', '2'], ['髙橋 澤', 'たかはし さわ', '1']].map(([name, kana, grade], i) => ({ row: i + 2, number: String(i + 1), name, kana, grade }));
  const hit = c => plain(g.scanMatch_(c, ps)).map(h => [h.player && h.player.name, h.sure]);
  assert.deepEqual(hit([{ text: '高 橋 沢', grade: '1' }, { text: '山田花子', grade: '3' }]), [['髙橋 澤', true], ['山田 花子', true]]);
  assert.deepEqual(hit([{ text: '山田', grade: '' }])[0][1], false);
  assert.deepEqual(hit([{ text: 'ーー', grade: '2' }]), [[null, false]]);
  assert.equal(g.scanGroup_('ye11ow', [{ name: 'Blue' }, { name: 'Yellow' }]), 'Yellow');
  assert.equal(g.scanGroup_('山田', [{ name: 'Blue' }]), '');
});

test('去年の名簿を入れると、去年の試合はその名前で出て、今の選手とつながる', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  const now = g.call('apiLoad').players, name = n => now.find(p => p.number === n);
  // 名簿を入れる前は、今の2・3年生を1学年下げて見せる
  const early = g.call('apiLoad');
  assert.equal(early.guessed, 2025);
  assert.deepEqual([early.past[2025].length, early.focus.years[2025].grade], [now.filter(p => Number(p.grade) > 1).length, '1']);
  const csv = ['年度,背番号,名前,ふりがな,学年,区分', `2025,58,${name('58').name.replace(/ /g, '')},,1,MF`, `2025,48,別の字,${name('48').kana},1,DF`, '2025,80,卒業 生,そつぎょう せい,3,GK', '2025,,世話 係,せわ かかり,3,MG', ',1,年度 なし,,1,'].join('\n');
  assert.deepEqual(g.call('apiImportCsv', csv), { added: 4, updated: 0, skipped: 1, linked: 2, past: true });
  assert.deepEqual(g.call('apiImportCsv', csv), { added: 0, updated: 4, skipped: 1, linked: 0, past: true });
  const d = g.call('apiLoad');
  assert.deepEqual([d.year, d.players.length, d.past[2025].length, d.guessed], [2026, now.length, 4, 0]);
  const id = g.call('apiCreate', '10:00 連絡者 TRM vsA高校\n80.58.48.1.2.3.4.5.6.7.8', '2025-10-05').match.id;
  assert.equal(player(g.call('apiOpen', id), '80').name, '卒業 生');
  const f = g.call('apiLoad').focus;
  assert.deepEqual([f.number, f.matches.length, f.matches[0].grade], ['58', 1, '1']);
  assert.deepEqual([f.years[2025].grade, f.years[2026].grade], ['1', '2']);   // 年度ごとの学年
  assert.throws(() => g.call('apiImportCsv', '年度,名前\n2026,今年 人'), /今の名簿/);
  g.today_ = () => '2027-04-02';   // 去年の名簿があっても、新学年に切り替えられる
  const next = g.call('apiNewYear', 2026);
  assert.deepEqual([next.year, Object.keys(next.past), next.focus.number, next.focus.matches.length], [2027, ['2025', '2026'], '58', 1]);
});

test('合言葉は長さ自由。合えば期限なしで入れ、変えると前の合言葉の端末は入れなくなる', () => {
  const g = app(), owner = g.login('owner@example.com'), enter = w => g.post('', { fn: 'enter', word: w });
  assert.match(enter('あ').error, /まだ決まっていません/);
  assert.match(g.post(g.login('viewer@example.com'), { fn: 'setWord', word: 'x' }).error, /Googleでログイン/);
  assert.match(g.post(owner, { fn: 'setWord', word: ' ' }).error, /入れてください/);
  assert.equal(g.post(owner, { fn: 'setWord', word: 'A' }).ok, true);
  assert.ok(!JSON.stringify(g.props).includes('"A"'));   // そのままの文字では残さない
  const pass = enter(' ａ ').pass;
  assert.equal(g.post(pass, { fn: 'load' }).role, 'edit');
  assert.match(g.post(pass, { fn: 'setWord', word: 'B' }).error, /Googleでログイン/);
  assert.equal(enter('b').ok, false);
  g.post(owner, { fn: 'setWord', word: 'B' });
  assert.equal(g.post(pass, { fn: 'load' }).code, 'login');
  assert.equal(enter('A').ok, false);
  assert.equal(enter('b').ok, true);
});

test('合言葉を続けてまちがえると、正しくてもしばらく入れない', () => {
  const g = app(), owner = g.login('owner@example.com');
  g.post(owner, { fn: 'setWord', word: '1' });
  const pass = g.post('', { fn: 'enter', word: '1' }).pass;
  for (let i = 0; i < 10; i++) assert.match(g.post('', { fn: 'enter', word: 'x' }).error, /違います/);
  assert.match(g.post('', { fn: 'enter', word: '1' }).error, /10分後/);
  assert.equal(g.post(pass, { fn: 'load' }).ok, true);   // もう入れている端末はそのまま
  g.props.WORD_MISS = '10|1';
  assert.equal(g.post('', { fn: 'enter', word: '1' }).ok, true);
  assert.equal(g.props.WORD_MISS, undefined);
});

test('履歴の試合に文面から図を付けると1試合にまとまり、履歴の内容も残る', () => {
  const g = app();
  g.sheets['出場履歴'].v[0] = g.sheets['出場履歴'].v[0].filter(h => h !== '試合ID');   // 前の版で作ったシート
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '日付,相手,記録,チーム\n2026/12/24,TRM,ゴール,イエロー\n2026/12/24,別の試合,,');
  const old = g.call('apiLoad').focus.matches.find(m => m.title === 'TRM');
  assert.throws(() => g.call('apiCreate', EXAMPLE, '2026-12-25', { old: { ...old, title: 'x' } }), /記録が変わっています/);
  const v = g.call('apiCreate', EXAMPLE, '2026-12-25', { old });
  assert.equal(v.match.date, '2026-12-24');
  const ms = g.call('apiLoad').focus.matches;
  assert.equal(ms.length, 2);
  const m = ms.find(x => x.id === v.match.id);
  assert.deepEqual([m.team, m.goals, m.played, !!m.old], ['イエロー', 1, true, false]);
});

test('出場時間を連絡の時刻から計算する', () => {
  const g = app(), end = EXAMPLE + '\n12:53 連絡者 終了 4-0\n3位になりました。';
  const calc = (text, n) => {
    const v = g.call('apiCreate', text, '2026-12-25');
    g.call('apiSetFocus', n);
    const m = g.call('apiLoad').focus.matches.find(x => x.id === v.match.id);
    return [m.minutes, m.parts];
  };
  assert.deepEqual(calc(end, '58'), [47, [29, 18]]);
  assert.deepEqual(calc(end, '43'), [61, [29, 32]]);
  assert.deepEqual(calc(end, '27'), [14, [0, 14]]);
  assert.deepEqual(calc(end.replace('11:47', '11:10'), '43'), [64, [32, 32]]);   // メンバーの連絡がずっと前
  assert.deepEqual(calc(end.replace('12:16', '12:06 連絡者 in 27\nout 58\n12:16'), '58')[1][0], 19);   // 前半の交代
  assert.deepEqual(calc(EXAMPLE.replace(/12:16.*\n/, ''), '43'), [70, [35, 35]]);   // 時刻が足りなければ標準
});

test('続けた入れ替えをまとめて保存しても、1回ずつと同じになる', () => {
  const mk = () => { const g = app(); return [g, g.call('apiCreate', EXAMPLE, '2026-12-25').match.id]; };
  const [g, a] = mk(), [h, b] = mk();
  const list = [['first', { slotId: 'LWG', number: '43' }, { slotId: 'CF', number: '96' }, null], ['first', { slotId: 'LWG', number: '96' }, { slotId: '', number: '27' }, null]];
  const one = list.map(x => g.call('apiSwap', a, ...x)).pop(), all = h.call('apiSwaps', b, list);
  assert.deepEqual(plain([all.stages, all.undo]), plain([one.stages, one.undo]));
  assert.throws(() => h.call('apiSwaps', b, list), /ほかの人/);
});

test('部のロゴは「設定」にあるときだけ、画像の形のものを出す', () => {
  const g = app();
  assert.equal(g.call('apiLoad').logo, '');
  g.sheets['設定'].v.push(['LOGO_CLUB', 'data:image/webp;base64,UklGRg==']);
  assert.equal(g.call('apiLoad').logo, 'data:image/webp;base64,UklGRg==');
  g.sheets['設定'].v[g.sheets['設定'].v.length - 1][1] = 'https://example.com/a.png';
  assert.equal(g.call('apiLoad').logo, '');
});

// 届いた履歴をシートに入れてから、登録する
const talk_ = (g, text, limit, name) => g.call('apiTalk', g.call('apiTalkAdd', text, name), limit);
test('LINEのトーク履歴から、試合の連絡だけを取り出す', () => {
  const g = app(), log = EXAMPLE.split('\n').reduce((a, l) => { const m = l.match(/^(\d{1,2}:\d{2}) (\S+) (.*)$/); if (m) a.push([m[1], m[2], m[3]]); else a[a.length - 1][2] += '\n' + l; return a; }, []);
  const talk = [['07:10', '保護者', '集合は 8:30 です。1.水筒 2.タオル'], ...log.slice(0, 1), ['11:50', '保護者', '頑張れ'], ...log.slice(1)];
  const phone = l => '[LINE] グループのトーク履歴\n保存日時：2026/12/25 13:00\n\n2026/12/25(金)\n' + l.map(([t, n, b]) => t + '\t' + n + '\t' + (/\n/.test(b) ? '"' + b + '"' : b)).join('\n');
  const ampm = phone(talk).replace(/^(\d\d):(\d\d)\t/gm, (_, h, m) => (h < 12 ? '午前' : '午後') + String(h % 12 || 12).padStart(2, '0') + ':' + m + '\t').replace(/\n/g, '\r\n');
  const pc = '2026.12.25 金曜日\n' + talk.map(x => x.join(' ')).join('\n');
  const want = app().call('apiCreate', EXAMPLE, '2026-12-25');
  for (const text of [phone(talk), ampm, pc]) {
    const list = talk_(g, text).list;
    assert.equal(list.length, 1);
    assert.doesNotMatch(list[0].text, /頑張れ|水筒/);
    const v = app().call('apiCreate', list[0].text, list[0].date);
    assert.deepEqual(plain([v.stages, v.goals, v.subs, v.match.date]), plain([want.stages, want.goals, want.subs, '2026-12-25']));
  }
  assert.throws(() => talk_(g, 'こんにちは'), /見つかりません/);

  // 公式戦の番号で登録した試合の続きは、前に選んだ答えをそのまま使う
  const o = app(), off = talk_(o, phone(talk.slice(0, 2))).list[0], need = o.call('apiCreate', off.text, off.date, { official: true }).need;
  const map = {}; need.forEach(n => { map[n.key] = n.token === '43' ? '27' : n.token; });
  const ov = o.call('apiCreate', off.text, off.date, { official: true, map });
  const on = talk_(o, phone(talk.slice(0, 4))).list[0];
  assert.equal(on.state, 'more');
  const ou = o.call('apiCreate', on.text, on.date, { replace: on.id });
  assert.deepEqual(plain(ou.stages.first), plain(ov.stages.first));

  const k = app();
  // 途中で送り、配置を直してから、続きを送る
  const half = talk_(k, phone(talk.slice(0, 5))).list[0];
  assert.equal(half.state, 'new');
  const a = k.call('apiCreate', half.text, half.date), s = a.stages.first, at = id => ({ slotId: id, number: s.find(x => x.slotId === id).number });
  k.call('apiSwap', a.match.id, 'first', at('LWG'), at('RWG'), null);
  const more = talk_(k, phone(talk)).list[0];
  assert.deepEqual([more.state, more.id], ['more', a.match.id]);
  const b = k.call('apiCreate', more.text, more.date, { replace: more.id });
  assert.equal(b.match.id, a.match.id);
  assert.equal(b.goals.length, want.goals.length);
  assert.equal(b.stages.first.find(x => x.slotId === 'LWG').number, at('RWG').number);
  assert.equal(k.call('apiLoad').matches.length, 1);
  assert.equal(talk_(k, phone(talk)).list[0].state, 'same');
  assert.throws(() => k.call('apiCreate', more.text + '\n終わり', more.date, { replace: 'なし' }), /見つかりません/);
});

test('トーク履歴の試合を自動で登録し、確かでないものは残し、まとめて取り消せる', () => {
  const line = l => '2026/12/20(日)\n' + l.join('\n');
  const eleven = '42.48.80.37.58.18.96.33.34.43.39';
  const text = line(['09:00\t連絡者\t"TRM vs A高校\n' + eleven + '"', '11:00\t連絡者\t"TRM vs B高校\n1.2.3.4.5.6.7.8.9.10.11"', '13:00\t連絡者\t"TRM vs C高校\n42.48.80.37.58.18.96"']);
  const g = app();
  const r = talk_(g, text, 8), by = n => r.list.find(x => x.opponent.startsWith(n));
  assert.equal(r.made.length, 1);
  assert.equal(by('A').state, 'same');
  assert.ok(by('B').hold && by('C').hold);
  assert.deepEqual(plain(by('C').names.map(n => [n.label, n.list.length, n.list[0].number])), [['前半', 7, '42']]);
  assert.equal(talk_(g, text, 8).made.length, 0);   // 2回送っても増えない
  const before = g.call('apiLoad').matches.length;
  g.call('apiTalkUndo', r.made);
  assert.equal(g.call('apiLoad').matches.length, before - 1);
  assert.equal(g.sheets['配置'].v.length, 1);
});

test('「59アウト」「アウト2.54」「OUT 10 46」の交代と、🆚の相手を読む', () => {
  const p = app().parseMessage_('10:00 連絡者 東海リーグ\n🆚A大学\n1.2.3.4.5.6.7.8.9.10.11\n10:10 連絡者 5アウト\n15イン\n10:20 連絡者 アウト2.4\nイン22.24\n10:30 連絡者 OUT 10 11\nIN 20 21\n10:40 連絡者 得点PK7');
  assert.deepEqual([p.title, p.opponent], ['東海リーグ', 'A大学']);
  assert.deepEqual(plain(p.subs.map(s => [s.out, s.in])), [[['5'], ['15']], [['2', '4'], ['22', '24']], [['10', '11'], ['20', '21']]]);
  assert.equal(p.goals.length, 1);
});

test('注目選手が出ていない試合に、過去の記録を結びつけない', () => {
  const talk = '2026/12/20(日)\n09:00\t連絡者\t"TRM vs A高校\n42.48.80.37.58.18.96.33.34.43.39"';
  const link = n => {
    const g = app(); g.call('apiSetFocus', n);
    g.call('apiImportHistory', '学年,日付,相手\n2,2026-12-20,TRM');
    talk_(g, talk, 8);
    const v = g.sheets['出場履歴'].v; return v[1][v[0].indexOf('試合ID')] || '';
  };
  assert.ok(link('58'));
  assert.equal(link('27'), '');
});

test('読み取り方が変わったら、登録済みの試合を1回だけ読み直す', () => {
  const g = app(), v = g.call('apiCreate', EXAMPLE, '2026-12-25');
  while (g.call('apiInit'));
  const before = JSON.stringify(g.sheets['配置'].v);
  g.sheets['設定'].v = g.sheets['設定'].v.filter(r => r[0] !== 'READ');
  g.sheets['配置'].v = g.sheets['配置'].v.filter(r => r[1] !== '交代後');
  while (g.call('apiInit'));
  assert.equal(g.sheets['配置'].v.length, JSON.parse(before).length);
  assert.equal(g.call('apiOpen', v.match.id).match.id, v.match.id);
  assert.equal(g.call('apiInit'), false);
});

test('LINEの履歴を複数残し、直して登録し直す・外す・消すができる', () => {
  const g = app(), eleven = '42.48.80.37.58.18.96.33.34.43.39';
  const log = (name, d, l) => '[LINE] ' + name + 'のトーク履歴\n保存日時：x\n\n' + d + '\n' + l.join('\n');
  const one = log('グループ1', '2026/12/20(日)', ['09:00\t連絡者\t"TRM vs A高校\n' + eleven + '"', '13:00\t連絡者\t"TRM vs C高校\n42.48.80.37.58.18.96"']);
  const a = talk_(g, one, 8), id = g.call('apiTalkAdd', one);
  g.call('apiTalkAdd', 'x\n2026/12/21(月)\n09:00\t連絡者\t"TRM vs D高校\n' + eleven + '"', '[LINE] グループ2のトーク.txt');
  const sum = () => plain(g.call('apiLoad').talks.map(t => [t.name, t.total, t.done, t.skip])).sort();
  assert.deepEqual(sum(), [['グループ1', 2, 1, 0], ['グループ2', 1, 0, 0]]);
  // 7人しかない試合を直して登録する
  const c = a.list.find(t => t.opponent === 'C高校');
  assert.ok(c.hold);
  const v = g.call('apiTalkMake', id, c.date, c.key, c.text + '.33.34.43.39');
  assert.equal(v.match.opponent, 'C高校');
  assert.deepEqual(sum()[0], ['グループ1', 2, 2, 0]);
  // 登録済みを直しても、試合は増えない
  const w = g.call('apiTalkMake', id, c.date, c.key, c.text.replace('C高校', 'E高校') + '.33.34.43.39\n13:20 連絡者 得点58');
  assert.deepEqual([w.match.id, w.goals.length, g.call('apiLoad').matches.length], [v.match.id, 1, 2]);
  // もう一度届いても、直した文は残る
  assert.match(talk_(g, one, 8).list.find(t => t.key === c.key).text, /E高校/);
  // 取り消すと、自動では入らない。戻せば入る
  g.call('apiTalkUndo', [v.match.id]);
  assert.equal(talk_(g, one, 8).made.length, 0);
  g.call('apiTalkSkip', id, c.date, c.key, false);
  assert.equal(talk_(g, one, 8).made.length, 1);
  g.call('apiTalkDrop', id);
  assert.deepEqual(sum(), [['グループ2', 1, 0, 0]]);
  assert.equal(g.call('apiLoad').matches.length, 2);
});

test('スマホの通知を受け取り、試合にする。切れていたら知らせて、貼り直すまで登録しない', () => {
  const g = app(), t = g.login('owner@example.com'), key = g.post(t, { fn: 'noteKey' }).key;
  assert.match(g.post(g.login('viewer@example.com'), { fn: 'noteKey' }).error, /見るだけ/);
  const send = (text, k = key, big = '{not_text_big}') => g.gas.doPost({ postData: { contents: ['NOTE', '@@key', k, '@@title', 'グループ1', '@@text', text, '@@big', big, '@@lines', '{not_text_lines}', '@@end'].join('\n') } }).text;
  // 鍵が違えば断り、鍵だけでは読めない
  assert.match(send('得点58', key + 'x'), /作り直して/);
  assert.equal(g.post(key, { fn: 'load' }).code, 'login');
  assert.match(send('{notification}'), /試しの送信/);
  // 試合以外は残さない
  const count = () => g.sheets['LINE通知'].v.filter(r => r.some(Boolean)).length - 1;
  for (const x of ['おつかれさまでした!', 'パスコード: 691148', '部費は24,000円です。\n期限は2月24日です。振込先は別に案内します。よろしくお願いいたします', 'https://example.com/12']) assert.equal(send('連絡者 : ' + x), 'OK');
  assert.equal(count(), 0);
  const eleven = '42.48.80.37.58.18.96.33.34.43.39';
  assert.equal(send('連絡者 : TRM vs A高校\n' + eleven), 'OK');
  assert.equal(send('連絡者 : TRM vs A高校\n' + eleven), 'OK');   // 出し直しは増えない
  assert.equal(count(), 1);
  const go = () => { const r = g.call('apiTalkNotes'); return r.talks.map(x => g.call('apiTalk', x.id, 8, x.dates)); };
  const a = go()[0];
  assert.deepEqual([a.made.length, a.list[0].opponent], [1, 'A高校']);
  assert.equal(go().length, 0);   // 新しい通知がなければ、何も変えない
  assert.equal(send('連絡者 : 得点 58'), 'OK');
  const b = go()[0];
  assert.deepEqual([b.added, g.call('apiOpen', a.made[0]).goals.length, g.call('apiLoad').matches.length], [1, 1, 1]);
  // 切れた連絡
  assert.match(send('連絡者 : in 27\nout 4…'), /途中で切れ/);
  const c = go()[0].list[0];
  assert.match(c.hold, /途中で切れ/);
  const id = g.call('apiLoad').talks[0].id;
  assert.throws(() => g.call('apiTalkMake', id, c.date, c.key, c.text), /貼ってから/);
  const v = g.call('apiTalkMake', id, c.date, c.key, c.text.replace(/out 4…\n.*/, 'out 48'));
  assert.deepEqual([v.match.id, v.subs.length, v.goals.length], [a.made[0], 1, 1]);
  // 直したあとの連絡も続く。直した文は残る
  assert.equal(send('連絡者 : 得点 43'), 'OK');
  go();
  const o = g.call('apiOpen', a.made[0]);
  assert.deepEqual([o.goals.length, o.subs.length], [2, 1]);
  // 長い文が big に入っていればそちらを使う。人数が足りなければ知らせる
  assert.equal(send('連絡者 : TRM vs B高校…', key, '連絡者 : TRM vs B高校\n' + eleven), 'OK');
  assert.match(send('連絡者 : 42.48.80.37.58.18.96.33'), /8人/);
});

test('試合カテゴリを読み、表記をそろえ、列のない表もこれまでどおり読む', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  const line = (...c) => c.join('\t'), top = line('No', '年', '月', '日', '試合カテゴリ', '相手', '出場時間帯', 'ポジション', 'ゴール、シュート');
  const rows = [line('1', '2026', '12', '12', 'リーガＳ　', 'A大学', 'フル出場', '', 'ゴール'), line('2', '2026', '12', '19', 'TRM', 'B高校', '2本目')];
  g.call('apiImportHistory', [top, ...rows].join('\n'));
  assert.deepEqual(g.call('apiImportHistory', rows.join('\n')).same, 2);   // 見出しなしでも同じに読む
  const ms = g.call('apiLoad').focus.matches;
  assert.deepEqual(ms.map(m => [m.category, m.title, m.time, m.goals]), [['TRM', 'B高校', '2本目', 0], ['リーガS', 'A大学', 'フル出場', 1]]);
  g.call('apiSaveOld', ms[0], { 日付: ms[0].date, 試合カテゴリ: '御殿場Cup', 相手: 'B高校', 出場時間帯: '2本目' });
  assert.equal(g.call('apiLoad').focus.matches[0].category, '御殿場Cup');
  // 図のある試合とつながれば、カテゴリも引き継ぐ
  g.call('apiSaveOld', null, { 日付: '2026-12-25', 試合カテゴリ: '御殿場Cup', 相手: '〇〇高校' });
  g.call('apiCreate', EXAMPLE, '2026-12-25');
  const m = g.call('apiLoad').focus.matches.filter(x => x.date === '2026-12-25');
  assert.deepEqual([m.length, m[0].category], [1, '御殿場Cup']);
  const c = load().category_;
  assert.deepEqual(['U-18東海リーグ', 'リーガSファイナル', '練習試合', '準決勝'].map(t => c(t, true)), ['東海U18リーグ', 'リーガSファイナル', 'TRM', '']);
});

test('同じ日に同じ相手と2試合あっても、カテゴリで見分けて取り違えない', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  const line = (...c) => c.join('\t'), top = line('No', '年', '月', '日', '試合カテゴリ', '相手', '出場時間帯');
  const a = line('1', '2026', '12', '23', '御殿場Cup TRM', 'A高校', '途中出場'), b = line('2', '2026', '12', '23', '御殿場Cup', 'A高校', '後半途中交代');
  assert.equal(g.call('apiImportHistory', [top, a, b].join('\n')).added, 2);
  assert.deepEqual(g.call('apiImportHistory', [top, b, a].join('\n')), { added: 0, updated: 0, same: 2, skipped: 0 });
  const get = () => g.call('apiLoad').focus.matches.map(m => [m.category, m.title, m.time]).sort();
  assert.deepEqual(get(), [['御殿場Cup TRM', 'A高校', '途中出場'], ['御殿場Cup', 'A高校', '後半途中交代']]);
  const m = g.call('apiLoad').focus.matches.find(x => x.category === '御殿場Cup TRM');
  g.call('apiSaveOld', m, { 日付: m.date, 試合カテゴリ: m.category, 相手: m.title, 出場時間帯: '後半' });
  assert.deepEqual(get(), [['御殿場Cup TRM', 'A高校', '後半'], ['御殿場Cup', 'A高校', '後半途中交代']]);
});

test('大会名が文面の別の行にあっても、試合カテゴリが付く', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiCreate', EXAMPLE.replace('11:47 連絡者 3位決定戦　vs', '11:47 連絡者 御殿場cup\n2日目\nvs'), '2026-12-24');
  g.call('apiCreate', EXAMPLE, '2026-12-25');
  assert.deepEqual(g.call('apiLoad').focus.matches.map(m => m.category), ['', '御殿場Cup']);
});

test('出場時間を0にした試合は、番号があっても出場に数えない。空欄に戻せば元どおり', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  const id = g.call('apiCreate', EXAMPLE, '2026-12-25').id || g.call('apiLoad').focus.matches[0].id;
  const get = () => { const m = g.call('apiLoad').focus.matches[0]; return [m.played, m.started, m.status, m.goals]; };
  const was = get();
  assert.equal(was[0], true);
  g.call('apiSaveRecord', id, '58', { 出場時間: '0' });
  assert.deepEqual(get(), [false, false, '出場なし', 0]);
  g.call('apiSaveRecord', id, '58', {});
  assert.deepEqual(get(), was);
});

const TRM = '10:00 連絡者 TRM vs見本高\n1本目\n80.33.42.34.48.39.18.43.96.75.練習生\n10:25 連絡者 1本目終了 1-0\n10:30 連絡者 2本目\n80 58 33 42 34 48 39 18\n43 96 75\n10:45 連絡者 得点 58\n10:50 連絡者 out 58\nin 71\n11:00 連絡者 2本目終了\n11:05 連絡者 3本目\n交代なし\n11:15 連絡者 IN 58\n11:16 連絡者 OUT 43\n11:35 連絡者 終了';

test('○本目と続く練習試合は、本ごとの図になる', () => {
  const g = app(), p = g.parseMessage_(TRM), on = (v, k) => v.stages[k].map(a => a.number);
  assert.deepEqual([p.title, p.opponent, p.games.map(x => x.label + x.list.length).join()], ['TRM', '見本高', '1本目11,2本目11,3本目11']);
  const v = g.call('apiCreate', TRM, '2026-12-20');
  assert.deepEqual(Object.keys(v.stages), ['g1', 'g2', 'g2a', 'g3', 'g3a']);
  assert.ok(on(v, 'g2').includes('58') && !on(v, 'g2a').includes('58') && !on(v, 'g3').includes('58') && on(v, 'g3a').includes('58'));
  assert.ok(on(v, 'g1').includes('901'));   // 練習生は仮の番号
  assert.ok(!v.warnings.some(w => /901|つながって/.test(w)));
  const m = g.call('apiSetFocus', '58').focus.matches[0];
  assert.deepEqual([m.status, m.started, m.goals, m.minutes, m.parts.join(), m.partNames.join()], ['出場', false, 1, 35, '20,15', '2本目,3本目']);
  const a = v.stages.g3a.filter(x => x.number);
  assert.equal(g.call('apiSwap', v.match.id, 'g3a', a[0], a[1]).stages.g3a.find(x => x.slotId === a[0].slotId).number, a[1].number);
  assert.deepEqual(g.parseMessage_('10:00 A TRM vs見本高 2本目\n80.33.42.34.48.39.18.43.96.75.58').games.length, 0);   // 1本だけなら今までどおり
});

test('番号の訂正と、矢印の交代を読む', () => {
  const g = app(), L = '80.33.42.34.48.39.18.43.96.75.58';
  assert.ok(g.parseMessage_('10:00 A vs見本高\n' + L + '\n10:03 A 58ではなく71').first.includes('71'));
  assert.ok(g.parseMessage_('10:00 A vs見本高\n' + L + '\n10:03 A 訂正 58→71').first.includes('71'));
  const p = g.parseMessage_('10:00 A vs見本高\n' + L + '\n10:03 A 交代58→71');
  assert.deepEqual([p.first.includes('58'), p.subs[0].in.join(), p.subs[0].out.join()], [true, '71', '58']);
});

test('LINEの履歴のうち、注目選手が出ている試合は起動時に作られる。出ていない○本目の試合は止めておく', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiTalkAdd', '[LINE] 見本の会のトーク履歴\n保存日時：2026/12/26 10:00\n\n2026/12/20(日)\n' + TRM + '\n2026/12/21(月)\n' + TRM.replace(/58/g, '92').replace('見本高', '別の高'), '見本');
  g.sheets['設定'].v = g.sheets['設定'].v.filter(r => r[0] !== 'READ');
  while (g.call('apiInit'));
  const ms = g.call('apiLoad').matches;
  assert.deepEqual(ms.map(m => m.opponent), ['見本高']);
  while (g.call('apiInit'));
  assert.equal(g.call('apiLoad').matches.length, 1);
});

test('写真の見出し行は選手にしない。読み直した文字は、近いほうを使う', () => {
  const g = load();
  assert.deepEqual(['名前', '名 前', '氏名', 'No.', '12', 'GK'].map(t => g.scanTitle_(t)), Array(6).fill(true));
  assert.deepEqual(['前田 花', '西 礼', '森 名', '名取 前子'].map(t => g.scanTitle_(t)), Array(4).fill(false));
  const ps = [{ row: 2, number: '1', name: '山田 花子', kana: '', grade: '3' }, { row: 3, number: '2', name: '川上 桜', kana: '', grade: '3' }];
  assert.equal(g.scanMatch_([{ text: 'ーー', texts: ['ーー', '山田花了'], grade: '' }], ps)[0].player.name, '山田 花子');
});

test('写真の列は、見出し・色・左からの並びでグループを決める', () => {
  const g = load(), gs = [['Blue', '#7ec8ee'], ['Yellow', '#ffff00'], ['White', '#ffffff'], ['リハビリ', '#ebcdee']].map(([name, color]) => ({ name, color }));
  const no = { text: '', tint: '' }, is = text => ({ text, tint: '' }), on = tint => ({ text: '', tint });
  const of = (...h) => Array.from(g.scanHeads_(h, gs));
  assert.deepEqual(of(no), ['Blue']);
  assert.deepEqual(of(no, no), ['Blue', 'White']);
  assert.deepEqual(of(no, is('Yellow')), ['Blue', 'Yellow']);
  assert.deepEqual(of(no, no, no), ['Blue', 'Yellow', 'White']);
  assert.deepEqual(of(is('Blue'), no, on('リハビリ')), ['Blue', 'Yellow', 'リハビリ']);
  assert.deepEqual(of(is('Blue'), is('White'), no), ['Blue', 'White', 'リハビリ']);
  assert.deepEqual(of(no, no, no, no), ['Blue', 'Yellow', 'White', 'リハビリ']);
  assert.equal(g.scanTint_([130, 200, 235], gs), 'Blue');
  assert.equal(g.scanTint_([250, 245, 40], gs), 'Yellow');
  assert.equal(g.scanTint_([240, 240, 238], gs), '');
});

// ---- 大会ごとの公式戦の背番号 ----
const CUP_TEXT = '10:00 連絡者 決勝 vsA高校\n1.2.3.4.5.6.7.8.9.10.11\n10:40 連絡者 前半終了 1-0\n10:50 連絡者 後半開始\n11:00 連絡者 得点9\n11:05 連絡者 in 12\nout 2';
const cupNos = () => NAMED.slice(0, 12).map((p, i) => ({ no: String(i + 1), number: p[0], name: p[1] }));
const cupped = () => { const g = named(); const id = g.call('apiCupSave', '', { name: '冬の大会', from: '2026-12-27', to: '2027-01-10' }, cupNos()).id; return { g, id }; };

test('大会の期間中は、大会の番号で書かれた連絡を自動でいつもの選手に直す', () => {
  const { g, id } = cupped();
  const v = g.call('apiCreate', CUP_TEXT, '2026-12-30');
  assert.equal(v.match.cup, id);
  assert.deepEqual(v.goals, [{ time: '11:00', number: NAMED[8][0] }]);
  assert.equal(v.nos[NAMED[8][0]], '9');
  assert.deepEqual([v.subs[0].in, v.subs[0].out], [[NAMED[11][0]], [NAMED[1][0]]]);
  assert.equal(g.call('apiLoad').cups[0].nos.length, 12);
  // 期間の端は含み、外は今までどおり
  assert.equal(g.call('apiCreate', CUP_TEXT, '2027-01-10').match.cup, id);
  assert.equal(g.call('apiCreate', CUP_TEXT, '2026-12-26').match.cup, '');
  // 大会にない番号が混ざれば、いつもの番号
  const usual = CUP_TEXT.replace('10.11', '10.99');
  assert.equal(g.call('apiCreate', usual, '2026-12-31').match.cup, '');
});

test('読み違えた試合は、いつもの番号と大会の番号を選び直せる', () => {
  const { g, id } = cupped();
  const a = g.call('apiCreate', CUP_TEXT, '2026-12-30');
  const b = g.call('apiCupPick', a.match.id, '-');
  assert.deepEqual([b.match.id, b.match.cup, b.goals[0].number], [a.match.id, '', '9']);
  assert.equal(g.call('apiCupPick', a.match.id, id).goals[0].number, NAMED[8][0]);
  assert.equal(g.call('apiLoad').matches.length, 1);
});

test('大会の番号を直すと登録済みの試合も直り、大会を消しても試合は残る', () => {
  const { g, id } = cupped();
  const m = g.call('apiCreate', CUP_TEXT, '2026-12-30').match.id;
  const nos = cupNos(), was = nos[8].no; nos[8].no = nos[9].no; nos[9].no = was;
  g.call('apiCupSave', id, { name: '冬の大会', from: '2026-12-27', to: '2027-01-10' }, nos);
  assert.equal(g.call('apiOpen', m).goals[0].number, NAMED[9][0]);
  assert.equal(g.call('apiCupDelete', id).cups.length, 0);
  const v = g.call('apiOpen', m);
  assert.deepEqual([v.goals[0].number, v.match.cup], [NAMED[9][0], '']);
});

test('大会の重なりは聞き、おかしな登録は断る', () => {
  const { g } = cupped(), v = { name: '別の大会', from: '2026-12-27', to: '2026-12-31' };
  assert.throws(() => g.call('apiCupSave', '', { ...v, to: '2026-12-01' }, []), /前になっています/);
  assert.throws(() => g.call('apiCupSave', '', v, [{ ...cupNos()[0] }, { ...cupNos()[1], no: '1' }]), /2人に付いています/);
  assert.throws(() => g.call('apiCupSave', '', { ...v, name: '' }, []), /大会名/);
  const nos = cupNos().map((x, i, a) => ({ ...x, no: a[(i + 1) % 12].no }));
  g.call('apiCupSave', '', v, nos);
  assert.throws(() => g.call('apiCreate', CUP_TEXT, '2026-12-30'), /どちらの番号か/);
});

test('LINEの連絡も、期間中は大会の番号で自動登録し、注目選手の出場に数える', () => {
  const g = named(), day = '2026/12/30(水)', line = CUP_TEXT.replace(/連絡者 /g, '連絡者\t').replace(/^(\d\d:\d\d) /gm, '$1\t');
  const log = '[LINE] 連絡のトーク履歴\n保存日時：2026/12/30 20:00\n\n' + day + '\n' + line;
  g.call('apiSetFocus', NAMED[8][0]);
  const id = g.call('apiTalkAdd', log, 'a.txt');
  assert.match(g.call('apiTalk', id, 8).list[0].hold, /公式戦の番号/);
  g.call('apiCupSave', '', { name: '冬の大会', from: '2026-12-27', to: '2027-01-10' }, cupNos());
  assert.equal(g.call('apiLoad').matches.length, 1);   // 保留だった連絡が、大会を足しただけで入る
  const r = g.call('apiTalk', id, 8);
  assert.deepEqual([r.made.length, r.list[0].state], [0, 'same']);
  assert.equal(r.list[0].cup, '冬の大会');
  const f = g.call('apiLoad').focus.matches[0];
  assert.deepEqual([f.played, f.goals], [true, 1]);
});

test('大会ページの選手一覧を貼ると、番号と選手が合う', () => {
  const { g } = cupped(), players = g.call('apiLoad').players;
  const row = (p, i) => [i + 1, i ? 'DF' : 'GK', p[1], '3年/どこかのSC', '1', '80', '0'];
  const want = Object.fromEntries(NAMED.map((p, i) => [p[0], String(i + 1)]));
  for (const sep of ['\t', '\n']) {
    const r = g.cupPaste_('No.\tPos.\t選手名\n' + NAMED.map((p, i) => row(p, i).join(sep)).join('\n') + '\n監督\t誰か', players);
    assert.deepEqual({ ...r.found }, want); assert.equal(r.lost.length, 0);
  }
  assert.deepEqual({ ...g.cupPaste_(NAMED.map((p, i) => row(p, i).slice(0, 3).join(' ')).join('\n'), players).found }, want);
  assert.deepEqual([...g.cupPaste_('5\tDF\t知らない 人', players).lost], ['5 知らない 人']);
});

// ---- 標準の時間と昔の記録 ----
test('標準の時間は、練習試合30分、大会とリーグ35分、ファイナルと選手権40分', () => {
  const g = app(), u = c => { const x = g.usualMinutes_(c); return [x.half, x.game].join(); };
  assert.deepEqual(['TRM', '御殿場Cup TRM', '御殿場Cup', 'リーガS', '', 'リーガSファイナル', '2026 選手権'].map(u), ['30,30', '30,30', '30,30', '35,30', '35,30', '40,30', '40,30']);
  const m = (t, c) => g.minutesOf_(t, c || 'TRM');
  assert.deepEqual(['3本目', '2本目4本目', '1本目10分のみ、4本目', '2本目、3本目15分から', '4本目残り5分くらい', '1本半', 'フル出場'].map(t => m(t)), [30, 60, 40, 45, 5, 45, 60]);
  assert.deepEqual([m('前半', 'リーガS'), m('フル出場', 'リーガSファイナル')], [35, 80]);
  for (const t of ['前半～後半途中まで', '64:06～', '後半途中交代']) assert.equal(m(t), null, t);
  assert.deepEqual([m(''), m('不明'), m('', 'リーガS'), m('不明', '御殿場Cup')], [30, 30, null, null]);   // TRMは書いていなくても1本
  // TRMの途中の本は半分。大会の「途中」は分からないまま
  assert.deepEqual(['3本目途中', '2本目途中 3本目', '途中出場', '2回出場', '3本目 4本目途中で57:37'].map(t => m(t)), [15, 45, 15, 60, 45]);
  assert.deepEqual(['3本目途中', '途中出場', '2回出場'].map(t => m(t, 'リーガS')), [null, null, null]);
  assert.deepEqual([m('後半途中交代', '御殿場Cup'), m('フル出場', '御殿場Cup'), m('後半途中交代', 'リーガS')], [50, 60, null]);
});

test('TRMと御殿場Cupは30分で数え、途中の交代は決まりに従う', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  const xi = '80.58.33.42.34.48.39.18.43.96.75';
  const make = (text, date) => g.call('apiCreate', text, date).match.id;
  const at = id => { const m = g.call('apiLoad').focus.matches.find(x => x.id === id); return [m.minutes, m.parts && [...m.parts]]; };
  // 前後半が長引いても30分ハーフ。後半で代わったら20分
  const cup = make('10:00 連絡者 御殿場Cup vs見本高\n' + xi + '\n10:36 連絡者 前半終了\n10:41 連絡者 後半開始\n10:56 連絡者 in 71\nout 58\n11:17 連絡者 試合終了', '2026-12-20');
  assert.deepEqual(at(cup), [50, [30, 20]]);
  // 「○本目」の1本は、時刻の上で43分でも30分
  const full = make('13:00 連絡者 TRM vs別の高校 1本目\n' + xi + '\n13:43 連絡者 1本目終了', '2026-12-21');
  assert.equal(at(full)[0], 30);
  // まとめて送られて交代の時刻が分からなければ、半分
  const half = make('15:00 連絡者 TRM vs他の高校 4本目\n' + xi + '\n15:00 連絡者 in 71\nout 58', '2026-12-22');
  assert.equal(at(half)[0], 15);
  // 途中出場は、交代の時刻が分かっていても15分
  const late = make('16:00 連絡者 TRM vs次の高校 2本目\n80.33.42.34.48.39.18.43.96.75.71\n16:05 連絡者 in 58\nout 71\n16:30 連絡者 2本目終了', '2026-12-23');
  assert.equal(at(late)[0], 15);
});

test('分まで書いた過去の記録は、連絡の時刻より優先し、入学前の試合は1年生にする', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiCreate', '13:00 連絡者 TRM vs見本高\n80.58.33.42.34.48.39.18.43.96.75\n13:31 連絡者 前半終了\n13:36 連絡者 後半開始\n14:07 連絡者 試合終了', '2026-12-20');
  assert.equal(g.call('apiLoad').focus.matches[0].minutes, 60);
  g.call('apiImportHistory', '日付,試合カテゴリ,相手,出場時間帯\n2026/12/20,TRM,見本高,1本目10分のみ\n2024/3/30,TRM,昔の高校,3本目');
  const ms = g.call('apiLoad').focus.matches;
  assert.deepEqual([ms[0].minutes, ms[1].grade], [10, '1']);
});

test('まとめて送られた試合は標準の時間にし、交代の時刻が分からない選手は不明にする', () => {
  const g = app(), text = '16:00 連絡者 選手権 vs見本高\n80.58.33.42.34.48.39.18.43.96.75\n16:01 連絡者 前半終了\n16:01 連絡者 後半開始\n16:02 連絡者 in 71\nout 58\n16:03 連絡者 試合終了';
  const id = g.call('apiCreate', text, '2026-12-20').match.id, at = n => { const m = g.call('apiSetFocus', n).focus.matches[0]; return [m.minutes, m.usual]; };
  assert.deepEqual(at('43'), [80, true]);
  assert.deepEqual(at('58'), [null, false]);
  g.call('apiSaveRecord', id, '58', { 出場時間: '55' });   // 人が入れた時間が一番
  assert.deepEqual(at('58'), [55, false]);
  // 終わりの連絡がないだけなら、交代の時刻は使う
  const live = '10:00 連絡者 ユースリーグ vs別の高校\n80.58.33.42.34.48.39.18.43.96.75\n10:36 連絡者 前半終了\n10:46 連絡者 後半開始\n10:56 連絡者 in 71\nout 58';
  g.call('apiCreate', live, '2026-12-21');
  assert.deepEqual(at('58'), [46, false]);
});

test('図のない昔の記録も、書いてある時間帯から計算し、手で入れた時間を優先する', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '日付,試合カテゴリ,相手,出場時間帯\n2026/12/12,リーガSファイナル,A大学,フル出場\n2026/12/19,TRM,B高校,64:06～');
  const ms = () => g.call('apiLoad').focus.matches.map(m => [m.minutes, m.estimated, m.usual]);
  assert.deepEqual(ms(), [[null, false, false], [80, true, true]]);
  const m = g.call('apiLoad').focus.matches[0], v = { 日付: m.date, 試合カテゴリ: 'TRM', 相手: m.title, 出場時間帯: m.time };
  assert.throws(() => g.call('apiSaveOld', m, { ...v, 出場時間: '0' }), /出場時間/);
  g.call('apiSaveOld', m, { ...v, 出場時間: '１８' });
  assert.deepEqual(ms()[0], [18, false, false]);
  g.call('apiImportHistory', '日付,試合カテゴリ,相手,出場時間帯\n2026/12/13,,B大学(リーガSファイナル),フル出場');   // カテゴリが空なら相手の欄から
  assert.equal(ms()[1][0], 80);
});

// ---- 出場のお知らせを受け取る端末 ----
test('お知らせを受け取る端末を「設定」に覚え、外せる。閲覧者には渡さない', () => {
  const g = app(), sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh: 'B', auth: 'C', ほか: 'x' };
  assert.equal(g.call('apiLoad').push, null);
  // 報告アプリは、窓口に直接1行足す
  const t = g.login('owner@example.com') || g.login(g.shared.owner), snap = g.post(t, { fn: 'load' });
  const row = (snap.sheets['設定'] || []).length + 1;
  assert.equal(g.post(t, { fn: 'save', rev: snap.rev, ops: [['set', '設定', row, 1, [['PUSH', '{"key":"KEY"}']]]] }).ok, true);
  assert.equal(g.call('apiLoad').push.key, 'KEY');
  g.call('apiPushTo', 'device-01', sub);
  const get = () => g.sheets['設定'].v.filter(r => r[0] === 'PUSH_TO_device-01').map(r => r[1]);
  assert.deepEqual(get().map(x => JSON.parse(x)), [{ endpoint: sub.endpoint, p256dh: 'B', auth: 'C' }]);
  g.call('apiPushTo', 'device-01', null);
  assert.deepEqual(get(), ['']);
  assert.throws(() => g.call('apiPushTo', '=x', sub), /端末/);
});

test('同じ日の試合は、シートで後にあるものを上に出す', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '日付,試合カテゴリ,相手,出場時間帯\n2026/12/19,TRM,前の日,前半\n2026/12/23,TRM,一つ目,前半\n2026/12/23,リーガS,二つ目,前半');
  assert.deepEqual(g.call('apiLoad').focus.matches.map(m => m.title), ['二つ目', '一つ目', '前の日']);
  g.call('apiCreate', '10:00 連絡者 TRM vs連絡の試合\n80.58.33.42.34.48.39.18.43.96.75', '2026-12-23');
  assert.deepEqual(g.call('apiLoad').focus.matches.map(m => m.opponent || m.title), ['連絡の試合', '二つ目', '一つ目', '前の日']);
});

test('まだ送り終わっていない操作を、先に行ったものとして計算できる', () => {
  const g = app();
  g.call('apiSetFocus', '58');
  g.call('apiImportHistory', '日付,試合カテゴリ,相手,出場時間帯\n2026/12/19,TRM,一つ目,前半\n2026/12/23,TRM,二つ目,前半');
  const t = g.login('editor@example.com'), snap = g.post(t, { fn: 'load' }), first = snap.sheets['出場履歴'].length;
  const [b, a] = plain(g.run_(snap, 'edit', 'apiLoad', []).value).focus.matches;
  const before = [{ fn: 'apiDeleteOld', args: [{ id: a.id, date: a.date, title: a.title }] }];
  const r = g.run_(snap, 'edit', 'apiLoad', [], before);
  assert.deepEqual(plain(r.value).focus.matches.map(m => m.title), ['二つ目']);
  assert.deepEqual(plain(r.ops), []);   // 先の操作は、送る変更に混ぜない
  assert.equal(snap.sheets['出場履歴'].length, first);   // 元の写しは変えない
  assert.throws(() => g.run_(snap, 'edit', 'apiDeleteOld', [{ id: b.id, date: b.date, title: b.title }], before), /記録が変わっています/);
});
