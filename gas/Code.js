// 入口。開いた人のGoogleアカウントの権限で動くので、スプシを共有した人だけが使える。
// 画面から呼べるのは apiCall だけ。ほかの関数名は末尾を _ にする。

// 値は「編集者だけの操作か」
var API_ = {
  apiLoad: false, apiOpen: false,
  apiCreate: true, apiSwap: true, apiSavePlayer: true, apiMoveGroup: true, apiImportCsv: true,
  apiSetFocus: true, apiSaveRecord: true
};

function doGet() {
  var title = '試合記録';
  try { checkUser_(); title = book_().getName(); } catch (e) { console.warn(e.message); }
  return HtmlService.createHtmlOutputFromFile('index').setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function apiCall(fn, args) {
  if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error('知らない操作です');
  checkUser_();
  var role = canEdit_(book_()) ? 'edit' : 'view';
  if (API_[fn] && role !== 'edit') throw new Error('見るだけの人は変更できません');
  var table = {
    apiLoad: apiLoad_, apiOpen: apiOpen_, apiCreate: apiCreate_, apiSwap: apiSwap_,
    apiSavePlayer: apiSavePlayer_, apiMoveGroup: apiMoveGroup_, apiImportCsv: apiImportCsv_,
    apiSetFocus: apiSetFocus_, apiSaveRecord: apiSaveRecord_
  };
  return { role: role, value: table[fn].apply(null, fn === 'apiLoad' ? [role] : args || []) };
}

// 「自分として実行」で公開すると、共有していない人にも管理者の権限で見えてしまう。
// その設定では、開いた人と動かしている人が違うので、データを返さずに止める。
function checkUser_() {
  var active = Session.getActiveUser().getEmail();
  if (!active || active !== Session.getEffectiveUser().getEmail()) {
    throw new Error('公開の設定が違うため止めています。「次のユーザーとして実行」を「ウェブアプリケーションにアクセスしているユーザー」にしてください');
  }
}

function canEdit_(book) {
  try { return sheet_(book, 'players').getRange(1, 1).canEdit(); } catch (e) { return false; }
}

// 管理者がエディタから実行する。最初の1回と、データ用シートを差し替えたとき。
// 何度実行しても既存データは消えない。
function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = spreadsheetId_();
  var book = id ? book_() : SpreadsheetApp.create('予想フォーメーション データ');
  ensureSheets_(book);
  props.setProperty('SPREADSHEET_ID', book.getId());
  ['EDIT_KEY', 'VIEW_KEY', 'FAILS'].forEach(function (k) { props.deleteProperty(k); });   // 前の版の合言葉
  checkUser_();
  console.log('データ用シート: ' + book.getUrl());
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('ほかの人が保存中です。少し待ってやり直してください');
  try {
    var result = fn(book_());
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function publicPlayers_(players) {
  return players.map(function (p) {
    return {
      row: p.row._row, number: p.number, name: p.name, kana: p.kana, grade: p.grade,
      line: p.line, group: p.group, limited: p.limited, basic: p.basic, saved: p.saved
    };
  });
}

function apiLoad_(role) {
  return load_(book_(), role);
}

function load_(book, role) {
  return {
    focus: role === 'edit' ? focus_(book) : null,
    title: book.getName(),
    players: publicPlayers_(readRoster_(book)),
    groups: readGroups_(book),
    history: readHistory_(book),
    slots: readSlots_(book),
    matches: readMatches_(book).map(function (m) {
      return { id: m.id, date: m.date, title: m.title, opponent: m.opponent };
    }).reverse()
  };
}

function apiOpen_(matchId) {
  return view_(book_(), matchId);
}

function view_(book, matchId) {
  var match = readMatches_(book).filter(function (m) { return m.id === matchId; })[0];
  if (!match) throw new Error('試合が見つかりません');
  var players = readPlayers_(book);
  var slots = readSlots_(book);
  var parsed = parseMessage_(match.text);
  var unknown = unknownNumbers_(parsed, players);
  if (unknown.length) parsed.warnings.push('名簿にない番号があります: ' + unknown.join(', '));

  var saved = lineupRows_(book, matchId);
  var stages = {};
  Object.keys(STAGE_NAMES_).forEach(function (key) {
    var rows = saved.filter(function (r) { return r['区分'] === STAGE_NAMES_[key]; });
    if (!rows.length) return;
    stages[key] = slots.map(function (s) {
      var r = rows.filter(function (x) { return x['枠ID'] === s.id; })[0];
      return { slotId: s.id, number: r ? num_(r['背番号']) : '', guessed: !!r && r['推測'] === '推測' };
    });
  });
  return {
    match: { id: match.id, date: match.date, title: match.title, opponent: match.opponent, halfScore: match.halfScore },
    players: publicPlayers_(players), slots: slots, stages: stages, subs: parsed.subs, warnings: parsed.warnings,
    goals: rows_(book, 'goals').filter(function (r) { return r['試合ID'] === matchId; })
      .map(function (r) { return { time: r['時刻'], number: num_(r['背番号']) }; })
  };
}

function apiCreate_(text, date) {
  text = String(text || '').trim();
  if (!text) throw new Error('文面を貼り付けてください');
  if (text.length > 20000) throw new Error('文面が長すぎます');
  var parsed = parseMessage_(text);
  if (!parsed.first.length) throw new Error('出場番号が見つかりません');
  var day = parsed.date || (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '');

  return withLock_(function (book) {
    var same = readMatches_(book).filter(function (m) { return m.text === text && m.date === day; })[0];
    if (same) {
      var opened = view_(book, same.id);
      opened.notice = '同じ文面の試合があるため、保存済みの配置を開きました';
      return opened;
    }
    var stages = buildStages_(parsed, readPlayers_(book), readSlots_(book));
    var id = 'M' + Utilities.getUuid().slice(0, 8);
    var lineup = [];
    Object.keys(stages).forEach(function (key) {
      stages[key].forEach(function (a) {
        lineup.push([id, STAGE_NAMES_[key], a.slotId, a.number, a.guessed ? '推測' : '']);
      });
    });
    append_(sheet_(book, 'lineups'), lineup);
    append_(sheet_(book, 'goals'), parsed.goals.map(function (g) { return [id, g.time, g.number]; }));
    append_(sheet_(book, 'matches'), [[id, day, parsed.title, parsed.opponent, parsed.halfScore, text]]);
    SpreadsheetApp.flush();
    return view_(book, id);
  });
}

// a, b は {slotId, number}。控えは slotId が空、空き枠は number が空。
// restore は「元に戻す」用: {saved: {背番号: 保存ポジション}, guessed: {背番号: 真偽}}
function apiSwap_(matchId, stage, a, b, restore) {
  if (!STAGE_NAMES_[stage]) throw new Error('区分が正しくありません');
  if (!a.slotId && !b.slotId) throw new Error('控えどうしは入れ替えられません');

  return withLock_(function (book) {
    var rows = lineupRows_(book, matchId, stage);
    var slots = readSlots_(book);
    var players = readPlayers_(book);
    var find = function (p) {
      if (!p.slotId) {
        if (!p.number || rows.some(function (r) { return num_(r['背番号']) === p.number; })) conflict_();
        return null;
      }
      var row = rows.filter(function (r) { return r['枠ID'] === p.slotId; })[0];
      if (!row || num_(row['背番号']) !== (p.number || '')) conflict_();
      return row;
    };
    var ra = find(a);
    var rb = find(b);
    var undo = { saved: {}, guessed: {} };
    [[a, ra], [b, rb]].forEach(function (x) {
      if (x[0].number) undo.guessed[x[0].number] = !!x[1] && x[1]['推測'] === '推測';
    });

    var lineups = sheet_(book, 'lineups');
    var playerSheet = sheet_(book, 'players');
    [[ra, b.number], [rb, a.number]].forEach(function (x) {
      var row = x[0];
      var number = x[1] || '';
      if (!row) return;
      var guessed = !!(restore && restore.guessed && restore.guessed[number]);
      setCell_(lineups, row, '背番号', number);
      setCell_(lineups, row, '推測', guessed ? '推測' : '');
      var player = players.filter(function (p) { return p.number === number; })[0];
      if (!player || restore) return;
      undo.saved[number] = player.saved;
      var slot = slots.filter(function (s) { return s.id === row['枠ID']; })[0];
      setCell_(playerSheet, player.row, '保存ポジション', slot ? slot.name : row['枠ID']);
    });
    if (restore && restore.saved) {
      players.forEach(function (p) {
        if (Object.prototype.hasOwnProperty.call(restore.saved, p.number)) {
          setCell_(playerSheet, p.row, '保存ポジション', restore.saved[p.number]);
        }
      });
    }
    SpreadsheetApp.flush();
    var v = view_(book, matchId);
    v.undo = undo;
    return v;
  });
}

function conflict_() {
  throw new Error('ほかの人が配置を変えています。最新の配置を読み直しました');
}

function parseCsv_(text) {
  var rows = [[]];
  var cell = '';
  var quoted = false;
  text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter(function (r) { return r.join('').trim(); });
}

