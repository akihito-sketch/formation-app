// 大会ごとの公式戦の背番号。「大会」に名前と期間、「大会の背番号」に番号と選手を置く。
// 期間中の連絡は、番号がすべてその大会に登録されていれば、いつもの背番号に読み替える。

var USUAL_ = '-';   // 「いつもの番号」と選んだ印

function readCups_(book) {
  if (!book.getSheetByName(SHEETS_.cups.name)) return [];
  var nos = book.getSheetByName(SHEETS_.cupNos.name) ? rows_(book, 'cupNos') : [];
  return rows_(book, 'cups').filter(function (r) { return r['大会ID']; }).map(function (r) {
    return {
      id: r['大会ID'], name: r['大会名'], from: r['開始日'], to: r['終了日'],
      nos: nos.filter(function (n) { return n['大会ID'] === r['大会ID'] && num_(n['大会の番号']); }).map(function (n) {
        return { no: num_(n['大会の番号']), number: num_(n['背番号']), name: n['名前'] };
      })
    };
  }).sort(function (a, b) { return a.from < b.from ? 1 : -1; });
}

function cupById_(book, id) {
  var c = readCups_(book).filter(function (x) { return x.id === id; })[0];
  if (!c) throw new Error('その大会が見つかりません。「最新にする」を押してください');
  return c;
}

// 登録した1人を名簿から探す。いつもの番号が変わっていても、名前で見つける
function cupPerson_(x, players) {
  var key = nameKey_(x.name), same = players.filter(function (p) { return key && nameKey_(p.name) === key; });
  var at = players.filter(function (p) { return p.number && p.number === x.number; })[0];
  if (at && (!key || same.indexOf(at) >= 0)) return at;
  return same.length ? same[0] : null;
}

// {大会の番号: いつもの番号}
function cupMap_(cup, players) {
  var map = {};
  cup.nos.forEach(function (x) { var p = cupPerson_(x, players); if (p && p.number) map[x.no] = p.number; });
  return map;
}

// その日の連絡が大会の番号で書かれているか。{cup, map}、2つの大会で答えが分かれるときは {many: [大会名]}、どれでもなければ null
function cupFor_(book, date, text) {
  var on = readCups_(book).filter(function (c) { return c.from <= date && date <= c.to; });
  if (!on.length) return null;
  var used = numbers_(parseMessage_(text), true), players = playersFor_(book, date);
  if (!used.length) return null;
  var hits = on.map(function (c) { return { cup: c, map: cupMap_(c, players) }; }).filter(function (h) {
    return used.every(function (n) { return h.map[n]; });
  });
  if (!hits.length) return null;
  var answer = function (h) { return used.map(function (n) { return h.map[n]; }).join(); };
  if (hits.some(function (h) { return answer(h) !== answer(hits[0]); })) return { many: hits.map(function (h) { return h.cup.name; }) };
  return hits[0];
}

function cupMany_(names) {
  return '「' + names.join('」と「') + '」のどちらの番号か決められません。「背番号」で選んでください';
}

// 読み替えに渡す形にする
function cupKeys_(map) {
  var out = {};
  Object.keys(map).forEach(function (no) { out['番号:' + no] = map[no]; });
  return out;
}

function goodDay_(s) {
  var d = /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z');
  return !!d && !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

// 大会を足すか直す。nos は [{no, number, name}]。番号を直したら、その大会で登録済みの試合も読み直す
function apiCupSave_(id, v, nos) {
  var name = String(v.name || '').trim().slice(0, 60), seen = {}, who = {}, before = {}, after = {};
  if (!name) throw new Error('大会名を入れてください');
  if (!goodDay_(v.from) || !goodDay_(v.to)) throw new Error('期間を入れてください');
  if (v.from > v.to) throw new Error('終わりの日が、始まりの日より前になっています');
  var list = (nos || []).map(function (x) {
    var no = num_(x.no);
    if (!no) throw new Error((x.name || '') + 'の番号は、1〜3けたの数字で入れてください');
    if (seen[no]) throw new Error('大会の番号' + no + 'が2人に付いています(' + seen[no] + '、' + x.name + ')');
    seen[no] = x.name;
    return { no: no, number: num_(x.number), name: String(x.name || '') };
  });
  withBook_(function (book) {
    ensureSheets_(book);
    var players = playersFor_(book, v.from);
    list.forEach(function (x) {
      var p = cupPerson_(x, players);
      if (!p) throw new Error(x.name + 'が名簿に見つかりません');
      if (who[p.number]) throw new Error(x.name + 'に番号が2つ付いています');
      who[p.number] = true;
    });
    if (id) {
      before = cupMap_(cupById_(book, id), players);
      var row = rows_(book, 'cups').filter(function (r) { return r['大会ID'] === id; })[0], sheet = sheet_(book, 'cups');
      setCell_(sheet, row, '大会名', name); setCell_(sheet, row, '開始日', v.from); setCell_(sheet, row, '終了日', v.to);
      dropCupNos_(book, id);
    } else {
      id = 'C' + newId_();
      append_(sheet_(book, 'cups'), [[id, name, v.from, v.to]]);
    }
    append_(sheet_(book, 'cupNos'), list.sort(function (a, b) { return a.no - b.no; }).map(function (x) { return [id, x.no, x.number, x.name]; }));
    after = cupMap_(cupById_(book, id), players);
  });
  var book = book_();
  readMatches_(book).filter(function (m) { return m.cup === id; }).forEach(function (m) {
    var p = parseMessage_(m.text), all = numbers_(p, true).concat(p.goals.map(function (g) { return g.number; }));
    if (all.some(function (n) { return before[n] !== after[n]; })) apiCreate_(m.text, m.date, { replace: m.id, cup: id });
  });
  cupTalks_(book);
  return { id: id, all: load_(book, 'edit') };
}

// 大会の期間中に届いて、まだ登録していない連絡を登録する。大会を後から足したときも、何も押さずに入るように
function cupTalks_(book) {
  var cups = readCups_(book), by = {};
  if (!cups.length) return;
  talkRows_(book).forEach(function (r) {
    var d = r['日付'], on = cups.some(function (c) { return c.from <= d && d <= c.to; });
    if (!on || r['試合ID'] || r['状態'] === '除外') return;
    var hit = cupFor_(book, d, r['文面']);
    if (hit && hit.map) (by[r['履歴ID']] = by[r['履歴ID']] || {})[d] = true;
  });
  Object.keys(by).forEach(function (id) { apiTalk_(id, 8, Object.keys(by[id])); });
}

function dropCupNos_(book, id) {
  rows_(book, 'cupNos').filter(function (r) { return r['大会ID'] === id; }).reverse().forEach(function (r) { sheet_(book, 'cupNos').deleteRow(r._row); });
}

// 登録済みの試合と、読み替えた結果は残す
function apiCupDelete_(id) {
  return withBook_(function (book) {
    cupById_(book, id);
    dropCupNos_(book, id);
    rows_(book, 'cups').filter(function (r) { return r['大会ID'] === id; }).reverse().forEach(function (r) { sheet_(book, 'cups').deleteRow(r._row); });
    return load_(book, 'edit');
  });
}

// 登録済みの試合を、どの番号で読むか選び直す。cup は大会ID か USUAL_
function apiCupPick_(matchId, cup, map) {
  var m = readMatches_(book_()).filter(function (x) { return x.id === matchId; })[0];
  if (!m) throw new Error('試合が見つかりません');
  return apiCreate_(m.text, m.date, { replace: m.id, cup: cup, map: map });
}

// 大会ページなどから写した選手一覧を読む。1行に1人でも、表のます目ごとに改行されていてもよい。
// {found: {いつもの番号: 大会の番号}, lost: ['5 名前']}
function cupPaste_(text, players) {
  var find = nameIndex_(players), found = {}, lost = [], no = '', pos = false;
  String(text || '').normalize('NFKC').split(/[\n\t|,]+/).forEach(function (cell) {
    cell = cell.trim();
    if (!cell) return;
    if (/^\d{1,3}$/.test(cell)) { no = num_(cell); pos = false; return; }
    if (/^(GK|DF|MF|FW)$/i.test(cell)) { pos = true; return; }
    var m = cell.match(/^(?:No\.?|背番号)?\s*(\d{1,3})(?:番)?[\s.::]+(.+)$/i);
    if (m && !/^\d/.test(m[2])) {
      no = num_(m[1]); pos = true;
      cell = m[2].replace(/^(GK|DF|MF|FW)\s+/i, '');
    }
    if (!no) return;
    var key = nameKey_(cell), hits = players.filter(function (p) { return p.number && p.name && key.indexOf(nameKey_(p.name)) === 0; }).map(function (p) { return p.number; });
    if (!hits.length) { var f = find(cell); if (f.sure) hits = f.hits; }
    if (hits.length === 1) { found[hits[0]] = no; no = ''; }
    else if (pos) { lost.push(no + ' ' + cell.slice(0, 30)); no = ''; }
  });
  return { found: found, lost: lost };
}
