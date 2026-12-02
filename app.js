// =====================================================================
//  PODCASTSTUDIO – app.js
//  Alle logica van de app. De instellingen staan in config.js.
//
//  Inhoud van dit bestand:
//   1. Hulpfuncties
//   2. De "toestand" (alles wat de app onthoudt)
//   3. Schermen wisselen
//   4. Automatisch opslaan in localStorage
//   5. Scherm 1: Start
//   6. Scherm 2: Script schrijven
//   7. Scherm 3: Opnemen (microfoon, geluidsmeter, opname, autocue)
//   8. Scherm 4: Terugluisteren
//   9. Scherm 5: Inleveren bij Apps Script (en downloaden als het misgaat)
//  10. Bevestigingsvenster
//  11. Opstarten
// =====================================================================

"use strict";

// Maximale grootte van de opname die we nog proberen te uploaden.
// Moet passen bij MAX_AUDIO_MB in apps-script/Code.gs.
const MAX_UPLOAD_MB = 25;

// Opnameformaten, in volgorde van voorkeur. We kiezen het eerste dat de
// browser kan maken (MediaRecorder.isTypeSupported):
//  - audio/mp4 met AAC  → speelt op bijna elke telefoon en computer af
//  - audio/mp4          → de browser kiest zelf de codec
//  - audio/webm (opus)  → werkt altijd in Chrome, iets minder goed op iPhones
const OPNAME_FORMATEN = [
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm"
];

// Sleutels voor localStorage (het geheugen van de browser op deze Chromebook).
const OPSLAG = {
  werkVoorvoegsel: "podcaststudio:v1:werk:",   // + groepsnaam
  laatsteGroep: "podcaststudio:v1:laatsteGroep",
  lettergrootte: "podcaststudio:v1:lettergrootte",
  scrollSnelheid: "podcaststudio:v1:scrollSnelheid"
};

// Lettergrootte van de autocue (in pixels).
const LETTER = { standaard: 36, min: 20, max: 80, stap: 4 };

// Hoeveel kleuren er zijn voor sprekers (zie .spreker-0 t/m .spreker-5 in style.css).
const AANTAL_SPREKERKLEUREN = 6;


// =====================================================================
// 1. HULPFUNCTIES
// =====================================================================

/** Kortere manier om een element op te zoeken via zijn id. */
function $(id) {
  return document.getElementById(id);
}

/** Maak van seconden een tekst als "03:25". */
function alsKlok(totaalSeconden) {
  const s = Math.max(0, Math.floor(totaalSeconden));
  const minuten = Math.floor(s / 60);
  const seconden = s % 60;
  return String(minuten).padStart(2, "0") + ":" + String(seconden).padStart(2, "0");
}

/** Maak van seconden een kindvriendelijke tekst als "3 minuten en 25 seconden". */
function alsDuurTekst(totaalSeconden) {
  const s = Math.max(0, Math.round(totaalSeconden));
  const minuten = Math.floor(s / 60);
  const seconden = s % 60;
  const delen = [];
  if (minuten > 0) delen.push(minuten + (minuten === 1 ? " minuut" : " minuten"));
  if (seconden > 0 || minuten === 0) delen.push(seconden + (seconden === 1 ? " seconde" : " seconden"));
  return delen.join(" en ");
}

/** Haal tekens weg die niet in een bestandsnaam mogen. */
function veiligeNaam(tekst, reserve) {
  const schoon = String(tekst || "")
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, "")  // verboden tekens
    .replace(/\s+/g, " ")                        // dubbele spaties
    .trim()
    .slice(0, 60);
  return schoon || reserve;
}

/** Datum en tijd als "2026-12-02 10.15" (zelfde vorm als in Code.gs). */
function datumTijdVoorBestand(datum) {
  const d = datum;
  const twee = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + twee(d.getMonth() + 1) + "-" + twee(d.getDate()) +
    " " + twee(d.getHours()) + "." + twee(d.getMinutes());
}

/** Veilig lezen uit localStorage (kan mislukken, bijv. als het vol is). */
function leesOpslag(sleutel) {
  try {
    return window.localStorage.getItem(sleutel);
  } catch (fout) {
    return null;
  }
}

/** Veilig schrijven naar localStorage. Geeft true terug als het lukte. */
function schrijfOpslag(sleutel, waarde) {
  try {
    window.localStorage.setItem(sleutel, waarde);
    return true;
  } catch (fout) {
    return false;
  }
}

/** Wacht een aantal milliseconden (te gebruiken met "await"). */
function wacht(ms) {
  return new Promise((klaar) => setTimeout(klaar, ms));
}


// =====================================================================
// 2. DE TOESTAND – alles wat de app onthoudt terwijl hij draait
// =====================================================================

const toestand = {
  scherm: "start",
  groep: "",
  titel: "",
  script: "",

  // Microfoon en geluidsmeter
  stroom: null,           // MediaStream: het geluid van de microfoon
  audioContext: null,     // Web Audio, voor de geluidsmeter
  meterBron: null,
  analyser: null,
  meterFrame: null,
  microfoonGehoord: false,

  // Opname
  recorder: null,         // de MediaRecorder
  stukjes: [],            // stukjes audio die binnenkomen tijdens het opnemen
  status: "uit",          // "uit" | "aftellen" | "opnemen" | "pauze" | "verwerken"
  opgenomenMs: 0,         // opgenomen tijd vóór de laatste (her)start
  laatsteStart: 0,        // tijdstip van de laatste start of "verder"
  timerId: null,
  waarschuwingGetoond: false,
  stopReden: "",          // "" | "max" | "fout"

  // Resultaat
  opnameBlob: null,
  opnameUrl: null,
  mimeType: "",
  extensie: "",
  duurSeconden: 0,
  opnameTijdstip: null,
  scriptUrl: null,
  ingeleverd: false,
  audioGedownload: false,
  bezigMetInleveren: false,

  // Autocue
  lettergrootte: LETTER.standaard,
  scrollFrame: null,
  scrollVorigeTijd: null,
  scrollRest: 0
};


// =====================================================================
// 3. SCHERMEN WISSELEN
// =====================================================================

const SCHERMEN = ["start", "script", "opnemen", "luisteren", "inleveren"];

/**
 * Laat één scherm zien en verberg de rest.
 * zetFocus = false gebruiken we alleen bij het openen van de pagina: dan
 * begint de Tab-toets gewoon bovenaan (bij "Ga meteen naar de inhoud").
 */
function toonScherm(naam, zetFocus = true) {
  toestand.scherm = naam;
  for (const s of SCHERMEN) {
    $("scherm-" + s).hidden = (s !== naam);
  }
  document.body.dataset.scherm = naam;

  // De stappenbalk bovenaan bijwerken.
  const huidigeIndex = SCHERMEN.indexOf(naam);
  document.querySelectorAll(".stappen li").forEach((li) => {
    const index = SCHERMEN.indexOf(li.dataset.stap);
    li.classList.toggle("klaar", index < huidigeIndex);
    if (index === huidigeIndex) {
      li.setAttribute("aria-current", "step");
    } else {
      li.removeAttribute("aria-current");
    }
  });

  // Zet de focus op de kop van het nieuwe scherm, zodat toetsenbord- en
  // schermlezergebruikers meteen weten waar ze zijn.
  const kop = $("scherm-" + naam).querySelector("h1");
  if (kop && zetFocus) kop.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}


// =====================================================================
// 4. AUTOMATISCH OPSLAAN (localStorage, per groep)
// =====================================================================

let opslaanTimer = null;

/** Lees het bewaarde werk van een groep (titel + script). */
function laadWerk(groep) {
  if (!groep) return null;
  const tekst = leesOpslag(OPSLAG.werkVoorvoegsel + groep);
  if (!tekst) return null;
  try {
    const werk = JSON.parse(tekst);
    return {
      titel: typeof werk.titel === "string" ? werk.titel : "",
      script: typeof werk.script === "string" ? werk.script : ""
    };
  } catch (fout) {
    return null;
  }
}

/** Bewaar titel en script van de huidige groep. */
function bewaarWerk() {
  if (!toestand.groep) return;
  const gelukt = schrijfOpslag(
    OPSLAG.werkVoorvoegsel + toestand.groep,
    JSON.stringify({ titel: toestand.titel, script: toestand.script, bijgewerkt: Date.now() })
  );
  const status = $("opgeslagen-status");
  if (gelukt) {
    status.textContent = "✓ Automatisch opgeslagen";
    status.classList.remove("mislukt");
  } else {
    status.textContent = "Let op: automatisch opslaan lukt niet op deze computer.";
    status.classList.add("mislukt");
  }
}

/** Bewaar even later (niet bij elke toetsaanslag meteen). */
function bewaarStraks() {
  $("opgeslagen-status").textContent = "Opslaan…";
  clearTimeout(opslaanTimer);
  opslaanTimer = setTimeout(bewaarWerk, 500);
}

/** Bewaar meteen (bijvoorbeeld als de pagina sluit). */
function bewaarNu() {
  clearTimeout(opslaanTimer);
  bewaarWerk();
}


// =====================================================================
// 5. SCHERM 1: START
// =====================================================================

function vulGroepenlijst() {
  const keuze = $("groep-keuze");
  for (const groep of CONFIG.GROEPEN) {
    const optie = document.createElement("option");
    optie.value = groep;
    optie.textContent = groep;
    keuze.append(optie);
  }
}

/** Wordt uitgevoerd als er een groep gekozen wordt. */
function groepGekozen() {
  const groep = $("groep-keuze").value;
  toestand.groep = groep;
  $("start-fout").hidden = true;
  const teruggevonden = $("start-teruggevonden");
  teruggevonden.hidden = true;

  if (!groep) return;
  schrijfOpslag(OPSLAG.laatsteGroep, groep);

  const werk = laadWerk(groep);
  toestand.script = werk ? werk.script : "";
  if (werk && werk.titel) {
    $("titel-invoer").value = werk.titel;
    toestand.titel = werk.titel;
  }
  if (werk && werk.script.trim()) {
    const woorden = telWoorden(werk.script);
    teruggevonden.textContent = "✓ Jullie script van de vorige keer is teruggevonden (" + woorden + " woorden).";
    teruggevonden.hidden = false;
  }
}

function naarScript() {
  const groep = $("groep-keuze").value;
  const titel = $("titel-invoer").value.trim();
  const fout = $("start-fout");

  if (!groep) {
    fout.textContent = "Kies eerst wie jullie zijn in de lijst.";
    fout.hidden = false;
    $("groep-keuze").focus();
    return;
  }
  if (titel.length < 2) {
    fout.textContent = "Bedenk eerst een titel voor jullie aflevering.";
    fout.hidden = false;
    $("titel-invoer").focus();
    return;
  }
  fout.hidden = true;
  toestand.groep = groep;
  toestand.titel = titel;
  bewaarWerk();

  $("script-invoer").value = toestand.script;
  werkScriptInfoBij();
  $("opgeslagen-status").textContent = "";
  toonScherm("script");
}


// =====================================================================
// 6. SCHERM 2: SCRIPT SCHRIJVEN
// =====================================================================

/**
 * Herken een regel als "Naam: tekst".
 * Geeft { naam, tekst } terug, of null als de regel geen spreker heeft.
 * Een naam mag maximaal 25 tekens en 3 woorden zijn en geen cijfers
 * bevatten, zodat bijvoorbeeld "Om 10:30 gaan we" niet als spreker telt.
 */
function herkenSpreker(regel) {
  const treffer = regel.match(/^\s*([^:]{1,25}):\s?(.*)$/);
  if (!treffer) return null;
  const naam = treffer[1].trim();
  if (!naam) return null;
  if (naam.split(/\s+/).length > 3) return null;
  if (!/^[\p{L}]/u.test(naam)) return null;           // moet met een letter beginnen
  if (/\d/.test(naam)) return null;                   // geen cijfers, dus "Om 10:30" is geen naam
  if (/^https?$/i.test(naam)) return null;            // geen internetadres
  return { naam: naam, tekst: treffer[2] };
}

/** Geef elke spreker een vaste kleur (op volgorde van eerste keer praten). */
function sprekerKleuren(script) {
  const kleuren = new Map(); // kleine letters → { naam, kleur }
  for (const regel of script.split("\n")) {
    const spreker = herkenSpreker(regel);
    if (!spreker) continue;
    const sleutel = spreker.naam.toLowerCase();
    if (!kleuren.has(sleutel)) {
      kleuren.set(sleutel, { naam: spreker.naam, kleur: kleuren.size % AANTAL_SPREKERKLEUREN });
    }
  }
  return kleuren;
}

/**
 * Tel de woorden die hardop gezegd worden.
 * De namen vóór de dubbele punt tellen NIET mee: die lees je niet voor.
 */
function telWoorden(script) {
  let aantal = 0;
  for (const regel of script.split("\n")) {
    const spreker = herkenSpreker(regel);
    const tekst = spreker ? spreker.tekst : regel;
    const woorden = tekst.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
    aantal += woorden.length;
  }
  return aantal;
}

/** Werk de woordenteller, de geschatte spreektijd en de sprekerslijst bij. */
function werkScriptInfoBij() {
  const script = toestand.script;
  const woorden = telWoorden(script);
  $("woorden-teller").textContent = woorden + (woorden === 1 ? " woord" : " woorden");

  // Schatting: woorden gedeeld door woorden-per-minuut. Afgerond op 5 seconden.
  const seconden = Math.round((woorden / CONFIG.WOORDEN_PER_MINUUT) * 60 / 5) * 5;
  $("spreektijd").textContent = woorden === 0
    ? "Geschatte spreektijd: –"
    : "Geschatte spreektijd: ongeveer " + alsDuurTekst(seconden) + " (schatting)";

  // Te lang?
  const waarschuwing = $("script-waarschuwing");
  if (seconden > CONFIG.MAX_MINUTEN * 60) {
    waarschuwing.textContent = "Let op: jullie script is waarschijnlijk te lang. Je mag maximaal " +
      CONFIG.MAX_MINUTEN + " minuten opnemen. Maak het wat korter.";
    waarschuwing.hidden = false;
  } else {
    waarschuwing.hidden = true;
  }

  // Sprekers laten zien in hun eigen kleur.
  const lijst = $("sprekers-lijst");
  lijst.replaceChildren();
  const kleuren = sprekerKleuren(script);
  if (kleuren.size > 0) {
    const label = document.createElement("span");
    label.className = "sprekers-label";
    label.textContent = "Sprekers:";
    lijst.append(label);
    for (const { naam, kleur } of kleuren.values()) {
      const chip = document.createElement("span");
      chip.className = "spreker-chip spreker-" + kleur;
      chip.textContent = naam;
      lijst.append(chip);
    }
  }

  // Tip als er regels zonder naam zijn.
  const zonderNaam = script.split("\n").filter((r) => r.trim() && !herkenSpreker(r)).length;
  if (zonderNaam > 0) {
    const tip = document.createElement("span");
    tip.className = "sprekers-tip";
    tip.textContent = zonderNaam === 1
      ? "Tip: 1 regel heeft nog geen naam ervoor."
      : "Tip: " + zonderNaam + " regels hebben nog geen naam ervoor.";
    lijst.append(tip);
  }
}

function scriptGetypt() {
  toestand.script = $("script-invoer").value;
  werkScriptInfoBij();
  bewaarStraks();
}

async function scriptWissen() {
  if (!toestand.script.trim()) return;
  const zeker = await vraagBevestiging(
    "Script wissen?",
    "Weet je het zeker? Dan is jullie hele script weg. Dit kun je niet terugdraaien.",
    "Ja, wissen"
  );
  if (!zeker) return;
  toestand.script = "";
  $("script-invoer").value = "";
  bewaarNu();
  werkScriptInfoBij();
  $("script-invoer").focus();
}

function naarOpnemen() {
  bewaarNu();
  if (telWoorden(toestand.script) === 0) {
    const waarschuwing = $("script-waarschuwing");
    waarschuwing.textContent = "Schrijf eerst een script. Daarna kunnen jullie opnemen.";
    waarschuwing.hidden = false;
    $("script-invoer").focus();
    return;
  }
  toonAutocue();
  zetKnoppen();
  $("opname-waarschuwing").hidden = true;
  $("timer").textContent = "00:00";
  $("timer").classList.remove("bijna", "opneemt");
  $("timer-max").textContent = "van " + alsKlok(CONFIG.MAX_MINUTEN * 60);
  toonScherm("opnemen");
  startMicrofoon();
}


// =====================================================================
// 7. SCHERM 3: OPNEMEN
// =====================================================================

// ---------- 7a. Autocue: het script groot in beeld ----------

function toonAutocue() {
  const autocue = $("autocue");
  autocue.replaceChildren();
  const kleuren = sprekerKleuren(toestand.script);

  for (const regel of toestand.script.split("\n")) {
    const blok = document.createElement("p");
    if (!regel.trim()) {
      blok.className = "cue-leeg";      // lege regel = een beetje ruimte
      autocue.append(blok);
      continue;
    }
    const spreker = herkenSpreker(regel);
    if (spreker) {
      const kleur = kleuren.get(spreker.naam.toLowerCase()).kleur;
      blok.className = "cue-regel spreker-" + kleur;
      const naam = document.createElement("span");
      naam.className = "cue-naam";
      naam.textContent = spreker.naam + ": ";
      blok.append(naam, document.createTextNode(spreker.tekst));
    } else {
      blok.className = "cue-regel cue-zonder-naam";
      blok.textContent = regel;
    }
    autocue.append(blok);
  }
  // Ruimte onderaan, zodat de laatste regel helemaal naar boven kan scrollen.
  const ruimte = document.createElement("div");
  ruimte.className = "cue-einde";
  ruimte.setAttribute("aria-hidden", "true");
  autocue.append(ruimte);

  zetLettergrootte(toestand.lettergrootte);
  autocue.scrollTop = 0;
}

function zetLettergrootte(px) {
  toestand.lettergrootte = Math.min(LETTER.max, Math.max(LETTER.min, px));
  $("autocue").style.setProperty("--cue-grootte", toestand.lettergrootte + "px");
  $("knop-kleiner").disabled = toestand.lettergrootte <= LETTER.min;
  $("knop-groter").disabled = toestand.lettergrootte >= LETTER.max;
  schrijfOpslag(OPSLAG.lettergrootte, String(toestand.lettergrootte));
}

// ---------- 7b. Automatisch scrollen ----------

/**
 * Scrolt de autocue rustig omhoog. De snelheid hangt af van de schuif
 * én van de lettergrootte: grotere letters = sneller scrollen, zodat het
 * aantal regels per minuut ongeveer gelijk blijft.
 */
function scrollStap(tijd) {
  if (toestand.scrollVorigeTijd !== null) {
    const seconden = (tijd - toestand.scrollVorigeTijd) / 1000;
    const snelheid = Number($("scroll-snelheid").value);              // 1 t/m 10
    const pixelsPerSeconde = (snelheid / 10) * toestand.lettergrootte;  // bijv. 3/10 × 36 ≈ 11
    toestand.scrollRest += pixelsPerSeconde * seconden;
    const hele = Math.floor(toestand.scrollRest);
    if (hele >= 1) {
      $("autocue").scrollTop += hele;
      toestand.scrollRest -= hele;
    }
  }
  toestand.scrollVorigeTijd = tijd;
  toestand.scrollFrame = requestAnimationFrame(scrollStap);
}

/** Start of stop het scrollen, afhankelijk van het vinkje en de opname. */
function werkAutoscrollBij() {
  const aan = $("autoscroll-aan").checked;
  $("scroll-snelheid").disabled = !aan;
  const moetScrollen = aan && toestand.status === "opnemen";
  if (moetScrollen && toestand.scrollFrame === null) {
    toestand.scrollVorigeTijd = null;
    toestand.scrollRest = 0;
    toestand.scrollFrame = requestAnimationFrame(scrollStap);
  } else if (!moetScrollen && toestand.scrollFrame !== null) {
    cancelAnimationFrame(toestand.scrollFrame);
    toestand.scrollFrame = null;
  }
}

// ---------- 7c. Microfoon en geluidsmeter ----------

/** Controleer of deze browser überhaupt kan opnemen. */
function browserKanOpnemen() {
  return Boolean(
    window.isSecureContext &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function" &&
    typeof window.MediaRecorder === "function"
  );
}

/** Kindvriendelijke uitleg bij een microfoonfout. */
function uitlegBijMicrofoonFout(fout) {
  const naam = fout && fout.name ? fout.name : "";
  if (naam === "NotAllowedError" || naam === "SecurityError" || naam === "PermissionDeniedError") {
    return "De Chromebook mag de microfoon niet gebruiken. Klik bovenaan in de adresbalk op het " +
      "slotje of op het microfoon-icoon en kies bij Microfoon voor \"Toestaan\". Laad daarna de " +
      "pagina opnieuw. Lukt het niet? Vraag de meester om hulp.";
  }
  if (naam === "NotFoundError" || naam === "DevicesNotFoundError" || naam === "OverconstrainedError") {
    return "We kunnen geen microfoon vinden. Zit er een koptelefoon in? Haal hem eruit of " +
      "doe hem er goed in en klik dan op \"Probeer het opnieuw\". Lukt het niet? Vraag de meester.";
  }
  if (naam === "NotSupportedError" || naam === "TypeError") {
    return "Deze browser kan hier niet opnemen. Gebruik Google Chrome op de Chromebook en open " +
      "de Podcaststudio via de link van de meester (die begint met https://).";
  }
  if (naam === "NotReadableError" || naam === "TrackStartError" || naam === "AbortError") {
    return "De microfoon doet het nu niet. Misschien gebruikt een ander programma hem " +
      "(bijvoorbeeld Google Meet). Sluit dat programma en klik op \"Probeer het opnieuw\".";
  }
  return "Er ging iets mis met de microfoon. Klik op \"Probeer het opnieuw\" of vraag de meester om hulp.";
}

function toonMicrofoonFout(tekst) {
  $("mic-fout-tekst").textContent = tekst;
  $("mic-fout").hidden = false;
  $("meter-tekst").textContent = "Geen microfoon";
}

// Terwijl Chrome nog toestemming vraagt, onthouden we die vraag hier. Zo
// openen we nooit per ongeluk twee keer de microfoon (bijv. bij dubbelklikken).
let microfoonVraag = null;

/**
 * Vraag toestemming voor de microfoon en start de geluidsmeter.
 * Geeft true terug als de microfoon werkt.
 */
function startMicrofoon() {
  if (!microfoonVraag) {
    microfoonVraag = zetMicrofoonAan().finally(() => {
      microfoonVraag = null;
      zetKnoppen();
    });
    zetKnoppen();
  }
  return microfoonVraag;
}

async function zetMicrofoonAan() {
  $("mic-fout").hidden = true;

  if (!browserKanOpnemen()) {
    toonMicrofoonFout("Deze browser kan helaas niet opnemen. Gebruik Google Chrome op de " +
      "Chromebook en open de Podcaststudio via de link van de meester.");
    zetKnoppen();
    return false;
  }

  // Hebben we de microfoon al? Dan hoeft het niet opnieuw.
  if (toestand.stroom && toestand.stroom.active) {
    zetKnoppen();
    return true;
  }

  $("meter-tekst").textContent = "Microfoon aanzetten…";
  try {
    // "audio: true" = gewoon de standaardmicrofoon met de standaardinstellingen
    // van Chrome (die ruis een beetje wegfiltert en het volume gelijk houdt).
    const stroom = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

    // Is het opnamescherm intussen al verlaten? Dan meteen weer uitzetten.
    if (toestand.scherm !== "opnemen") {
      stroom.getTracks().forEach((spoor) => spoor.stop());
      return false;
    }
    toestand.stroom = stroom;

    // Als de microfoon wegvalt (bijvoorbeeld koptelefoon eruit getrokken):
    stroom.getAudioTracks().forEach((spoor) => {
      spoor.addEventListener("ended", microfoonWeggevallen);
    });

    startGeluidsmeter(stroom);
    $("meter-tekst").textContent = "Praat even: beweegt de balk?";
    zetKnoppen();
    return true;
  } catch (fout) {
    console.warn("Microfoonfout:", fout);
    toonMicrofoonFout(uitlegBijMicrofoonFout(fout));
    zetKnoppen();
    return false;
  }
}

/** Zet de microfoon uit (het lampje van de microfoon gaat dan ook uit). */
function stopMicrofoon() {
  stopGeluidsmeter();
  if (toestand.stroom) {
    toestand.stroom.getTracks().forEach((spoor) => {
      spoor.removeEventListener("ended", microfoonWeggevallen);
      spoor.stop();
    });
  }
  toestand.stroom = null;
}

function microfoonWeggevallen() {
  toestand.stroom = null;
  stopGeluidsmeter();
  if (toestand.status === "opnemen" || toestand.status === "pauze") {
    // De MediaRecorder stopt dan vanzelf; we bewaren wat er al is.
    toestand.stopReden = "fout";
  } else {
    toonMicrofoonFout("De microfoon is weggevallen. Klik op \"Probeer het opnieuw\".");
  }
  zetKnoppen();
}

/**
 * De geluidsmeter: met Web Audio meten we hoe hard het geluid is,
 * zodat kinderen zien dat de microfoon werkt.
 * We sluiten de meter NIET aan op de luidsprekers (anders gaat het piepen).
 */
function startGeluidsmeter(stroom) {
  const AudioContextKlasse = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextKlasse) return; // geen meter, maar opnemen kan nog wel

  stopGeluidsmeter();
  if (!toestand.audioContext) toestand.audioContext = new AudioContextKlasse();
  const context = toestand.audioContext;
  if (context.state === "suspended") context.resume();

  const bron = context.createMediaStreamSource(stroom);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  bron.connect(analyser);
  toestand.meterBron = bron;
  toestand.analyser = analyser;

  const metingen = new Float32Array(analyser.fftSize);
  const vulling = $("meter-vulling");
  let getoond = 0;
  let laatsteKlasse = "";
  toestand.microfoonGehoord = false;

  function meet() {
    analyser.getFloatTimeDomainData(metingen);
    // RMS = gemiddelde "kracht" van het geluid.
    let som = 0;
    for (let i = 0; i < metingen.length; i++) som += metingen[i] * metingen[i];
    const rms = Math.sqrt(som / metingen.length);
    // Omrekenen naar decibel: -60 dB (stil) = 0, 0 dB (heel hard) = 1.
    const decibel = 20 * Math.log10(rms || 0.000001);
    const niveau = Math.min(1, Math.max(0, (decibel + 60) / 60));
    // Snel omhoog, rustig omlaag: dan leest het prettiger.
    getoond = Math.max(niveau, getoond * 0.9);
    vulling.style.transform = "scaleX(" + getoond.toFixed(3) + ")";

    const klasse = getoond > 0.9 ? "hard" : getoond > 0.35 ? "goed" : "zacht";
    if (klasse !== laatsteKlasse) {
      vulling.className = "meter-vulling " + klasse;
      laatsteKlasse = klasse;
    }
    if (!toestand.microfoonGehoord && niveau > 0.35) {
      toestand.microfoonGehoord = true;
      $("meter-tekst").textContent = "✓ De microfoon werkt!";
    }
    toestand.meterFrame = requestAnimationFrame(meet);
  }
  meet();
}

function stopGeluidsmeter() {
  if (toestand.meterFrame !== null) cancelAnimationFrame(toestand.meterFrame);
  toestand.meterFrame = null;
  if (toestand.meterBron) {
    try { toestand.meterBron.disconnect(); } catch (fout) { /* niet erg */ }
  }
  toestand.meterBron = null;
  toestand.analyser = null;
  const vulling = $("meter-vulling");
  if (vulling) vulling.style.transform = "scaleX(0)";
}

// ---------- 7d. De opname zelf (MediaRecorder) ----------

/** Kies het beste opnameformaat dat deze browser kan maken. */
function kiesOpnameFormaat() {
  for (const formaat of OPNAME_FORMATEN) {
    if (MediaRecorder.isTypeSupported(formaat)) return formaat;
  }
  return ""; // de browser kiest zelf
}

/** De juiste bestandsextensie bij een formaat. */
function extensieVoor(mimeType) {
  const type = String(mimeType).toLowerCase();
  if (type.startsWith("audio/mp4") || type.startsWith("video/mp4")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  return "webm";
}

/** Hoeveel seconden is er nu opgenomen (pauzes tellen niet mee)? */
function opgenomenSeconden() {
  let ms = toestand.opgenomenMs;
  if (toestand.status === "opnemen") ms += performance.now() - toestand.laatsteStart;
  return ms / 1000;
}

/** Laat 3, 2, 1 zien. Geeft false terug als het aftellen is afgebroken. */
async function aftellen(seconden) {
  if (!seconden || seconden <= 0) return true;
  const scherm = $("aftellen");
  const getal = $("aftellen-getal");
  scherm.hidden = false;
  for (let i = seconden; i >= 1; i--) {
    getal.textContent = String(i);
    await wacht(1000);
    if (toestand.status !== "aftellen") break;
  }
  scherm.hidden = true;
  return toestand.status === "aftellen";
}

async function startOpname() {
  if (toestand.status !== "uit") return;

  // Eerst zeker weten dat de microfoon werkt.
  if (!toestand.stroom || !toestand.stroom.active) {
    const gelukt = await startMicrofoon();
    if (!gelukt) return;
  }

  toestand.status = "aftellen";
  toestand.stopReden = "";
  zetKnoppen();
  $("autocue").scrollTop = 0;
  $("opname-status").textContent = "Maak je klaar…";

  const doorgaan = await aftellen(CONFIG.AFTELLEN_SECONDEN);
  if (!doorgaan || !toestand.stroom || !toestand.stroom.active) {
    toestand.status = "uit";
    zetKnoppen();
    return;
  }

  // Maak de recorder.
  const formaat = kiesOpnameFormaat();
  const opties = { audioBitsPerSecond: CONFIG.AUDIO_BITS_PER_SECONDE };
  if (formaat) opties.mimeType = formaat;
  let recorder;
  try {
    recorder = new MediaRecorder(toestand.stroom, opties);
  } catch (fout) {
    try {
      recorder = new MediaRecorder(toestand.stroom); // laatste poging: standaardinstellingen
    } catch (fout2) {
      console.error("MediaRecorder kon niet starten:", fout2);
      toestand.status = "uit";
      toonMicrofoonFout("Deze browser kan helaas niet opnemen. Gebruik Google Chrome op de Chromebook.");
      zetKnoppen();
      return;
    }
  }

  toestand.recorder = recorder;
  toestand.stukjes = [];
  recorder.addEventListener("dataavailable", (gebeurtenis) => {
    if (gebeurtenis.data && gebeurtenis.data.size > 0) toestand.stukjes.push(gebeurtenis.data);
  });
  recorder.addEventListener("stop", verwerkOpname);
  recorder.addEventListener("error", (gebeurtenis) => {
    console.error("Opnamefout:", gebeurtenis.error || gebeurtenis);
    toestand.stopReden = "fout";
  });

  // Elke seconde een stukje opslaan in het geheugen.
  recorder.start(1000);

  toestand.opgenomenMs = 0;
  toestand.laatsteStart = performance.now();
  toestand.waarschuwingGetoond = false;
  toestand.status = "opnemen";
  $("opname-waarschuwing").hidden = true;
  startTimer();
  zetKnoppen();
  werkAutoscrollBij();
}

/** Pauze ↔ verder. Door pause()/resume() komt alles in één bestand. */
function pauzeOfVerder() {
  const recorder = toestand.recorder;
  if (!recorder) return;
  if (toestand.status === "opnemen" && recorder.state === "recording") {
    recorder.pause();
    toestand.opgenomenMs += performance.now() - toestand.laatsteStart;
    toestand.status = "pauze";
  } else if (toestand.status === "pauze" && recorder.state === "paused") {
    recorder.resume();
    toestand.laatsteStart = performance.now();
    toestand.status = "opnemen";
  }
  zetKnoppen();
  werkTimerBij();
  werkAutoscrollBij();
}

function stopOpname(reden) {
  const recorder = toestand.recorder;
  if (!recorder || recorder.state === "inactive") return;
  if (toestand.status === "opnemen") {
    toestand.opgenomenMs += performance.now() - toestand.laatsteStart;
  }
  if (reden) toestand.stopReden = reden;
  toestand.status = "verwerken";
  stopTimer();
  werkAutoscrollBij();
  zetKnoppen();
  $("opname-status").textContent = "Opname wordt klaargezet…";
  recorder.stop(); // daarna volgt vanzelf "verwerkOpname"
}

/** Wordt uitgevoerd als de recorder gestopt is: maak er één bestand van. */
function verwerkOpname() {
  // Stopte de recorder vanzelf (bijv. microfoon weg)? Tel dan de tijd nog op.
  if (toestand.status === "opnemen") {
    toestand.opgenomenMs += performance.now() - toestand.laatsteStart;
  }
  stopTimer();
  toestand.status = "uit";
  werkAutoscrollBij();

  const recorder = toestand.recorder;
  const type = (recorder && recorder.mimeType) ||
    (toestand.stukjes[0] && toestand.stukjes[0].type) || "audio/webm";
  const blob = new Blob(toestand.stukjes, { type: type });
  toestand.stukjes = [];
  toestand.recorder = null;

  if (blob.size === 0) {
    toonMicrofoonFout("Er is niets opgenomen. Probeer het nog een keer. Lukt het niet? Vraag de meester.");
    zetKnoppen();
    return;
  }

  gooiOpnameWeg(); // een eventuele oude opname opruimen
  toestand.opnameBlob = blob;
  toestand.opnameUrl = URL.createObjectURL(blob);
  toestand.mimeType = type;
  toestand.extensie = extensieVoor(type);
  toestand.duurSeconden = Math.round(toestand.opgenomenMs / 1000);
  toestand.opnameTijdstip = new Date();
  toestand.ingeleverd = false;
  toestand.audioGedownload = false;

  stopMicrofoon(); // microfoon uit tijdens het terugluisteren
  toonLuisteren();
}

// ---------- 7e. Timer en maximale duur ----------

function startTimer() {
  stopTimer();
  werkTimerBij();
  toestand.timerId = setInterval(werkTimerBij, 250);
}

function stopTimer() {
  if (toestand.timerId !== null) clearInterval(toestand.timerId);
  toestand.timerId = null;
}

function werkTimerBij() {
  const seconden = opgenomenSeconden();
  const max = CONFIG.MAX_MINUTEN * 60;
  const waarschuwingVanaf = max - CONFIG.WAARSCHUWING_MINUTEN_VOOR_EINDE * 60;
  const timer = $("timer");
  timer.textContent = alsKlok(seconden);
  timer.classList.toggle("opneemt", toestand.status === "opnemen");

  if (seconden >= waarschuwingVanaf && !toestand.waarschuwingGetoond) {
    toestand.waarschuwingGetoond = true;
    timer.classList.add("bijna");
    const melding = $("opname-waarschuwing");
    melding.textContent = "⏰ Nog " + alsDuurTekst(max - waarschuwingVanaf) +
      "! Rond jullie podcast af. Na " + alsDuurTekst(max) + " stopt de opname vanzelf.";
    melding.hidden = false;
  }
  if (seconden >= max && toestand.status === "opnemen") {
    stopOpname("max");
  }
}

// ---------- 7f. Knoppen aan/uit zetten ----------

/** Zet alle knoppen van het opnamescherm goed, passend bij de status. */
function zetKnoppen() {
  const status = toestand.status;
  const micOk = Boolean(toestand.stroom && toestand.stroom.active);
  const opnemen = $("knop-opnemen");
  const pauze = $("knop-pauze");
  const stop = $("knop-stop");

  opnemen.disabled = status !== "uit" || !browserKanOpnemen() || microfoonVraag !== null;
  pauze.disabled = !(status === "opnemen" || status === "pauze");
  stop.disabled = !(status === "opnemen" || status === "pauze");
  pauze.textContent = status === "pauze" ? "▶ Verder" : "⏸ Pauze";
  pauze.classList.toggle("verder", status === "pauze");
  $("knop-terug-script").disabled = status !== "uit";

  const teksten = {
    uit: micOk ? "Klaar om op te nemen" : "Microfoon staat nog uit",
    aftellen: "Maak je klaar…",
    opnemen: "● Bezig met opnemen",
    pauze: "⏸ Gepauzeerd – klik op Verder",
    verwerken: "Opname wordt klaargezet…"
  };
  const statusTekst = $("opname-status");
  statusTekst.textContent = teksten[status] || "";
  statusTekst.classList.toggle("rood", status === "opnemen");
  document.body.classList.toggle("is-aan-het-opnemen", status === "opnemen");
}


// =====================================================================
// 8. SCHERM 4: TERUGLUISTEREN
// =====================================================================

/** Basis van de bestandsnaam: "<groep> - <titel> - <datum tijd>". */
function basisBestandsnaam() {
  return veiligeNaam(toestand.groep, "Groep") + " - " +
    veiligeNaam(toestand.titel, "Zonder titel") + " - " +
    datumTijdVoorBestand(toestand.opnameTijdstip || new Date());
}

/** De tekst van het .txt-bestand met het script. */
function scriptAlsTekst() {
  const tijdstip = (toestand.opnameTijdstip || new Date()).toLocaleString("nl-NL", {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
  return [
    "Podcast: " + toestand.titel,
    "Groep: " + toestand.groep,
    "Opgenomen op: " + tijdstip,
    "Duur van de opname: " + alsKlok(toestand.duurSeconden),
    "----------------------------------------",
    "",
    toestand.script,
    ""
  ].join("\n");
}

/** Zet de downloadlinks klaar (audio en script). */
function zetDownloadsKlaar() {
  if (!toestand.opnameBlob) return;
  if (toestand.scriptUrl) URL.revokeObjectURL(toestand.scriptUrl);
  const scriptBlob = new Blob([scriptAlsTekst()], { type: "text/plain;charset=utf-8" });
  toestand.scriptUrl = URL.createObjectURL(scriptBlob);

  const basis = basisBestandsnaam();
  const audioNaam = basis + "." + toestand.extensie;
  const scriptNaam = basis + ".txt";

  for (const id of ["download-audio", "klein-download-audio"]) {
    $(id).href = toestand.opnameUrl;
    $(id).download = audioNaam;
  }
  for (const id of ["download-script", "klein-download-script"]) {
    $(id).href = toestand.scriptUrl;
    $(id).download = scriptNaam;
  }
}

function toonLuisteren() {
  const speler = $("speler");
  speler.src = toestand.opnameUrl;
  $("luister-titel").textContent = toestand.titel;
  $("luister-groep").textContent = toestand.groep;
  $("luister-duur").textContent = alsDuurTekst(toestand.duurSeconden);

  const melding = $("luister-melding");
  if (toestand.stopReden === "max") {
    melding.textContent = "De opname is vanzelf gestopt, want de " + CONFIG.MAX_MINUTEN +
      " minuten waren om. Alles tot nu toe is bewaard.";
    melding.hidden = false;
  } else if (toestand.stopReden === "fout") {
    melding.textContent = "De opname is gestopt, omdat de microfoon wegviel. Wat er al " +
      "opgenomen was, is bewaard. Luister even of alles erop staat.";
    melding.hidden = false;
  } else {
    melding.hidden = true;
  }

  zetDownloadsKlaar();
  toonScherm("luisteren");
}

/**
 * Bekend probleem in Chrome: bij WebM-opnames weet de speler de lengte
 * niet ("Infinity"), waardoor de schuifbalk niet goed werkt. Trucje:
 * spring heel ver vooruit, dan rekent Chrome de lengte uit, en spring terug.
 */
function repareerSpelerDuur() {
  const speler = $("speler");
  if (speler.duration === Infinity || Number.isNaN(speler.duration)) {
    const terug = () => {
      speler.removeEventListener("timeupdate", terug);
      speler.currentTime = 0;
    };
    speler.addEventListener("timeupdate", terug);
    speler.currentTime = 1e101;
  }
}

/** Ruim de huidige opname op (geheugen vrijmaken). */
function gooiOpnameWeg() {
  const speler = $("speler");
  speler.pause();
  speler.removeAttribute("src");
  speler.load();
  if (toestand.opnameUrl) URL.revokeObjectURL(toestand.opnameUrl);
  if (toestand.scriptUrl) URL.revokeObjectURL(toestand.scriptUrl);
  toestand.opnameBlob = null;
  toestand.opnameUrl = null;
  toestand.scriptUrl = null;
  toestand.ingeleverd = false;
  toestand.audioGedownload = false;
}

async function opnieuwOpnemen() {
  const zeker = await vraagBevestiging(
    "Opnieuw opnemen?",
    "Weet je het zeker? De opname die jullie nu hebben, wordt dan gewist.",
    "Ja, opnieuw opnemen"
  );
  if (!zeker) return;
  gooiOpnameWeg();
  naarOpnemen();
}


// =====================================================================
// 9. SCHERM 5: INLEVEREN
// =====================================================================
//
// HOE HET INLEVEREN WERKT (belangrijk om te begrijpen):
// - We sturen één POST-verzoek met fetch naar de /exec-URL van Apps Script.
// - Content-Type is "text/plain;charset=utf-8", met JSON als tekst erin.
//   Waarom text/plain? Bij "application/json" stuurt de browser eerst een
//   extra controle-verzoek (een CORS-"preflight", methode OPTIONS). Apps
//   Script kan daar niet op antwoorden, en dan mislukt alles. Met text/plain
//   is het een "eenvoudig verzoek" en komt er geen preflight.
// - We gebruiken bewust GEEN XMLHttpRequest met voortgangsbalk: een
//   luisteraar op upload-voortgang zorgt óók voor een preflight.
// - Apps Script antwoordt met een doorverwijzing (302) naar
//   script.googleusercontent.com. fetch volgt die vanzelf en krijgt daar
//   het JSON-antwoord: { ok: true } of { ok: false, fout: "..." }.
// - Lukt iets niet, dan krijgen de kinderen meteen twee downloadknoppen.

/** Is er een Apps Script-adres ingevuld in config.js? */
function inleverenIngesteld() {
  return typeof CONFIG.APPS_SCRIPT_URL === "string" &&
    CONFIG.APPS_SCRIPT_URL.trim().startsWith("https://");
}

/** Zet een Blob (de opname) om naar base64-tekst, zodat het in JSON past. */
function blobNaarBase64(blob) {
  return new Promise((klaar, mislukt) => {
    const lezer = new FileReader();
    lezer.onload = () => {
      const dataUrl = String(lezer.result);       // "data:audio/webm;base64,AAAA…"
      klaar(dataUrl.slice(dataUrl.indexOf(",") + 1));
    };
    lezer.onerror = () => mislukt(lezer.error || new Error("Kon de opname niet lezen."));
    lezer.readAsDataURL(blob);
  });
}

/** Een fout met een uitleg voor de meester. */
function inleverFout(uitlegVoorMeester) {
  const fout = new Error(uitlegVoorMeester);
  fout.voorMeester = uitlegVoorMeester;
  return fout;
}

async function leverIn() {
  if (!toestand.opnameBlob || toestand.bezigMetInleveren) return;
  toestand.bezigMetInleveren = true;
  $("knop-inleveren").disabled = true;

  toonScherm("inleveren");
  $("kop-inleveren").textContent = "Inleveren";
  $("inleveren-bezig").hidden = false;
  $("inleveren-gelukt").hidden = true;
  $("inleveren-mislukt").hidden = true;
  $("knop-naar-begin").hidden = true;

  try {
    if (!inleverenIngesteld()) {
      toonMislukt(null);
      return;
    }
    if (toestand.opnameBlob.size > MAX_UPLOAD_MB * 1024 * 1024) {
      throw inleverFout("De opname is groter dan " + MAX_UPLOAD_MB + " MB en kan niet worden geüpload.");
    }

    const audioBase64 = await blobNaarBase64(toestand.opnameBlob);
    const gegevens = {
      code: CONFIG.GEDEELDE_CODE,
      groep: toestand.groep,
      titel: toestand.titel,
      script: toestand.script,
      duurSeconden: toestand.duurSeconden,
      mimeType: toestand.mimeType,
      audioBase64: audioBase64
    };

    // Stop met wachten als het te lang duurt.
    const afbreker = new AbortController();
    const wekker = setTimeout(() => afbreker.abort(), CONFIG.UPLOAD_TIMEOUT_SECONDEN * 1000);

    let antwoord;
    try {
      antwoord = await fetch(CONFIG.APPS_SCRIPT_URL.trim(), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, // géén preflight!
        body: JSON.stringify(gegevens),
        redirect: "follow",       // volg de doorverwijzing naar googleusercontent.com
        credentials: "omit",      // geen inloggegevens of cookies meesturen
        referrerPolicy: "no-referrer",
        signal: afbreker.signal
      });
    } catch (netwerkFout) {
      if (netwerkFout.name === "AbortError") {
        throw inleverFout("Apps Script gaf na " + CONFIG.UPLOAD_TIMEOUT_SECONDEN +
          " seconden geen antwoord (time-out). Misschien is het toch aangekomen: kijk in de map.");
      }
      throw inleverFout("Geen verbinding met Apps Script (" + netwerkFout.message + "). Mogelijke " +
        "oorzaken: geen internet, schoolfilter, verkeerde URL, of de web-app staat niet op toegang 'Anyone'.");
    } finally {
      clearTimeout(wekker);
    }

    if (!antwoord.ok) {
      throw inleverFout("Apps Script antwoordde met foutcode " + antwoord.status + ".");
    }
    const tekst = await antwoord.text();
    let uitkomst;
    try {
      uitkomst = JSON.parse(tekst);
    } catch (fout) {
      throw inleverFout("Apps Script stuurde geen JSON terug (misschien een inlogpagina). " +
        "Controleer of de URL op /exec eindigt en of de toegang op 'Anyone' staat.");
    }
    if (!uitkomst || uitkomst.ok !== true) {
      throw inleverFout("Apps Script meldt: " + ((uitkomst && uitkomst.fout) || "onbekende fout"));
    }
    toonGelukt(uitkomst);
  } catch (fout) {
    console.error("Inleveren mislukt:", fout);
    toonMislukt(fout);
  } finally {
    toestand.bezigMetInleveren = false;
    $("knop-inleveren").disabled = false;
  }
}

function toonGelukt(uitkomst) {
  toestand.ingeleverd = true;
  $("kop-inleveren").textContent = "Ingeleverd!";
  $("inleveren-bezig").hidden = true;
  $("inleveren-mislukt").hidden = true;
  $("inleveren-gelukt").hidden = false;
  let details = "\"" + toestand.titel + "\" van " + toestand.groep + " (" +
    alsDuurTekst(toestand.duurSeconden) + ") is nu bij " + CONFIG.LEERKRACHTEN + ".";
  if (uitkomst && uitkomst.mailVerstuurd === false) {
    details += " (Voor de meester: het bestand staat in Drive, maar de e-mail kon niet worden verstuurd.)";
  }
  $("gelukt-details").textContent = details;
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
}

/** Inleveren lukte niet (of staat uit): laat de downloadknoppen zien. */
function toonMislukt(fout) {
  zetDownloadsKlaar();
  $("inleveren-bezig").hidden = true;
  $("inleveren-gelukt").hidden = true;
  $("inleveren-mislukt").hidden = false;
  $("mislukt-gedownload").hidden = true;

  if (fout === null) {
    // Er is geen Apps Script-adres ingevuld: alleen-downloaden-stand.
    $("kop-inleveren").textContent = "Inleveren met downloaden";
    $("mislukt-kop").textContent = "Inleveren gaat vandaag met downloaden.";
    $("mislukt-uitleg").textContent = "Download allebei de bestanden hieronder en lever ze in " +
      "zoals de meester het heeft uitgelegd.";
    $("knop-opnieuw-inleveren").hidden = true;
    $("mislukt-technisch").textContent = "APPS_SCRIPT_URL in config.js is leeg.";
  } else {
    $("kop-inleveren").textContent = "Inleveren lukte niet";
    $("mislukt-kop").textContent = "Oeps, het inleveren is niet gelukt.";
    $("mislukt-uitleg").replaceChildren();
    const sterk = document.createElement("strong");
    sterk.textContent = "Geen paniek: jullie werk is niet weg! ";
    $("mislukt-uitleg").append(sterk, document.createTextNode(
      "Download allebei de bestanden hieronder en vertel de meester dat het inleveren niet lukte."));
    $("knop-opnieuw-inleveren").hidden = false;
    $("mislukt-technisch").textContent = (fout && (fout.voorMeester || fout.message)) || "onbekende fout";
  }
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
}

function downloadGeklikt(soort) {
  if (soort === "audio") toestand.audioGedownload = true;
  if (toestand.scherm === "inleveren") {
    const melding = $("mislukt-gedownload");
    melding.textContent = soort === "audio"
      ? "✓ De opname wordt gedownload. Je vindt hem in de map Downloads."
      : "✓ Het script wordt gedownload. Je vindt het in de map Downloads.";
    melding.hidden = false;
  }
}

async function naarBegin() {
  // Opname nog niet ingeleverd en ook niet gedownload? Eerst even checken.
  if (toestand.opnameBlob && !toestand.ingeleverd && !toestand.audioGedownload) {
    const zeker = await vraagBevestiging(
      "Terug naar het begin?",
      "Jullie opname is nog niet ingeleverd en ook niet gedownload. Als je teruggaat, is de opname weg.",
      "Ja, opname weggooien"
    );
    if (!zeker) return;
  }
  gooiOpnameWeg();
  toestand.stopReden = "";
  toonScherm("start");
}


// =====================================================================
// 10. BEVESTIGINGSVENSTER ("Weet je het zeker?")
// =====================================================================

/**
 * Laat een venster zien met "Nee, terug" en een Ja-knop.
 * Geeft een Promise die true (ja) of false (nee) oplevert.
 */
function vraagBevestiging(titel, tekst, jaTekst) {
  const venster = $("bevestig-dialoog");
  $("bevestig-titel").textContent = titel;
  $("bevestig-tekst").textContent = tekst;
  $("bevestig-ja").textContent = jaTekst || "Ja";
  venster.returnValue = "";

  return new Promise((klaar) => {
    venster.addEventListener("close", () => klaar(venster.returnValue === "ja"), { once: true });
    venster.showModal();
    $("bevestig-nee").focus(); // veilige keuze heeft de focus
  });
}


// =====================================================================
// 11. OPSTARTEN
// =====================================================================

/** Controleer of config.js goed is ingevuld. Geeft een lijst problemen. */
function controleerConfig() {
  const problemen = [];
  if (typeof CONFIG === "undefined") {
    return ["config.js is niet geladen."];
  }
  if (!Array.isArray(CONFIG.GROEPEN) || CONFIG.GROEPEN.length === 0) {
    problemen.push("GROEPEN in config.js is leeg.");
  }
  if (!(CONFIG.MAX_MINUTEN > 0)) problemen.push("MAX_MINUTEN in config.js moet groter dan 0 zijn.");
  if (!(CONFIG.WOORDEN_PER_MINUUT > 0)) problemen.push("WOORDEN_PER_MINUUT in config.js moet groter dan 0 zijn.");
  return problemen;
}

function koppelKnoppen() {
  // Scherm 1
  $("groep-keuze").addEventListener("change", groepGekozen);
  $("titel-invoer").addEventListener("input", () => {
    toestand.titel = $("titel-invoer").value.trim();
    if (toestand.groep) bewaarStraks();
  });
  $("titel-invoer").addEventListener("keydown", (e) => {
    if (e.key === "Enter") naarScript();
  });
  $("knop-naar-script").addEventListener("click", naarScript);

  // Scherm 2
  $("script-invoer").addEventListener("input", scriptGetypt);
  $("knop-terug-start").addEventListener("click", () => { bewaarNu(); toonScherm("start"); });
  $("knop-script-wissen").addEventListener("click", scriptWissen);
  $("knop-naar-opnemen").addEventListener("click", naarOpnemen);

  // Scherm 3
  $("knop-opnemen").addEventListener("click", startOpname);
  $("knop-pauze").addEventListener("click", pauzeOfVerder);
  $("knop-stop").addEventListener("click", () => stopOpname(""));
  $("knop-mic-opnieuw").addEventListener("click", startMicrofoon);
  $("knop-kleiner").addEventListener("click", () => zetLettergrootte(toestand.lettergrootte - LETTER.stap));
  $("knop-groter").addEventListener("click", () => zetLettergrootte(toestand.lettergrootte + LETTER.stap));
  $("autoscroll-aan").addEventListener("change", werkAutoscrollBij);
  $("scroll-snelheid").addEventListener("input", () => {
    schrijfOpslag(OPSLAG.scrollSnelheid, $("scroll-snelheid").value);
  });
  $("knop-terug-script").addEventListener("click", () => {
    if (toestand.status !== "uit") return;
    stopMicrofoon();
    $("mic-fout").hidden = true;
    toonScherm("script");
  });

  // Scherm 4
  $("speler").addEventListener("loadedmetadata", repareerSpelerDuur);
  $("knop-opnieuw").addEventListener("click", opnieuwOpnemen);
  $("knop-inleveren").addEventListener("click", leverIn);

  // Scherm 5
  $("knop-opnieuw-inleveren").addEventListener("click", leverIn);
  $("knop-terug-luisteren").addEventListener("click", () => toonScherm("luisteren"));
  $("knop-naar-begin").addEventListener("click", naarBegin);

  // Downloads (groot en klein)
  $("download-audio").addEventListener("click", () => downloadGeklikt("audio"));
  $("klein-download-audio").addEventListener("click", () => downloadGeklikt("audio"));
  $("download-script").addEventListener("click", () => downloadGeklikt("script"));
  $("klein-download-script").addEventListener("click", () => downloadGeklikt("script"));

  // Bevestigingsvenster
  $("bevestig-ja").addEventListener("click", () => $("bevestig-dialoog").close("ja"));
  $("bevestig-nee").addEventListener("click", () => $("bevestig-dialoog").close("nee"));

  // Waarschuwen als de pagina dicht gaat terwijl er werk kwijt zou raken.
  window.addEventListener("beforeunload", (gebeurtenis) => {
    bewaarNu(); // het script staat dan in ieder geval veilig
    const bezig = ["aftellen", "opnemen", "pauze", "verwerken"].includes(toestand.status);
    const nietBewaard = toestand.opnameBlob && !toestand.ingeleverd && !toestand.audioGedownload;
    if (bezig || nietBewaard || toestand.bezigMetInleveren) {
      gebeurtenis.preventDefault();
      gebeurtenis.returnValue = ""; // Chrome laat dan zelf "Pagina verlaten?" zien
    }
  });
}

function start() {
  const problemen = controleerConfig();
  if (problemen.length > 0) {
    const melding = $("melding-browser");
    melding.textContent = "De Podcaststudio is nog niet goed ingesteld. Vraag de meester om hulp. " +
      "(Voor de meester: " + problemen.join(" ") + ")";
    melding.hidden = false;
    if (typeof CONFIG === "undefined") return;
  }

  vulGroepenlijst();
  koppelKnoppen();

  // Bewaarde instellingen terugzetten.
  const grootte = Number(leesOpslag(OPSLAG.lettergrootte));
  if (grootte) toestand.lettergrootte = grootte;
  const snelheid = Number(leesOpslag(OPSLAG.scrollSnelheid));
  if (snelheid >= 1 && snelheid <= 10) $("scroll-snelheid").value = String(snelheid);

  // De laatst gekozen groep alvast selecteren (bijv. na herladen).
  const laatsteGroep = leesOpslag(OPSLAG.laatsteGroep);
  if (laatsteGroep && CONFIG.GROEPEN.includes(laatsteGroep)) {
    $("groep-keuze").value = laatsteGroep;
    groepGekozen();
  }

  if (!browserKanOpnemen()) {
    const melding = $("melding-browser");
    melding.textContent = "Let op: deze browser kan niet opnemen. Jullie kunnen wel je script " +
      "schrijven. Gebruik Google Chrome op de Chromebook om op te nemen, of vraag de meester.";
    melding.hidden = false;
  }

  toonScherm("start", false);
}

start();
