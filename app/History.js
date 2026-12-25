// このアプリより前の出場記録。「出場履歴」シートに入れ、注目選手の画面に学年ごとに出す。

function historyPlace_(text) {
  var t = String(text || '').normalize('NFKC').trim();
  var out = { played: !!t, started: false, full: false, status: '未記入' };
  if (!t) return out;
  out.status = '出場';   // 「3本目」などは、先発か途中かを決めつけない
  if (/フル/.test(t)) { out.started = out.full = true; out.status = 'フル出場'; }
  else if (/^前半/.test(t)) { out.started = true; out.status = /後半|途中/.test(t) ? '先発・途中交代' : '先発'; }
  else if (/^後半|^\d{1,3}:\d{2}/.test(t)) out.status = '途中出場';
  return out;
}

// 「アシスト?」のように確かでないものは数えず、文字だけ見せる
function historyCount_(note, pattern) {
  var t = String(note || '').normalize('NFKC');
  return pattern.test(t) && !/\?/.test(t) ? 1 : 0;
}

// matches は同じ選手のアプリの試合。同じ試合が両方にあれば、詳しいアプリのほうだけを出す。
function readOld_(book, person, matches) {
  if (!person || !person.id || !book.getSheetByName(SHEETS_.old.name)) return [];
  return rows_(book, 'old').filter(function (r) { return r['選手ID'] === person.id; }).map(function (r) {
    var p = historyPlace_(r['出場時間帯']);
    return {
      id: '履歴' + r._row, old: true, number: '', grade: String(gradeOf_(r['学年']) || ''), date: r['日付'], title: r['相手'], opponent: '',
      slots: r['ポジション'] ? { old: r['ポジション'] } : {}, status: p.status, played: p.played, started: p.started, full: p.full,
      time: r['出場時間帯'], note: r['記録'], events: [], minutes: null, estimated: false,
      goals: historyCount_(r['記録'], /ゴール|go+a?l/i), assists: String(historyCount_(r['記録'], /アシスト/) || ''),
      half: '', fixedMinutes: '', rating: '', good: '', next: ''
    };
  }).filter(function (h) {
    return !matches.some(function (m) {
      if (m.date !== h.date) return false;
      var a = nameKey_(m.opponent);
      var b = nameKey_(h.title);
      return !h.played || (a && (b.indexOf(a) >= 0 || a.indexOf(b) >= 0));
    });
  });
}

// 注目選手の記録として取り込む。同じ日・同じ相手の行は二重に入れない。
function apiImportHistory_(text) {
  var rows = parseCsv_(text);
  var head = (rows.shift() || []).map(function (h) { return h.trim(); });
  ['学年', '日付', '相手'].forEach(function (h) { if (head.indexOf(h) < 0) throw new Error('1行目に「' + h + '」の見出しが必要です'); });

  return withBook_(function (book) {
    ensureSheets_(book);
    var now = focusPerson_(readRoster_(book));
    if (!now) throw new Error('先に「注目する選手を変える」で選手を選んでください');
    if (!now.id) {
      now.id = 'P' + newId_();
      setCell_(sheet_(book, 'players'), now.row, '選手ID', now.id);
    }
    saveSetting_('FOCUS_ID', now.id);
    var sheet = sheet_(book, 'old');
    var seen = {};
    rows_(book, 'old').forEach(function (r) { seen[[r['選手ID'], r['日付'], nameKey_(r['相手'])].join('|')] = true; });
    var result = { added: 0, same: 0, skipped: 0 };
    var add = [];
    rows.forEach(function (r) {
      var v = {};
      SHEETS_.old.head.forEach(function (h) { v[h] = head.indexOf(h) < 0 ? '' : (r[head.indexOf(h)] || '').trim().slice(0, 200); });
      var d = v['日付'].normalize('NFKC').match(/^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})/);
      if (!d || !v['相手'] || !gradeOf_(v['学年'])) { result.skipped++; return; }
      v['日付'] = d[1] + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[3]).slice(-2);
      v['学年'] = String(gradeOf_(v['学年']));
      v['選手ID'] = now.id;
      v['名前'] = now.name;
      var key = [now.id, v['日付'], nameKey_(v['相手'])].join('|');
      if (seen[key]) { result.same++; return; }
      seen[key] = true;
      add.push(v);
      result.added++;
    });
    appendPlayers_(sheet, add);
    return result;
  });
}

// 取り込んだ記録を直す。ref は画面が見ていた {id, date, title}
function apiSaveOld_(ref, input) {
  return withBook_(function (book) {
    var row = rows_(book, 'old').filter(function (r) { return '履歴' + r._row === ref.id; })[0];
    if (!row || row['日付'] !== ref.date || row['相手'] !== ref.title) throw new Error('記録が変わっています。読み込み直してからやり直してください');
    var v = {};
    ['日付', '相手', '出場時間帯', 'ポジション', '記録'].forEach(function (h) { v[h] = String((input && input[h]) || '').trim().slice(0, 200); });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v['日付']) || !v['相手']) throw new Error('日付と相手を入れてください');
    Object.keys(v).forEach(function (h) { if (row[h] !== v[h]) setCell_(sheet_(book, 'old'), row, h, v[h]); });
  });
}
