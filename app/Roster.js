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

// いつの話かが新しい順。日付は、写真の表に書かれた日。画面で動かした分は、その操作をした日になる。
// 古い表を後から入れてもつながるように、表の「変更前」はその前の記録から決め直す。変わっていない選手は same
function readHistory_(book) {
  if (!book.getSheetByName(SHEETS_.history.name)) return [];
  var was = {};
  return rows_(book, 'history').map(function (r) {
    var sheet = /^\d{4}-\d{2}-\d{2}$/.test(r['日付'] || '');
    return { time: r['日時'], date: sheet ? r['日付'] : r['日時'].slice(0, 10), sheet: sheet, number: num_(r['背番号']), name: r['名前'], from: r['変更前'], to: r['変更後'] };
  }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).map(function (h) {
    var key = groupKey_(h);
    if (h.sheet && was[key]) h.from = was[key];
    was[key] = h.to;
    h.same = h.from === h.to;
    return h;
  }).reverse();
}
function groupKey_(p) {
  return p.name ? nameKey_(p.name) : '#' + p.number;
}

// その日のカテゴリ。記録がなければ null
function groupAt_(history, p, date) {
  var key = groupKey_(p), h = history.filter(function (x) { return x.date <= date && groupKey_(x) === key; })[0];
  return h ? (h.to === '未分類' ? '' : h.to) : null;
}

// その日の表で、今のカテゴリを変えてよいか。もっと新しい記録がある選手は、記録に残すだけにする
function groupNewest_(history, p, date) {
  var key = groupKey_(p), h = history.filter(function (x) { return groupKey_(x) === key; })[0];
  return !h || date >= h.date;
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

// 写真から読んだカテゴリ分けを、確かめたあとにまとめて保存する。list は写っていた全員の [{ref, group, limited}]、date は表の日付。
// 変わっていない選手も、その日のカテゴリとして残す。前の年度の表は、過去の名簿と照らして記録だけ残す。
function apiSetGroups_(list, date) {
  if (!list || !list.length) throw new Error('保存する選手がいません');
  var day = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), d = day && new Date(Date.UTC(day[1], day[2] - 1, day[3]));
  if (!d || d.toISOString().slice(0, 10) !== date) throw new Error('表の日付を入れてください');
  return withBook_(function (book) {
    if (!book.getSheetByName(SHEETS_.history.name) || header_(sheet_(book, 'history')).indexOf('日付') < 0) ensureSheets_(book);
    var past = readPast_(book), year = yearOf_(date), old = year < rosterYear_(past);
    var sheet = sheet_(book, 'players'), log = sheet_(book, 'history'), head = header_(log);
    var roster = old ? (past[year] || []).map(function (p) { return p.row; }) : rows_(book, 'players');
    var history = readHistory_(book), now = nowText_(), rows = [];
    list.forEach(function (x) {
      checkGroup_(book, x.group);
      var row = findRef_(roster, x.ref), p = { number: num_(row['背番号']), name: row['名前'] };
      var group = x.group || '未分類', was = groupAt_(history, p, date), use = !old && groupNewest_(history, p, date);
      var key = groupKey_(p), done = history.filter(function (h) { return h.date === date && groupKey_(h) === key; })[0];
      if (!done || !done.sheet || done.to !== group) {
        var line = { '日時': now, '背番号': p.number, '名前': p.name, '変更前': (was === null ? use && row['グループ'] : was) || '未分類', '変更後': group, '日付': date };
        rows.push(head.map(function (h) { return line[h] || ''; }));
      }
      if (!use) return;
      setField_(sheet, row, 'グループ', x.group);
      if ((row['限定参加'] !== '') !== !!x.limited) setField_(sheet, row, '限定参加', x.limited ? '○' : '');
    });
    append_(log, rows);
    return load_(book, 'edit');
  });
}

function checkGroup_(book, group) {
  if (group && !readGroups_(book).some(function (g) { return g.name === group; })) {
    throw new Error('「' + group + '」というカテゴリはありません');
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
