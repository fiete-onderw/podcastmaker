# Podcaststudio

Een webapp voor groep 7/8. Groepjes leerlingen schrijven op één Chromebook een podcastscript,
nemen het op terwijl het script als **autocue** in beeld staat, en leveren met één klik in bij
hun leerkrachten.

- **Geen inloggen voor leerlingen**, geen externe libraries, fonts of trackers.
- **Werk gaat niet verloren:**
  - het script wordt automatisch bewaard;
  - van elke opname staat tijdens het opnemen een reservekopie in de browser, die je kunt terugzetten;
  - mislukt het inleveren, dan verschijnen meteen downloadknoppen voor de opname en het script.
- **Versturen met Gmail:** een kant-en-klare mail aan de leerkrachten (adressen in `config.js`,
  `GMAIL_ONTVANGERS`); de kinderen voegen de opname zelf toe met de paperclip.
- **Inleveren wordt gecontroleerd:** Apps Script rekent na of de opname compleet is aangekomen
  (SHA-256) en slaat bij een nieuwe poging niets dubbel op.

👉 **Instellen? Lees [HANDLEIDING.md](HANDLEIDING.md)** (stap voor stap, voor beginners).

👉 **Iets aanpassen?** Open **`beheer.html`** (het bedieningspaneel):
`https://fiete-onderw.github.io/podcastmaker/beheer.html`. Daar pas je instellingen, groepen, alle teksten
en kleuren aan, zonder code.

👉 **Alles nakijken?** Open de site met **`#controle`** erachter
(`https://fiete-onderw.github.io/podcastmaker/#controle`) en klik op "Start de controle".

## Bestanden

| Bestand | Wat |
|---|---|
| `index.html` | De pagina met de vijf stappen: start, script, opnemen, terugluisteren, inleveren. |
| `style.css` | De opmaak (gemaakt voor 1366 × 768). |
| `app.js` | Alle logica, met Nederlandse uitleg in de code. |
| `config.js` | **De instellingen die jij aanpast:** `APPS_SCRIPT_URL`, `GEDEELDE_CODE`, `GMAIL_ONTVANGERS`, `GROEPEN`, `MAX_MINUTEN`, `WOORDEN_PER_MINUUT`. |
| `apps-script/Code.gs` | De backend voor Google Apps Script: zet bestanden in Drive en stuurt een mail. |
| `afbeeldingen/` | Icoon (`icoon.svg` + PNG's), `tegel.png` om te uploaden als tegel, en `deelafbeelding.jpg` voor linkvoorbeelden. `maak-afbeeldingen.js` maakt de PNG's opnieuw. |
| `beheer.html`, `beheer.js` | Het bedieningspaneel: alles aanpassen, voorbeeld bekijken, opslaan op GitHub of `config.js` downloaden. |
| `teksten.js` | Standaardteksten die de app zelf maakt (zoals de mail) en waar elke tekst op het scherm staat. |
| `manifest.webmanifest` | Naam en iconen voor een snelkoppeling op de Chromebook. |
| `tests/` | Automatische tests (optioneel). `nep-google.js` laat de echte Code.gs draaien met een nagebootste Drive en Gmail. |

## Zo werkt het (kort)

1. De website draait op **GitHub Pages**.
2. Bij "Inleveren" stuurt de website de opname (base64 in JSON) met `fetch` als `POST` met
   `Content-Type: text/plain;charset=utf-8` naar een **Apps Script-web-app**
   ("Execute as: Me", "Who has access: Anyone"). `text/plain` voorkomt een CORS-preflight.
3. Apps Script zet het audiobestand en het script in Drive (`Podcasts groep 7-8/<groep>/`),
   mailt de leerkrachten en antwoordt `{ "ok": true }`.

## Testen (optioneel)

Je hebt Node.js nodig. Voor de browsertest ook Playwright, ffmpeg en openssl.

Test van de backend (doet alsof het Google Drive en Gmail is):

```bash
node tests/code-gs.test.js
```

Browsertest in Chromium met een nep-microfoon en een nagebootste Apps Script-server
(maakt screenshots in `tests/screenshots/`):

```bash
npm install playwright && npx playwright install chromium
```

```bash
node tests/e2e.test.js
```

Lokaal bekijken zonder GitHub (de microfoon werkt op `localhost`):

```bash
python3 -m http.server 8000
```

Open daarna `http://localhost:8000` in Chrome.

## Privacy

Opnames en scripts zijn persoonsgegevens. Ze staan alleen in de Drive van de leerkracht en in
de mail. Verwijder ze na het project: zie [HANDLEIDING.md, stap g](HANDLEIDING.md#g-privacy-opnames-verwijderen-na-het-project).
Deze repository is openbaar: zet hier nooit namen van kinderen in. De adressen in `GMAIL_ONTVANGERS` zijn bewust openbaar (nodig voor de Gmail-knop); de mailadressen voor Apps Script vul je alleen in de Apps Script-editor in.
