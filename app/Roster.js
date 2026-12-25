// 選手リストとグループ分け。ref は画面が見ていた選手 {row, number, name}。

var EDITABLE_ = ['背番号', '名前', 'ふりがな', '学年', '区分', 'グループ', '限定参加', '基本ポジション'];

function sameName_(a, b) {
  var norm = function (s) { return String(s || '').normalize('NFKC').replace(/\s/g, ''); };
  return norm(a) !== '' && norm(a) === norm(b);
}

function findRef_(roster, ref) {
  var p = roster.filter(function (x) { return x['_row'] === ref.row; })[0];
  if (!p || num_(p['背番号']) !== ref.number || p['名前'] !== ref.name) {
    throw new Error('ほかの人が名簿を変えています。「最新にする」を押してからやり直してください');
  }
  return p;
}

// 新しい行(_row なし)は中身だけ変え、最後にまとめて追加する
function setField_(sheet, row, header, value) {
  if ((row[header] || '') === value) return;
  if (header === 'グループ' && row._groupBefore === undefined) row._groupBefore = row[header] || '';
  row[header] = value;
  if (row._row) setCell_(sheet, row, header, value);
}

// setField_ でグループが変わった選手を履歴に残す。履歴は追加だけで、書き換えない。
function logGroups_(book, rows) {
  var changed = rows.filter(function (r) { return r._groupBefore !== undefined && r._groupBefore !== (r['グループ'] || ''); });
  if (!changed.length) return;
  if (!book.getSheetByName(SHEETS_.history.name)) ensureSheets_(book);
  var now = nowText_();
  append_(sheet_(book, 'history'), changed.map(function (r) {
    return [now, num_(r['背番号']), r['名前'] || '', r._groupBefore || '未分類', r['グループ'] || '未分類'];
  }));
}

// 新しい順。前の版で作ったシートにはまだないので、そのときは空にする。
function readHistory_(book) {
  if (!book.getSheetByName(SHEETS_.history.name)) return [];
  return rows_(book, 'history').map(function (r) {
    return { time: r['日時'], number: num_(r['背番号']), name: r['名前'], from: r['変更前'], to: r['変更後'] };
  }).reverse();
}

// 番号だけの行を、名前のある行にまとめる
function absorb_(sheet, target, numberOnly) {
  SHEETS_.players.head.forEach(function (h) {
    if (!target[h] && numberOnly[h]) setField_(sheet, target, h, numberOnly[h]);
  });
}

function apiSavePlayer_(ref, input) {
  var v = {};
  EDITABLE_.forEach(function (h) { v[h] = String((input && input[h]) || '').trim().slice(0, 50); });
  if (v['背番号'] && !num_(v['背番号'])) throw new Error('背番号は3桁までの数字で入れてください');
  v['背番号'] = num_(v['背番号']);
  if (!v['背番号'] && !v['名前']) throw new Error('背番号か名前を入れてください');
  if (v['区分'] && LINES_.indexOf(v['区分']) < 0) throw new Error('区分が正しくありません');

  return withBook_(function (book) {
    checkGroup_(book, v['グループ']);
    var sheet = sheet_(book, 'players');
    var roster = rows_(book, 'players');
    var target = ref ? findRef_(roster, ref) : {};
    var other = v['背番号'] && roster.filter(function (r) { return r !== target && num_(r['背番号']) === v['背番号']; })[0];
    if (other && other['名前']) throw new Error('背番号' + v['背番号'] + 'は ' + other['名前'] + ' さんが使っています');
    EDITABLE_.forEach(function (h) { setField_(sheet, target, h, v[h]); });
    if (other) absorb_(sheet, target, other);
    if (other) sheet.deleteRow(other._row);
    if (!ref) appendPlayers_(sheet, [target]);
    logGroups_(book, [target]);
    return load_(book, 'edit');
  });
}

function apiMoveGroup_(refs, group) {
  if (!refs || !refs.length) throw new Error('選手を選んでください');
  return withBook_(function (book) {
    checkGroup_(book, group);
    var sheet = sheet_(book, 'players');
    var roster = rows_(book, 'players');
    var moved = refs.map(function (ref) { return findRef_(roster, ref); });
    moved.forEach(function (row) { setField_(sheet, row, 'グループ', group); });
    logGroups_(book, moved);
    return load_(book, 'edit');
  });
}

// 写真から読んだグループ分けを、確かめたあとにまとめて反映する。list は [{ref, group, limited}]
function apiSetGroups_(list) {
  if (!list || !list.length) throw new Error('変える選手がいません');
  return withBook_(function (book) {
    var sheet = sheet_(book, 'players');
    var roster = rows_(book, 'players');
    var moved = list.map(function (x) { checkGroup_(book, x.group); return findRef_(roster, x.ref); });
    moved.forEach(function (row, i) {
      setField_(sheet, row, 'グループ', list[i].group);
      if ((row['限定参加'] !== '') !== !!list[i].limited) setField_(sheet, row, '限定参加', list[i].limited ? '○' : '');
    });
    logGroups_(book, moved);
    return load_(book, 'edit');
  });
}

function checkGroup_(book, group) {
  if (group && !readGroups_(book).some(function (g) { return g.name === group; })) {
    throw new Error('「' + group + '」はグループのシートにありません');
  }
}

function appendPlayers_(sheet, players) {
  var head = header_(sheet);
  append_(sheet, players.map(function (p) { return head.map(function (h) { return p[h] || ''; }); }));
}

// 背番号、なければ名前が同じ選手を更新する。CSVで空欄の項目と保存ポジションは今の値を残す。
function apiImportCsv_(text) {
  var rows = parseCsv_(text);
  var head = (rows.shift() || []).map(function (h) { return h.trim(); });
  if (head.indexOf('背番号') < 0 && head.indexOf('名前') < 0) throw new Error('1行目に「背番号」か「名前」の見出しが必要です');
  if (head.indexOf('年度') >= 0) return importPast_(head, rows);
  var fields = EDITABLE_.filter(function (f) { return head.indexOf(f) >= 0 && f !== '背番号'; });

  return withBook_(function (book) {
    var sheet = sheet_(book, 'players');
    var roster = rows_(book, 'players');
    var removed = [];
    var conflicts = [];
    var result = { added: 0, updated: 0, skipped: 0 };
    rows.forEach(function (r) {
      var value = function (f) { return head.indexOf(f) < 0 ? '' : (r[head.indexOf(f)] || '').trim(); };
      var n = num_(value('背番号'));
      if ((!n && value('背番号')) || (!n && !value('名前'))) { result.skipped++; return; }
      var byNumber = n && roster.filter(function (p) { return num_(p['背番号']) === n; })[0];
      var byName = roster.filter(function (p) {
        return sameName_(p['名前'], value('名前')) && (!n || !num_(p['背番号']));
      })[0];
      // 番号の持ち主が別の人なら、上書きせずに知らせる
      if (byNumber && byNumber['名前'] && value('名前') && nameKey_(byNumber['名前']) !== nameKey_(value('名前'))) { conflicts.push(n); return; }
      var target = byNumber || byName;
      if (byNumber && byName && byNumber !== byName && !byNumber['名前']) {
        absorb_(sheet, byName, byNumber);
        roster.splice(roster.indexOf(byNumber), 1);
        removed.push(byNumber);
        target = byName;
      }
      if (target) result.updated++;
      else { target = {}; roster.push(target); result.added++; }
      if (n) setField_(sheet, target, '背番号', n);
      fields.forEach(function (f) { if (value(f)) setField_(sheet, target, f, value(f)); });
    });
    removed.map(function (p) { return p._row; }).filter(Boolean).sort(function (a, b) { return b - a; })
      .forEach(function (row) { sheet.deleteRow(row); });
    appendPlayers_(sheet, roster.filter(function (p) { return !p._row; }));
    logGroups_(book, roster);
    if (conflicts.length) result.conflicts = conflicts;
    return result;
  });
}
