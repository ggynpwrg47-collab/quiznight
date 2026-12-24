/* Verbindung zwischen TV (Host) und Handys (Controller).
 *
 * 1. Weg (Standard): WebRTC über PeerJS. Der öffentliche PeerJS-Dienst vermittelt nur
 *    den ersten Kontakt, danach laufen die Daten direkt zwischen den Geräten.
 * 2. Weg (Ausweichweg): Klappt WebRTC auf einem Gerät nicht (manche Android-Handys,
 *    In-App-Browser, Gast-WLAN, VPN …), laufen die Nachrichten über einen öffentlichen
 *    MQTT-Relay-Server. Der TV hört immer auf beiden Wegen mit, das Handy probiert
 *    zuerst den direkten Weg und wechselt automatisch.
 *    Hinweis: Über den Relay-Server laufen Spielnachrichten (Namen, Antworten) im Klartext.
 *
 * Adress-Parameter:
 *   ?local            BroadcastChannel – zum Testen in mehreren Tabs, ganz ohne Internet
 *   ?relay            Handy nutzt sofort den Ausweichweg
 *   ?relayhost=h:port eigener MQTT-WebSocket-Server (ohne TLS), z. B. für Tests */
var Net = (function () {
  var PREFIX = 'couchquiz-v1-';
  var TOPIC = 'quiznight-v1/';
  var LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  var PEER_TIMEOUT_MS = 8000;     // so lange bekommt der direkte Weg auf dem Handy
  var RELAY_CONNECT_S = 6;        // Verbindungsaufbau zum Relay-Server
  var RELAY_WELCOME_MS = 5000;    // Antwort vom TV über den Relay-Server

  function param(name) {
    var m = location.search.match(new RegExp('[?&]' + name + '(?:=([^&]*))?(?:&|$)'));
    return m ? decodeURIComponent(m[1] || '1') : null;
  }
  function isLocal() { return param('local') !== null; }

  function brokers() {
    var own = param('relayhost');
    if (own) {
      var hp = own.split(':');
      return [{ host: hp[0], port: +hp[1] || 9001, path: '/', ssl: false }];
    }
    return [
      { host: 'broker.hivemq.com', port: 8884, path: '/mqtt', ssl: true },
      { host: 'broker.emqx.io', port: 8084, path: '/mqtt', ssl: true }
    ];
  }

  function makeCode() {
    var s = '';
    for (var i = 0; i < 4; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return s;
  }

  function randomId() {
    return 'c' + Math.random().toString(36).slice(2, 10);
  }

  function hasRtc() {
    return typeof Peer !== 'undefined' && !!(window.RTCPeerConnection || window.webkitRTCPeerConnection);
  }
  function hasRelay() {
    return typeof Paho !== 'undefined' && !!Paho.Client && typeof WebSocket !== 'undefined';
  }

  /* Kleine Hülle um den MQTT-Client. cb(err) bei Erfolg/Fehler, onMsg(topic, obj), onLost(text). */
  function mqtt(broker, clientId, will, onMsg, onLost, cb) {
    var c;
    try {
      c = new Paho.Client(broker.host, broker.port, broker.path, clientId);
    } catch (e) {
      setTimeout(function () { cb(String(e && e.message || e)); }, 0);
      return null;
    }
    c.onConnectionLost = function (r) { onLost(r && r.errorMessage); };
    c.onMessageArrived = function (m) {
      var o;
      try { o = JSON.parse(m.payloadString); } catch (e) { return; }
      onMsg(m.destinationName, o);
    };
    var opts = {
      useSSL: broker.ssl,
      timeout: RELAY_CONNECT_S,
      keepAliveInterval: 20,
      cleanSession: true,
      onSuccess: function () { cb(null); },
      onFailure: function (e) { cb((e && e.errorMessage) || 'relay-fail'); }
    };
    if (will) {
      var w = new Paho.Message(JSON.stringify(will.payload));
      w.destinationName = will.topic;
      opts.willMessage = w;
    }
    try { c.connect(opts); } catch (e) { setTimeout(function () { cb(String(e && e.message || e)); }, 0); }
    return {
      sub: function (topic) { try { c.subscribe(topic, { qos: 0 }); } catch (e) {} },
      pub: function (topic, obj) {
        try {
          var m = new Paho.Message(JSON.stringify(obj));
          m.destinationName = topic;
          m.qos = 0;
          c.send(m);
        } catch (e) {}
      },
      end: function () { try { c.disconnect(); } catch (e) {} }
    };
  }

  /* ---------- Host (TV) ---------- */
  function host(code, h) {
    if (isLocal()) {
      var ch = new BroadcastChannel('cq-' + code);
      ch.onmessage = function (e) {
        var m = e.data;
        if (m.to !== 'host') return;
        if (m.type === 'hello') h.onConnect(m.from);
        else if (m.type === 'bye') h.onClose(m.from);
        else h.onData(m.from, m.data);
      };
      setTimeout(h.onOpen, 0);
      return {
        send: function (cid, data) { ch.postMessage({ to: cid, data: data }); },
        close: function () { ch.close(); },
        status: function () { return 'lokal'; }
      };
    }

    var destroyed = false;
    var opened = false;
    var peerState = 'off', relayUp = 0, relayTried = 0;
    var firstErr = null;
    var list = brokers();
    var base = TOPIC + code + '/';

    function ready() { if (!opened && !destroyed) { opened = true; h.onOpen(); } }
    function maybeFail() {
      // erst aufgeben, wenn beide Wege gescheitert sind
      if (opened || destroyed) return;
      if (peerState !== 'failed') return;
      if (relayUp === 0 && relayTried >= list.length) h.onError(firstErr || { type: 'server' });
    }

    /* -- Weg 1: PeerJS -- */
    var peer = null;
    var conns = {};
    if (hasRtc()) {
      try {
        peer = new Peer(PREFIX + code, { debug: 0 });
      } catch (e) {
        firstErr = { type: 'init', message: String(e && e.message || e) };
      }
    } else {
      firstErr = { type: typeof Peer === 'undefined' ? 'init' : 'browser-incompatible' };
    }
    if (peer) {
      peerState = 'connecting';
      peer.on('open', function () { peerState = 'open'; ready(); });
      peer.on('error', function (err) {
        if (err && err.type === 'unavailable-id') { h.onError(err); return; }   // Code vergeben → TV nimmt neuen
        if (peerState !== 'open') {
          peerState = 'failed';
          if (!firstErr) firstErr = err;
          maybeFail();
        } else if (!relayUp) {
          h.onError(err);
        }
      });
      peer.on('disconnected', function () {
        // Verbindung zum Vermittlungsdienst weg – bestehende Spieler bleiben verbunden
        if (!destroyed) setTimeout(function () { if (!destroyed) try { peer.reconnect(); } catch (e) {} }, 1500);
      });
      peer.on('connection', function (conn) {
        conn.on('open', function () {
          conns[conn.peer] = conn;
          h.onConnect(conn.peer);
        });
        conn.on('data', function (d) { h.onData(conn.peer, d); });
        conn.on('close', function () {
          if (conns[conn.peer] === conn) delete conns[conn.peer];
          h.onClose(conn.peer);
        });
        conn.on('error', function () {});
      });
    } else {
      peerState = 'failed';
    }

    /* -- Weg 2: Relay (TV hört auf allen Servern mit) -- */
    var relayConns = {};   // cid -> { r: relay, c: clientCid }
    function startRelay(broker) {
      var up = false;
      var myConns = [];
      var r = mqtt(broker, 'qn-tv-' + code + '-' + randomId(), { topic: base + 'all', payload: { t: 'bye' } },
        function (topic, o) {
          if (!o || !o.c) return;
          var cid = 'r:' + o.c;
          if (o.t === 'hello') {
            relayConns[cid] = { r: r, c: o.c };
            myConns.push(cid);
            r.pub(base + 'c/' + o.c, { t: 'welcome' });
            h.onConnect(cid);
          } else if (o.t === 'bye') {
            if (relayConns[cid]) { delete relayConns[cid]; h.onClose(cid); }
          } else if (relayConns[cid]) {
            h.onData(cid, o.d);
          } else {
            r.pub(base + 'c/' + o.c, { t: 'gone' });   // TV kennt das Handy nicht mehr → neu verbinden lassen
          }
        },
        function () {
          // Verbindung zum Relay-Server verloren: dortige Spieler gelten als getrennt
          if (destroyed) return;
          if (up) relayUp--;
          up = false;
          myConns.forEach(function (cid) {
            if (relayConns[cid] && relayConns[cid].r === r) { delete relayConns[cid]; h.onClose(cid); }
          });
          myConns = [];
          if (!destroyed) setTimeout(function () { if (!destroyed) startRelay(broker); }, 3000);
        },
        function (err) {
          if (err) {
            if (!up) { relayTried++; maybeFail(); }
            if (!destroyed && opened) setTimeout(function () { if (!destroyed) startRelay(broker); }, 10000);
            return;
          }
          up = true;
          relayUp++;
          r.sub(base + 'tv');
          ready();
        });
      return r;
    }
    var relays = [];
    if (hasRelay()) {
      list.forEach(function (b) { relays.push(startRelay(b)); });
    } else {
      relayTried = list.length;
      maybeFail();
    }

    return {
      send: function (cid, data) {
        if (cid.indexOf('r:') === 0) {
          var rc = relayConns[cid];
          if (rc) rc.r.pub(base + 'c/' + rc.c, { d: data });
          return;
        }
        var c = conns[cid];
        if (c && c.open) c.send(data);
      },
      close: function () {
        destroyed = true;
        if (peer) try { peer.destroy(); } catch (e) {}
        relays.forEach(function (r) { if (r) { r.pub(base + 'all', { t: 'bye' }); r.end(); } });
      },
      status: function () {
        return 'direkt: ' + peerState + ', relay: ' + relayUp + '/' + list.length;
      }
    };
  }

  /* ---------- Controller (Handy) ---------- */
  function join(code, h, opt) {
    opt = opt || {};
    if (isLocal()) {
      var id = randomId();
      var ch = new BroadcastChannel('cq-' + code);
      ch.onmessage = function (e) { if (e.data.to === id) h.onData(e.data.data); };
      ch.postMessage({ to: 'host', from: id, type: 'hello' });
      window.addEventListener('pagehide', function () {
        ch.postMessage({ to: 'host', from: id, type: 'bye' });
      });
      setTimeout(function () { if (h.onStage) h.onStage('tv'); h.onOpen(); }, 0);
      return {
        send: function (data) { ch.postMessage({ to: 'host', from: id, data: data }); },
        close: function () { ch.postMessage({ to: 'host', from: id, type: 'bye' }); ch.close(); },
        via: function () { return 'lokal'; }
      };
    }

    var closed = false;
    var opened = false;
    var mode = 'peer';
    var peer = null, conn = null;
    var relay = null, relayCid = randomId();
    var base = TOPIC + code + '/';
    var peerReason = null, relayErr = null;
    var timer = null;

    function stage(s) { if (h.onStage && !closed) h.onStage(s); }
    function finish(reason, detail) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (peer) try { peer.destroy(); } catch (e) {}
      if (relay) relay.end();
      h.onClose(reason, detail);
    }

    /* -- Weg 1: direkt (PeerJS) -- */
    function tryPeer() {
      if (!hasRtc()) return toRelay(typeof Peer === 'undefined' ? 'lib' : 'webrtc');
      try {
        peer = new Peer({ debug: 0 });
      } catch (e) {
        return toRelay('lib', String(e && e.message || e));
      }
      timer = setTimeout(function () { toRelay('timeout'); }, PEER_TIMEOUT_MS);
      peer.on('open', function () {
        if (mode !== 'peer') return;
        stage('server');
        conn = peer.connect(PREFIX + code, { reliable: true });
        conn.on('open', function () {
          if (mode !== 'peer' || closed) return;
          clearTimeout(timer);
          opened = true;
          stage('tv');
          h.onOpen();
        });
        conn.on('data', function (d) { if (mode === 'peer') h.onData(d); });
        conn.on('close', function () { if (mode === 'peer') { if (opened) finish('closed'); else toRelay('error', 'closed'); } });
        conn.on('error', function (e) { if (mode === 'peer') { if (opened) finish('error', e && (e.type || e.message)); else toRelay('error', e && (e.type || e.message)); } });
      });
      peer.on('error', function (err) {
        if (mode !== 'peer') return;
        var type = err && err.type;
        if (opened) return finish('error', type);
        toRelay(type === 'peer-unavailable' ? 'not-found' : (type === 'browser-incompatible' ? 'webrtc' : 'error'), type);
      });
    }

    /* -- Weg 2: Relay -- */
    function toRelay(reason, detail) {
      if (closed || mode === 'relay') return;
      clearTimeout(timer);
      mode = 'relay';
      peerReason = reason + (detail ? ' (' + detail + ')' : '');
      if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
      if (!hasRelay()) return finish(reason === 'not-found' ? 'not-found' : reason, peerReason + ' · kein Relay');
      stage('relay');
      tryBroker(brokers(), 0, reason === 'not-found');
    }

    function tryBroker(list, i, peerSaidNotFound) {
      if (closed) return;
      if (i >= list.length) {
        // Kein Server hat den TV gefunden
        if (relayErr === 'no-tv') return finish('not-found', 'direkt: ' + peerReason + ' · relay: kein TV');
        return finish(peerSaidNotFound ? 'not-found' : 'relay', 'direkt: ' + peerReason + ' · relay: ' + relayErr);
      }
      var gotTv = false;
      var r = mqtt(list[i], 'qn-p-' + relayCid, { topic: base + 'tv', payload: { c: relayCid, t: 'bye' } },
        function (topic, o) {
          if (closed || relay !== r) return;
          if (topic === base + 'all') { if (o.t === 'bye' && opened) finish('closed', 'tv-bye'); return; }
          if (o.t === 'gone') { if (opened) finish('closed', 'tv-gone'); return; }
          if (o.t === 'welcome') {
            if (gotTv) return;
            gotTv = true;
            clearTimeout(timer);
            opened = true;
            stage('tv');
            h.onOpen();
          } else if (opened && o.d !== undefined) {
            h.onData(o.d);
          }
        },
        function (err) {
          if (closed || relay !== r) return;
          if (opened) finish('closed', 'relay-lost');
          else { relayErr = err || 'lost'; relay = null; tryBroker(list, i + 1, peerSaidNotFound); }
        },
        function (err) {
          if (closed || relay !== r) return;
          if (err) { relayErr = err; relay = null; return tryBroker(list, i + 1, peerSaidNotFound); }
          r.sub(base + 'c/' + relayCid);
          r.sub(base + 'all');
          r.pub(base + 'tv', { c: relayCid, t: 'hello' });
          timer = setTimeout(function () {
            if (closed || gotTv || relay !== r) return;
            relayErr = 'no-tv';
            relay = null;   // vor end(): das Trennen soll den Grund nicht überschreiben
            r.end();
            tryBroker(list, i + 1, peerSaidNotFound);
          }, RELAY_WELCOME_MS);
        });
      relay = r;
      if (!r) { relayErr = 'init'; tryBroker(list, i + 1, peerSaidNotFound); }
    }

    if (opt.relayFirst || param('relay') !== null) toRelay('skip');
    else tryPeer();

    return {
      send: function (data) {
        if (mode === 'peer') { if (conn && conn.open) conn.send(data); }
        else if (relay && opened) relay.pub(base + 'tv', { c: relayCid, d: data });
      },
      close: function () {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        if (peer) try { peer.destroy(); } catch (e) {}
        if (relay) { relay.pub(base + 'tv', { c: relayCid, t: 'bye' }); relay.end(); }
      },
      via: function () { return mode === 'relay' ? 'relay' : 'direkt'; }
    };
  }

  return { isLocal: isLocal, makeCode: makeCode, host: host, join: join, hasRtc: hasRtc, hasRelay: hasRelay };
})();
