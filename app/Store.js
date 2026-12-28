// スプレッドシートの読み書き。データの本体はすべてシート側にある。

var SHEETS_ = {
  players: { name: '選手', head: ['背番号', '名前', 'ふりがな', '学年', '区分', 'グループ', '限定参加', '基本ポジション', '保存ポジション'], extra: ['選手ID'] },
  past: { name: '過去の名簿', head: ['年度', '背番号', '名前', 'ふりがな', '学年', '区分', 'グループ', '限定参加', '基本ポジション', '保存ポジション', '選手ID'] },
  groups: { name: 'グループ', head: ['グループ名', '色'] },
  history: { name: 'グループ履歴', head: ['日時', '背番号', '名前', '変更前', '変更後'], extra: ['日付'] },
  records: { name: '個人記録', head: ['試合ID', '背番号', 'ハーフの長さ', '出場時間', 'アシスト', '評価', '良かったところ', '次の課題'] },
  old: { name: '出場履歴', head: ['選手ID', '名前', '学年', '日付', '相手', '出場時間帯', 'ポジション', '記録'], extra: ['チーム', '試合ID', '試合カテゴリ', '出場時間'] },
  settings: { name: '設定', head: ['項目', '値'] },
  slots: { name: '配置枠', head: ['枠ID', '表示名', '横位置', '縦位置'] },
  matches: { name: '試合', head: ['試合ID', '日付', '大会/TRM', '相手', '前半スコア', '元の文面'], extra: ['読み替えた文面', 'ユニフォーム', '番号表'] },
  cups: { name: '大会', head: ['大会ID', '大会名', '開始日', '終了日'] },
  cupNos: { name: '大会の背番号', head: ['大会ID', '大会の番号', '背番号', '名前'] },
  readings: { name: '読み替え', head: ['試合ID', '元の表記', '背番号'] },
  lineups: { name: '配置', head: ['試合ID', '区分', '枠ID', '背番号', '推測'] },
  goals: { name: '得点', head: ['試合ID', '時刻', '背番号'] },
  // LINEから届いた試合の連絡。端末には残さず、ここだけに置く
  talks: { name: 'LINE履歴', head: ['履歴ID', '名前', '受信日時', '日付', '時刻', '文面', '行数', '鍵', '試合ID', '状態'], extra: ['出所'] },
  // スマホが送ってきた通知。窓口(gas/)が足し、画面が試合ごとにまとめて LINE履歴 に移す
  notes: { name: 'LINE通知', head: ['受信日時', 'グループ', '文面', '状態'] }
};
// extra は、なくてもよい列にしている。
var KITS_ = ['白', '青', 'ピンク'];   // ユニフォームの色。最初が標準
var STAGE_NAMES_ = { first: '前半', second: '後半', after: '交代後' };
for (var no_ = 1; no_ < 10; no_++) { STAGE_NAMES_['g' + no_] = no_ + '本目'; STAGE_NAMES_['g' + no_ + 'a'] = no_ + '本目 交代後'; }   // 練習試合

// 4-3-3の枠。シートを作るときだけ使い、以後は「配置枠」シートが正になる。
// 横位置は左から右、縦位置は相手ゴールから自ゴールへの割合(%)。
var DEFAULT_SLOTS_ = [
  ['GK', 'GK', 50, 91],
  ['LSB', '左SB', 13, 70], ['LCB', '左CB', 37, 75], ['RCB', '右CB', 63, 75], ['RSB', '右SB', 87, 70],
  ['DMF', 'ボランチ', 50, 56],
  ['LIH', '左インサイド', 27, 42], ['RIH', '右インサイド', 73, 42],
  ['LWG', '左WG', 15, 20], ['CF', 'CF', 50, 12], ['RWG', '右WG', 85, 20]
];

// グループもシートを作るときだけ使う。名前・色・並び順は「グループ」シートで変えられる。
var DEFAULT_GROUPS_ = [['Blue', '#7ec8ee'], ['Yellow', '#ffff00'], ['White', '#ffffff'], ['リハビリ', '#ebcdee']];
var LINES_ = ['GK', 'DF', 'MF', 'FW'];

function ensureSheets_(book) {
  Object.keys(SHEETS_).forEach(function (key) {
    var def = { name: SHEETS_[key].name, head: SHEETS_[key].head.concat(SHEETS_[key].extra || []) };
    var sheet = book.getSheetByName(def.name);
    if (sheet) { addMissingColumns_(sheet, def.head); return; }
    sheet = book.insertSheet(def.name);
    sheet.getRange(1, 1, 1, def.head.length).setValues([def.head]);
    if (key === 'slots') append_(sheet, DEFAULT_SLOTS_);
    if (key === 'groups') append_(sheet, DEFAULT_GROUPS_);
  });
}

// 前の版で作ったシートに、増えた列を右端へ足す
function addMissingColumns_(sheet, head) {
  var now = header_(sheet);
  head.filter(function (h) { return now.indexOf(h) < 0; }).forEach(function (h, i) {
    var col = now.length + 1 + i;
    sheet.getRange(1, col).setValue(h);
  });
}

function header_(sheet) {
  return sheet.getDataRange().getDisplayValues()[0].map(function (h) { return h.trim(); });
}

function sheet_(book, key) {
  var s = book.getSheetByName(SHEETS_[key].name);
  if (!s) throw new Error('「' + SHEETS_[key].name + '」シートがありません。ページを読み込み直してください');
  return s;
}

// 先頭が = などの文字を数式として扱わせない
function safe_(v) {
  var s = String(v === null || v === undefined ? '' : v);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}

function append_(sheet, rows) {
  if (!rows.length) return;
  var start = sheet.getLastRow() + 1;
  sheet.getRange(start, 1).setValues(rows.map(function (r) { return r.map(safe_); }));
}

// 行を見出し名で読む。列の並べ替えに対応する。
function rows_(book, key) {
  var values = sheet_(book, key).getDataRange().getDisplayValues();
  var head = values.shift().map(function (h) { return h.trim(); });
  SHEETS_[key].head.forEach(function (h) {
    if (head.indexOf(h) < 0) throw new Error('「' + SHEETS_[key].name + '」シートに「' + h + '」の列がありません。ページを読み込み直してください');
  });
  return values.map(function (v, i) {
    var o = { _row: i + 2, _col: function (h) { return head.indexOf(h) + 1; } };
    head.forEach(function (h, c) { o[h] = v[c].trim(); });
    return o;
  }).filter(function (o) { return o[SHEETS_[key].head[0]] !== '' || (key === 'players' && o['名前'] !== ''); });
}

function num_(s) {
  var m = String(s === null || s === undefined ? '' : s).normalize('NFKC').trim();
  return /^\d{1,3}$/.test(m) ? String(Number(m)) : '';
}

// 背番号がまだない選手も含む名簿
function readRoster_(book) {
  return rows_(book, 'players').map(person_);
}

function person_(r) {
  return {
    id: r['選手ID'] || '',
    number: num_(r['背番号']), name: r['名前'], kana: r['ふりがな'], grade: r['学年'],
    line: r['区分'], group: r['グループ'], limited: r['限定参加'] !== '',
    basic: r['基本ポジション'], saved: r['保存ポジション'], row: r
  };
}

function readPlayers_(book) {
  return readRoster_(book).filter(function (p) { return p.number; });
}

function readGroups_(book) {
  return rows_(book, 'groups').map(function (r) {
    return { name: r['グループ名'], color: /^#[0-9a-f]{6}$/i.test(r['色']) ? r['色'] : '#ffffff' };
  });
}

function readSlots_(book) {
  return rows_(book, 'slots').map(function (r) {
    return { id: r['枠ID'], name: r['表示名'], x: Number(r['横位置']), y: Number(r['縦位置']) };
  });
}

function readMatches_(book) {
  return rows_(book, 'matches').map(function (r) {
    return {
      id: r['試合ID'], date: r['日付'], title: cleanTitle_(r['大会/TRM'], r['元の文面']), opponent: r['相手'],
      halfScore: r['前半スコア'], text: r['元の文面'],
      readable: r['読み替えた文面'] || r['元の文面'],
      kit: KITS_.indexOf(r['ユニフォーム']) < 0 ? KITS_[0] : r['ユニフォーム'],
      cup: r['番号表'] || ''   // 大会の番号で読んだ試合の大会ID
    };
  });
}

function lineupRows_(book, matchId, stage) {
  return rows_(book, 'lineups').filter(function (r) {
    return r['試合ID'] === matchId && (!stage || r['区分'] === STAGE_NAMES_[stage]);
  });
}

function setCell_(sheet, row, header, value) {
  sheet.getRange(row._row, row._col(header)).setValue(safe_(value));
}
