/* ============================================================
 * ライブ席替え（PWA版）：データの書き出し・読みこみ
 *   準備・設定の上に「💾 データ」ボタンを出す
 *   ・書き出す：名簿・教室・設定・記録をまとめて1つのファイルに保存（バックアップ・別の機械へ移す）
 *   ・読みこむ：そのファイルを、この機械に入れる（今のデータは置きかわる）
 *   ・しばらくバックアップしていないときは、そっと声をかける
 * ========================================================== */
(function () {
  'use strict';
  var REMIND_DAYS = 14;

  var css = document.createElement('style');
  css.textContent =
    '#dataBtn{background:#fff;border:2px solid #c9d3e3;color:#333}' +
    '#dataBtn.need{border-color:#ff9f43;background:#fff6ea}' +
    '#dataBtn.need::after{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:#ff6b3d;margin-left:6px;vertical-align:2px}' +
    '#dataPop{position:fixed;inset:0;z-index:80;background:rgba(20,30,50,.45);display:flex;align-items:center;justify-content:center}' +
    '#dataPop[hidden]{display:none}' +
    '#dataPop .box{background:#fff;border-radius:16px;padding:24px 26px;width:min(560px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.25)}' +
    '#dataPop h2{margin:0 0 6px;font-size:20px}' +
    '#dataPop .hint{color:#555;font-size:14px;line-height:1.7;margin:0 0 14px}' +
    '#dataPop .act{display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-top:1px solid #eee}' +
    '#dataPop .act button{flex:none;min-width:150px}' +
    '#dataPop .act div{font-size:14px;color:#444;line-height:1.6}' +
    '#dataPop .last{font-size:13px;color:#777;margin-top:4px}' +
    '#dataPop .close{display:block;margin:10px 0 0 auto}' +
    '#dataNote{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:70;background:#fff6ea;border:2px solid #ff9f43;' +
    'border-radius:12px;padding:10px 14px;font-size:15px;box-shadow:0 4px 14px rgba(0,0,0,.15);display:flex;gap:10px;align-items:center}' +
    '#dataNote[hidden]{display:none}' +
    '#dataNote button{white-space:nowrap;flex:none}';
  document.head.appendChild(css);

  function fmt(t) {
    if (!t) return 'まだ一度もありません';
    var d = new Date(t);
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function stamp() {
    var d = new Date(), p = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function needBackup() {
    var m = window.LiveSekigae.meta();
    if (!window.LiveSekigae.hasData() || !m.changedAt) return false;
    if (m.backupAt && m.backupAt >= m.changedAt) return false;
    return !m.backupAt || Date.now() - m.backupAt > REMIND_DAYS * 864e5;
  }

  function build() {
    var header = document.querySelector('header');
    var link = document.getElementById('boardLink');
    if (!header) return;
    var btn = document.createElement('button');
    btn.id = 'dataBtn';
    btn.type = 'button';
    btn.textContent = '💾 データ';
    btn.title = 'データの書き出し（バックアップ）・読みこみ';
    header.insertBefore(btn, link || null);

    var pop = document.createElement('div');
    pop.id = 'dataPop';
    pop.hidden = true;
    pop.innerHTML =
      '<div class="box" role="dialog" aria-modal="true">' +
      '<h2>💾 データの保存と移動</h2>' +
      '<p class="hint">名簿・教室・設定・席替えの記録は、<b>このアプリが自動で覚えています</b>。' +
      'パソコンのフォルダには、ファイルとしては見えません。インターネットにも送っていません。<br>' +
      '覚えているのは、<b>いま開いているこのパソコン（タブレット）のアプリだけ</b>です。' +
      '別のパソコン（電子黒板につないだパソコンなど）で使うときや、消えてしまったときのために、ときどき「書き出す」でファイルにしておいてください。</p>' +
      '<div class="act"><button class="primary" id="dataOut">書き出す</button>' +
      '<div>すべてのデータを1つのファイル（.json）にして保存します。USBメモリやご自分のクラウドに置いておくと安心です。' +
      '<div class="last" id="dataLast"></div></div></div>' +
      '<div class="act"><button id="dataIn">読みこむ</button>' +
      '<div>書き出したファイルを、このパソコン（タブレット）に入れます。<b>今入っているデータは、ファイルの中身に置きかわります。</b></div></div>' +
      '<input type="file" id="dataFile" accept=".json,application/json" hidden>' +
      '<button class="close" id="dataClose">閉じる</button></div>';
    document.body.appendChild(pop);

    var note = document.createElement('div');
    note.id = 'dataNote';
    note.hidden = true;
    note.innerHTML = '<span id="noteMsg"></span>' +
      '<button class="small primary" id="noteGo">書き出す</button><button class="small" id="noteLater">あとで</button>';
    document.body.appendChild(note);

    var $ = function (id) { return document.getElementById(id); };
    function refresh() {
      $('dataLast').textContent = '最後に書き出した日：' + fmt(window.LiveSekigae.meta().backupAt);
      btn.classList.toggle('need', needBackup());
    }
    function open() { refresh(); pop.hidden = false; }
    function close() { pop.hidden = true; }

    function exportNow() {
      var o = window.LiveSekigae.exportData();
      var blob = new Blob([JSON.stringify(o)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ライブ席替え_データ_' + stamp() + '.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      note.hidden = true;
      refresh();
    }

    btn.onclick = open;
    $('dataClose').onclick = close;
    pop.onclick = function (e) { if (e.target === pop) close(); };
    $('dataOut').onclick = exportNow;
    $('dataIn').onclick = function () { $('dataFile').value = ''; $('dataFile').click(); };
    $('dataFile').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      close();   // 確認の窓が、この窓の後ろにかくれないように
      var r = new FileReader();
      r.onload = function () {
        var o;
        try { o = JSON.parse(r.result); } catch (err) { alertBox('ファイルを読めませんでした。書き出したファイル（.json）を選んでください。'); return; }
        var when = o.exportedAt ? fmt(Date.parse(o.exportedAt)) : '不明';
        var go = typeof window.ask === 'function'
          ? window.ask('「' + f.name + '」（書き出した日：' + when + '）を読みこみます。 今入っているデータは置きかわります。よろしいですか？')
          : Promise.resolve(window.confirm('読みこみます。今のデータは置きかわります。よろしいですか？'));
        go.then(function (yes) {
          if (!yes) return;
          try { window.LiveSekigae.importData(o); } catch (err) { alertBox(err.message); return; }
          location.reload();
        });
      };
      r.readAsText(f);
    };
    function alertBox(msg) {
      if (typeof window.ask === 'function') window.ask(msg); else window.alert(msg);
    }
    $('noteGo').onclick = exportNow;
    $('noteLater').onclick = function () { note.hidden = true; try { sessionStorage.setItem('ls_note_later', '1'); } catch (e) {} };

    refresh();
    // 開いて少したってから、必要なら声をかける（1回開くごとに1回まで）
    setTimeout(function () {
      var later = false;
      try { later = sessionStorage.getItem('ls_note_later') === '1'; } catch (e) {}
      if (!later && needBackup()) {
        $('noteMsg').textContent = window.LiveSekigae.meta().backupAt
          ? '💾 しばらくバックアップしていません。「書き出す」を押して、名簿などをファイルにして保存しておきましょう。'
          : '💾 名簿などは、このアプリが自動で覚えていますが、フォルダにファイルとしては残りません。もしものときのために「書き出す」を押して、ファイルとして保存しておきましょう。';
        note.hidden = false;
      }
      refresh();
    }, 4000);
    // 保存されたら、ボタンの印を更新
    window.addEventListener('storage', refresh);
    setInterval(refresh, 30000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
