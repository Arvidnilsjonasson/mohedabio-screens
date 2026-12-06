# Moheda Bio – Skärmstyrning

## Starta
```
node server.js
```
(kräver Node.js 18+; inga paket behöver installeras). Adresserna skrivs ut i terminalen.

## Adresser
- Kontrollpanel: `http://<datorns-ip>:3000/`
- Skärm 1: `http://<datorns-ip>:3000/skarm/1`
- Skärm 2: `http://<datorns-ip>:3000/skarm/2`

Öppna skärmadresserna i webbläsaren på datorn som sitter i foajén och tryck F11 (helskärm).
Datorn med servern måste vara på och på samma nätverk.

## Data
Allt sparas i `data/db.json`, uppladdade bilder i `data/uploads/`. Ta backup av mappen `data`.

## Pekskärm på Raspberry Pi
Adress: `http://<datorns-ip>:3000/touch`

Öppna den i helskärm (kioskläge) på Pi:n:
```
chromium-browser --kiosk --noerrdialogs --disable-infobars --disable-pinch --overscroll-history-navigation=0 http://<datorns-ip>:3000/touch
```
(på nyare Raspberry Pi OS heter programmet `chromium`.)

- Första gången knackar du in pinkoden på skärmen. Pi:n förblir inloggad i 30 dagar.
- Välj **Skärm 1**, **Skärm 2** eller **Båda** högst upp, tryck sedan på en affisch eller prislista för att visa/dölja den.
- Siffrorna 1 och 2 på varje ruta visar var den visas just nu. **Rensa** tömmer vald skärm (tryck två gånger).
- Stäng av skärmsläckaren på Pi:n: `sudo raspi-config` → Display Options → Screen Blanking → No.
- Starta automatiskt vid uppstart: lägg kommandot ovan i `~/.config/autostart/kiosk.desktop` (eller i `/etc/xdg/lxsession/LXDE-pi/autostart` med `@` först på raden).

### Tips för Raspberry Pi 3 B+ (1 GB minne)
- Sidan är gjord lätt: miniatyrbilder, inga tunga effekter och inga typsnitt från internet.
- Kör Raspberry Pi OS med skrivbord (32-bit) och inga andra program samtidigt som webbläsaren.
- Ge grafiken mer minne: `sudo raspi-config` → Performance Options → GPU Memory → `128`.
- Använd nätverkskabel om du kan, annars 5 GHz-wifi.
- Lättare kioskkommando:
```
chromium-browser --kiosk --noerrdialogs --disable-infobars --disable-translate --disable-pinch --overscroll-history-navigation=0 --disk-cache-dir=/tmp/chromium-cache http://<datorns-ip>:3000/touch
```
- Miniatyrerna skapas automatiskt av servern (på Mac med `sips`) första gången en bild visas och sparas i `data/thumbs/`.

### Liten skärm (3,5", t.ex. 480x320)
Sidan byter automatiskt till ett kompakt läge på små skärmar:
- Innehållet visas som listrader (miniatyr, titel, pris och 1/2-markeringar) i stället för stora rutor. Tryck på raden för att visa/dölja.
- Alla tryckytor är minst cirka 40 px höga.
- ▲ ▼ till höger bläddrar i listan (många små pekskärmar kan inte svepa).
- Pinkodsknappsatsen är anpassad så att den ryms i höjd.

Tips för resistiva pekskärmar: kalibrera dem med `sudo apt install xinput-calibrator` och tryck lätt men bestämt med fingertoppen eller en penna.
