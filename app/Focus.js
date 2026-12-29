// 注目選手の出場と活躍。編集者にだけ出す。閲覧者には、窓口がもとのシートを渡さない。

// 注目選手を名簿から探す。年度をまたぐと番号が別の人のものになるため、選手IDが決まっていればIDで探す。
function focusPerson_(people) {
  var id = setting_('FOCUS_ID');
  var number = num_(setting_('FOCUS_NUMBER'));
  return people.filter(function (p) { return id ? p.id === id : number && p.number === number; })[0] || null;
}

// 文面のうち、最初のメンバーより前。大会名だけ別の行に書かれていることがある
function headText_(text) {
  var lines = String(text || '').normalize('NFKC').split('\n');
  var i = lines.findIndex(function (l) { return (l.replace(/^\d{1,2}:\d{2}/, '').match(/\d+/g) || []).length >= 4; });
  return lines.slice(0, Math.max(0, i)).join('\n');
}

function minutesBetween_(a, b) {
  var m = function (t) { var x = String(t).split(':'); return Number(x[0]) * 60 + Number(x[1]); };
  return a && b ? Math.max(0, m(b) - m(a)) : null;
}

// slots は {first, second, after} の枠名。その区分がないときは undefined、出ていないときは ''。
function appearance_(parsed, slots, number) {
  if (parsed.games.length) return gamesPlayed_(parsed, slots, number);
  var events = [];
  parsed.subs.forEach(function (s) {
    if (s.out.indexOf(number) >= 0) events.push({ type: 'OUT', time: s.time, half: s.half });
    if (s.in.indexOf(number) >= 0) events.push({ type: 'IN', time: s.time, half: s.half });
  });
  var last = slots.after !== undefined ? slots.after : slots.second !== undefined ? slots.second : slots.first;
  var played = !!(slots.first || slots.second || slots.after || events.length);
  var status = '出場なし';
  if (slots.first) {
    var left = !last || slots.second === '' || events.some(function (e) { return e.type === 'OUT'; });
    status = left ? '先発・途中交代' : slots.second !== undefined || slots.after !== undefined ? 'フル出場' : '先発';
  } else if (played) status = '途中出場';

  return { status: status, played: played, started: !!slots.first, events: events };
}

// 「○本目」の試合
function gamesPlayed_(parsed, slots, number) {
  var events = [], names = [], starts = 0;
  parsed.games.forEach(function (g) {
    var mine = [];
    parsed.subs.forEach(function (s) {
      if (s.half !== g.key) return;
      if (s.out.indexOf(number) >= 0) mine.push({ type: 'OUT', time: s.time, half: s.half });
      if (s.in.indexOf(number) >= 0) mine.push({ type: 'IN', time: s.time, half: s.half });
    });
    var on = !!slots[g.key];
    if (on) starts++;
    if (!on && !mine.length && !slots[g.key + 'a']) return;
    events = events.concat(mine);
    names.push(g.label);
  });
  var played = names.length > 0;
  var full = starts === parsed.games.length && !events.some(function (e) { return e.type === 'OUT'; });
  return {
    status: !played ? '出場なし' : full ? 'フル出場' : starts ? '出場' : '途中出場', played: played, started: !!slots[parsed.games[0].key], events: events, partNames: names
  };
}

// 同じ日の試合は、シートで後にあるものを上にする。連絡から作った試合は、過去の記録だけの試合より上
function newestFirst_(list) { return list.slice().reverse(); }

function readRecords_(book) {
  return book.getSheetByName(SHEETS_.records.name) ? rows_(book, 'records') : [];
}

// 卒業した選手なら number は空で、名前と過去の試合だけが残る
function focus_(book, past) {
  var now = focusPerson_(readRoster_(book));
  var byYear = {};
  var last = null;
  Object.keys(past).sort().forEach(function (y) {
    byYear[y] = now && !now.id ? null : focusPerson_(past[y]);   // IDのない選手は切り替え後に入った人
    last = byYear[y] || last;
  });
  var who = now || last;
  if (!who) return { number: '', name: '', matches: [], years: {} };
  var personIn = function (m) {
    var y = yearOf_(m.date);
    return Object.prototype.hasOwnProperty.call(byYear, y) ? byYear[y] : now;
  };
  var numberIn = function (m) { var p = personIn(m); return p ? p.number : ''; };
  var names = {};
  readSlots_(book).forEach(function (s) { names[s.id] = s.name; });
  var lineups = {}, keyOf = {};
  Object.keys(STAGE_NAMES_).forEach(function (k) { keyOf[STAGE_NAMES_[k]] = k; });
  rows_(book, 'lineups').forEach(function (r) {
    var m = lineups[r['試合ID']] = lineups[r['試合ID']] || {};
    var key = keyOf[r['区分']];
    if (!key) return;
    if (m[key] === undefined) m[key] = {};
    if (num_(r['背番号'])) (m[key] = m[key] || {})[num_(r['背番号'])] = names[r['枠ID']] || r['枠ID'];
  });
  var goals = rows_(book, 'goals');
  var records = readRecords_(book), work = {};

  // その年度の名簿がない試合は、今の学年から数える。入学前の試合は1年生に入れる
  var gradeIn = function (m) {
    var p = personIn(m), g = gradeOf_(p.grade), y = yearOf_(m.date);
    return g && y && p === now ? Math.min(3, Math.max(1, g - (rosterYear_(past) - y))) : g;
  };

  var matches = readMatches_(book).filter(numberIn).map(function (m) {
      var number = numberIn(m);
      var mine = function (x) { return x['試合ID'] === m.id && num_(x['背番号']) === number; };
      var slots = {};
      Object.keys(lineups[m.id] || {}).forEach(function (k) { slots[k] = lineups[m.id][k][number] || ''; });
      var r = records.filter(mine)[0] || {};
      var parsed = parseMessage_(m.readable), a = appearance_(parsed, slots, number);
      var out = r['出場時間'] !== '' && r['出場時間'] !== undefined && Number(r['出場時間']) === 0;   // 0分と書いた試合は、番号があっても本人は出ていない
      if (out) { slots = {}; a = { status: '出場なし', played: false, started: false, events: [] }; }
      work[m.id] = { parsed: parsed, slots: slots, events: a.events, half: Number(r['ハーフの長さ']) || 0, use: a.played && !r['出場時間'] };
      return {
        id: m.id, number: number, grade: String(gradeIn(m) || ''), date: m.date, title: m.title, opponent: m.opponent, category: category_(m.title + ' ' + m.opponent, true) || category_(headText_(m.readable), true),
        slots: slots, status: a.status, played: a.played, started: a.started, full: a.status === 'フル出場', events: a.events,
        minutes: r['出場時間'] ? Number(r['出場時間']) : null, estimated: !r['出場時間'], parts: null, partNames: a.partNames, usual: false,
        goals: out ? 0 : goals.filter(mine).length,
        half: r['ハーフの長さ'] || '', fixedMinutes: r['出場時間'] || '', assists: r['アシスト'] || '',
        rating: r['評価'] || '', good: r['良かったところ'] || '', next: r['次の課題'] || ''
      };
  });

  var old = readOld_(book, who, matches);
  // 標準の時間は試合カテゴリで変わるので、過去の記録と合わせたあとに計算する
  matches.forEach(function (m) {
    var w = work[m.id];
    if (w.use) {
      var t = timePlayed_(w.parsed, w.slots, w.events, w.half, usualMinutes_(m.category), /[1-9]本目/.test((m.title + ' ' + m.opponent).normalize('NFKC')));
      m.minutes = t.minutes; m.parts = t.parts; m.usual = t.usual;
    }
    var t2 = m.oldTime;
    if (m.played && t2 && (m.minutes === null || (t2.told && !m.fixedMinutes))) { m.minutes = t2.minutes; m.usual = t2.usual; m.estimated = t2.estimated; m.parts = null; }
    delete m.oldTime;
  });

  // 年度ごとの本人。名簿の画面で、その年に何年生かを出す
  var years = {};
  var mark = function (y, p) { if (p) years[y] = { number: p.number, name: p.name, grade: String(gradeOf_(p.grade) || '') }; };
  Object.keys(byYear).forEach(function (y) { mark(y, byYear[y]); });
  mark(rosterYear_(past), now);

  return {
    years: years,
    number: now ? now.number : '',
    name: who.name,
    grade: String(gradeOf_(who.grade) || ''),
    matches: newestFirst_(matches).concat(newestFirst_(old)).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
  };
}

function apiSetFocus_(number) {
  var n = num_(number);
  if (!n) throw new Error('選手を選んでください');
  return withBook_(function (book) {
    var p = readPlayers_(book).filter(function (x) { return x.number === n; })[0];
    if (!p) throw new Error('選んだ選手が名簿にありません');
    saveSetting_('FOCUS_NUMBER', n);
    saveSetting_('FOCUS_ID', p.id);
    return load_(book, 'edit');
  });
}

function apiSaveRecord_(matchId, number, input) {
  var n = num_(number);
  input = input || {};
  var limit = function (h, max) {
    var v = String(input[h] || '').normalize('NFKC').trim();
    if (v && (!/^\d{1,3}$/.test(v) || Number(v) > max)) throw new Error(h + 'は0から' + max + 'の数字で入れてください');
    return v;
  };
  var v = { 'ハーフの長さ': limit('ハーフの長さ', 60), '出場時間': limit('出場時間', 150), 'アシスト': limit('アシスト', 30), '評価': limit('評価', 5) };
  ['良かったところ', '次の課題'].forEach(function (h) { v[h] = String(input[h] || '').trim().slice(0, 500); });

  return withBook_(function (book) {
    if (!n || !readMatches_(book).some(function (m) { return m.id === matchId; })) throw new Error('試合が見つかりません');
    if (!book.getSheetByName(SHEETS_.records.name)) ensureSheets_(book);
    var sheet = sheet_(book, 'records');
    var row = readRecords_(book).filter(function (r) { return r['試合ID'] === matchId && num_(r['背番号']) === n; })[0];
    if (row) Object.keys(v).forEach(function (h) { if (row[h] !== v[h]) setCell_(sheet, row, h, v[h]); });
    else {
      v['試合ID'] = matchId;
      v['背番号'] = n;
      append_(sheet, [header_(sheet).map(function (h) { return v[h] || ''; })]);
    }
    return load_(book, 'edit');
  });
}
