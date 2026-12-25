// 窓口。画面(GitHub Pages)から合言葉つきのPOSTだけを受ける。
// 「自分として実行・全員がアクセス」で公開するので、守りは合言葉だけになる。
// - HtmlService で画面を返さないこと。返すと google.script.run で合言葉なしに関数を呼べてしまう
// - setup 以外の関数名は末尾を _ にして、外から呼べないようにする

// 値は「変更できる合言葉が要るか」
var API_ = {
  apiLoad: false, apiOpen: false,
  apiCreate: true, apiSwap: true, apiSavePlayer: true, apiMoveGroup: true, apiImportCsv: true,
  apiSetFocus: true, apiSaveRecord: true, apiNewYear: true, apiImportHistory: true
};

function doGet() {
  return ContentService.createTextOutput('窓口は動いています。画面はGitHubのリンクから開いてください。');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var locked = fails_().count >= MAX_FAILS_;
    var role = locked ? '' : role_(req.key);
    if (locked) {
      out = { ok: false, code: 'locked', error: '合言葉のまちがいが続いたため止めています。1時間ほど待ってください' };
    } else if (!role) {
      Utilities.sleep(1500);
      out = { ok: false, code: 'bad_key', error: '合言葉が違います' };
    } else {
      out = { ok: true, role: role, value: run_(req.fn, req.args || [], role) };
    }
  } catch (err) {
    out = { ok: false, error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function run_(fn, args, role) {
  if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error('知らない操作です');
  if (API_[fn] && role !== 'edit') throw new Error('見るだけの合言葉では変更できません');
  var table = {
    apiLoad: apiLoad_, apiOpen: apiOpen_, apiCreate: apiCreate_, apiSwap: apiSwap_,
    apiSavePlayer: apiSavePlayer_, apiMoveGroup: apiMoveGroup_, apiImportCsv: apiImportCsv_,
    apiSetFocus: apiSetFocus_, apiSaveRecord: apiSaveRecord_, apiNewYear: apiNewYear_,
    apiImportHistory: apiImportHistory_
  };
  if (fn === 'apiLoad') args = [role];   // 送られてきた値は使わない
  return table[fn].apply(null, args);
}

// 短い合言葉でも総当たりされないよう、1時間に10回まちがえたら、正しい合言葉も含めて止める。
// すぐ解除したいときは、スクリプト プロパティの FAILS を消す。
var MAX_FAILS_ = 10;

function fails_() {
  var f = {};
  try { f = JSON.parse(PropertiesService.getScriptProperties().getProperty('FAILS')) || {}; } catch (e) {}
  return f.since && Date.now() - f.since < 3600000 ? f : { since: Date.now(), count: 0 };
}

function countFail_() {
  var lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    var f = fails_();
    f.count++;
    PropertiesService.getScriptProperties().setProperty('FAILS', JSON.stringify(f));
  } finally {
    lock.releaseLock();
  }
}

// 合言葉はスクリプト プロパティの EDIT_KEY(変更できる)と VIEW_KEY(見るだけ)。長さは自由。空は無効。
function role_(key) {
  var clean = function (s) { return String(s || '').normalize('NFKC').trim(); };
  var k = clean(key);
  if (!k) return '';   // 未設定の合言葉と空の入力が一致しないようにする
  var props = PropertiesService.getScriptProperties();
  if (k === clean(props.getProperty('EDIT_KEY'))) return 'edit';
  if (k === clean(props.getProperty('VIEW_KEY'))) return 'view';
  countFail_();
  return '';
}

// 管理者がエディタから実行する。最初の1回と、データ用シートを差し替えたとき。
// 何度実行しても既存データは消えない。
function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = spreadsheetId_();
  var book = id ? book_() : SpreadsheetApp.create('予想フォーメーション データ');
  ensureSheets_(book);
  props.setProperty('SPREADSHEET_ID', book.getId());
  ['EDIT_KEY', 'VIEW_KEY'].forEach(function (k) {
    if (!props.getProperty(k)) props.setProperty(k, Utilities.getUuid().replace(/-/g, '').slice(0, 12).replace(/(.{4})(?=.)/g, '$1-'));
  });
  console.log('データ用シート: ' + book.getUrl());
  console.log('合言葉は「プロジェクトの設定」の「スクリプト プロパティ」にあります。EDIT_KEY=変更できる、VIEW_KEY=見るだけ');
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
  var past = readPast_(book);
  var year = rosterYear_(past);
  return {
    focus: role === 'edit' ? focus_(book, past) : null,
    year: year,
    newYear: yearOf_(today_()) > year,   // 新学年への切り替えを待っているか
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
  var players = playersFor_(book, match.date);
  var slots = readSlots_(book);
  var parsed = parseMessage_(match.readable);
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

// 前の試合で人が選んだ読み替え。同じ年度の分だけを、新しい試合を優先して使う。
function readMemory_(book, matches, date) {
  var memory = {};
  if (!book.getSheetByName(SHEETS_.readings.name)) return memory;
  var ids = {};
  matches.forEach(function (m) { if (yearOf_(m.date) === yearOf_(date)) ids[m.id] = true; });
  rows_(book, 'readings').forEach(function (r) { if (ids[r['試合ID']]) memory[r['元の表記']] = r['背番号']; });
  return memory;
}

// 番号の重なりと、名簿にない番号を断る
function checkMap_(map, players) {
  var seen = {};
  Object.keys(map || {}).forEach(function (k) {
    var n = map[k];
    if (n === SKIP_) return;
    if (!players.some(function (p) { return p.number === n; })) throw new Error('選んだ選手が名簿にありません');
    if (k.indexOf('番号:') !== 0) return;
    if (seen[n]) throw new Error('番号' + seen[n] + 'と' + k.slice(3) + 'に同じ選手が選ばれています');
    seen[n] = k.slice(3);
  });
}

// 決められない名前や公式戦の番号があれば、保存せずに need を返す。画面で選んだ答えが opts.map で戻ってくる。
function apiCreate_(text, date, opts) {
  opts = opts || {};
  text = String(text || '').trim();
  if (!text) throw new Error('文面を貼り付けてください');
  if (text.length > 20000) throw new Error('文面が長すぎます');
  var day = parseMessage_(text).date || (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today_());

  return withLock_(function (book) {
    var matches = readMatches_(book);
    var same = matches.filter(function (m) { return m.text === text && m.date === day; })[0];
    if (same) {
      var opened = view_(book, same.id);
      opened.notice = '同じ文面の試合があるため、保存済みの配置を開きました';
      return opened;
    }
    var players = playersFor_(book, day);
    checkMap_(opts.map, players);
    var t = translate_(text, players, { official: !!opts.official, map: opts.map, memory: readMemory_(book, matches, day) });
    if (t.need.length) {
      return { need: t.need, players: players.map(function (p) { return { number: p.number, name: p.name, grade: p.grade }; }) };
    }
    var parsed = parseMessage_(t.text);
    if (!parsed.first.length) throw new Error('出場した選手の番号や名前が見つかりません');
    var stages = buildStages_(parsed, players, readSlots_(book));
    var id = 'M' + Utilities.getUuid().slice(0, 8);
    var lineup = [];
    Object.keys(stages).forEach(function (key) {
      stages[key].forEach(function (a) {
        lineup.push([id, STAGE_NAMES_[key], a.slotId, a.number, a.guessed ? '推測' : '']);
      });
    });
    append_(sheet_(book, 'lineups'), lineup);
    append_(sheet_(book, 'goals'), parsed.goals.map(function (g) { return [id, g.time, g.number]; }));
    var changed = t.text !== normalizeText_(text);
    if (changed) ensureSheets_(book);
    if (changed) append_(sheet_(book, 'readings'), Object.keys(t.used).map(function (k) { return [id, k, t.used[k]]; }));
    var row = {
      '試合ID': id, '日付': day, '大会/TRM': parsed.title, '相手': parsed.opponent, '前半スコア': parsed.halfScore,
      '元の文面': text, '読み替えた文面': changed ? t.text : ''
    };
    var matchSheet = sheet_(book, 'matches');
    append_(matchSheet, [header_(matchSheet).map(function (h) { return row[h] || ''; })]);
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
    var match = readMatches_(book).filter(function (m) { return m.id === matchId; })[0];
    var players = playersFor_(book, match && match.date);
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
      if (!player || player.past || restore) return;   // 過去の年度の入れ替えは、今の保存ポジションに影響させない
      undo.saved[number] = player.saved;
      var slot = slots.filter(function (s) { return s.id === row['枠ID']; })[0];
      setCell_(playerSheet, player.row, '保存ポジション', slot ? slot.name : row['枠ID']);
    });
    if (restore && restore.saved) {
      players.forEach(function (p) {
        if (!p.past && Object.prototype.hasOwnProperty.call(restore.saved, p.number)) {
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

