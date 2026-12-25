// 注目選手の出場と活躍。変更できる合言葉の人にだけ返す(見るだけの人には、選手の番号も記録も送らない)。

var DEFAULT_FOCUS_ = '';   // 公開リポジトリには書かない。スクリプト プロパティの FOCUS_NUMBER が優先

// 注目選手を名簿から探す。年度をまたぐと番号が別の人のものになるため、選手IDが決まっていればIDで探す。
function focusPerson_(people) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOCUS_ID') || '';
  var number = num_(props.getProperty('FOCUS_NUMBER') || DEFAULT_FOCUS_);
  return people.filter(function (p) { return id ? p.id === id : number && p.number === number; })[0] || null;
}

function minutesBetween_(a, b) {
  var m = function (t) { var x = String(t).split(':'); return Number(x[0]) * 60 + Number(x[1]); };
  return a && b ? Math.max(0, m(b) - m(a)) : null;
}

// slots は {first, second, after} の枠名。その区分がないときは undefined、出ていないときは ''。
function appearance_(parsed, slots, number, half) {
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

  return { status: status, played: played, events: events, minutes: half ? playedMinutes_(parsed, slots, events, half) : null };
}

// 連絡の時刻からのおおよその分数。分からないときは null。
function playedMinutes_(parsed, slots, events, half) {
  if (events.some(function (e) { return e.half === 'first'; })) return null;   // 前半の開始時刻は文面から分からない
  if (slots.second === undefined && slots.after === undefined) return null;
  var total = slots.first ? half : 0;
  var on = slots.second !== undefined ? !!slots.second : !!slots.first;
  var from = 0;
  for (var i = 0; i < events.length; i++) {
    var at = minutesBetween_(parsed.secondAt, events[i].time);
    if (at === null) return null;
    at = Math.min(half, at);
    if (events[i].type === 'OUT' && on) { total += at - from; on = false; }
    if (events[i].type === 'IN' && !on) { from = at; on = true; }
  }
  return total + (on ? half - from : 0);
}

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
  if (!who) return { number: '', name: '', matches: [] };
  var personIn = function (m) {
    var y = yearOf_(m.date);
    return Object.prototype.hasOwnProperty.call(byYear, y) ? byYear[y] : now;
  };
  var numberIn = function (m) { var p = personIn(m); return p ? p.number : ''; };
  var names = {};
  readSlots_(book).forEach(function (s) { names[s.id] = s.name; });
  var lineups = {};
  rows_(book, 'lineups').forEach(function (r) {
    var m = lineups[r['試合ID']] = lineups[r['試合ID']] || {};
    var key = Object.keys(STAGE_NAMES_).filter(function (k) { return STAGE_NAMES_[k] === r['区分']; })[0];
    if (!key) return;
    if (m[key] === undefined) m[key] = {};
    if (num_(r['背番号'])) (m[key] = m[key] || {})[num_(r['背番号'])] = names[r['枠ID']] || r['枠ID'];
  });
  var goals = rows_(book, 'goals');
  var records = readRecords_(book);

  var matches = readMatches_(book).filter(numberIn).map(function (m) {
      var number = numberIn(m);
      var mine = function (x) { return x['試合ID'] === m.id && num_(x['背番号']) === number; };
      var slots = {};
      Object.keys(lineups[m.id] || {}).forEach(function (k) { slots[k] = lineups[m.id][k][number] || ''; });
      var r = records.filter(mine)[0] || {};
      var a = appearance_(parseMessage_(m.readable), slots, number, Number(r['ハーフの長さ']) || 0);
      return {
        id: m.id, number: number, grade: String(gradeOf_(personIn(m).grade) || ''), date: m.date, title: m.title, opponent: m.opponent,
        slots: slots, status: a.status, played: a.played, started: !!slots.first, full: a.status === 'フル出場', events: a.events,
        minutes: r['出場時間'] ? Number(r['出場時間']) : a.minutes, estimated: !r['出場時間'],
        goals: goals.filter(mine).length,
        half: r['ハーフの長さ'] || '', fixedMinutes: r['出場時間'] || '', assists: r['アシスト'] || '',
        rating: r['評価'] || '', good: r['良かったところ'] || '', next: r['次の課題'] || ''
      };
  });

  return {
    number: now ? now.number : '',
    name: who.name,
    grade: String(gradeOf_(who.grade) || ''),
    matches: matches.concat(readOld_(book, who, matches)).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
  };
}

function apiSetFocus_(number) {
  var n = num_(number);
  if (!n) throw new Error('選手を選んでください');
  return withLock_(function (book) {
    var p = readPlayers_(book).filter(function (x) { return x.number === n; })[0];
    if (!p) throw new Error('選んだ選手が名簿にありません');
    var props = PropertiesService.getScriptProperties();
    props.setProperty('FOCUS_NUMBER', n);
    if (p.id) props.setProperty('FOCUS_ID', p.id);
    else props.deleteProperty('FOCUS_ID');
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

  return withLock_(function (book) {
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
    SpreadsheetApp.flush();
    return load_(book, 'edit');
  });
}
