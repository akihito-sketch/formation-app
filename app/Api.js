// 画面から呼ぶ操作。スプシの写し(Book.js)の上で動く。

// 値は「編集者だけの操作か」
var API_ = {
  apiLoad: false, apiTalk: true, apiTalkUndo: true, apiTalkAdd: true, apiTalkNotes: true, apiTalkMake: true, apiTalkSkip: true, apiTalkDrop: true, apiOpen: false,
  apiInit: true, apiCreate: true, apiSwap: true, apiSwaps: true, apiSavePlayer: true, apiMoveGroup: true, apiImportCsv: true,
  apiSetFocus: true, apiSaveRecord: true, apiNewYear: true, apiImportHistory: true, apiSeed: true, apiSaveOld: true, apiDeleteOld: true, apiRename: true, apiKit: true, apiSetGroups: true, apiCupSave: true, apiCupDelete: true, apiCupPick: true, apiPushTo: true
};

function apiTable_() {
  return {
    apiLoad: apiLoad_, apiTalk: apiTalk_, apiTalkUndo: apiTalkUndo_, apiTalkAdd: apiTalkAdd_, apiTalkNotes: apiTalkNotes_, apiTalkMake: apiTalkMake_, apiTalkSkip: apiTalkSkip_, apiTalkDrop: apiTalkDrop_, apiOpen: apiOpen_, apiInit: apiInit_, apiCreate: apiCreate_, apiSwap: apiSwap_, apiSwaps: apiSwaps_,
    apiSavePlayer: apiSavePlayer_, apiMoveGroup: apiMoveGroup_, apiImportCsv: apiImportCsv_,
    apiSetFocus: apiSetFocus_, apiSaveRecord: apiSaveRecord_, apiNewYear: apiNewYear_,
    apiImportHistory: apiImportHistory_, apiSeed: apiSeed_, apiSaveOld: apiSaveOld_, apiDeleteOld: apiDeleteOld_, apiRename: apiRename_, apiKit: apiKit_, apiSetGroups: apiSetGroups_, apiCupSave: apiCupSave_, apiCupDelete: apiCupDelete_, apiCupPick: apiCupPick_, apiPushTo: apiPushTo_
  };
}

// お知らせを受け取る端末を覚える。報告アプリ(android/)がここを読んで、1台ずつに送る。sub が空なら外す
function apiPushTo_(id, sub) {
  if (!/^[\w-]{8,40}$/.test(id)) throw new Error('端末の番号が正しくありません');
  saveSetting_('PUSH_TO_' + id, sub ? JSON.stringify({ endpoint: String(sub.endpoint), p256dh: String(sub.p256dh), auth: String(sub.auth) }) : '');
}
// 報告アプリがつながったときに書く {key: 送る側の公開鍵}
function pushInfo_() {
  try { return JSON.parse(setting_('PUSH') || 'null'); } catch (e) { return null; }
}

// 足りないシートと列を作る。あるデータは変えない。
// 読み取り方が良くなったときは、登録済みの試合も1回だけ読み直す。残りがあれば true を返す
var READ_VERSION_ = '3';
function apiInit_() {
  var book = book_();
  ensureSheets_(book);
  cupTalks_(book);
  var done = (setting_('READ') || '').split('|');   // 版|済んだ試合ID,…
  if (done[0] === READ_VERSION_ && done[1] === '*') return false;
  var ids = done[0] === READ_VERSION_ && done[1] ? done[1].split(',') : [], n = 0, rest = false;
  readMatches_(book).forEach(function (m) {
    if (ids.indexOf(m.id) >= 0 || rest) return;
    if (n >= 8) { rest = true; return; }
    ids.push(m.id);
    if (reread_(book, m)) n++;
  });
  if (!rest) rest = talkMine_(book, 6);
  saveSetting_('READ', READ_VERSION_ + '|' + (rest ? ids.join(',') : '*'));
  return rest;
}

// 手で直した配置は、顔ぶれが同じ区分なら残る
function reread_(book, m) {
  var p = parseMessage_(m.readable), changed = false;
  if (!m.opponent && p.opponent && (/🆚/.test(m.title) || m.title === p.title || !m.title)) {
    var row = rows_(book, 'matches').filter(function (r) { return r['試合ID'] === m.id; })[0];
    setCell_(sheet_(book, 'matches'), row, '大会/TRM', p.title);
    setCell_(sheet_(book, 'matches'), row, '相手', p.opponent);
    changed = true;
  }
  if (!p.first.length) return changed;
  var who = function (l) { return l.map(function (x) { return x.number || ''; }).sort().join(); };
  var fresh = buildStages_(p, playersFor_(book, m.date), readSlots_(book)), had = lineupRows_(book, m.id);
  var same = Object.keys(fresh).every(function (k) {
    return who(fresh[k]) === who(had.filter(function (r) { return r['区分'] === STAGE_NAMES_[k]; }).map(function (r) { return { number: num_(r['背番号']) }; }));
  });
  var goals = rows_(book, 'goals').filter(function (r) { return r['試合ID'] === m.id; }).length;
  if (same && goals === p.goals.length) return changed;
  apiCreate_(m.text, m.date, { replace: m.id });
  return true;
}

// 最初の1回だけ、窓口に入れておいた記録を取り込む
function apiSeed_(seed) {
  ensureSheets_(book_());
  apiSetFocus_(seed.focus);
  return apiImportHistory_(seed.history);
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

// 部のロゴ。校名が分かるので公開リポジトリには置かず、「設定」シートに画像を文字にして入れておく
function logo_() {
  var v = setting_('LOGO_CLUB');
  return /^data:image\/(png|webp|jpeg);base64,[\w+\/=]+$/.test(v) ? v : '';
}

function load_(book, role) {
  var past = readPast_(book);
  var year = rosterYear_(past);
  var shown = pastShown_(past, publicPlayers_(readRoster_(book)));
  return {
    focus: role === 'edit' ? focusYears_(focus_(book, past)) : null,
    year: year,
    newYear: yearOf_(today_()) > year,   // 新学年への切り替えを待っているか
    title: book.getName(),
    logo: logo_(),
    players: publicPlayers_(readRoster_(book)),
    past: shown.past,
    guessed: shown.guessed,   // 名簿がなく、次の年度の名簿から作った年度
    groups: readGroups_(book),
    history: readHistory_(book),
    slots: readSlots_(book),
    cups: readCups_(book),
    push: pushInfo_(),
    appName: setting_('APP_NAME'),   // 報告アプリの名前。校名が入るので「設定」シートに置く
    talks: role === 'edit' ? readTalks_(book) : [],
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
  var unknown = unknownNumbers_(parsed, players).filter(function (n) { return !isGuest_(n); });
  if (unknown.length) parsed.warnings.push('名簿にない番号があります: ' + unknown.join(', ') + '(練習参加生など。「選手名不明」と黒で表示)');

  // 大会の番号で書かれた試合は、図にも大会の番号を出す。nos は {いつもの番号: 大会の番号}
  var cup = match.cup && readCups_(book).filter(function (c) { return c.id === match.cup; })[0], nos = {};
  if (cup) {
    var map = cupMap_(cup, players);
    Object.keys(map).forEach(function (no) { nos[map[no]] = no; });
    parsed.warnings = parsed.warnings.map(function (w) { return w.replace(/(番号があります: )([\d, ]+)/, function (_, a, b) { return a + b.replace(/\d+/g, function (n) { return nos[n] || n; }); }); });
  }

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
    match: { id: match.id, date: match.date, title: match.title, opponent: match.opponent, halfScore: match.halfScore, kit: match.kit, cup: cup ? cup.id : '' }, nos: nos,
    players: publicPlayers_(players), slots: slots, stages: stages, subs: parsed.subs, warnings: parsed.warnings,
    goals: rows_(book, 'goals').filter(function (r) { return r['試合ID'] === matchId; })
      .map(function (r) { return { time: r['時刻'], number: num_(r['背番号']) }; })
  };
}

// 試合名と相手を直す
function apiRename_(id, title, opponent) {
  return withBook_(function (book) {
    var row = rows_(book, 'matches').filter(function (r) { return r['試合ID'] === id; })[0];
    if (!row) throw new Error('試合が見つかりません');
    title = String(title || '').trim().slice(0, 100);
    opponent = String(opponent || '').trim().slice(0, 100);
    if (!title && !opponent) throw new Error('試合名か相手を入れてください');
    setCell_(sheet_(book, 'matches'), row, '大会/TRM', title);
    setCell_(sheet_(book, 'matches'), row, '相手', opponent);
    return view_(book, id);
  });
}

// その試合で着ているユニフォームの色
function apiKit_(id, kit) {
  return withBook_(function (book) {
    if (KITS_.indexOf(kit) < 0) throw new Error('その色はありません');
    ensureSheets_(book);
    var row = rows_(book, 'matches').filter(function (r) { return r['試合ID'] === id; })[0];
    if (!row) throw new Error('試合が見つかりません');
    setCell_(sheet_(book, 'matches'), row, 'ユニフォーム', kit);
    return view_(book, id);
  });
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
  var day = (opts.old && opts.old.date) || parseMessage_(text).date || (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today_());

  return withBook_(function (book) {
    var matches = readMatches_(book);
    var same = matches.filter(function (m) { return m.text === text && m.date === day; })[0];
    if (opts.old) findOld_(book, opts.old);
    if (same && same.id !== opts.replace) {
      linkOld_(book, opts.old, same.id);
      var opened = view_(book, same.id);
      opened.notice = '同じ文面の試合があるため、保存済みの配置を開きました';
      return opened;
    }
    var players = playersFor_(book, day);
    var map = {}, official = !!opts.official;
    if (opts.replace && book.getSheetByName(SHEETS_.readings.name)) {   // 続きのときは、前に選んだ読み替えを使う
      rows_(book, 'readings').filter(function (r) { return r['試合ID'] === opts.replace; }).forEach(function (r) {
        if (/^番号:/.test(r[SHEETS_.readings.head[1]])) { if (opts.cup) return; official = true; }   // 番号の種類を選び直したときは、前の番号の答えを使わない
        map[r[SHEETS_.readings.head[1]]] = r[SHEETS_.readings.head[2]];
      });
    }
    // 大会の番号か。選ばれていればそれ、続きのときは前と同じ、初めてなら文面から決める
    var cup = null, was = opts.replace ? (matches.filter(function (m) { return m.id === opts.replace; })[0] || {}).cup : '';
    if (opts.cup && opts.cup !== USUAL_) cup = cupById_(book, opts.cup);
    else if (!opts.cup && !official) {
      var guess = opts.replace ? null : cupFor_(book, day, text);
      if (guess && guess.many) throw new Error(cupMany_(guess.many));
      cup = guess && guess.cup;
    }
    if (!opts.cup && !opts.official && !cup && was) cup = readCups_(book).filter(function (c) { return c.id === was; })[0] || null;
    if (cup) {
      official = true;
      var keys = cupKeys_(cupMap_(cup, players)), taken = Object.keys(keys).map(function (k) { return keys[k]; });
      Object.keys(map).forEach(function (k) { if (/^番号:/.test(k) && taken.indexOf(map[k]) >= 0) delete map[k]; });
      for (var c in keys) map[c] = keys[c];
    }
    for (var k in opts.map || {}) map[k] = opts.map[k];
    checkMap_(map, players);
    var t = translate_(text, players, { official: official, map: map, memory: readMemory_(book, matches, day) });
    if (t.need.length) {
      return { need: t.need, players: players.map(function (p) { return { number: p.number, name: p.name, grade: p.grade }; }) };
    }
    var parsed = parseMessage_(t.text);
    if (!parsed.first.length) throw new Error('出場した選手の番号や名前が見つかりません');
    var stages = buildStages_(parsed, players, readSlots_(book));
    var id = opts.replace || 'M' + newId_();
    var before = [];
    if (opts.replace) {   // 続きが届いた試合。顔ぶれの変わらない区分は、手で直した配置を残す
      var old = rows_(book, 'matches').filter(function (r) { return r['試合ID'] === id; })[0];
      if (!old) throw new Error('試合が見つかりません');
      before = lineupRows_(book, id);
      dropRows_(book, 'lineups', id); dropRows_(book, 'goals', id); dropRows_(book, 'readings', id);
    }
    var lineup = [];
    Object.keys(stages).forEach(function (key) {
      var who = function (l) { return l.map(function (x) { return x.number || ''; }).sort().join(); };
      var was = before.filter(function (r) { return r['区分'] === STAGE_NAMES_[key]; });
      // 「前半」だった図が「1本目」に変わるときも、同じ顔ぶれなら配置を引き継ぐ
      if (!was.length) Object.keys(STAGE_NAMES_).some(function (k) {
        var rows = before.filter(function (r) { return r['区分'] === STAGE_NAMES_[k]; });
        if (rows.length && who(rows.map(function (r) { return { number: num_(r['背番号']) }; })) === who(stages[key])) was = rows;
        return was.length;
      });
      var kept = was.map(function (r) { return { slotId: r['枠ID'], number: num_(r['背番号']), guessed: r['推測'] === '推測' }; });
      (kept.length && who(kept) === who(stages[key]) ? kept : stages[key]).forEach(function (a) {
        lineup.push([id, STAGE_NAMES_[key], a.slotId, a.number, a.guessed ? '推測' : '']);
      });
    });
    append_(sheet_(book, 'lineups'), lineup);
    append_(sheet_(book, 'goals'), parsed.goals.map(function (g) { return [id, g.time, g.number]; }));
    var changed = t.text !== normalizeText_(text);
    if (changed) ensureSheets_(book);
    if (changed) append_(sheet_(book, 'readings'), Object.keys(t.used).map(function (k) { return [id, k, t.used[k]]; }));
    var row = {
      '試合ID': id, '日付': day, '大会/TRM': parsed.title || (opts.old && !parsed.opponent ? opts.old.title : ''), '相手': parsed.opponent, '前半スコア': parsed.halfScore,
      '元の文面': text, '読み替えた文面': changed ? t.text : '', '番号表': cup ? cup.id : ''
    };
    var matchSheet = sheet_(book, 'matches');
    if (opts.replace) {
      var now = rows_(book, 'matches').filter(function (r) { return r['試合ID'] === id; })[0];
      ['前半スコア', '元の文面', '読み替えた文面', '番号表'].forEach(function (h) { if (header_(matchSheet).indexOf(h) >= 0) setCell_(matchSheet, now, h, row[h]); });
      linkOld_(book, opts.old, id);
      return view_(book, id);
    }
    append_(matchSheet, [header_(matchSheet).map(function (h) { return row[h] || ''; })]);
    linkOld_(book, opts.old, id);
    return view_(book, id);
  });
}

// a, b は {slotId, number}。控えは slotId が空、空き枠は number が空。
// restore は「元に戻す」用: {saved: {背番号: 保存ポジション}, guessed: {背番号: 真偽}}
function apiSwap_(matchId, stage, a, b, restore) {
  if (!STAGE_NAMES_[stage]) throw new Error('区分が正しくありません');
  if (!a.slotId && !b.slotId) throw new Error('控えどうしは入れ替えられません');

  return withBook_(function (book) {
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
    var v = view_(book, matchId);
    v.undo = undo;
    return v;
  });
}

// 続けて行った入れ替えを順に行う。1回の保存にまとめるために使う。list は [区分, a, b, restore] の並び
function apiSwaps_(matchId, list) {
  var v;
  list.forEach(function (x) { v = apiSwap_(matchId, x[0], x[1], x[2], x[3]); });
  return v;
}

function conflict_() {
  throw new Error('ほかの人が配置を変えています。最新の配置を読み直しました');
}

function parseCsv_(text, comma) {
  comma = comma || ',';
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
    else if (c === comma) { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter(function (r) { return r.join('').trim(); });
}


function dropRows_(book, key, id) {
  if (!book.getSheetByName(SHEETS_[key].name)) return;
  rows_(book, key).filter(function (r) { return r['試合ID'] === id; }).reverse().forEach(function (r) { sheet_(book, key).deleteRow(r._row); });
}
