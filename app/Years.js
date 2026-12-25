// 年度の切り替え。終わった年度の名簿は「過去の名簿」に写し、その年度の試合はそちらの名前で表示する。

var FIRST_YEAR_ = 2026;   // このアプリを使い始めた年度

function today_() {
  return nowText_().slice(0, 10);
}

// 4月始まりの年度。日付が分からなければ 0
function yearOf_(date) {
  var m = String(date || '').match(/^(\d{4})-(\d{2})/);
  return m ? Number(m[1]) - (Number(m[2]) < 4 ? 1 : 0) : 0;
}

// {年度: [選手]}
function readPast_(book) {
  var past = {};
  if (!book.getSheetByName(SHEETS_.past.name)) return past;
  rows_(book, 'past').forEach(function (r) {
    var y = Number(r['年度']);
    var p = person_(r);
    p.past = true;
    (past[y] = past[y] || []).push(p);
  });
  return past;
}

function rosterYear_(past) {
  return Object.keys(past).reduce(function (max, y) { return Math.max(max, Number(y) + 1); }, FIRST_YEAR_);
}

// その日の試合に使う名簿
function playersFor_(book, date) {
  var past = readPast_(book)[yearOf_(date)];
  return past ? past.filter(function (p) { return p.number; }) : readPlayers_(book);
}

function gradeOf_(s) {
  return Number((String(s).normalize('NFKC').match(/[1-3]/) || [0])[0]);
}

function apiNewYear_(fromYear) {
  return withBook_(function (book) {
    var year = rosterYear_(readPast_(book));
    if (year !== fromYear) throw new Error('もう切り替わっています。「最新にする」を押してください');
    if (yearOf_(today_()) <= year) throw new Error((year + 1) + '年4月1日から切り替えられます');
    ensureSheets_(book);
    var sheet = sheet_(book, 'players');
    var past = sheet_(book, 'past');
    var rows = rows_(book, 'players');
    if (!rows.length) throw new Error('名簿に選手がいません');
    addMissingColumns_(past, header_(sheet).filter(Boolean));
    rows.forEach(function (r) { r['選手ID'] = r['選手ID'] || 'P' + newId_(); r['年度'] = String(year); });

    var values = sheet.getDataRange().getDisplayValues();
    var next = [];
    rows.forEach(function (r) {
      var g = gradeOf_(r['学年']);
      if (g === 3) return;
      var v = values[r._row - 1].slice();
      if (g) v[r._col('学年') - 1] = String(g + 1);
      v[r._col('選手ID') - 1] = r['選手ID'];
      next.push(v.map(safe_));
    });
    while (next.length < values.length - 1) next.push(values[0].map(function () { return ''; }));

    appendPlayers_(past, rows);
    sheet.getRange(2, 1).setValues(next);
    var focus = focusPerson_(rows.map(person_));
    if (focus) saveSetting_('FOCUS_ID', focus.id);
    return load_(book, 'edit');
  });
}

// 使い始める前の年度は、名簿が入るまで、次の年度の2・3年生を1学年下げて見せる(その年の3年生などは出ない)
function pastShown_(past, now) {
  var out = { past: {}, guessed: 0 };
  Object.keys(past).forEach(function (y) { out.past[y] = publicPlayers_(past[y]); });
  var y = FIRST_YEAR_ - 1;
  if (past[y]) return out;
  var list = (out.past[FIRST_YEAR_] || now).filter(function (p) { return gradeOf_(p.grade) > 1; }).map(function (p) {
    return { row: p.row, number: p.number, name: p.name, kana: p.kana, grade: String(gradeOf_(p.grade) - 1), line: p.line, group: '', limited: false, basic: '', saved: '' };
  });
  if (list.length) { out.past[y] = list; out.guessed = y; }
  return out;
}

function focusYears_(focus) {
  var next = focus.years[FIRST_YEAR_];
  if (!focus.years[FIRST_YEAR_ - 1] && next && Number(next.grade) > 1) focus.years[FIRST_YEAR_ - 1] = { number: next.number, name: next.name, grade: String(next.grade - 1) };
  return focus;
}

// 終わった年度の名簿を「過去の名簿」に入れる。今もいる選手とは、選手IDでつなぐ。
// 同じ年度の同じ選手は新しい内容に直し、二重に入れない。
function importPast_(head, rows) {
  if (head.indexOf('名前') < 0) throw new Error('「名前」の見出しが必要です');
  return withBook_(function (book) {
    ensureSheets_(book);
    var year = rosterYear_(readPast_(book));
    var players = sheet_(book, 'players');
    var past = sheet_(book, 'past');
    var now = rows_(book, 'players');
    var old = rows_(book, 'past');
    var focus = focusPerson_(now.map(person_));
    var result = { added: 0, updated: 0, skipped: 0, linked: 0, past: true };
    var add = [];
    // 名前が同じか、漢字の書き方だけが違う(背番号とふりがなが同じ)人
    var find = function (list, v) {
      var same = list.filter(function (p) { return nameKey_(p['名前']) === nameKey_(v['名前']); });
      if (same.length > 1) same = same.filter(function (p) { return num_(p['背番号']) === num_(v['背番号']); });
      return same[0] || list.filter(function (p) {
        return num_(v['背番号']) && num_(p['背番号']) === num_(v['背番号']) && nameKey_(v['ふりがな']) && nameKey_(p['ふりがな']) === nameKey_(v['ふりがな']);
      })[0];
    };
    rows.forEach(function (r) {
      var v = {};
      ['年度'].concat(EDITABLE_).forEach(function (h) { v[h] = head.indexOf(h) < 0 ? '' : (r[head.indexOf(h)] || '').trim(); });
      if (!v['名前'] || !/^20\d\d$/.test(v['年度'])) { result.skipped++; return; }
      if (Number(v['年度']) >= year) throw new Error(v['年度'] + '年度は今の名簿です。「年度」の列を外して取り込んでください');
      v['背番号'] = num_(v['背番号']);
      var inYear = function (p) { return p['年度'] === v['年度']; };
      var had = find(old.filter(inYear), v);
      if (had) {
        EDITABLE_.forEach(function (h) { if (v[h] && had[h] !== v[h]) setCell_(past, had, h, v[h]); });
        result.updated++;
        return;
      }
      if (find(add.filter(inYear), v)) { result.skipped++; return; }
      var here = find(now, v), other = here || find(old, v);
      if (here) {
        result.linked++;
        if (!here['選手ID']) { here['選手ID'] = 'P' + newId_(); setCell_(players, here, '選手ID', here['選手ID']); }
      }
      v['選手ID'] = (other && other['選手ID']) || 'P' + newId_();
      add.push(v);
    });
    appendPlayers_(past, add);
    result.added = add.length;
    if (focus && focus.row['選手ID']) saveSetting_('FOCUS_ID', focus.row['選手ID']);
    return result;
  });
}
