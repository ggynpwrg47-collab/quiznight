# Quiznight 🎬

Partyquiz für den Fernseher: Der **TV zeigt die Fragen**, die **Handys sind die Controller**.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation.

## Spielen

1. Auf dem **Fernseher** (Smart-TV-Browser, Fire TV, Laptop per HDMI oder Chromecast-Tab)
   `https://<github-name>.github.io/quiznight/tv.html` öffnen.
2. Mit den **Handys** den QR-Code scannen (oder `…/play.html` öffnen und den Raum-Code eingeben).
3. Wer zuerst beitritt, ist die **Spielleitung 👑**: wählt die Kategorien und die Länge (10/15/20 Fragen) und startet die Runde.

**Pause:** Jede Person kann am Handy mit ⏸ pausieren (der Countdown stoppt). In der Pause kann die Spielleitung
**zurück zum Menü**: Die Runde endet, alle Spieler bleiben im Raum.

**Ablauf:** Aufgelöst wird automatisch, sobald alle geantwortet haben oder die Zeit um ist; danach geht es von selbst
weiter. Wer nicht warten will: Hat die Spielleitung selbst geantwortet, kann sie oben **gedrückt halten zum
Auflösen** (1,5 s halten – kurzes Antippen löst nichts aus). Außerdem gibt es bei Auflösung und Zwischenstand oben einen **Weiter ⏭**-Button
(wird erst nach 1,5 s aktiv, damit man ihn nicht aus Versehen beim schnellen Antworten trifft).

Alle Geräte am besten im **selben WLAN**.

**Am TV/Laptop:** `Enter` = Start/Weiter · `P` oder `Esc` = Pause · `M` (in der Pause) = Menü · `F` = Vollbild · 🔊 = Ton an/aus

## Kategorien

🏰 Disney & Pixar (inkl. Disney-Songs) · 🎬 Filme · 🎵 Musik · ⭐ Stars & Sternchen · 🎭 Musicals ·
🤓 Unnützes Wissen · ⚽ Sport · 📺 Serien & TV · 🍕 Essen & Trinken · 🌍 Geografie & Reisen ·
📼 80er, 90er & 2000er · 🐾 Tierwelt · 🎮 Videospiele · 📚 Bücher & Märchen · 🇩🇪 Typisch Deutsch ·
🏛️ Politik · 🩺 Gesundheit & Körper · 🤪 Wortwitze · 🚗 Autos ·
🖖 Nerdwissen · 🎎 Andere Länder – andere Sitten

Zusammen rund 1.280 Fragen. Bei mehreren Kategorien werden die Fragen gleichmäßig verteilt.

## Fragetypen

| Typ | Ablauf | Punkte |
|---|---|---|
| 🎬 Filmwissen | 4 Antworten | 500–1000 (je schneller, desto mehr) |
| 🧩 Emoji-Rätsel | Welcher Film ist das? | wie oben |
| 💬 Zitat | Wer sagt/singt das? | wie oben |
| 📅 Schätzfrage | Jahreszahl per Regler | 1000 − 100 pro Jahr daneben, +200 für den besten Tipp |

## Eigene Fragen

Alle Fragen stehen in [`js/questions.js`](js/questions.js), eine neue Kategorie ist einfach ein weiterer
Block mit `id`, `title`, `icon` und `questions`. Beim Typ `mc`, `emoji` und `quote`
ist die **erste Antwort immer die richtige**, die Reihenfolge wird im Spiel gemischt.

## Technik

- Reines HTML/CSS/JavaScript, kein Build-Schritt
- Verbindung TV ↔ Handys per **WebRTC** ([PeerJS](https://peerjs.com)). Der kostenlose
  PeerJS-Dienst vermittelt nur den ersten Kontakt, danach laufen die Daten direkt zwischen den Geräten.
- QR-Code: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)
- Beide Bibliotheken liegen in `vendor/` (MIT-Lizenz)

### Lokal testen (ohne Internet, mehrere Tabs)

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000/tv.html?local` öffnen und in weiteren Tabs desselben Browsers
die Adresse unter dem QR-Code. Mit `?local` laufen TV und „Handys“ über die Tabs des Browsers.

## Hinweis

Privates Fanprojekt ohne Verbindung zu Disney oder Pixar. Es enthält keine Bilder, Logos oder Musik,
nur selbst geschriebene Quizfragen.
