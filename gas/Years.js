// 年度の切り替え。終わった年度の名簿は「過去の名簿」に写し、その年度の試合はそちらの名前で表示する。

var FIRST_YEAR_ = 2026;   // このアプリを使い始めた年度

function today_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd').slice(0, 10);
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
  return withLock_(function (book) {
    var year = rosterYear_(readPast_(book));
    if (year !== fromYear) throw new Error('もう切り替わっています。「最新にする」を押してください');
    if (yearOf_(today_()) <= year) throw new Error((year + 1) + '年4月1日から切り替えられます');
    ensureSheets_(book);
    var sheet = sheet_(book, 'players');
    var past = sheet_(book, 'past');
    var rows = rows_(book, 'players');
    if (!rows.length) throw new Error('名簿に選手がいません');
    addMissingColumns_(past, header_(sheet).filter(Boolean));
    rows.forEach(function (r) { r['選手ID'] = r['選手ID'] || 'P' + Utilities.getUuid().slice(0, 8); r['年度'] = String(year); });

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

    // 写しを残してから、名簿を1回で書き換える。書き換えに失敗したら写しも消す
    var start = past.getLastRow() + 1;
    appendPlayers_(past, rows);
    SpreadsheetApp.flush();
    try {
      var range = sheet.getRange(2, 1, next.length, values[0].length);
      range.setNumberFormat('@');
      range.setValues(next);
      SpreadsheetApp.flush();
    } catch (e) {
      past.deleteRows(start, rows.length);
      throw e;
    }
    var focus = focusPerson_(rows.map(person_));
    if (focus) PropertiesService.getScriptProperties().setProperty('FOCUS_ID', focus.id);
    return load_(book, 'edit');
  });
}
