# MHN Visual Sets – Monster Hunter Now Ausrüstungs-App (0 €)

Eine rein visuelle, mobile-first **Web-App (PWA)** für **Monster Hunter Now**:
- **49 geprüfte Top-Meta-Kombis** über **alle 14 Waffenarten** (Langschwert, Bogen, Doppelklingen, Gewehrlanze, LBG, HBG, Großschwert, Energieklinge, Morph-Axt, Schwert & Schild, Hammer, Lanze, Jagdhorn, Insektenglefe).
- **Aktuelle offizielle Bilder & Namen (DE + EN)** direkt aus der offiziellen Monster Hunter Now Datenbank (`monsterhunternow.com`): **775 Waffen**, **375 Rüstungsteile** (inkl. **Typ A & Typ B** Umschalter!) und **73 Monster-Icons**.
- **Visueller Finder** für alle 1.150 Ausrüstungsteile inkl. Zoom-Ansicht und Schmiedename-Anzeige (damit du auch Grad-1–5-Waffen im Spiel sofort findest).
- **100 % kostenlos (0 €)** – keine API-Keys, keine Abos, keine App-Store-Gebühren.

## Lokal starten

```bash
python3 -m http.server 8080
```

Danach im Browser öffnen: `http://localhost:8080`

> **Tipp fürs Handy im selben WLAN:** Öffne am Smartphone `http://<DEINE-MAC-IP>:8080` und tippe auf **„Zum Home-Bildschirm“** (iOS Safari) oder **„App installieren“** (Android Chrome).

## Kostenlos online hosten (0 €)

Da die App aus rein statischen Dateien besteht, kannst du den Ordner jederzeit kostenlos per Drag & Drop oder Git veröffentlichen auf:
- **GitHub Pages** (0 €)
- **Cloudflare Pages** (0 €)
- **Netlify Drop** (0 €)

## Daten kostenlos aktualisieren

Wenn neue Monster oder Saisons erscheinen, holt dieses Skript automatisch die neuesten offiziellen Namen und Bilder von `monsterhunternow.com` und prüft alle Builds:

```bash
python3 scripts/sync_official_data.py --fetch
```

## Vertrauenswürdige Quellen

- **Offizielle Namen, Bilder & Werte:** [monsterhunternow.com](https://monsterhunternow.com/de/weapons) (Niantic / Capcom)
- **Meta-Build-Abgleich:** [mhn.quest](https://mhn.quest), [mhnow.me](https://mhnow.me), [r/MHNowGame](https://www.reddit.com/r/MHNowGame/)
