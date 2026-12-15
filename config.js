// =====================================================================
//  PODCASTSTUDIO – INSTELLINGEN
//  Dit is het enige bestand dat je (meestal) hoeft aan te passen.
//  Zoek naar "VUL IN" en "PAS AAN". Bewaar daarna en zet het op GitHub.
// =====================================================================

// Let op: alles in dit bestand is zichtbaar voor iedereen die de
// paginabron bekijkt (Ctrl+U in Chrome). Zet hier dus NOOIT wachtwoorden
// of namen van kinderen in.

const CONFIG = {
  // -------------------------------------------------------------------
  // ▼▼▼ VUL IN: de web-app-URL van Apps Script (eindigt op /exec) ▼▼▼
  // Laat je dit leeg (""), dan werkt de app in "alleen downloaden"-stand:
  // kinderen downloaden hun opname en script en leveren die zelf in.
  // -------------------------------------------------------------------
  APPS_SCRIPT_URL: "",

  // -------------------------------------------------------------------
  // ▼▼▼ VUL IN: dezelfde code als GEDEELDE_CODE in apps-script/Code.gs ▼▼▼
  // Dit is GEEN echte beveiliging (iedereen kan het in de paginabron
  // lezen). Het houdt alleen toevallige bezoekers en robots tegen.
  // -------------------------------------------------------------------
  GEDEELDE_CODE: "verander-mij-podcast-2026",

  // -------------------------------------------------------------------
  // ▼▼▼ PAS AAN: versturen met Gmail ▼▼▼
  // De kinderen krijgen een kant-en-klare mail in Gmail, met deze adressen
  // erin. De opname voegen ze zelf toe met de paperclip (een link naar
  // Gmail kan geen bijlage meesturen).
  //  - Is APPS_SCRIPT_URL leeg? Dan is Gmail de manier van inleveren.
  //  - Is APPS_SCRIPT_URL ingevuld? Dan is Gmail de reserve als
  //    inleveren via Apps Script mislukt.
  // Let op: deze adressen zijn openbaar (iedereen kan config.js lezen).
  // Lege lijst [] = geen Gmail-knop.
  // -------------------------------------------------------------------
  GMAIL_ONTVANGERS: ["r.zegers1@student.han.nl", "GSC.fieten@student.han.nl"],

  // -------------------------------------------------------------------
  // ▼▼▼ PAS AAN: de namen van de groepjes ▼▼▼
  // Alleen groepsnamen, GEEN namen van kinderen.
  // Moet precies hetzelfde zijn als GELDIGE_GROEPEN in Code.gs.
  // -------------------------------------------------------------------
  GROEPEN: [
    "Groepje 1",
    "Groepje 2",
    "Groepje 3",
    "Groepje 4",
    "Groepje 5",
    "Groepje 6",
    "Groepje 7",
    "Groepje 8"
  ],

  // ▼▼▼ PAS AAN (mag): hoe lang een opname maximaal mag duren ▼▼▼
  MAX_MINUTEN: 10,

  // ▼▼▼ PAS AAN (mag): hoeveel woorden kinderen ongeveer per minuut
  // voorlezen. Dit gebruiken we alleen voor de GESCHATTE spreektijd.
  WOORDEN_PER_MINUUT: 120,

  // Hoeveel minuten vóór het einde de waarschuwing verschijnt.
  WAARSCHUWING_MINUTEN_VOOR_EINDE: 1,

  // Na hoeveel seconden stilte tijdens het opnemen de waarschuwing
  // "We horen bijna niets" verschijnt.
  STILTE_WAARSCHUWING_SECONDEN: 8,

  // Aftellen (3, 2, 1) voordat de opname echt begint. 0 = niet aftellen.
  AFTELLEN_SECONDEN: 3,

  // Hoe de leerkrachten in de app heten.
  LEERKRACHTEN: "meester Gijs en meester Ruben",

  // Kwaliteit van de opname in bits per seconde. 64000 is prima voor
  // spraak: 10 minuten is dan ongeveer 5 MB.
  AUDIO_BITS_PER_SECONDE: 64000,

  // Hoe lang (in seconden) we wachten op Apps Script voordat we het
  // inleveren als mislukt beschouwen.
  UPLOAD_TIMEOUT_SECONDEN: 180,

  // Hoe de kinderen de leerkracht noemen in meldingen ("Vraag de meester").
  LEERKRACHT_AANSPREEKVORM: "de meester",

  // Autocue: standaard lettergrootte (20 t/m 80), scrollsnelheid (1 t/m 10)
  // en of automatisch scrollen standaard aan staat (true of false).
  LETTERGROOTTE: 36,
  SCROLLSNELHEID: 3,
  AUTOSCROLL_AAN: false,

  // Kleuren (als #rrggbb). Sprekers: de kleuren van de sprekers in de autocue,
  // in de volgorde waarin ze voor het eerst praten.
  KLEUREN: {
    hoofdkleur: "#4b2fd0",
    achtergrond: "#f4f2fb",
    autocue: "#14161f",
    sprekers: ["#ffd966", "#7fd8ff", "#ffa3cf", "#9feb9f", "#ffbd80", "#cdbfff"]
  },

  // Eigen teksten op de schermen. Leeg = de standaardtekst.
  // Gemakkelijker: pas teksten aan in het bedieningspaneel (beheer.html).
  TEKSTEN: {}
};
