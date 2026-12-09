/* Kleine Soundeffekte, direkt im Browser erzeugt (keine Audiodateien nötig). */
var Sound = (function () {
  var ctx = null;
  var muted = false;

  function ac() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, type, vol) {
    var c = ac();
    if (!c || muted) return;
    var t = c.currentTime + (start || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // Bei der ersten Interaktion freischalten (Browser blockieren Audio sonst)
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { ac(); }, { once: true, passive: true });
  });

  return {
    toggle: function () { muted = !muted; return !muted; },
    isOn: function () { return !muted; },
    join: function () { tone(660, 0, 0.12, 'triangle'); tone(990, 0.1, 0.18, 'triangle'); },
    question: function () { tone(523, 0, 0.15, 'sine', 0.15); tone(784, 0.12, 0.25, 'sine', 0.15); },
    tick: function () { tone(1200, 0, 0.05, 'square', 0.05); },
    answer: function () { tone(880, 0, 0.06, 'triangle', 0.08); },
    reveal: function () {
      [523, 659, 784].forEach(function (f, i) { tone(f, i * 0.09, 0.3, 'triangle', 0.15); });
    },
    fanfare: function () {
      [523, 523, 523, 659, 784, 659, 784, 1047].forEach(function (f, i) {
        tone(f, i * 0.14, i === 7 ? 0.8 : 0.16, 'sawtooth', 0.08);
      });
    }
  };
})();
