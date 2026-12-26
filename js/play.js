/* Quiznight – Handy als Controller. Zeigt an, was der TV gerade schickt. */
(function () {
  var AVATARS = ['🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸', '🐙', '🦄', '🐧', '🦉', '🐢', '🦖', '🐝', '🦩', '🐳', '🐹', '🤖'];
  var SHAPES = ['▲', '◆', '●', '■'];

  var app = document.getElementById('app');
  var overlay = document.getElementById('overlay');
  var params = new URLSearchParams(location.search);

  // Im Testmodus (?local) hat jeder Tab seinen eigenen Speicher = eigener Spieler
  var storage = Net.isLocal() ? window.sessionStorage : window.localStorage;
  var store = {
    get: function (k) { try { return storage.getItem('qn-' + k); } catch (e) { return null; } },
    set: function (k, v) { try { storage.setItem('qn-' + k, v); } catch (e) {} }
  };
  var pid = store.get('pid');
  if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 12); store.set('pid', pid); }

  var me = {
    name: store.get('name') || '',
    avatar: store.get('avatar') || AVATARS[Math.floor(Math.random() * AVATARS.length)],
    code: (params.get('room') || store.get('room') || '').toUpperCase()
  };
  var link = null;
  var state = null;
  var joined = false;
  var gameLength = Math.max(5, Math.min(25, +store.get('len') || 15));   // Fragen pro Runde, 5 bis 25
  var connectAttempt = 0;
  var editing = false;
  var nextShownAt = 0, nextKey = '';   // Weiter-Button erst nach kurzer Sperre aktiv
  var NEXT_LOCK_MS = 0;     // Weiter-Button ist sofort aktiv (sitzt oben, weg von den Antworten)
  var yearDraft = {};   // Schätzwert pro Frage

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function buzz(ms) { if (navigator.vibrate) navigator.vibrate(ms); }
  function send(msg) { if (link) link.send(msg); }

  /* ------------------------------------------------------------ Beitreten */
  function profileForm(opts) {
    return (opts.withCode
        ? '<div class="field"><label>Raum-Code</label><input id="code" class="code-in" maxlength="4" autocomplete="off" autocapitalize="characters" value="' + esc(me.code) + '"></div>'
        : '') +
      '<div class="field"><label>Dein Name</label><input id="name" maxlength="14" autocomplete="off" value="' + esc(me.name) + '" placeholder="z. B. Simba"></div>' +
      '<div class="field"><label>Dein Avatar</label><div class="avatars">' +
      AVATARS.map(function (a) { return '<button data-a="' + a + '"' + (a === me.avatar ? ' class="sel"' : '') + '>' + a + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="error" id="err">' + esc(opts.error || '') + '</div>';
  }

  function bindAvatars() {
    var av = app.querySelectorAll('.avatars button');
    for (var i = 0; i < av.length; i++) {
      av[i].onclick = function () {
        me.avatar = this.getAttribute('data-a');
        for (var j = 0; j < av.length; j++) av[j].classList.toggle('sel', av[j] === this);
      };
    }
  }

  // Name aus dem Feld übernehmen und merken; false, wenn leer
  function takeName() {
    var n = document.getElementById('name').value.trim();
    if (!n) { showErr('Bitte gib einen Namen ein.'); return false; }
    me.name = n;
    store.set('name', me.name);
    store.set('avatar', me.avatar);
    return true;
  }

  function renderJoin(error) {
    joined = false;
    editing = false;
    app.innerHTML =
      '<div class="center" style="justify-content:flex-start;padding-top:4vh">' +
      '<h1 class="logo">Quiznight</h1>' +
      '<div class="muted">' + (me.code ? 'Wie heißt du heute?' : 'Gib den Code vom Fernseher ein') + '</div>' +
      profileForm({ withCode: true, error: error }) +
      '<button class="btn" id="go">Los geht\'s!</button>' +
      '</div>';
    bindAvatars();
    document.getElementById('go').onclick = function () {
      me.code = document.getElementById('code').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(me.code)) return showErr('Der Code hat 4 Buchstaben.');
      if (!takeName()) return;
      store.set('room', me.code);
      connect();
    };
  }

  // Name/Avatar ändern, während man schon im Raum ist
  function renderEdit() {
    editing = true;
    app.innerHTML =
      '<div class="center" style="justify-content:flex-start;padding-top:4vh">' +
      '<h1>Profil ändern</h1>' +
      profileForm({ withCode: false }) +
      '<button class="btn" id="save">Speichern</button>' +
      '<button class="btn ghost" id="cancel">Abbrechen</button>' +
      '</div>';
    bindAvatars();
    var oldAvatar = state.me.avatar;
    document.getElementById('save').onclick = function () {
      if (!takeName()) return;
      editing = false;
      send({ t: 'join', pid: pid, name: me.name, avatar: me.avatar });
      state.me.name = me.name;      // sofort anzeigen, der TV bestätigt gleich
      state.me.avatar = me.avatar;
      render();
    };
    document.getElementById('cancel').onclick = function () {
      editing = false;
      me.avatar = oldAvatar;
      render();
    };
  }

  function showErr(t) { document.getElementById('err').textContent = t; }

  var CONNECT_TIMEOUT_MS = 35000;   // direkter Weg + Ausweichweg über Relay-Server

  function browserInfo() {
    var ua = navigator.userAgent;
    var name = /SamsungBrowser\/(\d+)/.test(ua) ? 'Samsung Internet ' + RegExp.$1
      : /; wv\)/.test(ua) ? 'Android-WebView (In-App-Browser)'
      : /Firefox\/(\d+)/.test(ua) ? 'Firefox ' + RegExp.$1
      : /CriOS\/(\d+)/.test(ua) ? 'Chrome iOS ' + RegExp.$1
      : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + RegExp.$1
      : /Version\/(\d+).*Safari/.test(ua) ? 'Safari ' + RegExp.$1 : 'unbekannter Browser';
    var os = /Android (\d+)/.test(ua) ? 'Android ' + RegExp.$1 : /iPhone OS (\d+)/.test(ua) ? 'iOS ' + RegExp.$1 : '';
    return name + (os ? ', ' + os : '');
  }

  // retry: interner Zähler für den automatischen zweiten Versuch
  function connect(retry) {
    retry = retry === true;
    if (link) link.close();
    var attempt = ++connectAttempt;
    var stage = 'start';
    var opened = false;
    state = null;

    function progress() {
      var text = stage === 'start' ? 'Suche Vermittlungsdienst …'
        : stage === 'relay' ? 'Direktverbindung klappt nicht – versuche den Ausweichweg …'
        : 'Verbinde mit dem Fernseher …';
      showOverlay('<div class="big-emoji">📡</div><h2>Raum ' + esc(me.code) + '</h2>' +
        '<div class="muted">' + text + (retry ? '<br>(zweiter Versuch)' : '') + '</div>' +
        '<button class="btn ghost" id="abort">Abbrechen</button>');
      document.getElementById('abort').onclick = function () {
        connectAttempt++;
        if (link) { link.close(); link = null; }
        hideOverlay();
        renderJoin();
      };
    }
    function current() { return attempt === connectAttempt; }
    function giveUp(reason, detail) {
      if (!current()) return;
      connectAttempt++;
      if (link) { link.close(); link = null; }
      if (!retry && (reason === 'timeout' || reason === 'error' || reason === 'relay')) return connect(true);  // einmal still neu versuchen
      var generic = reason === 'timeout' || reason === 'error' || reason === 'closed';
      showConnectHelp(generic ? stage : reason, detail || (reason !== 'timeout' ? reason : ''));
    }

    progress();
    setTimeout(function () { if (current() && !state) giveUp('timeout'); }, CONNECT_TIMEOUT_MS);

    var relayFirst = !retry && store.get('via') === 'relay';
    link = Net.join(me.code, {
      onStage: function (st) {
        if (!current()) return;
        stage = st;
        if (st === 'server' || st === 'relay') progress();
      },
      onOpen: function () {
        if (!current()) return;
        opened = true;
        if (link && link.via) store.set('via', link.via());   // beim nächsten Mal gleich den Weg nehmen, der geklappt hat
        send({ t: 'join', pid: pid, name: me.name, avatar: me.avatar });
      },
      onData: function (msg) { if (current()) onState(msg); },
      onClose: function (reason, detail) {
        if (!current()) return;
        link = null;
        if (reason === 'not-found' && relayFirst) { connectAttempt++; return connect(true); }   // dann doch erst direkt probieren
        if (reason === 'not-found') { connectAttempt++; hideOverlay(); renderJoin('Raum ' + me.code + ' nicht gefunden. Läuft das Quiz auf dem TV? Code richtig?'); return; }
        if (!opened && !joined) return giveUp(reason, detail);
        showOverlay('<div class="big-emoji">🔌</div><h2>Verbindung getrennt</h2>' +
          '<button class="btn" id="re">Neu verbinden</button>' +
          '<button class="btn ghost" id="leave">Anderer Raum</button>');
        document.getElementById('re').onclick = function () { connect(); };
        document.getElementById('leave').onclick = function () { hideOverlay(); renderJoin(); };
      }
    }, { relayFirst: relayFirst });
  }

  var HELP = {
    start: ['Kein Kontakt zum Vermittlungsdienst',
      ['Ist das Handy online? Eine andere Webseite öffnen und prüfen.',
       'VPN, Werbeblocker oder „Privates DNS“ (Android-Einstellungen → Netzwerk) kurz ausschalten.',
       'Datensparmodus ausschalten.']],
    server: ['Das Handy erreicht den Fernseher nicht',
      ['Mit dem WLAN verbinden, und zwar mit demselben wie der Fernseher, nicht mit mobilen Daten.',
       'Kein Gast-WLAN: Dort können sich Geräte oft nicht gegenseitig sehen.',
       'Seite in Chrome öffnen statt im Browser der QR-Scanner-App (Adresse kopieren und in Chrome einfügen).',
       'VPN ausschalten.']],
    relay: ['Kein Weg zum Fernseher gefunden',
      ['Weder die Direktverbindung noch der Ausweichweg über das Internet hat geklappt.',
       'Ist das Handy online? Eine andere Webseite öffnen und prüfen.',
       'VPN, Werbeblocker oder „Privates DNS“ (Android-Einstellungen → Netzwerk) kurz ausschalten.',
       'Seite in Chrome öffnen statt im Browser der QR-Scanner-App.']],
    tv: ['Der Fernseher antwortet nicht',
      ['Stimmt der Raum-Code?', 'Die Seite auf dem Fernseher neu laden und den neuen Code eingeben.']],
    lib: ['Dieser Browser ist zu alt', ['Die Seite in einem aktuellen Chrome öffnen oder den Browser aktualisieren.']],
    webrtc: ['Dieser Browser unterstützt keine Direktverbindungen',
      ['Die Seite in Chrome öffnen statt im Browser der QR-Scanner-App.', 'Browser aktualisieren.']],
    error: ['Verbindung fehlgeschlagen', ['Nochmal versuchen.', 'Mit demselben WLAN wie der Fernseher verbinden.']]
  };

  function showConnectHelp(key, detail) {
    var h = HELP[key] || HELP.error;
    var tips = h[1].slice();
    if (/; wv\)/.test(navigator.userAgent)) {
      tips.unshift('<b>Du bist im Browser einer App</b> (z. B. QR-Scanner). Bitte die Adresse in Chrome öffnen.');
    }
    showOverlay('<div class="big-emoji">😕</div><h2>' + h[0] + '</h2>' +
      '<ul style="text-align:left;line-height:1.45;padding-left:20px;margin:0">' +
      tips.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
      '<button class="btn" id="re">Nochmal versuchen</button>' +
      '<button class="btn ghost" id="leave">Zurück</button>' +
      '<a class="btn ghost" style="text-decoration:none;display:block" href="diag.html?room=' + esc(me.code) + '">🔧 Verbindungsdiagnose</a>' +
      '<div class="muted" style="font-size:12px">Technische Info: ' + esc(browserInfo()) + ' · ' + esc(key) +
      (detail ? ' · ' + esc(detail) : '') + '</div>');
    document.getElementById('re').onclick = function () { connect(); };
    document.getElementById('leave').onclick = function () { hideOverlay(); renderJoin(); };
  }

  // Handy war gesperrt → beim Zurückkommen automatisch wieder verbinden
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && joined && !link) connect();
  });

  function showOverlay(html) { overlay.innerHTML = html; overlay.classList.remove('hidden'); }
  function hideOverlay() { overlay.classList.add('hidden'); }

  /* ------------------------------------------------------------ Zustand vom TV */
  function onState(msg) {
    if (msg.t === 'kicked') {
      leaveGame('Die Spielleitung hat dich aus dem Spiel genommen.');
      return;
    }
    if (msg.t === 'full') {
      if (link) link.close();
      link = null;
      hideOverlay();
      renderJoin('Der Raum ist voll (max. 8 Spieler).');
      return;
    }
    if (msg.t !== 'state') return;
    var prev = state;
    state = msg;
    joined = true;
    if (!msg.vip && menuOpen === 'manage') menuOpen = null;
    if (menuOpen === 'manage') {
      openManage();   // Liste aktuell halten
    } else if (menuOpen) {
      // Menü bleibt offen
    } else if (msg.paused) {
      if (!prev || !prev.paused) renderPause();
    } else {
      hideOverlay();
    }
    if (editing && msg.phase !== 'lobby' && msg.phase !== 'final') editing = false;
    if (prev && prev.phase !== msg.phase && msg.phase === 'question') buzz(40);
    if (prev && prev.phase !== msg.phase && msg.phase === 'reveal' && msg.res && msg.res.correct) buzz([60, 60, 60]);
    render();
  }

  function inGame() {
    return state.phase === 'question' || state.phase === 'reveal' || state.phase === 'scores';
  }

  function head() {
    var m = state.me;
    return '<div class="head"><span class="av">' + esc(m.avatar) + '</span><span>' + esc(m.name) + '</span>' +
      (state.vip ? '<span title="Spielleitung">👑</span>' : '') +
      '<span class="sc">' + m.score + ' Pkt.</span>' +
      (inGame() ? '<button class="pause" data-pause>⏸</button>' : '<button class="pause" data-edit title="Name/Avatar ändern">✏️</button>') +
      '<button class="pause" data-menu title="Menü">☰</button></div>';
  }

  function bindHead() {
    var b = app.querySelector('[data-pause]');
    if (b) b.onclick = function () { buzz(20); send({ t: 'pause' }); };
    var e = app.querySelector('[data-edit]');
    if (e) e.onclick = renderEdit;
    var mn = app.querySelector('[data-menu]');
    if (mn) mn.onclick = openMenu;
  }

  /* ------------------------------------------------------------ Menü: verlassen / Spieler verwalten */
  var menuOpen = null;   // null | 'menu' | 'manage'
  function closeMenu() {
    menuOpen = null;
    if (state && state.paused) renderPause(); else hideOverlay();
  }
  function openMenu() {
    menuOpen = 'menu';
    var html = '<div class="big-emoji">☰</div><h2>Menü</h2>' +
      (state.vip ? '<button class="btn" id="manage">👥 Spieler verwalten</button>' : '') +
      '<button class="btn ghost danger" id="quit">🚪 Spiel verlassen</button>' +
      '<div class="muted" style="font-size:14px">Wer das Spiel verlässt, verliert seine Punkte. Du kannst danach wieder neu beitreten.</div>' +
      '<button class="btn ghost" id="close">Zurück</button>';
    showOverlay(html);
    var m = document.getElementById('manage');
    if (m) m.onclick = openManage;
    var q = document.getElementById('quit');
    q.onclick = function () {
      if (!q.getAttribute('data-sure')) { q.setAttribute('data-sure', '1'); q.textContent = 'Wirklich verlassen? Nochmal tippen'; return; }
      leaveGame('Du hast das Spiel verlassen.');
    };
    document.getElementById('close').onclick = closeMenu;
  }
  function leaveGame(text) {
    send({ t: 'leave' });
    var l = link;
    connectAttempt++;
    link = null;
    menuOpen = null;
    state = null;
    setTimeout(function () { if (l) l.close(); }, 300);   // Nachricht erst rausgehen lassen
    hideOverlay();
    renderJoin(text);
  }
  function openManage() {
    menuOpen = 'manage';
    var r = state.roster || [];
    var html = '<h2>👥 Spieler (' + r.length + ')</h2>' +
      '<div class="roster">' + r.map(function (x) {
        return '<div class="rrow' + (x.online ? '' : ' off') + '"><span class="av">' + esc(x.avatar) + '</span>' +
          '<span class="nm">' + esc(x.name) + (x.me ? ' (du)' : '') + (x.online ? '' : ' <small>offline</small>') + '</span>' +
          (x.me ? '' : '<button data-kick="' + esc(x.id) + '">Entfernen</button>') + '</div>';
      }).join('') + '</div>' +
      '<button class="btn ghost" id="close">Fertig</button>';
    showOverlay(html);
    var bs = overlay.querySelectorAll('[data-kick]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].onclick = function () {
        if (!this.getAttribute('data-sure')) { this.setAttribute('data-sure', '1'); this.textContent = 'Sicher?'; this.classList.add('sure'); return; }
        buzz(30);
        send({ t: 'kick', pid: this.getAttribute('data-kick') });
        this.disabled = true;
      };
    }
    document.getElementById('close').onclick = closeMenu;
  }

  function renderPause() {
    var html = '<div class="big-emoji">⏸</div><h1>Pause</h1>' +
      '<button class="btn" id="resume">▶ Weiter spielen</button>';
    if (state.vip) {
      html += '<button class="btn ghost" id="menu">🏠 Zurück zum Menü</button>' +
        '<div class="muted" style="font-size:14px">Beim Menü wird die Runde beendet, alle Spieler bleiben im Raum.</div>';
    } else {
      html += '<div class="muted">Nur die Spielleitung kann zum Menü zurück.</div>';
    }
    html += '<button class="btn ghost" id="pmenu">☰ Menü</button>';
    showOverlay(html);
    document.getElementById('pmenu').onclick = openMenu;
    document.getElementById('resume').onclick = function () { send({ t: 'resume' }); };
    var m = document.getElementById('menu');
    if (m) m.onclick = function () {
      if (m.getAttribute('data-sure')) { send({ t: 'menu' }); return; }
      m.setAttribute('data-sure', '1');
      m.textContent = 'Wirklich beenden? Nochmal tippen';
    };
  }

  function render() {
    if (editing) return;
    renderScreen();
    bindHead();
  }

  function catLine(s) {
    if (!s.cat) return '';
    return '<div class="qcat"><span class="ico">' + s.cat.icon + '</span><span><b>' + esc(s.cat.title) + '</b>' +
      '<small>' + esc(s.cat.kind) + ' · Frage ' + s.num + ' / ' + s.total + '</small></span></div>';
  }

  function qInfo(s) {
    var t = s.q && s.q.text;
    if (!t) return catLine(s);
    return catLine(s) + '<div class="qprompt">' + esc(t.prompt) + '</div>' +
      (t.emoji ? '<div class="qemoji">' + esc(t.emoji) + '</div>' : '') +
      (t.quote ? '<div class="qquote">' + esc(t.quote) + '</div>' : '') +
      (t.flag && typeof Flags !== 'undefined' ? '<div class="qflag">' + Flags.svg(t.flag) + '</div>' : '');
  }

  // Weiter-Button für die Spielleitung: oben (weg von den Antwortfeldern) und erst nach kurzer Sperre tippbar.
  function nextBtn(s) {
    if (!s.vip || s.paused) return '';
    var key = s.phase + s.num;
    if (key !== nextKey) { nextKey = key; nextShownAt = Date.now(); }
    var left = Math.max(0, NEXT_LOCK_MS - (Date.now() - nextShownAt));
    return '<button class="next-top' + (left ? ' locked' : '') + '" id="next"' + (left ? ' disabled' : '') + '>' +
      '<span class="fill" style="animation-duration:' + left + 'ms"></span><span class="lbl">Weiter ⏭</span></button>';
  }
  function bindNext() {
    var b = document.getElementById('next');
    if (!b) return;
    var key = nextKey;
    if (b.disabled) setTimeout(function () {
      if (nextKey === key && b.parentNode) { b.disabled = false; b.className = 'next-top'; }
    }, Math.max(0, NEXT_LOCK_MS - (Date.now() - nextShownAt)));
    b.onclick = function () {
      if (b.disabled) return;
      b.disabled = true;
      buzz(20);
      send({ t: 'next' });
    };
  }

  // Auflösen-Knopf (Spielleitung, nach eigener Antwort): muss 1,5 s GEDRÜCKT GEHALTEN werden –
  // ein schneller Tipp direkt nach dem Antworten löst nichts aus.
  var HOLD_MS = 1500;
  function revealBtn(s) {
    if (!s.vip || s.paused || s.players < 2) return '';
    return '<div class="muted" id="revcount" data-n="' + s.num + '" style="text-align:center;margin-bottom:6px">' + (s.q.done || 1) + ' von ' + s.players + ' haben geantwortet</div>' +
      '<button class="next-top hold" id="reveal"><span class="fill"></span><span class="lbl">Gedrückt halten zum Auflösen 👆</span></button>';
  }
  function bindReveal() {
    var b = document.getElementById('reveal');
    if (!b) return;
    var timer = null, fill = b.querySelector('.fill');
    function start(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (timer) return;
      b.className = 'next-top hold holding';
      fill.style.animationDuration = HOLD_MS + 'ms';
      timer = setTimeout(function () {
        timer = null;
        b.className = 'next-top hold';
        b.disabled = true;
        b.querySelector('.lbl').textContent = 'Wird aufgelöst …';
        buzz(40);
        send({ t: 'reveal' });
      }, HOLD_MS);
    }
    function stop() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      b.className = 'next-top hold';
    }
    b.addEventListener('touchstart', start);
    b.addEventListener('mousedown', start);
    b.addEventListener('touchend', stop);
    b.addEventListener('touchcancel', stop);
    b.addEventListener('mouseup', stop);
    b.addEventListener('mouseleave', stop);
    b.oncontextmenu = function () { return false; };
  }

  function setLength(n) {
    gameLength = Math.max(5, Math.min(25, n));
    store.set('len', gameLength);
    render();
  }

  function renderScreen() {
    var s = state;
    if (s.phase === 'lobby') {
      var catsHtml = s.vip
        ? '<div class="cat-head"><span class="muted">Kategorien (' + s.cats.length + '/' + s.catsAll.length + ')</span>' +
          '<button id="allCats">' + (s.cats.length === s.catsAll.length ? 'Alle abwählen' : 'Alle auswählen') + '</button></div>' +
          '<div class="cat-grid">' + s.catsAll.map(function (c) {
            return '<button data-c="' + c.id + '"' + (s.cats.indexOf(c.id) >= 0 ? ' class="sel"' : '') + '>' + c.icon + ' ' + esc(c.title) + '</button>';
          }).join('') + '</div>'
        // Mitspieler sehen die komplette Auswahl hier (der TV fasst bei vielen Kategorien zusammen)
        : '<div class="cat-head"><span class="muted">Kategorien – ' + s.cats.length + ' von ' + s.catsAll.length + ' gewählt</span></div>' +
          (s.cats.length ? '' : '<div class="muted">Noch keine ausgewählt – die Spielleitung wählt gerade.</div>') +
          '<div class="cat-grid ro">' + s.catsAll
            .map(function (c) { return '<span' + (s.cats.indexOf(c.id) >= 0 ? ' class="sel"' : '') + '>' + c.icon + ' ' + esc(c.title) + '</span>'; }).join('') + '</div>';
      var ctrl = s.vip
        ? '<div class="muted">Du bist die Spielleitung 👑<br>Wie lang soll die Runde sein?</div>' +
          '<div class="stepper"><button data-d="-1" aria-label="weniger">−</button>' +
          '<span><b id="glen">' + gameLength + '</b> Fragen</span><button data-d="1" aria-label="mehr">＋</button></div>' +
          '<div class="seg">' + [5, 10, 15, 20, 25].map(function (n) {
            return '<button data-n="' + n + '"' + (n === gameLength ? ' class="sel"' : '') + '>' + n + '</button>';
          }).join('') + '</div>' +
          (s.cats.length
            ? '<button class="btn" id="start">Spiel starten (' + s.players + ' Spieler)</button>'
            : '<button class="btn" id="start" disabled>Erst Kategorien auswählen</button>')
        : '<div class="muted">Warte, bis die Spielleitung startet …</div>';
      app.innerHTML = head() + '<div class="center"><div class="big-emoji">' + esc(s.me.avatar) + '</div>' +
        '<h1>Du bist dabei!</h1><div class="muted">Schau auf den Fernseher 📺</div>' + catsHtml + ctrl + '</div>';
      var all = document.getElementById('allCats');
      if (all) all.onclick = function () {
        var cats = s.cats.length === s.catsAll.length ? [] : s.catsAll.map(function (c) { return c.id; });
        s.cats = cats;
        send({ t: 'cats', cats: cats });
        render();
      };
      var cb = app.querySelectorAll('.cat-grid button');
      for (var c = 0; c < cb.length; c++) {
        cb[c].onclick = function () {
          var id = this.getAttribute('data-c');
          var cats = s.cats.slice();
          var at = cats.indexOf(id);
          if (at >= 0) cats.splice(at, 1);
          else cats.push(id);
          s.cats = cats;
          send({ t: 'cats', cats: cats });
          render();
        };
      }
      var seg = app.querySelectorAll('.seg button');
      for (var i = 0; i < seg.length; i++) {
        seg[i].onclick = function () { setLength(+this.getAttribute('data-n')); };
      }
      var stp = app.querySelectorAll('.stepper button');
      for (var j = 0; j < stp.length; j++) {
        stp[j].onclick = function () { setLength(gameLength + +this.getAttribute('data-d')); };
      }
      var st = document.getElementById('start');
      if (st) st.onclick = function () { send({ t: 'start', count: gameLength }); };
      return;
    }

    if (s.phase === 'question' && s.q) {
      if (s.q.answered) {
        var rc = document.getElementById('revcount');
        if (rc && rc.getAttribute('data-n') === String(s.num) && !s.paused) {   // nur Zähler aktualisieren, Halten nicht abbrechen
          rc.textContent = (s.q.done || 1) + ' von ' + s.players + ' haben geantwortet';
          return;
        }
        app.innerHTML = head() + revealBtn(s) + '<div class="center"><div class="big-emoji">✅</div><h1>Antwort gesendet!</h1>' +
          '<div class="muted">Mal sehen, ob\'s stimmt …<br>Aufgedeckt wird, sobald alle geantwortet haben oder die Zeit um ist.</div></div>';
        bindReveal();
        return;
      }
      if (s.q.kind === 'year') return renderYear();
      app.innerHTML = head() + '<div class="qinfo">' + qInfo(s) + '</div>' +
        '<div class="answers' + (s.q.tf ? ' tf' : '') + '">' + s.q.options.map(function (o, i) {
          return '<button class="a' + i + '" data-i="' + i + '"><span class="shape">' + (s.q.tf ? ['✔', '✘'][i] : SHAPES[i]) + '</span><span>' + esc(o) + '</span></button>';
        }).join('') + '</div>';
      var bs = app.querySelectorAll('.answers button');
      for (var k = 0; k < bs.length; k++) {
        bs[k].onclick = function () {
          buzz(30);
          send({ t: 'answer', choice: +this.getAttribute('data-i') });
          state.q.answered = true;   // sofort Rückmeldung, TV bestätigt gleich
          render();
        };
      }
      return;
    }

    if (s.phase === 'reveal' && s.res) {
      var r = s.res;
      var icon, title;
      if (!r.answered) { icon = '⏰'; title = '<h1 class="result-bad">Zu langsam!</h1>'; }
      else if (r.correct) { icon = '🎉'; title = '<h1 class="result-ok">Richtig!</h1>'; }
      else if (r.gain > 0) { icon = '👍'; title = '<h1>Knapp daneben!</h1>'; }
      else { icon = '😬'; title = '<h1 class="result-bad">Leider falsch</h1>'; }
      app.innerHTML = head() + nextBtn(s) + catLine(s) + '<div class="center"><div class="big-emoji">' + icon + '</div>' + title +
        '<div class="pts-gain">+' + r.gain + '</div>' +
        '<div class="muted">Richtig: <b>' + esc(r.solution) + '</b></div>' +
        '<div class="muted">Du bist auf Platz ' + s.rank + '</div>' + '</div>';
      bindNext();
      return;
    }

    if (s.phase === 'scores') {
      app.innerHTML = head() + nextBtn(s) + '<div class="center"><div class="big-emoji">📊</div><h1>Platz ' + s.rank + '</h1>' +
        '<div class="muted">' + s.me.score + ' Punkte · Frage ' + s.num + ' von ' + s.total + ' geschafft</div>' + '</div>';
      bindNext();
      return;
    }

    if (s.phase === 'final') {
      var medal = ['🥇', '🥈', '🥉'][s.rank - 1] || '🎈';
      app.innerHTML = head() + '<div class="center"><div class="big-emoji">' + medal + '</div><h1>Platz ' + s.rank + '</h1>' +
        '<div class="pts-gain">' + s.me.score + ' Punkte</div>' +
        (s.vip ? '<button class="btn" id="again">Neue Runde 🔄</button>' : '<div class="muted">Die Spielleitung kann eine neue Runde starten.</div>') +
        '</div>';
      var ag = document.getElementById('again');
      if (ag) ag.onclick = function () { send({ t: 'again' }); };
      return;
    }

    app.innerHTML = head() + '<div class="center"><div class="big-emoji">📺</div><h1>Schau auf den Fernseher</h1></div>';
  }

  function renderYear() {
    var s = state;
    var key = s.num;
    if (yearDraft[key] === undefined) yearDraft[key] = 1990;
    var val = yearDraft[key];
    app.innerHTML = head() + '<div class="qinfo">' + qInfo(s) + '</div>' +
      '<div class="center year-pick">' +
      '<div class="val" id="yv">' + val + '</div>' +
      '<input type="range" id="yr" min="' + s.q.min + '" max="' + s.q.max + '" value="' + val + '">' +
      '<div class="steps"><button data-d="-10">−10</button><button data-d="-1">−1</button><button data-d="1">+1</button><button data-d="10">+10</button></div>' +
      '<button class="btn" id="send">Tipp abgeben</button></div>';
    var yv = document.getElementById('yv');
    var yr = document.getElementById('yr');
    function set(v) {
      v = Math.max(s.q.min, Math.min(s.q.max, v));
      yearDraft[key] = v;
      yv.textContent = v;
      yr.value = v;
    }
    yr.oninput = function () { set(+yr.value); };
    var st = app.querySelectorAll('.steps button');
    for (var i = 0; i < st.length; i++) {
      st[i].onclick = function () { buzz(10); set(yearDraft[key] + (+this.getAttribute('data-d'))); };
    }
    document.getElementById('send').onclick = function () {
      buzz(30);
      send({ t: 'answer', value: yearDraft[key] });
      state.q.answered = true;
      render();
    };
  }

  /* ------------------------------------------------------------ Start */
  renderJoin();
})();
