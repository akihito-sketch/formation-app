// このアプリより前の出場記録。「出場履歴」シートに入れ、注目選手の画面に学年ごとに出す。

function historyPlace_(text) {
  var t = String(text || '').normalize('NFKC').trim();
  // 載っている行はすべて出た試合。時間帯が空なのは、書いていないだけ
  var out = { played: true, started: false, full: false, status: '不明' };
  if (!t || t === '不明') return out;
  out.status = '出場';   // 「3本目」などは、先発か途中かを決めつけない
  if (/フル/.test(t)) { out.started = out.full = true; out.status = 'フル出場'; }
  else if (/途中出場/.test(t)) out.status = '途中出場';
  else if (/^(前半|後半)?の?途中で?交代/.test(t)) { out.started = true; out.status = '先発・途中交代'; }   // 途中交代は、先発して下がったこと
  else if (/^前半/.test(t)) { out.started = true; out.status = /後半|途中/.test(t) ? '先発・途中交代' : '先発'; }
  else if (/^後半|^\d{1,3}:\d{2}/.test(t)) out.status = '途中出場';
  return out;
}

// 「アシスト?」のように確かでないものは数えず、文字だけ見せる
function historyCount_(note, pattern) {
  var t = String(note || '').normalize('NFKC');
  return pattern.test(t) && !/\?/.test(t) ? 1 : 0;
}

// matches は同じ選手のアプリの試合。両方にあれば詳しいアプリのほうだけを出し、履歴にしかない内容はそちらへ写す。
function readOld_(book, person, matches) {
  if (!person || !person.id || !book.getSheetByName(SHEETS_.old.name)) return [];
  return rows_(book, 'old').filter(function (r) { return r['選手ID'] === person.id; }).map(function (r) {
    var p = historyPlace_(r['出場時間帯']), fixed = num_(r['出場時間']), std = minutesOf_(r['出場時間帯'], r['試合カテゴリ'] || category_(r['相手'], true));
    return {
      id: '履歴' + r._row, old: true, link: r['試合ID'] || '', number: '', grade: String(gradeOf_(r['学年']) || ''), date: r['日付'], title: r['相手'], opponent: '', category: category_(r['試合カテゴリ']),
      slots: r['ポジション'] ? { old: r['ポジション'] } : {}, status: p.status, played: p.played, started: p.started, full: p.full,
      time: r['出場時間帯'], note: r['記録'], events: [], minutes: fixed ? Number(fixed) : std, estimated: !fixed && std !== null, usual: !fixed && std !== null,
      goals: historyCount_(r['記録'], /ゴール|go+a?l/i), assists: String(historyCount_(r['記録'], /アシスト/) || ''),
      team: team_(r['チーム']) || (/昇格/.test(r['記録']) ? team_(r['記録']) : ''),
      half: '', fixedMinutes: fixed, rating: '', good: '', next: ''
    };
  }).filter(function (h) {
    var m = matches.filter(function (m) {
      if (h.link) return m.id === h.link;
      if (m.date !== h.date || !m.played) return false;
      var a = nameKey_(m.opponent);
      var b = nameKey_(h.title);
      return a && b && (b.indexOf(a) >= 0 || a.indexOf(b) >= 0);
    })[0];
    if (!m) return true;
    if (!m.played) ['played', 'started', 'full', 'status'].forEach(function (k) { m[k] = h[k]; });   // 履歴にあるのは出た試合
    m.team = m.team || h.team;
    // told は「10分のみ」「残り5分」のように分が書いてある記録。連絡の時刻より、書いた数字を使う
    if (h.minutes !== null) m.oldTime = { minutes: h.minutes, usual: h.usual, estimated: h.estimated, told: /\d分/.test(String(h.time).normalize('NFKC')) };
    m.category = h.category || m.category;
    m.goals = Math.max(m.goals, h.goals);
    m.assists = m.assists || h.assists;
    return false;
  });
}

// 履歴の試合に、文面から作った図を結びつける
function linkOld_(book, ref, matchId) {
  if (!ref) return;
  ensureSheets_(book);
  setCell_(sheet_(book, 'old'), findOld_(book, ref), '試合ID', matchId);
}

var OLD_FIELDS_ = ['日付', '試合カテゴリ', '相手', '出場時間帯', 'ポジション', '記録', 'チーム', '出場時間'];

// 表記のゆれをそろえる。loose は、LINEの試合名から読み取るとき(分からなければ空)
var CATEGORIES_ = [[/ファイナル/, 'リーガSファイナル', /リーガ/], [/リーガ/, 'リーガS'], [/ユースリーグ/, 'ユースリーグ'], [/プレミア/, 'プレミアリーグ'], [/御殿場/, '御殿場Cup'],
  [/O\.?R\.?S/i, 'O.R.S CUP'], [/本栖湖/, '本栖湖F'], [/選手権/, '選手権'], [/インターハイ/, 'インターハイ'], [/新人戦/, '新人戦'], [/皇后杯/, '皇后杯'],
  [/東海|(U-?)?18.*(リーグ|L\b)/i, '東海U18リーグ'], [/TRM|トレマ|練習試合|トレーニングマッチ/i, 'TRM']];
function category_(text, loose) {
  var t = String(text || '').normalize('NFKC').trim();
  var hit = CATEGORIES_.filter(function (c) { return c[0].test(t) && (!c[2] || c[2].test(t)); })[0];
  if (!hit) return loose ? '' : t;
  return hit[1] + (/cup$/i.test(hit[1]) && /TRM/i.test(t) ? ' TRM' : '');   // 大会の合間の練習試合は、大会と分ける
}

// トップ=ブルー、セカンド=イエロー、サード=ホワイト
function team_(text) {
  var t = String(text || '').normalize('NFKC');
  return /ブルー|blue|トップ/i.test(t) ? 'ブルー' : /イエロー|yellow|セカンド/i.test(t) ? 'イエロー' : /ホワイト|white|サード/i.test(t) ? 'ホワイト' : '';
}

// 学年が書かれていなければ、試合日と今の学年から決める。入学前の試合は1年生に入れる
function gradeOn_(book, person, date) {
  var g = gradeOf_(person.grade);
  return g ? String(Math.min(3, Math.max(1, g - (rosterYear_(readPast_(book)) - yearOf_(date))))) : '';
}

function isoDate_(y, m, d) {
  return y + '-' + ('0' + d3_(m)).slice(-2) + '-' + ('0' + d3_(d)).slice(-2);
}
function d3_(s) { return String(Number(s)); }

// 「学年,日付,相手…」の見出しがあるCSVか、スプシからコピーした「年 月 日 相手 出場時間帯 ポジション 記録」の並びを読む
function historyRows_(text) {
  text = String(text || '');
  var rows = parseCsv_(text, text.indexOf('\t') >= 0 ? '\t' : ',').map(function (r) { return r.map(function (c) { return c.trim(); }); });
  var out = { list: [], skipped: 0 };
  var head = rows[0] || [];
  if (head.indexOf('日付') >= 0) {
    rows.slice(1).forEach(function (r) {
      var v = {};
      ['学年'].concat(OLD_FIELDS_).forEach(function (h) { v[h] = head.indexOf(h) < 0 ? '' : r[head.indexOf(h)] || ''; });
      var d = v['日付'].normalize('NFKC').match(/^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})/);
      if (!d) { out.skipped++; return; }
      v['日付'] = isoDate_(d[1], d[2], d[3]);
      v['チーム'] = team_(v['チーム']);
      out.list.push(v);
    });
    return out;
  }
  // 「試合カテゴリ」の列がある表か。見出しを選ばずにコピーしたときは、TRMの行の右に相手が続くかで見分ける
  var kind = rows.some(function (r) { return r.indexOf('試合カテゴリ') >= 0; }) || rows.some(function (r) {
    var i = r.findIndex(function (c) { return /^TRM$/i.test(c.normalize('NFKC')); });
    return i >= 0 && r[i + 1] && !/本目|前半|後半|フル|途中|不明|出場|本半/.test(r[i + 1]);
  });
  rows.forEach(function (r) {
    var n = r.map(function (c) { return c.normalize('NFKC'); });
    var y = n.findIndex(function (c, i) { return /^20\d\d$/.test(c) && /^\d{1,2}$/.test(n[i + 1] || '') && /^\d{1,2}$/.test(n[i + 2] || ''); });
    if (y < 0) { if (!/年/.test(n.join(''))) out.skipped++; return; }   // 見出しの行は数えない
    var k = kind ? y + 4 : y + 3;
    out.list.push({ '日付': isoDate_(n[y], n[y + 1], n[y + 2]), '試合カテゴリ': kind ? r[y + 3] || '' : '', '相手': r[k] || '', '出場時間帯': r[k + 1] || '', 'ポジション': r[k + 2] || '', '記録': r[k + 3] || '' });
  });
  return out;
}

// 履歴を結びつける選手。IDがなければ付ける
function oldPerson_(book) {
  ensureSheets_(book);
  var now = focusPerson_(readRoster_(book));
  if (!now) throw new Error('先に「注目する選手を変える」で選手を選んでください');
  if (!now.id) {
    now.id = 'P' + newId_();
    setCell_(sheet_(book, 'players'), now.row, '選手ID', now.id);
  }
  saveSetting_('FOCUS_ID', now.id);
  return now;
}

function newOld_(book, person, v) {
  var row = { '選手ID': person.id, '名前': person.name, '学年': String(gradeOf_(v['学年']) || gradeOn_(book, person, v['日付'])) };
  OLD_FIELDS_.forEach(function (h) { row[h] = String(v[h] || '').slice(0, 200); });
  return row;
}

// 取り込む。同じ日・同じ相手の行は新しい内容に直し、二重に入れない。空欄では上書きしない。
// 相手の名前だけ変わった行は、その日の残りが1件ずつなら同じ試合とみなす。
function apiImportHistory_(text) {
  var read = historyRows_(text);
  if (!read.list.length) throw new Error('試合の行が見つかりません。日付の入った行をコピーして貼ってください');
  return withBook_(function (book) {
    var now = oldPerson_(book);
    var sheet = sheet_(book, 'old');
    var have = rows_(book, 'old').filter(function (r) { return r['選手ID'] === now.id; });
    var result = { added: 0, updated: 0, same: 0, skipped: read.skipped };
    var pair = function (v, r) {
      v.done = r.used = true;
      var changed = OLD_FIELDS_.filter(function (h) { return v[h] && v[h] !== r[h]; });
      changed.forEach(function (h) { setCell_(sheet, r, h, v[h].slice(0, 200)); });
      result[changed.length ? 'updated' : 'same']++;
    };
    var free = function (list, date) { return list.filter(function (x) { return x['日付'] === date && !x.used && !x.done; }); };
    // 同じ日に同じ相手と2試合あるときは、カテゴリも同じ行を先に選ぶ
    [true, false].forEach(function (strict) {
      read.list.forEach(function (v) {
        if (v.done) return;
        var r = free(have, v['日付']).filter(function (x) {
          return nameKey_(x['相手']) === nameKey_(v['相手']) && (!strict || category_(x['試合カテゴリ']) === category_(v['試合カテゴリ']));
        })[0];
        if (r) pair(v, r);
      });
    });
    read.list.forEach(function (v) {
      if (v.done) return;
      var a = free(have, v['日付']);
      if (a.length === 1 && free(read.list, v['日付']).length === 1) pair(v, a[0]);
    });
    var add = read.list.filter(function (v) { return !v.done; });
    appendPlayers_(sheet, add.map(function (v) { return newOld_(book, now, v); }));
    result.added = add.length;
    return result;
  });
}

// 1試合を手で足す(ref なし)か、直す。相手は空でもよい。ref は画面が見ていた {id, date, title}
function apiSaveOld_(ref, input) {
  return withBook_(function (book) {
    var v = {};
    OLD_FIELDS_.forEach(function (h) { v[h] = String((input && input[h]) || '').trim().slice(0, 200); });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v['日付'])) throw new Error('日付を入れてください');
    if (v['出場時間'] && !(Number(v['出場時間'] = num_(v['出場時間'])) > 0 && Number(v['出場時間']) <= 150)) throw new Error('出場時間は1から150の数字で入れてください');
    ensureSheets_(book);
    if (!ref) {
      var now = oldPerson_(book);
      appendPlayers_(sheet_(book, 'old'), [newOld_(book, now, v)]);
      return;
    }
    var row = findOld_(book, ref);
    OLD_FIELDS_.forEach(function (h) { if (row[h] !== v[h]) setCell_(sheet_(book, 'old'), row, h, v[h]); });
  });
}

function apiDeleteOld_(ref) {
  return withBook_(function (book) { sheet_(book, 'old').deleteRow(findOld_(book, ref)._row); });
}

function findOld_(book, ref) {
  var row = rows_(book, 'old').filter(function (r) { return '履歴' + r._row === ref.id; })[0];
  if (!row || row['日付'] !== ref.date || row['相手'] !== ref.title) throw new Error('記録が変わっています。読み込み直してからやり直してください');
  return row;
}
