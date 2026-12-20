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

Der Pelletverbrauch wird aus der Brennerlaufzeit, dem Einschubanteil `Einschubzeit / (Einschubzeit + Pausenzeit)` und der konfigurierten Fördermenge in kg je tatsächlicher Schneckenlaufminute geschätzt. Einschub- und Pausenzeit kürzen sich als gemeinsamer Zehntelsekundenfaktor im Verhältnis heraus; `0/0` bedeutet keine Förderung. Ohne eingestellte Schneckenfördermenge wird kein neuer Verbrauch geschätzt. Heizwert (Standard 4,8 kWh/kg) und Wirkungsgrad (Standard 90 %) werden zur Ableitung der thermischen Leistung verwendet. Nachfüllmengen werden addiert und als geschätzter Restbestand geführt.

Das Verbrauchsdiagramm lässt sich zwischen Jahren (10 Jahre), Monaten (12 Monate), Tagen (30 Tage), Stunden (24 Stunden) und 15-Minuten-Werten (24 Stunden) umschalten. Verbrauch, geschätzter Bestand und Eurokosten können einzeln ein- und ausgeblendet werden; der Kilopreis und die Auswahl werden im Browser gespeichert. Die Bestandskurve wird vom aktuellen Bestand rückgerechnet und kann historische Nachfüllungen nicht berücksichtigen. Neue Schätzungen werden in 15-Minuten-Intervallen gespeichert; bestehende Stundenwerte bleiben stündlich verdichtet und frühere Gesamtverbräuche werden nicht rückwirkend aufgeteilt. Die Historie wird bis zu 10 Jahre aufbewahrt.

Unter „Asche-Erinnerung“ eine Verbrauchsschwelle in kg und optional eine Empfänger-E-Mail festlegen; nach dem Leeren „Asche geleert“ drücken. Bei erreichter Schwelle wird die E-Mail einmalig gesendet und nach erfolgreichem Versand bis zur nächsten Leerung nicht wiederholt. Schwelle, Empfänger und Versandstatus bleiben in SQLite erhalten.

Outlook.com verlangt SMTP mit Modern Auth/OAuth2; auch bei aktiviertem SMTP reicht das normale Kontopasswort nicht aus. In Microsoft Entra eine App für persönliche Microsoft-Konten registrieren, die delegierte Berechtigung `SMTP.Send` hinzufügen und öffentliche Clientflows aktivieren. Dann im Projektordner `node configure-outlook-smtp.js` starten, die Client-ID eingeben und die Geräteanmeldung mit dem Outlook-Konto abschließen. Das Skript speichert Client-ID und Refresh-Token lokal in der ignorierten `.env`; Tokens werden nicht ausgegeben. Der SMTP-Versand nutzt `smtp-mail.outlook.com`, Port 587 mit STARTTLS. Bei einer Microsoft-seitigen Abmeldung kann das Einrichtungsskript erneut ausgeführt werden.

Andere SMTP-Anbieter mit Benutzername/Passwort verwenden `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` und optional `SMTP_FROM` in `.env`. Port 465 verwendet standardmäßig direkte TLS-Verbindung; für Port 587 `SMTP_SECURE=false` setzen.

IP/URL, Benutzername und Passwort können in den Verbindungseinstellungen geändert werden. Das Passwort wird lokal in SQLite gespeichert, nicht an den Browser zurückgegeben; der Server bindet standardmäßig nur an `127.0.0.1`.

Messpunkte werden in `data/measurements.sqlite` gespeichert. Das Archiv ist standardmäßig auf 5 GiB begrenzt; wenn es voll ist, werden die ältesten Messzeitpunkte gelöscht, bis wieder Platz verfügbar ist. Mit `ARCHIVE_MAX_BYTES` in `.env` lässt sich die Grenze anpassen.

Der Server bindet standardmäßig ausschließlich an `127.0.0.1`. Der erste Abruf startet mit dem Serverstart, weitere folgen standardmäßig alle 60 Sekunden. Bei Problemen zeigt das Dashboard den letzten Fehler an.