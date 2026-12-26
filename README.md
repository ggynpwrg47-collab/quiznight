# Quiznight 🎬

Partyquiz für den Fernseher: Der **TV zeigt die Fragen**, die **Handys sind die Controller**.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation.

## Spielen

1. Auf dem **Fernseher** (Smart-TV-Browser, Fire TV, Laptop per HDMI oder Chromecast-Tab)
   `https://<github-name>.github.io/quiznight/tv.html` öffnen.
2. Mit den **Handys** den QR-Code scannen (oder `…/play.html` öffnen und den Raum-Code eingeben).
3. Wer zuerst beitritt, ist die **Spielleitung 👑**: wählt die Kategorien und die Länge (5 bis 25 Fragen) und startet die Runde. Mitspielen können beliebig viele. Über ☰ am Handy kann jeder das Spiel verlassen, und die Spielleitung kann Spieler entfernen (z. B. wer schon gegangen ist).

**Pause:** Jede Person kann am Handy mit ⏸ pausieren (der Countdown stoppt). In der Pause kann die Spielleitung
**zurück zum Menü**: Die Runde endet, alle Spieler bleiben im Raum.

**Ablauf:** Aufgelöst wird automatisch, sobald alle geantwortet haben oder die Zeit um ist; danach geht es von selbst
weiter. Wer nicht warten will: Hat die Spielleitung selbst geantwortet, kann sie oben **gedrückt halten zum
Auflösen** (1,5 s halten – kurzes Antippen löst nichts aus). Außerdem gibt es bei Auflösung und Zwischenstand oben einen **Weiter ⏭**-Button.

Alle Geräte am besten im **selben WLAN**.

**Am TV/Laptop:** `Enter` = Start/Weiter · `P` oder `Esc` = Pause · `M` (in der Pause) = Menü · `F` = Vollbild · 🔊 = Ton an/aus

## Kategorien (alphabetisch)

📼 80er, 90er & 2000er · 🔤 Abkürzungen · 🎎 Andere Länder – andere Sitten · 📱 Apps · 🚗 Autos · 👶 Babys & Kindheit ·
🚆 Bahn & Verkehr · 🎲 Brett- & Kartenspiele · 📚 Bücher & Märchen · 🦸 Comics & Superhelden · 🗺️ Deutschland-Quiz · 🏰 Disney & Pixar ·
💡 Erfindungen & Entdeckungen · 🍕 Essen & Trinken · 🏆 Eurovision Song Contest · 🎬 Filme · ⚽ Fußball · 💰 Geld & Wirtschaft ·
🌍 Geografie & Reisen · 🏰 Geschichte · 🩺 Gesundheit & Körper · 🔨 Handwerk & Werkzeuge · ⚡ Harry Potter · 🧺 Haushalt ·
🐶 Haustiere · 💍 Herr der Ringe · 💻 IT-Fachwissen · ☕ Kaffee · 🥋 Kampfsport · 🧀 Käse & Brot ·
📺 Kinderserien & Zeichentrick · 🕵️ Krimi & True Crime · 🎨 Kunst & Design · ⚖️ Kuriose Gesetze · 🧠 Logik & Rätsel · 🏷️ Marken & Produkte ·
🛡️ Marvel · 📺 Medien · 👗 Mode & Kleidung · 🎭 Musicals · 🎵 Musik · 🔬 Naturwissenschaften ·
🖖 Nerdwissen · 🔎 Nischenwissen · 🌱 Pflanzen & Garten · 🏛️ Politik · 🚓 Polizei · 📜 Rechtliches ·
🤔 Richtig oder Quatsch? · 🐉 Sagen & Mythologie · 🎤 Schlager & Ballermann · 📺 Serien & TV · 🏳️ Spaß mit Flaggen · 🏅 Sport ·
🗣️ Sprachen der Welt · 💬 Sprache & Redewendungen · ⭐ Stars & Sternchen · 🌌 Star Wars · 🐾 Tierwelt · 🗑️ Trash-TV ·
🇩🇪 Typisch Deutsch · 🤓 Unnützes Wissen · ✈️ Urlaub & Reisen · 🎮 Videospiele · 🎄 Weihnachten · 🍷 Wein, Bier & Cocktails ·
🚀 Weltraum & Astronomie · 🧮 Zahlen & Rekorde

Zusammen 68 Kategorien mit rund 3.100 Fragen.

## Fragetypen

| Typ | Ablauf | Punkte |
|---|---|---|
| 🎬 Filmwissen | 4 Antworten | 500–1000 (je schneller, desto mehr) |
| 🧩 Emoji-Rätsel | Welcher Film ist das? | wie oben |
| 💬 Zitat | Wer sagt/singt das? | wie oben |
| 📅 Schätzfrage | Jahreszahl per Regler | 1000 − 100 pro Jahr daneben, +200 für den besten Tipp |
| 🏳️ Flaggen-Rätsel | Welches Land hat diese Flagge? | wie Filmwissen |
| 🤔 Richtig oder Quatsch? | Zwei Knöpfe: Richtig / Quatsch, mit kurzer Erklärung | wie Filmwissen |

## Eigene Fragen

Alle Fragen stehen in [`js/questions.js`](js/questions.js), eine neue Kategorie ist einfach ein weiterer
Block mit `id`, `title`, `icon` und `questions`. Beim Typ `tf` steht `t: true` oder `t: false` für richtig oder Quatsch, `x` ist die Erklärung. Beim Typ `mc`, `emoji` und `quote`
ist die **erste Antwort immer die richtige**, die Reihenfolge wird im Spiel gemischt.

## Technik

- Reines HTML/CSS/JavaScript, kein Build-Schritt
- Verbindung TV ↔ Handys per **WebRTC** ([PeerJS](https://peerjs.com)). Der kostenlose
  PeerJS-Dienst vermittelt nur den ersten Kontakt, danach laufen die Daten direkt zwischen den Geräten.
- **Ausweichweg:** Klappt die Direktverbindung auf einem Handy nicht (manche Android-Geräte,
  In-App-Browser, Gast-WLAN, VPN), wechselt es nach spätestens 8 Sekunden automatisch auf einen
  öffentlichen MQTT-Relay-Server (HiveMQ bzw. EMQX, per [Paho](https://www.eclipse.org/paho/)).
  Der Fernseher hört immer auf beiden Wegen mit. Über das Relay laufen Spielnachrichten
  (Namen, Antworten) unverschlüsselt über einen fremden Server – für einen Quizabend unkritisch.
  Mit `?relay` in der Handy-Adresse wird der Ausweichweg sofort genutzt.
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
