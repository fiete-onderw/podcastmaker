# Handleiding Podcaststudio

Deze handleiding is voor jou als leerkracht. Je hebt geen programmeerervaring nodig.
Trek er de eerste keer ongeveer een uur voor uit, inclusief het testen op een Chromebook.

**Inhoud**

- [Zo werkt het](#zo-werkt-het)
- [a. Apps Script-project maken](#a-apps-script-project-maken)
- [b. Publiceren als web-app](#b-publiceren-als-web-app)
- [c. Wat als "Anyone" niet kiesbaar is?](#c-wat-als-anyone-niet-kiesbaar-is)
- [d. URL en code in config.js zetten, GitHub Pages aanzetten](#d-url-en-code-in-configjs-zetten-github-pages-aanzetten)
- [Controlepagina: alles in één keer nakijken](#controlepagina-alles-in-één-keer-nakijken)
- [Tegel, snelkoppeling of link delen](#tegel-snelkoppeling-of-link-delen)
- [Versturen met Gmail](#versturen-met-gmail)
- [Bedieningspaneel: zelf alles aanpassen](#bedieningspaneel-zelf-alles-aanpassen)
- [e. De map delen met Ruben](#e-de-map-delen-met-ruben)
- [f. Testchecklist op een school-Chromebook](#f-testchecklist-op-een-school-chromebook-vóór-de-les)
- [g. Privacy: opnames verwijderen na het project](#g-privacy-opnames-verwijderen-na-het-project)
- [Problemen oplossen](#problemen-oplossen)
- [Achtergrond: hoe de website met Apps Script praat](#achtergrond-hoe-de-website-met-apps-script-praat)

---

## Zo werkt het

```
Chromebook (Chrome)                     Jouw Google-account
┌───────────────────────────┐           ┌──────────────────────────────┐
│ Podcaststudio-website     │  inleveren│ Apps Script-web-app (Code.gs)│
│ (GitHub Pages)            │──────────▶│  • zet audio + script in     │
│ 1 groep kiezen            │           │    Drive: "Podcasts groep 7-8"│
│ 2 script schrijven        │◀──────────│    / <groep> / …             │
│ 3 opnemen (autocue)       │  "gelukt" │  • mailt Gijs en Ruben       │
│ 4 terugluisteren          │           └──────────────────────────────┘
│ 5 inleveren               │
└───────────────────────────┘
   Mislukt het inleveren? Dan krijgen de kinderen meteen twee
   downloadknoppen (opname + script). Er gaat dus geen werk verloren.
```

- **Leerlingen loggen nergens in.** De web-app draait onder jouw account.
- **Opnemen gebeurt helemaal in de browser.** Pas bij "Inleveren" gaat er iets over internet.
- **Het script wordt automatisch bewaard** op de Chromebook (per groep), ook als de klep dichtgaat.

**Wat heb je nodig?**

- Je Google-schoolaccount (voor Apps Script, Drive en Gmail).
- Toegang tot deze GitHub-repository (om `config.js` aan te passen en GitHub Pages aan te zetten).
- Eén Chromebook van school, met een **leerlingaccount** ingelogd, om te testen.

> ⚠️ **Deze GitHub-repository is openbaar.** Alles wat erin staat, kan iedereen lezen.
> Zet de mailadressen voor Apps Script dus **alleen** in de Apps Script-editor (stap a), niet in
> `apps-script/Code.gs` op GitHub. De adressen in `GMAIL_ONTVANGERS` in `config.js` zijn wél openbaar:
> die zijn nodig voor de Gmail-knop. Zet nooit namen van kinderen in `config.js`.

---

## a. Apps Script-project maken

1. Ga naar **https://script.google.com** en log in met je **schoolaccount**.
2. Klik linksboven op **Nieuw project** (*New project*).
3. Klik bovenaan op **Naamloos project** en noem het `Podcaststudio`.
4. Je ziet een bestand `Code.gs` met een paar regels code. **Selecteer alles** (Ctrl+A) en **verwijder** het.
5. Open in deze repository het bestand `apps-script/Code.gs`, kopieer de hele inhoud en plak die in de editor.
6. Vul bovenaan de constanten in (tussen `▼▼▼ VUL HIER JE EIGEN GEGEVENS IN ▼▼▼` en `▲▲▲`):

   | Constante | Wat vul je in? |
   |---|---|
   | `ONTVANGERS` | De mailadressen van Gijs en Ruben, bijvoorbeeld `'gijs@jouwschool.nl'`. Laat de aanhalingstekens en de komma staan. |
   | `MAP_NAAM` | Mag blijven: `'Podcasts groep 7-8'`. |
   | `GELDIGE_GROEPEN` | De groepsnamen. **Precies hetzelfde** als `GROEPEN` in `config.js` (hoofdletters en spaties tellen mee). |
   | `GEDEELDE_CODE` | Verzin een eigen code, bijvoorbeeld `'podcast-zonnebloem-47'`. Dezelfde code komt straks in `config.js`. |

   > **Eerlijk over `GEDEELDE_CODE`:** dit is géén echte beveiliging. De code staat ook in
   > `config.js`, en iedereen kan die lezen via *Paginabron bekijken*. Het houdt alleen
   > robots en toevallige bezoekers tegen die de URL vinden. Wie echt wil, kan bestanden
   > naar je Drive sturen. Daarom controleert de backend ook de groepsnaam, het bestandstype
   > en de grootte (maximaal 25 MB).

7. Klik op het **diskette-icoon** (Opslaan) of druk op Ctrl+S.
8. **Eerste test en toestemming geven:**
   - Kies bovenaan in het keuzemenu naast "Fouten opsporen" de functie **`testInstellingen`**.
   - Klik op **▶ Uitvoeren** (*Run*).
   - Google vraagt om toestemming: klik op **Rechten controleren** (*Review permissions*), kies je schoolaccount.
   - Zie je "Google heeft deze app niet geverifieerd"? Dat is normaal voor je eigen script.
     Klik op **Geavanceerd** (*Advanced*) → **Ga naar Podcaststudio (onveilig)**. (Bij sommige
     schoolaccounts verschijnt dit scherm niet; dan sla je het over.)
   - Klik op **Toestaan** (*Allow*). Het script vraagt toegang tot **Google Drive** (bestanden
     opslaan) en **Gmail versturen** (de mail aan jullie).
   - Onderaan verschijnt het **Uitvoeringslogboek**. Je ziet regels met ✓ of ✗.
     Bij ✗ staat wat je moet aanpassen.
   - Controleer: in je Google Drive staat nu de map **Podcasts groep 7-8**, en Gijs en Ruben
     hebben een **Testmail Podcaststudio** gekregen (kijk ook in de spammap).

---

## b. Publiceren als web-app

1. Klik rechtsboven op **Implementeren** (*Deploy*) → **Nieuwe implementatie** (*New deployment*).
2. Klik op het **tandwieltje** naast "Type selecteren" en kies **Web-app** (*Web app*).
3. Vul in:
   - **Beschrijving:** `Podcaststudio v1`
   - **Uitvoeren als** (*Execute as*): **Ik** (*Me*, met jouw mailadres)
   - **Wie heeft toegang** (*Who has access*): **Iedereen** (*Anyone*)
     — dus niet "Iedereen met een Google-account" en niet "Iedereen binnen [school]".
4. Klik op **Implementeren** (*Deploy*). Vraagt Google nog een keer om toestemming? Doe dan hetzelfde als bij stap a.8.
5. Je ziet de **Web-app-URL**. Die eindigt op **`/exec`**. Klik op **Kopiëren**.
   (Bij schoolaccounts ziet de URL er soms uit als `https://script.google.com/a/macros/jouwschool.nl/s/…/exec`. Dat is goed.)
6. **Test de URL:** plak hem in een nieuw tabblad. Je moet de tekst
   **`Podcaststudio-backend werkt`** zien.
   Zie je een inlogscherm of een foutmelding? Dan staat "Wie heeft toegang" niet op "Iedereen". Zie stap c.

> 💡 **Later Code.gs aanpassen?** Dan moet je een **nieuwe versie** maken, anders draait de oude code door:
> **Implementeren → Implementaties beheren** (*Manage deployments*) → **potloodje** → bij
> **Versie** kies je **Nieuwe versie** → **Implementeren**. De URL blijft dan hetzelfde.
> Kies je per ongeluk "Nieuwe implementatie", dan krijg je een **nieuwe URL** die je opnieuw in `config.js` moet zetten.
> Op de [controlepagina](#controlepagina-alles-in-één-keer-nakijken) zie je welke **backendversie** er draait
> (bovenaan in Code.gs staat `BACKEND_VERSIE`). Zo weet je zeker dat de nieuwste Code.gs actief is.

---

## c. Wat als "Anyone" niet kiesbaar is?

Op sommige scholen heeft de beheerder het delen buiten de school uitgezet. Dan staat
**Iedereen** (*Anyone*) er niet bij. Dit zijn je opties, eerlijk op een rij:

| Optie | Werkt het? | Nadelen |
|---|---|---|
| **1. Vraag de ICT-beheerder** om "Iedereen" toe te staan voor jouw account (of voor de organisatie-eenheid van leerkrachten). Dit zit in de Google Admin-console, meestal bij de deelinstellingen van Drive. | ✅ Ja, daarna werkt alles zoals bedoeld. | Je bent afhankelijk van de beheerder. Leg uit dat leerlingen niet hoeven in te loggen en dat de bestanden privé in jouw Drive blijven. |
| **2. "Iedereen binnen [school]"** kiezen. | ❌ **Nee, niet met deze app.** De website stuurt de opname zonder inloggegevens. Google antwoordt dan met een inlogpagina in plaats van "gelukt". Leerlingen laten inloggen bij een app van derden wordt bij accounts onder 18 juist vaak geblokkeerd. | — |
| **3. Een persoonlijk Gmail-account** gebruiken voor Apps Script. | ⚠️ Technisch wel. | **Niet doen zonder toestemming.** Stemmen en voornamen van kinderen komen dan in een privéaccount, buiten de afspraken die de school met Google heeft. Vraag eerst je privacyfunctionaris of directeur. |
| **4. Versturen met Gmail** (zie [Versturen met Gmail](#versturen-met-gmail)). | ✅ Als leerlingen mogen mailen naar de adressen in `GMAIL_ONTVANGERS`. | Kinderen moeten de opname zelf als bijlage toevoegen (de app legt dat stap voor stap uit). |
| **5. De downloadroute** gebruiken. | ✅ **Werkt altijd.** | Kinderen moeten twee bestanden zelf inleveren, bijvoorbeeld via een opdracht in Google Classroom of een gedeelde Drive-map. |

**Zo zet je de downloadroute aan:** laat in `config.js` zowel `APPS_SCRIPT_URL: "",` als
`GMAIL_ONTVANGERS: [],` leeg.
De knop "Inleveren bij meester" laat de kinderen dan meteen de opname en het script downloaden,
met de uitleg "lever ze in zoals de meester het heeft uitgelegd". Zorg dus dat je die uitleg klaar hebt
(bijvoorbeeld: "upload beide bestanden uit de map Downloads bij de opdracht in Classroom").

---

## d. URL en code in config.js zetten, GitHub Pages aanzetten

### Eerst één keer: de standaardbranch op `main` zetten

De website wordt gemaakt vanaf de branch **`main`**. Pas je `config.js` aan op een andere branch,
dan verandert de website niet. Zet daarom één keer de standaardbranch goed:

1. Klik in de repository op **Settings** → **General**.
2. Bij **Default branch** klik je op het **pijltjes-icoon** (⇄), kies **`main`** en klik op **Update**.
3. Bevestig met **I understand, update the default branch**.

Kijk bij het aanpassen van een bestand altijd even linksboven: daar moet **`main`** staan.

### config.js aanpassen (op github.com)

1. Open de repository op github.com, controleer dat linksboven **`main`** staat, en klik op **`config.js`**.
2. Klik rechtsboven op het **potloodje** (*Edit this file*).
3. Pas aan:
   - `APPS_SCRIPT_URL: "https://script.google.com/macros/s/…/exec",` ← jouw URL uit stap b.5, tussen de aanhalingstekens.
   - `GEDEELDE_CODE: "…",` ← precies dezelfde code als in Code.gs.
   - `GROEPEN: [ … ]` ← dezelfde groepsnamen als `GELDIGE_GROEPEN` in Code.gs.
   - `MAX_MINUTEN` (standaard 10) en `WOORDEN_PER_MINUUT` (standaard 120) mag je laten staan.
4. Let op de **aanhalingstekens en komma's**: elke regel eindigt op een komma, behalve de laatste
   in een lijst. Een vergeten aanhalingsteken = de app start niet. (De app laat dan een melding zien.)
5. Klik op **Commit changes…** → nog een keer **Commit changes**.

### GitHub Pages aanzetten

1. Klik in de repository op **Settings** → links op **Pages**.
2. Bij **Source** kies je **Deploy from a branch**.
3. Bij **Branch** kies je **`main`** en de map **`/ (root)`**. Klik op **Save**.
4. Wacht 1 à 2 minuten en ververs de pagina. Bovenaan verschijnt de link, iets als
   **`https://fiete-onderw.github.io/podcastmaker/`**. Dat is de link voor de kinderen.
5. Na elke wijziging in `config.js` duurt het ongeveer een minuut voordat de site bijgewerkt is.
   Laad de pagina op de Chromebook dan opnieuw met **Ctrl+Shift+R**.

> Tip: maak van de link een korte snelkoppeling in Google Classroom, zodat kinderen niet hoeven te typen.

---

## Controlepagina: alles in één keer nakijken

Zet achter de link van de site **`#controle`**, dus:
**`https://fiete-onderw.github.io/podcastmaker/#controle`**

Klik op **Start de controle**. De pagina kijkt na:

1. **Instellingen in `config.js`:** de groepen, de Apps Script-URL (eindigt op `/exec`, niet de
   `/dev`-testlink), of de code is aangepast, en of een opname van 10 minuten niet te groot wordt.
2. **Deze browser en Chromebook:** kan hij opnemen, in welk formaat (AAC is het beste voor
   telefoons), werkt automatisch bewaren, werkt de reservekopie en blijft het scherm aan.
3. **De verbinding met Apps Script**, via precies dezelfde route als het inleveren:
   - is Apps Script bereikbaar;
   - is `GEDEELDE_CODE` gelijk;
   - zijn de groepen in `config.js` en Code.gs gelijk;
   - zijn de mailadressen ingevuld;
   - is de Drive-map bereikbaar;
   - hoeveel mails kunnen er vandaag nog weg.

Er wordt **niets opgeslagen en geen mail verstuurd**. Met **Test de microfoon** hoor je in
5 seconden of de microfoon geluid opvangt.

- ✓ **In orde**: niets aan doen.
- ! **Let op**: werkt wel, maar lees het even.
- ✗ **Probleem**: eerst oplossen, anders gaat het in de les mis.

> De controlepagina vervangt de testchecklist (stap f) **niet**. Hij controleert de instellingen,
> maar een echte opname met inleveren en de mail kun je alleen zelf testen.

Kinderen zien deze pagina niet, tenzij ze zelf `#controle` achter de link typen. Ze kunnen er niets kapotmaken.

---

## Tegel, snelkoppeling of link delen

De site heeft een eigen icoon: een microfoon met gele en blauwe geluidsgolven.
Alle afbeeldingen staan in de map `afbeeldingen/`.

| Waar | Wat gebruik je? |
|---|---|
| **Tegel in een schoolportaal of startpagina** | Link: `https://fiete-onderw.github.io/podcastmaker/`. Vraagt het portaal om een afbeelding, upload dan **`tegel.png`** (met de naam erop) of **`icoon-512.png`** (alleen het icoon). Je downloadt ze hier: [tegel.png](https://fiete-onderw.github.io/podcastmaker/afbeeldingen/tegel.png) · [icoon-512.png](https://fiete-onderw.github.io/podcastmaker/afbeeldingen/icoon-512.png). Haalt het portaal zelf een icoon op, dan vindt het het icoon van de site vanzelf. |
| **Snelkoppeling op de Chromebook-plank** | Open de site in Chrome → menu **⋮** → **Opslaan en delen** (soms *Casten, opslaan en delen*) → **Snelkoppeling maken…** → **Maken**. Laat "Openen als venster" **uit**: dan blijft de adresbalk zichtbaar, en die heb je nodig als de microfoon geblokkeerd is. Klik daarna met rechts op het icoon → **Vastzetten op plank**. De menunamen kunnen per Chrome-versie iets verschillen. |
| **Link delen in Classroom, Teams of WhatsApp** | Plak gewoon de link. Apps die linkvoorbeelden tonen, laten dan `deelafbeelding.jpg` zien (1200 × 630, 66 kB). Of en hoe het voorbeeld verschijnt, bepaalt de app zelf. Na een wijziging kan een oud voorbeeld nog een tijd blijven staan. |
| **Op alle leerling-Chromebooks tegelijk** | Vraag de ICT-beheerder om de link als bladwijzer of app-snelkoppeling uit te rollen via de Google Admin-console. |

Wil je het icoon veranderen? Pas `afbeeldingen/icoon.svg` aan en maak de PNG's opnieuw met
`node afbeeldingen/maak-afbeeldingen.js` (zie de uitleg bovenin dat bestand).

---

## Bedieningspaneel: zelf alles aanpassen

Open **`https://fiete-onderw.github.io/podcastmaker/beheer.html`**. Daar kun jij, of iemand die je helpt,
de Podcaststudio aanpassen zonder code te kennen.

**Wat kun je aanpassen?**

| Onderdeel | Wat |
|---|---|
| Inleveren | Apps Script-URL, gedeelde code, Gmail-adressen, wachttijd |
| Groepen | De groepsnamen (één per regel) |
| Opnemen | Maximale duur, waarschuwing, aftellen, stiltewaarschuwing, geluidskwaliteit |
| Script en autocue | Woorden per minuut, standaard lettergrootte, scrollsnelheid, automatisch scrollen aan/uit |
| Namen | Naam van de leerkrachten, en hoe kinderen ze noemen ("de meester", "de juf") |
| Kleuren | Hoofdkleur, achtergrond, autocue en de zes sprekerkleuren. Het paneel controleert of alles goed leesbaar blijft. |
| Teksten | **Alle** vaste teksten op alle schermen (koppen, uitleg, knoppen, het voorbeeldscript), plus de tekst van de Gmail-mail |

**Niet** in het paneel: de foutmeldingen in de app (alleen de aanspreekvorm "de meester" past zich aan), en de
instellingen van Apps Script (`Code.gs`). Die pas je aan in de Apps Script-editor.

**Zo werkt het:**

1. **Pas aan.** Een rood ✗ betekent: zo kan het niet. Je kunt dan niet opslaan. Een oranje ! betekent: het kan,
   maar kijk even.
2. **Voorbeeld bekijken.** De site opent met jouw wijzigingen, **alleen op die computer**. De kinderen merken niets.
   Je wijzigingen blijven op die computer bewaard, ook als je het tabblad sluit.
3. **Opslaan.** Er zijn twee manieren:
   - **Opslaan op GitHub**: met één klik, als je een GitHub-sleutel hebt (zie hieronder).
   - **Download config.js**: open `config.js` op github.com (branch `main`) → potloodje → alles vervangen
     door de inhoud van het gedownloade bestand → *Commit changes*.

   Na een paar minuten (soms tot 10) zien alle Chromebooks de wijzigingen. Herlaad met **Ctrl+Shift+R** en
   kijk na met de [controlepagina](#controlepagina-alles-in-één-keer-nakijken).

### Een GitHub-sleutel (token) maken: voor jezelf

1. Ga op github.com naar je profielfoto → **Settings** → helemaal onderaan **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Naam:** `Podcaststudio-paneel`. **Expiration:** bijvoorbeeld 90 dagen.
3. **Repository access:** *Only select repositories* → kies **podcastmaker**.
4. **Permissions** → **Repository permissions** → **Contents** → **Read and write**. Verder niets.
5. Klik op **Generate token** en kopieer de sleutel. Je ziet hem maar één keer.
6. Plak hem in het bedieningspaneel bij "GitHub-sleutel".

**Ga zorgvuldig met de sleutel om:** het is een wachtwoord voor je repository. Stuur hem nooit via WhatsApp of
mail en zet hem nergens in een bestand. Het paneel stuurt de sleutel alleen naar GitHub. Het onthoudt hem
alleen als je dat aanvinkt, en dan alleen tot je het tabblad sluit. Ben je klaar met het project? Verwijder de
sleutel dan op dezelfde plek in GitHub.

### Een klasgenoot laten helpen

Een klasgenoot kan altijd het paneel openen, aanpassen, het voorbeeld bekijken en **config.js downloaden**.
Die stuurt dat bestand dan naar jou, en jij zet het op GitHub. Dit is de veiligste manier.

Wil je dat een klasgenoot zelf kan opslaan, dan wordt het lastiger. Eerlijk gezegd:

- Je moet de klasgenoot eerst toevoegen als *collaborator*: repository → **Settings** → **Collaborators** → **Add people**.
- Een *fine-grained token* van een klasgenoot werkt volgens GitHub **niet** op een repository van iemand anders
  (alleen op eigen repositories of die van een organisatie). De klasgenoot heeft dan een *classic token* nodig met het
  vinkje **public_repo**. Zo'n sleutel geeft wel schrijfrechten op **alle** openbare repositories waar die klasgenoot
  bij kan. Kies dus een korte geldigheid (7 dagen) en verwijder de sleutel daarna.
- Alternatief: zet de repository in een GitHub-**organisatie** en maak de klasgenoot lid. Dan kan die wel een
  fine-grained token maken voor alleen deze repository.

**Wie kan het paneel zien?** Iedereen die het adres kent, ook kinderen. Zonder GitHub-sleutel kan niemand iets
veranderen aan de echte site. Een voorbeeld en een download blijven op die ene computer.

---

## Versturen met Gmail

Met deze route sturen de kinderen hun podcast zelf op met Gmail, vanuit hun eigen schoolaccount.
De adressen staan in `config.js`:

```js
GMAIL_ONTVANGERS: ["r.zegers1@student.han.nl", "GSC.fieten@student.han.nl"],
```

**Wanneer zien de kinderen deze route?**

| `APPS_SCRIPT_URL` | `GMAIL_ONTVANGERS` | Wat gebeurt er bij "Inleveren bij meester"? |
|---|---|---|
| leeg | ingevuld | **Gmail is de manier van inleveren** (zo staat het nu). |
| ingevuld | ingevuld | Inleveren via Apps Script. Mislukt dat, dan verschijnt de knop **"Verstuur het met Gmail"**. |
| ingevuld | leeg `[]` | Alleen Apps Script; mislukt het, dan downloadknoppen. |
| leeg | leeg `[]` | Alleen downloaden. |

**Zo gaat het voor de kinderen**, in drie stappen op het scherm:

1. **Download de opname** (en het script). Pas daarna werkt de knop "Open Gmail".
2. **Open Gmail.** Er opent een nieuw tabblad met een klaargezette mail:
   - **aan:** de adressen hierboven;
   - **onderwerp:** "Podcast ingeleverd: <groep> – <titel>";
   - **tekst:** groep, titel, duur en het script. Is het script heel lang, dan staat er alleen dat het in de bijlage zit.
3. **Bijlage toevoegen en verzenden:** paperclip 📎 → Downloads → de opname en het script kiezen → Openen → Verzenden.
   Daarna klikken ze op **"We hebben de mail verstuurd"**.

**Eerlijk over de beperkingen:**

- **De opname kan niet automatisch mee.** Een link naar Gmail kan wel de adressen, het onderwerp en
  de tekst invullen, maar geen bijlage toevoegen. Dat staat geen enkele browser toe. De kinderen
  doen dat dus zelf met de paperclip. Oefen het één keer klassikaal.
- **De app kan niet zien of de mail echt is verstuurd.** "We hebben de mail verstuurd" is wat de kinderen zeggen.
  Kijk in je inbox of de mail mét bijlage binnenkomt.
- **Mogen leerlingen mailen naar buiten de school?** Op veel basisscholen kunnen leerlingaccounts
  alleen binnen de school mailen, of hebben ze helemaal geen Gmail. Dan komt een mail naar
  `@student.han.nl` niet aan: je ziet dan een foutmelding in Gmail, of later een "niet bezorgd"-mail.
  **Test dit met een leerlingaccount** (zie de checklist in stap f) en vraag het anders aan de ICT-beheerder.
- **Privacy:** de opnames komen zo in mailboxen buiten de school (HAN). Er blijft ook een kopie in de map
  **Verzonden** van elk leerlingaccount. Vraag de school of dit mag, en ruim het na het project op (stap g).
- **De adressen zijn openbaar.** Iedereen kan `config.js` lezen, dus ook robots die adressen verzamelen
  voor spam. Wil je dat niet, gebruik dan Apps Script en zet `GMAIL_ONTVANGERS: []`.

---

## e. De map delen met Ruben

De bestanden staan in **jouw** Drive en zijn privé. Ruben kan ze pas openen als je de hoofdmap deelt.
Nieuwe bestanden in een gedeelde map worden vanzelf ook gedeeld.

1. Open **Google Drive**.
2. Klik met de rechtermuisknop op de map **Podcasts groep 7-8** → **Delen** → **Delen**.
3. Typ het mailadres van Ruben.
4. Kies de rol:
   - **Lezer** als Ruben alleen hoeft te luisteren;
   - **Bewerker** als Ruben ook bestanden moet kunnen verwijderen of verplaatsen.
5. Klik op **Verzenden**.
6. Controleer bij **Algemene toegang** dat er **Beperkt** staat (alleen mensen die zijn toegevoegd). **Niet** "Iedereen met de link".

---

## f. Testchecklist op een school-Chromebook (vóór de les!)

Test op een **Chromebook van school**, op het **schoolnetwerk**, en ingelogd met een
**leerlingaccount** (of een testleerling). Leerlingaccounts hebben vaak andere regels dan
leerkrachtaccounts; een test met jouw eigen account zegt dus niet alles.

- [ ] **De pagina laadt** op het schoolnetwerk (de link uit stap d). Geen melding van het schoolfilter.
- [ ] **De controlepagina** (`…/podcastmaker/#controle`) geeft **geen ✗ Problemen**, en
      "Test de microfoon" geeft ✓.
- [ ] **Kies een groep en een titel**, schrijf een kort script met twee sprekers. Zie je de woorden-teller, de geschatte spreektijd en de gekleurde sprekers?
- [ ] **Herlaad de pagina** (F5). Staat het script er nog? (Groep kiezen → "teruggevonden".)
- [ ] Klik op **Klaar, naar opnemen**. **Verschijnt de vraag om de microfoon te gebruiken?** Klik op Toestaan.
- [ ] **De geluidsmeter beweegt** als je praat, en er staat "✓ De microfoon werkt!".
- [ ] **Neem 30 seconden op met een pauze:** ● Opnemen → praat 10 tellen → ⏸ Pauze → wacht 10 tellen (de timer moet stilstaan) → ▶ Verder → praat 10 tellen → ■ Stop.
- [ ] **Terugluisteren:** hoor je alles, ook het stuk na de pauze? Duurt het ongeveer 20 seconden (de pauze zit er niet in)?
- [ ] **Inleveren:** klik op "Inleveren bij meester". Zie je **"Gelukt!"**?
- [ ] **De mail komt aan** bij Gijs **en** bij Ruben (kijk ook in de spammap). Staat het script in de mail?
- [ ] **Het bestand speelt af:** open de link "Luisteren" uit de mail, op de computer **én op een telefoon**.
      Speelt Drive het niet af in het voorbeeld? Download het bestand en open het in Chrome.
- [ ] **Ruben kan de map openen** (met het eigen account van Ruben).
- [ ] **Versturen met Gmail werkt** (als `GMAIL_ONTVANGERS` is ingevuld), **met een leerlingaccount**:
  1. Neem een korte opname op en klik op "Inleveren bij meester" (of, als Apps Script aan staat: zet de wifi
     uit bij het inleveren en klik op "Verstuur het met Gmail").
  2. Download de opname, klik op "Open Gmail". Staan de adressen, het onderwerp en de tekst goed?
  3. Voeg de opname toe met de paperclip en verstuur.
  4. Komt de mail **met bijlage** aan op beide adressen? Speelt de opname af? Geen "niet bezorgd"-mail?
- [ ] **De downloadroute werkt:**
  1. Neem een korte opname op.
  2. Zet de **wifi uit** (rechtsonder op de Chromebook) en klik op "Inleveren bij meester".
  3. Je moet "Oeps, het inleveren is niet gelukt" zien met **twee downloadknoppen**.
  4. Klik op beide. Open de map **Bestanden → Downloads**: speelt de opname af en staat het script in het .txt-bestand?
  5. Zet de wifi weer aan en klik op "Probeer nog een keer in te leveren". Nu moet het lukken.
- [ ] **De reservekopie werkt:** neem 10 seconden op en **sluit het tabblad tijdens het opnemen**
      (Chrome vraagt of je de pagina wilt verlaten: kies Verlaten). Open de link opnieuw. Zie je
      **"Opname gevonden die nog niet is ingeleverd"**? Klik op **Terugzetten**, luister, en klik
      daarna op Weggooien of lever hem in.
- [ ] *(Aanrader)* **Eén lange opname van 10 minuten**: komt de waarschuwing na 9 minuten, stopt de
      opname vanzelf na 10 minuten, blijft het scherm al die tijd aan, en lukt het inleveren van zo'n
      groot bestand (±5 MB)? Staat er na het inleveren "✓ Gecontroleerd: de opname is compleet aangekomen"?

Lukt iets niet? Kijk bij [Problemen oplossen](#problemen-oplossen).

---

## g. Privacy: opnames verwijderen na het project

Opnames van stemmen en scripts met voornamen zijn **persoonsgegevens** (AVG).
Bewaar ze niet langer dan nodig en deel ze niet buiten de school zonder toestemming van ouders.

**Waar staan gegevens?**

| Waar | Wat | Hoe verwijderen |
|---|---|---|
| Jouw Google Drive | Audio + script (.txt) per groep | Verwijder de map **Podcasts groep 7-8** en leeg daarna de **Prullenbak** van Drive (anders blijven ze daar nog 30 dagen). |
| Mailboxen van Gijs en Ruben | Het volledige script + links (Apps Script), of de opname als bijlage (Gmail-route) | Verwijder de mails "Podcast ingeleverd: …". |
| Gmail van de leerlingen (alleen bij de Gmail-route) | Een kopie van de verstuurde mail **met de opname**, in de map **Verzonden** | Laat de kinderen die mail verwijderen (en de Prullenbak legen), of vraag de ICT-beheerder. |
| De Chromebooks | Het script per groep (browsergeheugen) en eventuele downloads | Per groep: op het scriptscherm **Script wissen**. Of in Chrome: Instellingen → Privacy → Browsegegevens wissen. Verwijder bestanden uit **Downloads**. |
| De Chromebooks | **Reservekopie** van opnames die nog niet zijn ingeleverd (browsergeheugen) | Wordt vanzelf gewist zodra de opname is ingeleverd of weggegooid. Staat er op het startscherm nog "Opname gevonden…"? Klik op **Weggooien**. Of wis de browsegegevens. |
| Apps Script | Logboek met bestandsnamen (groep + titel) | Wordt door Google na een tijd vanzelf opgeschoond. |

**Zet daarna de web-app uit**, zodat de URL niet meer werkt:
script.google.com → project Podcaststudio → **Implementeren → Implementaties beheren** →
selecteer de implementatie → **Archiveren** (*Archive*).

> Twijfel je of dit binnen de privacyafspraken van jullie school valt? Vraag het je
> privacyfunctionaris (FG). Meestal zijn afspraken over Google Workspace voor Onderwijs
> al geregeld, maar dat verschilt per school.

---

## Problemen oplossen

| Wat zie je? | Waarschijnlijke oorzaak | Wat doe je? |
|---|---|---|
| De pagina laadt niet op school, wel thuis. | Het schoolfilter blokkeert `github.io`. | Vraag de ICT-beheerder om `fiete-onderw.github.io` toe te staan. |
| "De Chromebook mag de microfoon niet gebruiken" en er verschijnt **nooit** een vraag. | De beheerder heeft de microfoon voor websites geblokkeerd. | Vraag de beheerder om de site toe te voegen aan het Chrome-beleid **AudioCaptureAllowedUrls**. |
| "De Chromebook mag de microfoon niet gebruiken" na per ongeluk "Blokkeren". | Een kind heeft op Blokkeren geklikt. | Klik links in de adresbalk op het **slotje / instellingen-icoon** → Microfoon → **Toestaan** → pagina herladen. |
| "We kunnen geen microfoon vinden". | Koptelefoon half ingeplugd, of geen microfoon. | Koptelefoon eruit of er goed in, dan "Probeer het opnieuw". |
| Geluidsmeter beweegt niet. | Verkeerde microfoon gekozen, of microfoon gedempt. | ChromeOS: rechtsonder op de klok → pijltje bij volume → kies de interne microfoon. |
| Gmail: "Uw bericht is niet bezorgd" of een foutmelding bij Verzenden. | Leerlingaccounts mogen niet mailen naar buiten de school. | Vraag de ICT-beheerder om dat toe te staan voor deze adressen, of gebruik Apps Script / de downloadroute. |
| Gmail opent niet, of vraagt om in te loggen. | Gmail staat uit voor leerlingen, of het kind is niet ingelogd in Chrome. | Inloggen met het schoolaccount; staat Gmail uit, gebruik dan Apps Script of de downloadroute. |
| Gmail: de bijlage ontbreekt in de mail. | De paperclip-stap is overgeslagen. | Laat de groep de mail opnieuw versturen met de opname uit Downloads (stap 3 op het scherm). |
| Inleveren: "Voor de meester: Geen verbinding met Apps Script…". | Geen internet, schoolfilter blokkeert `script.google.com` of `script.googleusercontent.com`, verkeerde URL, of toegang niet op "Iedereen". | Open de /exec-URL op de Chromebook: zie je "Podcaststudio-backend werkt"? Zo niet: zie stap b en c. |
| Inleveren: "Apps Script meldt: De code klopt niet". | `GEDEELDE_CODE` verschilt tussen `config.js` en Code.gs. | Maak ze precies gelijk. Na een wijziging in Code.gs: **nieuwe versie** implementeren (stap b, tip). |
| Inleveren: "Apps Script meldt: Onbekende groep". | `GROEPEN` en `GELDIGE_GROEPEN` verschillen. | Maak ze precies gelijk (en nieuwe versie implementeren). |
| "Gelukt", maar geen mail. | Mailadressen niet ingevuld, of het dagelijkse mailquotum is op. | Voer `testInstellingen` uit in Apps Script en lees het logboek. Kijk bij **Uitvoeringen** (*Executions*) voor fouten. |
| Tijdens het opnemen: "We horen bijna niets". | De microfoon hoort al 8 seconden niets: gedempt, verkeerde microfoon, of kinderen praten te zacht. | Kijk of de groene balk beweegt. ChromeOS: klok rechtsonder → pijltje bij het volume → kies de interne microfoon. |
| Op het startscherm: "Opname gevonden die nog niet is ingeleverd". | De pagina ging dicht vóór het inleveren (crash, herladen, klep dicht). | Klik op **Terugzetten** en lever hem in, of op **Weggooien** als hij niet meer nodig is. |
| Inleveren: "De opname is niet compleet aangekomen" of "beschadigd aangekomen". | De verbinding haperde tijdens het uploaden. Apps Script heeft het onvolledige bestand geweigerd. | Klik op "Probeer nog een keer in te leveren". |
| De app zegt "nog niet goed ingesteld". | Tikfout in `config.js` (aanhalingsteken of komma). | Vergelijk met de originele `config.js` in de geschiedenis van GitHub. |

---

## Achtergrond: hoe de website met Apps Script praat

Dit hoef je niet te begrijpen om de app te gebruiken, maar het helpt bij problemen.

- De website staat op `github.io`, Apps Script op `script.google.com`. Dat zijn twee verschillende
  domeinen. Browsers zijn daar streng in (**CORS**).
- De website stuurt de opname met `fetch` als **POST** met `Content-Type: text/plain;charset=utf-8`
  en JSON als tekst erin. Zo'n verzoek telt als een **"eenvoudig verzoek"**: de browser stuurt het
  meteen, zonder eerst een controleverzoek (een **preflight**, methode OPTIONS). Met
  `application/json` zou de browser wél eerst een preflight sturen, en daar kan Apps Script niet op
  antwoorden. Dan mislukt alles. Daarom dus `text/plain`.
- Om dezelfde reden gebruikt de app geen voortgangsbalk tijdens het uploaden: een
  voortgangsluisteraar zorgt in de browser óók voor een preflight. De kinderen zien een draaiend rondje.
- Apps Script leest de tekst in `doPost(e)` via `e.postData.contents` en antwoordt met
  `ContentService` (JSON). Google stuurt dat antwoord via een doorverwijzing (302) naar
  `script.googleusercontent.com`; dat staat ook in de documentatie van Google
  ("Content Service → Redirects"). De browser volgt die doorverwijzing vanzelf en leest daar `{ "ok": true }`.
- De website stuurt **geen cookies of inloggegevens** mee (`credentials: "omit"`). Daardoor maakt
  het niet uit met welk Google-account de leerling in Chrome is ingelogd.
- De pagina heeft een **Content-Security-Policy**: ze mag alleen verbinding maken met
  `script.google.com` en `*.googleusercontent.com`, en laadt niets van andere websites (geen fonts,
  geen trackers, geen libraries).

- **Compleet aangekomen?** De website stuurt ook het aantal bytes en een SHA-256-"vingerafdruk"
  van de opname mee. Apps Script rekent die na. Klopt er ook maar één byte niet, dan weigert
  Apps Script het bestand en kunnen de kinderen het opnieuw proberen.
- **Geen dubbele bestanden.** Elke opname heeft een eigen nummer (`inleverId`). Komt het antwoord
  van Apps Script niet aan terwijl de opname wél is opgeslagen, en proberen de kinderen het
  opnieuw? Dan herkent Apps Script het nummer en slaat het niets dubbel op en mailt het niet nog eens.
- **Reservekopie.** Tijdens het opnemen bewaart de browser elke seconde een stukje audio
  (IndexedDB). Sluit de pagina onverwacht, dan kan de opname worden teruggezet.

**Wat is wel en niet getest?** Dit patroon wordt veel gebruikt, en in de automatische test
(`tests/e2e.test.js`) is het nagebootst met een nep-Apps Script-server die zich gedraagt zoals
Google: 302-doorverwijzing met CORS-header. Die server draait de échte `Code.gs`, met een
nagebootste Drive en Gmail. Die test bevestigt dat de browser **geen preflight**
stuurt, de doorverwijzing volgt en het antwoord kan lezen. Of de échte Google-servers vandaag
precies zo reageren, kon niet in de cloud worden getest. **Dat controleer je met de testchecklist
(stap f) op school.** Werkt het daar niet, dan is de downloadroute altijd beschikbaar.
