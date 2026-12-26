/* Quiznight – TV (Spielleitung). Hier läuft das komplette Spiel, die Handys
 * schicken nur Eingaben und bekommen ihren aktuellen Bildschirm-Zustand. */
(function () {
  var MIN_Q = 5, MAX_Q = 25;   // Rundenlänge, frei wählbar am Handy
  var Q_TIME = 20;        // Sekunden pro Frage
  var YEAR_TIME = 25;     // Sekunden pro Schätzfrage
  var YEAR_MIN = 1850;
  var REVEAL_MS = 7000;   // Auflösung anzeigen
  var SCORES_MS = 6000;   // Zwischenstand anzeigen
  var COLORS = ['#ff5d73', '#ffd166', '#2ec4b6', '#9d8cff', '#4cc9f0', '#f15bb5', '#9ef01a', '#ff8c42'];
  var SHAPES = ['▲', '◆', '●', '■'];
  var TF_SHAPES = ['✔', '✘'];   // Richtig-oder-Quatsch-Fragen
  function shapes(q) { return q.k === 'tf' ? TF_SHAPES : SHAPES; }
  var KIND = { mc: 'Wissen', emoji: 'Emoji-Rätsel', quote: 'Zitat', year: 'Schätzfrage', flag: 'Flaggen-Rätsel', tf: 'Richtig oder Quatsch?' };

  var app = document.getElementById('app');
  // Kategorien alphabetisch (deutsche Sortierung, Emojis/Satzzeichen ignoriert)
  var packs = QUESTION_PACKS.slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'de', { sensitivity: 'base', ignorePunctuation: true }); });

  var code = null;
  var net = null;
  var players = [];          // Reihenfolge = Beitrittsreihenfolge
  var connToPid = {};
  var vipId = null;
  var phase = 'connecting';  // connecting | lobby | question | reveal | scores | final | error
  var game = null;
  var timers = [];
  var pending = null;        // nächster geplanter Schritt { fn, at }
  var paused = null;         // { at, fn, left } während der Pause
  // Bereits gestellte Fragen – im Browser des Fernsehers gespeichert, damit sie sich
  // auch über mehrere Runden und Abende hinweg möglichst nicht wiederholen
  var used = {};
  try { used = JSON.parse(localStorage.getItem('qn-used') || '{}') || {}; } catch (e) { used = {}; }
  function saveUsed() { try { localStorage.setItem('qn-used', JSON.stringify(used)); } catch (e) {} }
  // Inhaltlicher Schlüssel: gleiche Frage in zwei Kategorien zählt als dieselbe
  function qkey(src) {
    var t = src.e ? 'e' + src.e : src.f ? 'f' + src.f : 'q' + String(src.q || src.film || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
    var h = 0;
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  var selectedCats = packs.map(function (p) { return p.id; });

  /* ------------------------------------------------------------ Hilfen */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function getPlayer(pid) {
    for (var i = 0; i < players.length; i++) if (players[i].id === pid) return players[i];
    return null;
  }
  function getPack(id) {
    for (var i = 0; i < packs.length; i++) if (packs[i].id === id) return packs[i];
    return null;
  }
  function connected() {
    return players.filter(function (p) { return p.connId; });
  }
  function clearTimers() {
    timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
    timers = [];
    pending = null;
  }
  function schedule(fn, ms) {
    pending = { fn: fn, at: Date.now() + ms };
    timers.push(setTimeout(function () { pending = null; fn(); }, ms));
  }
  function ranked() {
    return players.slice().sort(function (a, b) { return b.score - a.score; });
  }
  function rankOf(p) {
    var r = ranked();
    for (var i = 0; i < r.length; i++) if (r[i].score === p.score) return i + 1;
    return r.length;
  }
  function inGame() {
    return phase === 'question' || phase === 'reveal' || phase === 'scores';
  }

  function joinUrl() {
    var base = location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, '');
    return base + 'play.html?room=' + code + (Net.isLocal() ? '&local' : '');
  }

  /* ------------------------------------------------------------ Raum */
  var CONNECT_TIMEOUT_MS = 15000;

  function openRoom() {
    phase = 'connecting';
    render();
    if (!Net.isLocal()) {
      // Ohne WebRTC geht es notfalls über den Ausweichweg (Relay)
      if (!Net.hasRtc() && !Net.hasRelay()) return fail(typeof Peer === 'undefined' ? 'lib' : 'webrtc');
    }
    setTimeout(function () { if (phase === 'connecting') fail('timeout'); }, CONNECT_TIMEOUT_MS);
    code = Net.makeCode();
    net = Net.host(code, {
      onOpen: function () {
        if (phase === 'connecting') { phase = 'lobby'; render(); }
        setTimeout(function () { if (phase === 'lobby') render(); }, 5000);   // Verbindungsstatus aktualisieren
      },
      onError: function (err) {
        var type = err && err.type;
        if (type === 'unavailable-id') {          // Code zufällig vergeben → neuen nehmen
          net.close();
          openRoom();
        } else if (phase === 'connecting') {
          fail(type === 'browser-incompatible' ? 'webrtc' : (type === 'init' ? 'lib' : 'server'), type + (err && err.message ? ': ' + err.message : ''));
        } else {
          toast('Verbindungsproblem (' + (type || 'unbekannt') + ')');
        }
      },
      onConnect: function () {},
      onData: handleMessage,
      onClose: function (cid) {
        var pid = connToPid[cid];
        delete connToPid[cid];
        var p = pid && getPlayer(pid);
        if (!p || p.connId !== cid) return;
        p.connId = null;
        if (phase === 'lobby') players = players.filter(function (x) { return x !== p; });
        pickVip();
        broadcast();
        render();
      }
    });
  }

  function fail(reason, detail) {
    if (net) { try { net.close(); } catch (e) {} net = null; }
    phase = 'error';
    render({ reason: reason, detail: detail });
  }

  function browserInfo() {
    var m = navigator.userAgent.match(/(Chrome|Chromium|Firefox|Version)\/(\d+)/);
    var tv = /Tizen/.test(navigator.userAgent) ? 'Samsung Tizen' : /Web0S|webOS/.test(navigator.userAgent) ? 'LG webOS' : /AFT|Silk/.test(navigator.userAgent) ? 'Fire TV' : '';
    return (tv ? tv + ', ' : '') + (m ? m[1] + ' ' + m[2] : 'unbekannter Browser');
  }

  function pickVip() {
    var v = getPlayer(vipId);
    if (v && v.connId) return;
    var c = connected();
    vipId = c.length ? c[0].id : null;
  }

  /* ------------------------------------------------------------ Nachrichten */
  function handleMessage(cid, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'join') {
      var pid = String(msg.pid || '').slice(0, 40);
      var name = String(msg.name || '').trim().slice(0, 14) || 'Spieler';
      var avatar = String(msg.avatar || '🙂').slice(0, 8);
      if (!pid) return;
      var p = getPlayer(pid);
      if (!p) {
        // Rausgeflogen und mit neuem Gerät/Tab zurück? Gleicher Name → alten Platz samt Punkten übernehmen
        var lname = name.toLowerCase();
        p = players.filter(function (x) { return !x.connId && String(x.name).toLowerCase() === lname; })[0] || null;
        if (p) {
          if (vipId === p.id) vipId = pid;
          p.id = pid;
        }
      }
      if (!p) {
        p = { id: pid, score: 0, answer: null, color: COLORS[players.length % COLORS.length], fresh: true };
        players.push(p);
        Sound.join();
      }
      if (p.connId && p.connId !== cid) delete connToPid[p.connId];
      p.name = name;
      p.avatar = avatar;
      p.connId = cid;
      connToPid[cid] = pid;
      pickVip();
      broadcast();
      render();
      return;
    }

    var player = getPlayer(connToPid[cid]);
    if (!player) return;
    var isVip = player.id === vipId;

    if (msg.t === 'cats' && isVip && phase === 'lobby') {
      var cats = (msg.cats || []).filter(function (id) { return getPack(id); });
      selectedCats = cats;   // auch leer erlaubt – dann kann nur nicht gestartet werden
      broadcast(); render();
    } else if (msg.t === 'start' && isVip && phase === 'lobby') {
      var n = Math.round(+msg.count) || 15;
      n = Math.max(MIN_Q, Math.min(MAX_Q, n));
      startGame(n);
    } else if (msg.t === 'answer' && phase === 'question' && !paused) {
      submitAnswer(player, msg);
    } else if (msg.t === 'reveal' && isVip && !paused && phase === 'question' && player.answer !== null) {
      endQuestion();
    } else if (msg.t === 'next' && isVip && !paused) {
      skip();
    } else if (msg.t === 'pause') {
      pause();
    } else if (msg.t === 'resume') {
      resume();
    } else if (msg.t === 'menu' && isVip) {
      backToLobby();
    } else if (msg.t === 'again' && isVip && phase === 'final') {
      backToLobby();
    } else if (msg.t === 'leave') {
      removePlayer(player);
    } else if (msg.t === 'kick' && isVip) {
      var target = getPlayer(String(msg.pid || ''));
      if (target && target !== player) {
        if (target.connId) net.send(target.connId, { t: 'kicked' });
        removePlayer(target);
      }
    }
  }

  // Spieler ganz aus dem Spiel nehmen (selbst verlassen oder von der Spielleitung entfernt)
  function removePlayer(p) {
    players = players.filter(function (x) { return x !== p; });
    if (p.connId) delete connToPid[p.connId];
    p.connId = null;
    if (vipId === p.id) vipId = null;
    pickVip();
    // Wartet die Frage nur noch auf diesen Spieler? Dann gleich auflösen
    if (phase === 'question' && !paused) {
      var c = connected();
      if (c.length && c.every(function (x) { return x.answer !== null; })) { clearTimers(); schedule(endQuestion, 800); }
    }
    broadcast();
    render();
  }

  function sendState(p) {
    if (!p.connId) return;
    var s = {
      t: 'state',
      phase: phase,
      code: code,
      vip: p.id === vipId,
      paused: !!paused,
      players: connected().length,
      me: { name: p.name, avatar: p.avatar, color: p.color, score: p.score }
    };
    if (p.id === vipId) {   // Spielleitung bekommt die Liste aller Spieler zum Verwalten
      s.roster = players.map(function (x) { return { id: x.id, name: x.name, avatar: x.avatar, online: !!x.connId, me: x === p }; });
    }
    if (phase === 'lobby') {
      s.cats = selectedCats;
      s.catsAll = packs.map(function (pk) { return { id: pk.id, title: pk.title, icon: pk.icon, n: pk.questions.length }; });
    }
    if (game) {
      var q = game.qs[game.i];
      s.num = game.i + 1;
      if (q) s.cat = { icon: q.pack.icon, title: q.pack.title, kind: KIND[q.k] };
      s.total = game.qs.length;
      if (phase === 'question' && q) {
        s.q = { kind: q.k === 'year' ? 'year' : 'mc', answered: p.answer !== null, text: phoneText(q),
          done: connected().filter(function (x) { return x.answer !== null; }).length };
        if (q.k === 'year') { s.q.min = q.y < YEAR_MIN ? 1400 : YEAR_MIN; s.q.max = new Date().getFullYear(); }   // ältere Ereignisse (z. B. Gutenberg) brauchen mehr Spielraum
        else { s.q.options = q.options; if (q.k === 'tf') s.q.tf = true; }
      }
      if (phase === 'reveal' && q) {
        s.res = { correct: !!p.lastCorrect, gain: p.lastGain || 0, solution: q.k === 'year' ? String(q.y) : q.options[q.correct], answered: p.answer !== null };
      }
      if (phase === 'scores' || phase === 'final' || phase === 'reveal') s.rank = rankOf(p);
    }
    net.send(p.connId, s);
  }

  function broadcast() { players.forEach(sendState); }

  /* ------------------------------------------------------------ Fragen auswählen */
  // Aus einer Kategorie m Fragen ziehen, mit gesunder Mischung der Fragetypen
  function pickFromPack(pack, m, taken) {
    var byKind = { mc: [], emoji: [], quote: [], year: [], flag: [], tf: [] };
    pack.questions.forEach(function (q, i) { byKind[q.k].push(i); });
    var want = { year: Math.round(m * 0.15), emoji: Math.round(m * 0.2), quote: Math.round(m * 0.1) };
    want.flag = byKind.flag.length ? Math.round(m * 0.4) : 0;   // Flaggen-Kategorie: viele Flaggen zeigen
    want.tf = Math.round(m * byKind.tf.length / pack.questions.length);   // Richtig/Quatsch im Verhältnis zum Anteil in der Kategorie
    want.mc = m - want.year - want.emoji - want.quote - want.flag - want.tf;
    if (want.mc < 0) { want.tf += want.mc; want.mc = 0; }
    function key(i) { return qkey(pack.questions[i]); }
    function ordered(list) {
      // Nie zweimal dieselbe Frage in einer Runde; noch nie gestellte zuerst, dann die am längsten zurückliegenden
      list = list.filter(function (i) { return !taken[key(i)]; });
      return shuffle(list.filter(function (i) { return !used[key(i)]; }))
        .concat(shuffle(list.filter(function (i) { return used[key(i)]; })).sort(function (a, b) { return used[key(a)] - used[key(b)]; }));
    }
    function take(list, n) {   // ohne inhaltliche Dubletten
      var out = [];
      for (var j = 0; j < list.length && out.length < n; j++) {
        if (taken[key(list[j])]) continue;
        taken[key(list[j])] = true; out.push(list[j]);
      }
      return out;
    }
    function fresh(list) { return list.filter(function (i) { return !used[key(i)]; }); }
    var picked = [];
    // 1. pro Fragetyp nur noch nie gestellte Fragen
    Object.keys(want).forEach(function (k) { picked = picked.concat(take(shuffle(fresh(byKind[k])), want[k])); });
    var all = pack.questions.map(function (q, i) { return i; });
    // 2. fehlt noch etwas: mit ungestellten Fragen anderer Typen auffüllen
    if (picked.length < m) picked = picked.concat(take(shuffle(fresh(all)), m - picked.length));
    // 3. erst wenn alles schon dran war: die am längsten zurückliegenden wiederholen
    if (picked.length < m) picked = picked.concat(take(ordered(all), m - picked.length));
    return picked.map(function (i) { used[key(i)] = Date.now(); return { pack: pack, src: pack.questions[i] }; });
  }

  function pickQuestions(n) {
    var cats = shuffle(selectedCats.map(getPack).filter(Boolean));
    var quota = cats.map(function (c, i) { return Math.floor(n / cats.length) + (i < n % cats.length ? 1 : 0); });
    var all = [], taken = {};
    cats.forEach(function (c, i) { all = all.concat(pickFromPack(c, Math.min(quota[i], c.questions.length), taken)); });
    saveUsed();
    all = shuffle(all);
    // Nicht direkt mit einer Schätzfrage beginnen
    for (var i = 1; i < all.length && all[0].src.k === 'year'; i++) {
      if (all[i].src.k !== 'year') { var t = all[0]; all[0] = all[i]; all[i] = t; }
    }
    return all.map(function (x) {
      var src = x.src;
      var q = { k: src.k, src: src, pack: x.pack };
      if (src.k === 'year') { q.y = src.y; }
      else if (src.k === 'tf') { q.options = ['Richtig', 'Quatsch']; q.correct = src.t ? 0 : 1; }
      else {
        var order = shuffle([0, 1, 2, 3]);
        q.options = order.map(function (j) { return src.a[j]; });
        q.correct = order.indexOf(0);
      }
      return q;
    });
  }

  /* ------------------------------------------------------------ Spielablauf */
  function startGame(n) {
    if (!selectedCats.length) return;   // ohne Kategorie kein Spiel
    clearTimers();
    paused = null;
    players = players.filter(function (p) { return p.connId; });
    players.forEach(function (p) { p.score = 0; p.lastGain = 0; });
    game = { qs: pickQuestions(n), i: -1 };
    nextQuestion();
  }

  function startTicker(q) {
    var lastSec = null;
    timers.push(setInterval(function () {
      var left = Math.max(0, q.endAt - Date.now());
      var bar = document.getElementById('timebar');
      if (bar) bar.style.transform = 'scaleX(' + (left / (q.duration * 1000)) + ')';
      var sec = Math.ceil(left / 1000);
      var el = document.getElementById('secs');
      if (el) el.textContent = sec;
      if (sec <= 5 && sec > 0 && sec !== lastSec) Sound.tick();
      lastSec = sec;
    }, 100));
  }

  function nextQuestion() {
    clearTimers();
    game.i++;
    if (game.i >= game.qs.length) return showFinal();
    var q = game.qs[game.i];
    q.duration = q.k === 'year' ? YEAR_TIME : Q_TIME;
    q.startedAt = Date.now();
    q.endAt = q.startedAt + q.duration * 1000;
    players.forEach(function (p) { p.answer = null; p.answerMs = 0; p.lastGain = 0; p.lastCorrect = false; });
    phase = 'question';
    render();
    broadcast();
    Sound.question();
    startTicker(q);
    schedule(endQuestion, q.duration * 1000);
  }

  function submitAnswer(p, msg) {
    if (p.answer !== null) return;
    var q = game.qs[game.i];
    if (q.k === 'year') {
      var v = parseInt(msg.value, 10);
      if (isNaN(v)) return;
      p.answer = v;
    } else {
      var c = parseInt(msg.choice, 10);
      if (!(c >= 0 && c < q.options.length)) return;
      p.answer = c;
    }
    p.answerMs = Date.now() - q.startedAt;
    Sound.answer();
    sendState(p);
    var vip = getPlayer(vipId);
    if (vip && vip !== p && vip.answer !== null) sendState(vip);   // Fortschritt für den Auflösen-Knopf
    renderAnsweredRow();
    var waiting = connected().filter(function (x) { return x.answer === null; });
    if (waiting.length === 0) {
      clearTimers();
      schedule(endQuestion, 800);
    }
  }

  function endQuestion() {
    if (phase !== 'question') return;
    clearTimers();
    var q = game.qs[game.i];
    var durMs = q.duration * 1000;
    if (q.k === 'year') {
      players.forEach(function (p) {
        if (p.answer === null) return;
        var d = Math.abs(p.answer - q.y);
        p.lastGain = Math.max(0, 1000 - d * 100);
        p.lastCorrect = d === 0;
        p.dist = d;
      });
      // Bonus für den/die Beste(n), falls niemand exakt lag
      var best = players.filter(function (p) { return p.answer !== null; })
        .sort(function (a, b) { return a.dist - b.dist; });
      if (best.length > 1 && best[0].dist > 0) {
        best.filter(function (p) { return p.dist === best[0].dist; })
          .forEach(function (p) { p.lastGain += 200; p.lastCorrect = true; });
      }
    } else {
      players.forEach(function (p) {
        if (p.answer === q.correct) {
          p.lastCorrect = true;
          p.lastGain = Math.round(500 + 500 * Math.max(0, 1 - p.answerMs / durMs));
        }
      });
    }
    players.forEach(function (p) { p.score += p.lastGain || 0; });
    phase = 'reveal';
    render();
    broadcast();
    Sound.reveal();
    schedule(showScores, REVEAL_MS);
  }

  // Nur Auflösung/Zwischenstand überspringen – nie eine laufende Frage.
  function skip() {
    if (phase === 'reveal') showScores();
    else if (phase === 'scores') nextQuestion();
  }

  function showScores() {
    clearTimers();
    if (game.i >= game.qs.length - 1) return showFinal();
    phase = 'scores';
    render();
    broadcast();
    schedule(nextQuestion, SCORES_MS);
  }

  function showFinal() {
    clearTimers();
    paused = null;
    phase = 'final';
    render();
    broadcast();
    Sound.fanfare();
    confetti();
  }

  function backToLobby() {
    clearTimers();
    paused = null;
    game = null;
    phase = 'lobby';
    players = players.filter(function (p) { return p.connId; });
    players.forEach(function (p) { p.score = 0; p.answer = null; });
    render();
    broadcast();
  }

  /* ------------------------------------------------------------ Pause */
  function pause() {
    if (paused || !inGame()) return;
    paused = { at: Date.now(), fn: pending ? pending.fn : null, left: pending ? Math.max(0, pending.at - Date.now()) : 0 };
    clearTimers();
    render();
    broadcast();
  }

  function resume() {
    if (!paused) return;
    var p = paused;
    paused = null;
    var pausedFor = Date.now() - p.at;
    if (phase === 'question') {
      var q = game.qs[game.i];
      q.startedAt += pausedFor;   // Pause zählt nicht als Antwortzeit
      q.endAt += pausedFor;
    }
    render();
    if (phase === 'question') startTicker(game.qs[game.i]);
    if (p.fn) schedule(p.fn, Math.max(1500, p.left));
    broadcast();
  }

  /* ------------------------------------------------------------ Darstellung */
  function topbar(right) {
    var ctrl = inGame() ? ' <button class="icon-btn" id="pauseBtn" title="Pause (P)">⏸</button>' : '';
    // Raum-Code im Spiel immer sichtbar – falls ein Handy rausfliegt und neu beitreten muss
    var room = code && phase !== 'lobby' && phase !== 'connecting' && phase !== 'error'
      ? '<span class="roomcode">📱 Raum <b>' + code + '</b></span>' : '';
    return '<div class="topbar"><span class="logo">Quiznight</span>' + room + '<span>' + (right || '') + ctrl +
      ' <button class="icon-btn" id="mute" title="Ton an/aus">' + (Sound.isOn() ? '🔊' : '🔇') + '</button></span></div>';
  }

  function render(extra) {
    if (phase === 'connecting') {
      app.innerHTML = topbar() + '<div class="qtext">Raum wird geöffnet …</div>';
    } else if (phase === 'error') {
      renderError(extra || {});
    } else if (phase === 'lobby') {
      renderLobby();
    } else if (phase === 'question') {
      renderQuestion();
    } else if (phase === 'reveal') {
      renderReveal();
    } else if (phase === 'scores') {
      renderScores();
    } else if (phase === 'final') {
      renderFinal();
    }
    if (phase === 'question' || phase === 'reveal') fitQuestion();
    if (paused) renderPause();
    var m = document.getElementById('mute');
    if (m) m.onclick = function () { m.textContent = Sound.toggle() ? '🔊' : '🔇'; };
    var pb = document.getElementById('pauseBtn');
    if (pb) pb.onclick = pause;
  }

  var ERRORS = {
    lib: ['Dieser Browser ist zu alt für Quiznight 😕',
      'Die Verbindungs-Bibliothek konnte nicht geladen werden.'],
    webrtc: ['Dieser TV-Browser kann keine Direktverbindungen (WebRTC) 😕',
      'Die Handys können sich mit diesem Browser leider nicht verbinden.'],
    timeout: ['Der Raum konnte nicht geöffnet werden ⏳',
      'Der Vermittlungsdienst hat nicht geantwortet. Ist das Gerät mit dem Internet verbunden?'],
    server: ['Keine Verbindung zum Vermittlungsdienst 😕',
      'Ist das Gerät mit dem Internet verbunden? Manchmal hilft es, es in ein paar Minuten nochmal zu versuchen.']
  };

  function renderError(e) {
    var msg = ERRORS[e.reason] || ERRORS.server;
    var tips = e.reason === 'server' || e.reason === 'timeout'
      ? '<li>Seite neu laden</li><li>Router/WLAN prüfen</li><li>Alternativ: Laptop per HDMI oder einen Chrome-Tab auf den Fernseher streamen</li>'
      : '<li>Laptop per HDMI an den Fernseher anschließen und die Seite dort öffnen</li>' +
        '<li>Oder in Chrome am Laptop/Handy „Streamen“ (Chromecast / Google TV)</li>' +
        '<li>Oder einen Fire TV Stick mit Silk-Browser nutzen</li>';
    app.innerHTML = topbar() + '<div class="qtext" style="font-size:2em">' + msg[0] +
      '<div class="sub">' + msg[1] + '</div>' +
      '<ul class="sub" style="text-align:left;margin-top:1em">' + tips + '</ul>' +
      '<div class="sub"><button class="icon-btn" onclick="location.reload()">🔄 Nochmal versuchen</button></div>' +
      '<div class="sub" style="font-size:0.4em;opacity:0.7">Technische Info: ' + esc(browserInfo()) + ' · ' + esc(e.reason || '') +
      (e.detail ? ' · ' + esc(e.detail) : '') + (window.__qnErrors && window.__qnErrors.length ? ' · ' + esc(window.__qnErrors.join(' | ')) : '') + '</div></div>';
  }

  function renderPause() {
    var vip = getPlayer(vipId);
    var ov = document.createElement('div');
    ov.className = 'pause-ov';
    ov.innerHTML = '<div class="big">⏸</div><h2>Pause</h2>' +
      '<div class="pause-btns"><button class="icon-btn" id="resumeBtn">▶ Weiter</button>' +
      '<button class="icon-btn" id="menuBtn">🏠 Zum Menü</button></div>' +
      '<div class="hint">' + (vip ? esc(vip.name) + ' 👑 kann am Handy fortsetzen oder zum Menü zurückkehren.' : '') +
      '<br>Tastatur: <b>P</b> = Weiter · <b>M</b> = Menü</div>';
    app.appendChild(ov);
    document.getElementById('resumeBtn').onclick = resume;
    document.getElementById('menuBtn').onclick = backToLobby;
  }

  function renderLobby() {
    var url = joinUrl();
    var qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    // Spielerfelder: nur echte Spieler plus ein freies Feld – beliebig viele, Kacheln werden kleiner
    var slots = players.map(function (p) {
      var s = '<div class="pslot' + (p.fresh ? ' pop' : '') + (p.connId ? '' : ' offline') + '" style="border-color:' + p.color + '">' +
        '<div class="av">' + esc(p.avatar) + '</div><div class="nm">' + esc(p.name) + '</div>' +
        (p.id === vipId ? '<div class="crown">👑 Spielleitung</div>' : '') + '</div>';
      p.fresh = false;
      return s;
    }).join('') + '<div class="pslot empty"><div class="av">＋</div></div>';
    var density = players.length >= 15 ? ' dense2' : players.length >= 8 ? ' dense' : '';
    // Kategorien: nur die gewählten, bei vielen zusammengefasst
    // Alle Kategorien zeigen, die gewählten hervorgehoben – damit alle mitreden können
    var cats = packs.map(function (pk) {
      return '<span class="cat' + (selectedCats.indexOf(pk.id) >= 0 ? ' on' : '') + '">' + pk.icon + ' ' + esc(pk.title) + '</span>';
    }).join('');
    var catCount = '<div class="cat-count">' + selectedCats.length + ' von ' + packs.length + ' Kategorien gewählt</div>';
    var hint = players.length
      ? '<b>' + esc(getPlayer(vipId) ? getPlayer(vipId).name : '') + '</b> 👑 wählt die Kategorien und startet das Spiel am Handy.'
      : 'Scannt den QR-Code mit dem Handy, um mitzuspielen.';
    app.innerHTML = topbar('Raum ' + code) +
      '<div class="lobby">' +
      '<div class="join-box"><div class="qr">' + qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true }) + '</div>' +
      '<div class="url">' + esc(url.replace(/^https?:\/\//, '')) + '</div>' +
      '<div class="code-label">Raum-Code</div><div class="code">' + code + '</div></div>' +
      '<div class="lobby-main">' + catCount + '<div class="cats' + (packs.length > 45 ? ' many' : '') + '">' + cats + '</div>' +
      '<div class="player-grid' + density + '">' + slots + '</div>' +
      '<div class="hint">' + hint + '</div>' +
      (net && net.status ? '<div class="netstat">📶 ' + esc(net.status()) + '</div>' : '') + '</div>' +
      '</div>';
  }

  function phoneText(q) {
    var s = q.src;
    if (q.k === 'emoji') return { prompt: s.p || 'Welcher Film ist das?', emoji: s.e };
    if (q.k === 'quote') return { prompt: s.p || 'Wer sagt das?', quote: s.q };
    if (q.k === 'flag') return { prompt: s.p || 'Welches Land hat diese Flagge?', flag: s.f };
    if (q.k === 'tf') return { prompt: s.q };
    if (q.k === 'year') return { prompt: s.film ? 'In welchem Jahr kam „' + s.film + '“ in die Kinos?' : s.q };
    return { prompt: s.q };
  }

  function questionHtml(q) {
    var s = q.src;
    if (q.k === 'emoji') return '<div class="prompt">' + esc(s.p || 'Welcher Film ist das?') + '</div><div class="emoji">' + esc(s.e) + '</div>';
    if (q.k === 'quote') return '<div class="prompt">' + esc(s.p || 'Wer sagt das?') + '</div><div class="quote">' + esc(s.q) + '</div>';
    if (q.k === 'tf') return '<div class="prompt">Richtig oder Quatsch?</div>' + esc(s.q);
    if (q.k === 'flag') return '<div class="prompt">' + esc(s.p || 'Welches Land hat diese Flagge?') + '</div><div class="flagbox">' + Flags.svg(s.f) + '</div>';
    if (q.k === 'year') return s.film ? 'In welchem Jahr kam<br>„' + esc(s.film) + '“<br>in die Kinos?' : esc(s.q);
    return esc(s.q);
  }

  function kindLabel(q) {
    return '<span class="cat-ico">' + q.pack.icon + '</span><span class="cat-txt"><b>' + esc(q.pack.title) + '</b><small>' + KIND[q.k] + '</small></span>';
  }

  function chipsHtml() {
    return connected().map(function (p) {
      return '<span class="chip' + (p.answer !== null ? ' done' : '') + '">' + esc(p.avatar) + ' ' + esc(p.name) + '</span>';
    }).join('');
  }
  function renderAnsweredRow() {
    var el = document.getElementById('answered');
    if (el) el.innerHTML = chipsHtml();
  }

  // Lange Fragen/Antworten: Schrift schrittweise verkleinern, bis alles auf den Bildschirm passt.
  function fitQuestion() {
    var w = app.querySelector('.qwrap');
    if (!w) return;
    var scale = 1;
    while (w.scrollHeight > w.clientHeight + 1 && scale > 0.55) {
      scale -= 0.05;
      w.style.fontSize = scale + 'em';
    }
  }

  function renderQuestion() {
    var q = game.qs[game.i];
    var left = Math.max(0, (paused ? q.endAt - paused.at : q.endAt - Date.now()));
    var opts = '';
    if (q.k !== 'year') {
      opts = '<div class="options' + (q.k === 'tf' ? ' tf' : '') + '">' + q.options.map(function (o, i) {
        return '<div class="opt o' + i + '"><span class="shape">' + shapes(q)[i] + '</span>' + esc(o) + '</div>';
      }).join('') + '</div>';
    } else {
      opts = '<div class="qtext" style="flex:0;font-size:1.4em;color:var(--muted)">📱 Jahr auf dem Handy eingeben – wer am nächsten dran ist, gewinnt!</div>';
    }
    app.innerHTML = topbar('<span id="secs">' + Math.ceil(left / 1000) + '</span> s') +
      '<div class="qwrap">' +
      '<div class="qmeta"><span class="qbadge' + (paused ? '' : ' pop') + '">' + kindLabel(q) + '</span><span>Frage ' + (game.i + 1) + ' / ' + game.qs.length + '</span></div>' +
      '<div class="qtext' + (paused ? '' : ' in') + '">' + questionHtml(q) + '</div>' + opts +
      '<div class="timer"><div id="timebar" style="transform:scaleX(' + (left / (q.duration * 1000)) + ')"></div></div>' +
      '<div class="answered-row' + (connected().length > 8 ? ' many' : '') + '" id="answered">' + chipsHtml() + '</div></div>';
  }

  function renderReveal() {
    var q = game.qs[game.i];
    var body;
    if (q.k === 'year') {
      var guesses = players.filter(function (p) { return p.answer !== null; })
        .sort(function (a, b) { return a.dist - b.dist; })
        .map(function (p) {
          return '<div class="guess' + (p.lastCorrect ? ' best' : '') + '">' + esc(p.avatar) + ' ' + esc(p.name) + ': ' + p.answer +
            '<small>' + (p.dist === 0 ? 'Exakt! 🎯' : (p.dist + (p.dist === 1 ? ' Jahr' : ' Jahre') + ' daneben')) + ' · +' + p.lastGain + '</small></div>';
        }).join('');
      var title = q.src.film ? '„' + esc(q.src.film) + '“' : '<span style="font-size:0.7em">' + esc(q.src.q) + '</span>';
      body = '<div class="qtext in">' + title + '<div class="year-big">' + q.y + '</div>' +
        '<div class="guesses">' + (guesses || '<div class="guess">Niemand hat geschätzt 🤷</div>') + '</div></div>';
    } else {
      var opts = q.options.map(function (o, i) {
        var whoList = players.filter(function (p) { return p.answer === i; }).map(function (p) { return esc(p.avatar); });
        var nWho = whoList.length;
        if (nWho > 18) whoList = whoList.slice(0, 16).concat(['<small>+' + (nWho - 16) + '</small>']);   // sehr viele: Rest als Zahl
        var who = whoList.join('');
        var whoCls = nWho > 10 ? ' s' : (nWho > 4 ? ' m' : '');
        return '<div class="opt o' + i + (i === q.correct ? ' right' : ' dim') + '"><span class="shape">' +
          (i === q.correct ? '✔' : shapes(q)[i]) + '</span>' + esc(o) + '<span class="who' + whoCls + '">' + who + '</span></div>';
      }).join('');
      var right = players.filter(function (p) { return p.lastCorrect; }).length;
      var sub = right === 0 ? 'Niemand wusste es! 😱' : (right === players.length && players.length > 1 ? 'Alle richtig! 🎉' : right + ' von ' + players.length + ' richtig');
      var why = q.src.x ? '<div class="why">💡 ' + esc(q.src.x) + '</div>' : '';   // kurze Erklärung zur Auflösung
      body = '<div class="qtext">' + questionHtml(q) + why + '<div class="sub">' + sub + '</div></div><div class="options' + (q.k === 'tf' ? ' tf' : '') + '">' + opts + '</div>';
    }
    app.innerHTML = topbar('Frage ' + (game.i + 1) + ' / ' + game.qs.length) + '<div class="qwrap">' +
      '<div class="qmeta"><span class="qbadge">' + kindLabel(q) + '</span><span></span></div>' + body + '</div>';
  }

  function renderScores() {
    var rows = ranked().map(function (p, i) {
      return '<div class="row" style="animation-delay:' + (Math.min(i, 12) * 0.06) + 's;border-left:0.3em solid ' + p.color + '">' +
        '<span class="pos">' + rankOf(p) + '.</span><span class="av">' + esc(p.avatar) + '</span>' +
        '<span>' + esc(p.name) + '</span><span class="gain">' + (p.lastGain ? '+' + p.lastGain : '') + '</span>' +
        '<span class="pts">' + p.score + '</span></div>';
    }).join('');
    var n = players.length;
    app.innerHTML = topbar('Frage ' + (game.i + 1) + ' / ' + game.qs.length) +
      '<div class="board' + (n > 16 ? ' cols3' : n > 7 ? ' cols2' : '') + '"><h2>Zwischenstand</h2>' + rows + '</div>';
  }

  function renderFinal() {
    var r = ranked();
    var order = [1, 0, 2]; // 2. – 1. – 3. nebeneinander
    var steps = order.map(function (idx) {
      var p = r[idx];
      if (!p) return '<div class="step"></div>';
      var place = rankOf(p);
      return '<div class="step p' + (idx + 1) + '"><div class="av" style="animation-delay:' + (0.4 + (2 - idx) * 0.4) + 's">' + esc(p.avatar) + '</div>' +
        '<div class="nm">' + esc(p.name) + '</div><div class="pts">' + p.score + ' Punkte</div>' +
        '<div class="block">' + place + '</div></div>';
    }).join('');
    var rest = r.slice(3).map(function (p) { return rankOf(p) + '. ' + esc(p.avatar) + ' ' + esc(p.name) + ' (' + p.score + ')'; }).join(' · ');
    var vip = getPlayer(vipId);
    app.innerHTML = topbar('Ende') +
      '<div class="board" style="flex:0;padding-top:2vh"><h2>🏆 ' + esc(r[0] ? r[0].name : '') + ' gewinnt!</h2></div>' +
      '<div class="podium">' + steps + '</div>' +
      '<div class="rest">' + rest + '</div>' +
      '<div class="hint" style="text-align:center">' + (vip ? esc(vip.name) + ' 👑 kann am Handy eine neue Runde starten.' : '') + '</div>';
  }

  function confetti() {
    var box = document.createElement('div');
    box.className = 'confetti';
    var cols = ['#ffd166', '#ff8fab', '#9d8cff', '#4cc9f0', '#2ecc71', '#ff5d73'];
    for (var i = 0; i < 120; i++) {
      var c = document.createElement('i');
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = cols[i % cols.length];
      c.style.animationDuration = (2.5 + Math.random() * 3) + 's';
      c.style.animationDelay = (Math.random() * 2) + 's';
      box.appendChild(c);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 8000);
  }

  function toast(text) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  /* ------------------------------------------------------------ Tastatur / Fernbedienung */
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Pause' || k === 'MediaPlayPause') {
      if (paused) resume(); else pause();
    } else if ((k === 'm' || k === 'M') && (paused || phase === 'final')) {
      backToLobby();
    } else if (k === 'Enter' || k === ' ') {
      if (paused) resume();
      else if (phase === 'reveal' || phase === 'scores') skip();
      else if (phase === 'lobby' && connected().length) startGame(15);
      else if (phase === 'final') backToLobby();
    } else if (k === 'f' || k === 'F') {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    }
  });

  // Bildschirm nicht abschalten lassen
  function keepAwake() {
    if (navigator.wakeLock && document.visibilityState === 'visible') {
      navigator.wakeLock.request('screen').catch(function () {});
    }
  }
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();

  openRoom();
})();
