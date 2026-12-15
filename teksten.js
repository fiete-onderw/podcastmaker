// =====================================================================
//  PODCASTSTUDIO – teksten.js
//  Hier hoef je normaal NIETS aan te veranderen. Teksten pas je aan in
//  het bedieningspaneel (beheer.html) of in config.js bij TEKSTEN.
//
//  1. STANDAARD_TEKSTEN: teksten die de app zelf in elkaar zet (zoals de
//     mail). Staat er in config.js bij TEKSTEN een eigen versie, dan
//     gebruikt de app die.
//  2. TEKST_PLEKKEN: waar elke tekst op het scherm staat. Het
//     bedieningspaneel gebruikt dit om de teksten netjes te groeperen.
//     De standaardtekst van vaste teksten staat in index.html
//     (elementen met data-tekst="…").
// =====================================================================

const STANDAARD_TEKSTEN = {
  "gelukt-kop": "Gelukt! Jullie podcast is ingeleverd.",
  "gmail-intro": "Zo komt jullie podcast bij de meester. Doe de stappen één voor één.",
  "gmail-intro-reserve": "Geen zorgen: zo komt jullie podcast toch bij de meester. Doe de stappen één voor één.",
  "gmail-gelukt-kop": "Goed gedaan! Jullie mail is verstuurd.",
  "mail-onderwerp": "Podcast ingeleverd:",
  "mail-aanhef": "Hallo meester,",
  "mail-intro": "Hier is onze podcast!",
  "mail-groet": "Groetjes van"
};

// [scherm, omschrijving] per tekst. De volgorde is de volgorde in het paneel.
const TEKST_PLEKKEN = {
  "sitenaam": ["Overal", "Naam van de site (linksboven en in het tabblad)"],
  "stap-start": ["Overal", "Stappenbalk: stap 1"],
  "stap-script": ["Overal", "Stappenbalk: stap 2"],
  "stap-opnemen": ["Overal", "Stappenbalk: stap 3"],
  "stap-luisteren": ["Overal", "Stappenbalk: stap 4"],
  "stap-inleveren": ["Overal", "Stappenbalk: stap 5"],
  "bevestig-nee": ["Overal", "Knop 'Nee' in een 'Weet je het zeker?'-venster"],

  "start-kop": ["1. Start", "Grote kop"],
  "start-intro": ["1. Start", "Uitleg onder de kop"],
  "groep-label": ["1. Start", "Vraag boven de groepenlijst"],
  "groep-kies": ["1. Start", "Eerste regel in de groepenlijst"],
  "titel-label": ["1. Start", "Vraag boven het titelvak"],
  "titel-voorbeeld": ["1. Start", "Grijze voorbeeldtekst in het titelvak"],
  "knop-naar-script": ["1. Start", "Knop naar het script"],
  "herstel-kop": ["1. Start", "Kop als er een opname is teruggevonden"],
  "herstel-uitleg": ["1. Start", "Uitleg bij een teruggevonden opname"],

  "script-kop": ["2. Script", "Grote kop"],
  "uitleg-kop": ["2. Script", "Kop van het uitlegvak"],
  "uitleg-tekst": ["2. Script", "Uitleg hoe je het script schrijft"],
  "voorbeeld-kop": ["2. Script", "Woord boven het voorbeeld"],
  "voorbeeld-script": ["2. Script", "Het voorbeeldscript (Naam: tekst, één regel per spreker)"],
  "uitleg-kleur": ["2. Script", "Zin onder het voorbeeld"],
  "script-label": ["2. Script", "Kop boven het schrijfvak"],
  "script-voorbeeld": ["2. Script", "Grijze voorbeeldtekst in het lege schrijfvak"],
  "knop-terug-start": ["2. Script", "Knop terug"],
  "knop-script-wissen": ["2. Script", "Knop script wissen"],
  "knop-naar-opnemen": ["2. Script", "Knop naar opnemen"],

  "knop-opnemen": ["3. Opnemen", "Knop opnemen"],
  "knop-stop": ["3. Opnemen", "Knop stop"],
  "meter-label": ["3. Opnemen", "Woord voor de geluidsmeter"],
  "stilte-melding": ["3. Opnemen", "Waarschuwing als de microfoon niets hoort"],
  "knop-mic-opnieuw": ["3. Opnemen", "Knop bij een microfoonfout"],
  "label-letters": ["3. Opnemen", "Woord voor de letterknoppen"],
  "knop-kleiner": ["3. Opnemen", "Knop letters kleiner"],
  "knop-groter": ["3. Opnemen", "Knop letters groter"],
  "autoscroll-label": ["3. Opnemen", "Vinkje automatisch scrollen"],
  "snelheid-label": ["3. Opnemen", "Woord voor de snelheidsschuif"],
  "scroll-uitleg": ["3. Opnemen", "Uitleg naast de snelheidsschuif"],
  "knop-terug-script": ["3. Opnemen", "Knop terug naar het script"],

  "luister-kop": ["4. Luisteren", "Grote kop"],
  "luister-tip": ["4. Luisteren", "Tip onder de speler"],
  "knop-opnieuw": ["4. Luisteren", "Knop opnieuw opnemen"],
  "knop-inleveren": ["4. Luisteren", "Knop inleveren"],
  "downloads-zekerheid": ["4. Luisteren", "Woorden voor de kleine downloadlinks"],
  "klein-download-audio": ["4. Luisteren", "Kleine link: opname downloaden"],
  "klein-download-script": ["4. Luisteren", "Kleine link: script downloaden"],

  "bezig-kop": ["5. Inleveren", "Tekst tijdens het inleveren"],
  "bezig-uitleg": ["5. Inleveren", "Uitleg tijdens het inleveren"],
  "gelukt-kop": ["5. Inleveren", "Kop als het inleveren gelukt is"],
  "gelukt-afsluiting": ["5. Inleveren", "Laatste zin als het gelukt is"],
  "download-audio": ["5. Inleveren", "Grote downloadknop opname (als inleveren mislukt)"],
  "download-script": ["5. Inleveren", "Grote downloadknop script (als inleveren mislukt)"],
  "knop-naar-gmail": ["5. Inleveren", "Knop: toch versturen met Gmail"],
  "knop-opnieuw-inleveren": ["5. Inleveren", "Knop nog een keer proberen"],
  "knop-terug-luisteren": ["5. Inleveren", "Knop terug naar luisteren"],
  "knop-naar-begin": ["5. Inleveren", "Knop terug naar het begin"],

  "gmail-kop": ["5. Gmail", "Kop van de Gmail-stappen"],
  "gmail-intro": ["5. Gmail", "Uitleg boven de stappen"],
  "gmail-intro-reserve": ["5. Gmail", "Uitleg als Apps Script mislukte"],
  "gmail-stap-1": ["5. Gmail", "Stap 1"],
  "gmail-download-audio": ["5. Gmail", "Knop opname downloaden"],
  "gmail-download-script": ["5. Gmail", "Knop script downloaden"],
  "gmail-stap-2": ["5. Gmail", "Stap 2"],
  "gmail-stap-2-uitleg": ["5. Gmail", "Uitleg bij stap 2"],
  "gmail-openen": ["5. Gmail", "Knop Gmail openen"],
  "gmail-eerst": ["5. Gmail", "Tip als de opname nog niet gedownload is"],
  "gmail-stap-3": ["5. Gmail", "Stap 3"],
  "gmail-uitleg-1": ["5. Gmail", "Stap 3, regel 1 (paperclip)"],
  "gmail-uitleg-2": ["5. Gmail", "Stap 3, regel 2 (Downloads)"],
  "gmail-uitleg-4": ["5. Gmail", "Stap 3, laatste regel (verzenden)"],
  "gmail-klaar": ["5. Gmail", "Knop 'we hebben de mail verstuurd'"],
  "gmail-gelukt-kop": ["5. Gmail", "Kop als de mail verstuurd is"],

  "mail-onderwerp": ["De mail", "Begin van het onderwerp (daarna komen groep en titel)"],
  "mail-aanhef": ["De mail", "Eerste regel van de mail"],
  "mail-intro": ["De mail", "Tweede regel van de mail"],
  "mail-groet": ["De mail", "Groet (daarna komt de groepsnaam)"],

  "knop-controle-start": ["Controlepagina", "Knop controle starten"],
  "knop-controle-microfoon": ["Controlepagina", "Knop microfoon testen"]
};
