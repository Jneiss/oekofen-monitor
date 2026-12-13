# Ökofen Heizungsmonitor

Lokales Dashboard mit minütlichem Ökofen-Abruf, vollständigen Messwertgruppen und auswählbaren Zeitreihen.

## Start

Voraussetzung: Node.js 22.13 oder neuer.

```powershell
npm install
npm start
```

Danach `http://127.0.0.1:3000` im Browser öffnen. Die Zugangsdaten liegen lokal in `.env`; diese Datei wird nicht in Git aufgenommen. `.env.example` dient als Vorlage.

Das Dashboard enthält alle Werte aus Pellematic Messwerte, Warmwasser 1, Heizkreis 1, Zubringerpumpe und Saugturbine. Numerische Werte lassen sich in der Kurvenauswahl kombinieren; Favoriten werden im jeweiligen Browser gespeichert.
Binäre Ein/Aus-Werte können ebenfalls geplottet werden: `Aus` entspricht Minimum (0), `Ein` Maximum (1); mehrstufige Textzustände bleiben ungeplottet.

Der Pelletverbrauch wird geschätzt aus Kesselnennleistung × neu hinzugekommener Brennerlaufzeit ÷ Heizwert ÷ Wirkungsgrad. Standardwerte sind 4,8 kWh/kg und 90 % Wirkungsgrad; beide sind einstellbar. Nachfüllmengen werden addiert und als geschätzter Restbestand geführt. Die Schätzung beginnt beim ersten Serverstart mit diesem Tracking.

Unter „Asche-Erinnerung“ eine Verbrauchsschwelle in kg festlegen und nach dem Leeren „Asche geleert“ drücken. Die Schwelle bezieht sich auf den geschätzten Pelletverbrauch seit der letzten Leerung. Schwelle und Leerungszeitpunkt bleiben in SQLite erhalten.

IP/URL, Benutzername und Passwort können in den Verbindungseinstellungen geändert werden. Das Passwort wird lokal in SQLite gespeichert, nicht an den Browser zurückgegeben; der Server bindet standardmäßig nur an `127.0.0.1`.

Messpunkte werden in `data/measurements.sqlite` gespeichert. Das Archiv ist standardmäßig auf 5 GiB begrenzt; wenn es voll ist, werden die ältesten Messzeitpunkte gelöscht, bis wieder Platz verfügbar ist. Mit `ARCHIVE_MAX_BYTES` in `.env` lässt sich die Grenze anpassen.

Der Server bindet standardmäßig ausschließlich an `127.0.0.1`. Der erste Abruf startet mit dem Serverstart, weitere folgen standardmäßig alle 60 Sekunden. Bei Problemen zeigt das Dashboard den letzten Fehler an.