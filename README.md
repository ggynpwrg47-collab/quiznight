# Quiznight 🎬

Partyquiz für den Fernseher: Der **TV zeigt die Fragen**, die **Handys sind die Controller**.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation.

## Spielen

1. Auf dem **Fernseher** (Smart-TV-Browser, Fire TV, Laptop per HDMI oder Chromecast-Tab)
   `https://<github-name>.github.io/quiznight/tv.html` öffnen.
2. Mit den **Handys** den QR-Code scannen (oder `…/play.html` öffnen und den Raum-Code eingeben).
3. Wer zuerst beitritt, ist die **Spielleitung 👑** und startet die Runde (10/15/20 Fragen).

Alle Geräte am besten im **selben WLAN**.

**Am TV/Laptop:** `Enter` = Start/Weiter · `F` = Vollbild · 🔊 = Ton an/aus

## Fragetypen

| Typ | Ablauf | Punkte |
|---|---|---|
| 🎬 Filmwissen | 4 Antworten | 500–1000 (je schneller, desto mehr) |
| 🧩 Emoji-Rätsel | Welcher Film ist das? | wie oben |
| 💬 Zitat | Wer sagt/singt das? | wie oben |
| 📅 Schätzfrage | Kinojahr per Regler | 1000 − 100 pro Jahr daneben, +200 für den besten Tipp |

## Eigene Fragen

Alle Fragen stehen in [`js/questions.js`](js/questions.js). Beim Typ `mc`, `emoji` und `quote`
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
