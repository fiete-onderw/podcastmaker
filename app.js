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
//  11. Controlepagina voor de meester (…/#controle)
//  12. Opstarten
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

// Onder dit geluidsniveau (0 = stil, 1 = heel hard) noemen we het "stil".
// Is het tijdens het opnemen langer stil dan STILTE_WAARSCHUWING_SECONDEN
// (config.js), dan krijgen de kinderen een waarschuwing.
const STILTE_DREMPEL = 0.2;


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

/** Een instelling uit config.js, of de standaardwaarde als die er niet staat. */
function instelling(naam, standaard) {
  if (typeof CONFIG === "undefined") return standaard;
  const waarde = CONFIG[naam];
  return waarde === undefined || waarde === null || waarde === "" ? standaard : waarde;
}

/** Een tekst: eerst een eigen versie uit config.js (TEKSTEN), anders de standaard uit teksten.js. */
function t(sleutel) {
  const eigen = typeof CONFIG !== "undefined" && CONFIG.TEKSTEN && CONFIG.TEKSTEN[sleutel];
  if (typeof eigen === "string" && eigen.trim() !== "") return eigen.replace(/\*\*/g, "");
  return metAanspreekvorm((typeof STANDAARD_TEKSTEN !== "undefined" && STANDAARD_TEKSTEN[sleutel]) || "");
}

/**
 * In de standaardteksten staat "meester". Is in config.js een andere
 * aanspreekvorm gekozen (bijv. "juf Sofie"), dan zetten we die ervoor in de plaats:
 * "Vraag de meester" → "Vraag juf Sofie", "Hallo meester," → "Hallo juf Sofie,".
 */
function metAanspreekvorm(tekst) {
  const vorm = aanspreek();
  if (vorm === "de meester") return tekst;
  const zonderDe = vorm.replace(/^de\s+/i, "");
  return tekst.replace(/\bde meester\b/g, vorm).replace(/\bmeester\b/g, zonderDe);
}

/**
 * Zet tekst in een element. Woorden tussen **twee sterretjes** worden vet.
 * (We maken zelf de elementen; er komt nooit HTML uit config.js op de pagina.)
 */
function zetTekstMetVet(element, tekst) {
  const delen = tekst.split(/\*\*(.+?)\*\*/s);
  element.replaceChildren(...delen.map((deel, i) => {
    if (i % 2 === 0) return document.createTextNode(deel);
    const vet = document.createElement("strong");
    vet.textContent = deel;
    return vet;
  }));
}

/** Hoe de kinderen de leerkracht noemen in meldingen, bijvoorbeeld "de meester". */
function aanspreek() {
  return instelling("LEERKRACHT_AANSPREEKVORM", "de meester");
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
  opnameId: null,         // uniek nummer van deze opname (reservekopie + inleveren)
  stukjeNummer: 0,        // volgnummer van de stukjes voor de reservekopie
  laatsteGeluid: 0,       // tijdstip waarop de microfoon voor het laatst iets hoorde
  schermSlot: null,       // Wake Lock: houdt het scherm aan tijdens het opnemen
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

const SCHERMEN = ["start", "script", "opnemen", "luisteren", "inleveren", "controle"];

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

  // De stappenbalk bovenaan bijwerken (de controlepagina is geen stap).
  const huidigeIndex = naam === "controle" ? -1 : SCHERMEN.indexOf(naam);
  document.querySelectorAll(".stappen li").forEach((li) => {
    const index = SCHERMEN.indexOf(li.dataset.stap);
    li.classList.toggle("klaar", index < huidigeIndex);
    if (index === huidigeIndex) {
      li.setAttribute("aria-current", "step");
    } else {
      li.removeAttribute("aria-current");
    }
  });

  // Op het opnamescherm houden we het scherm aan (anders wordt het donker
  // terwijl de kinderen voorlezen zonder iets aan te raken).
  if (naam === "opnemen") {
    houdSchermAan();
  } else {
    laatSchermLos();
  }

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
      "pagina opnieuw. Lukt het niet? Vraag " + aanspreek() + " om hulp.";
  }
  if (naam === "NotFoundError" || naam === "DevicesNotFoundError" || naam === "OverconstrainedError") {
    return "We kunnen geen microfoon vinden. Zit er een koptelefoon in? Haal hem eruit of " +
      "doe hem er goed in en klik dan op \"Probeer het opnieuw\". Lukt het niet? Vraag " + aanspreek() + ".";
  }
  if (naam === "NotSupportedError" || naam === "TypeError") {
    return "Deze browser kan hier niet opnemen. Gebruik Google Chrome op de Chromebook en open " +
      "de Podcaststudio via de link van " + aanspreek() + " (die begint met https://).";
  }
  if (naam === "NotReadableError" || naam === "TrackStartError" || naam === "AbortError") {
    return "De microfoon doet het nu niet. Misschien gebruikt een ander programma hem " +
      "(bijvoorbeeld Google Meet). Sluit dat programma en klik op \"Probeer het opnieuw\".";
  }
  return "Er ging iets mis met de microfoon. Klik op \"Probeer het opnieuw\" of vraag " + aanspreek() + " om hulp.";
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
      "Chromebook en open de Podcaststudio via de link van " + aanspreek() + ".");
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
    if (niveau > STILTE_DREMPEL) toestand.laatsteGeluid = performance.now();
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
  toestand.opnameId = nieuwId();
  toestand.stukjeNummer = 0;
  const opnameId = toestand.opnameId;
  recorder.addEventListener("dataavailable", (gebeurtenis) => {
    if (gebeurtenis.data && gebeurtenis.data.size > 0) {
      toestand.stukjes.push(gebeurtenis.data);
      // Ook in de reservekopie, voor als de pagina onverwacht sluit.
      Reserve.voegStukjeToe(opnameId, toestand.stukjeNummer++, gebeurtenis.data, opgenomenSeconden());
    }
  });
  recorder.addEventListener("stop", verwerkOpname);
  recorder.addEventListener("error", (gebeurtenis) => {
    console.error("Opnamefout:", gebeurtenis.error || gebeurtenis);
    toestand.stopReden = "fout";
  });

  // Elke seconde een stukje opslaan in het geheugen.
  recorder.start(1000);
  Reserve.begin({
    id: opnameId,
    groep: toestand.groep,
    titel: toestand.titel,
    script: toestand.script,
    mimeType: recorder.mimeType || formaat || "audio/webm",
    tijdstip: Date.now(),
    seconden: 0,
    klaar: false
  });
  toestand.laatsteGeluid = performance.now();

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
    toestand.laatsteGeluid = performance.now(); // de pauze telt niet als stilte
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
    Reserve.verwijder(toestand.opnameId);
    toestand.opnameId = null;
    toonMicrofoonFout("Er is niets opgenomen. Probeer het nog een keer. Lukt het niet? Vraag " + aanspreek() + ".");
    zetKnoppen();
    return;
  }

  ruimOpnameOp(); // een eventuele oude opname uit het geheugen halen
  toestand.opnameBlob = blob;
  toestand.opnameUrl = URL.createObjectURL(blob);
  toestand.mimeType = type;
  toestand.extensie = extensieVoor(type);
  toestand.duurSeconden = Math.round(toestand.opgenomenMs / 1000);
  toestand.opnameTijdstip = new Date();
  toestand.ingeleverd = false;
  toestand.audioGedownload = false;
  Reserve.markeerKlaar(toestand.opnameId, { seconden: toestand.duurSeconden, mimeType: type });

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
  werkStilteBij();
  if (seconden >= max && toestand.status === "opnemen") {
    stopOpname("max");
  }
}

/**
 * Hoort de microfoon al een tijdje niets tijdens het opnemen? Dan is er
 * misschien iets mis (verkeerde microfoon, gedempt, te ver weg).
 */
function werkStilteBij() {
  const melding = $("stilte-melding");
  const grens = (CONFIG.STILTE_WAARSCHUWING_SECONDEN || 8) * 1000;
  const teStil = toestand.status === "opnemen" && toestand.analyser !== null &&
    performance.now() - toestand.laatsteGeluid > grens;
  if (melding.hidden === teStil) melding.hidden = !teStil;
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
  if (status !== "opnemen") $("stilte-melding").hidden = true;
}


// ---------- 7g. Reservekopie van de opname (IndexedDB) ----------
//
// Tijdens het opnemen bewaren we elke seconde een stukje audio in de
// browser (IndexedDB). Sluit de pagina onverwacht (crash, herladen, klep
// dicht, batterij leeg), dan kan de opname daarna worden teruggezet.
// Na het inleveren (of als de kinderen hem weggooien) wissen we de kopie.
// Lukt IndexedDB niet, dan werkt de app gewoon zonder reservekopie.

const Reserve = (() => {
  const DB_NAAM = "podcaststudio-reserve";
  let databank = null;            // Promise met de geopende databank
  let wachtrij = Promise.resolve(); // schrijfacties netjes na elkaar

  function open() {
    if (!window.indexedDB) return Promise.reject(new Error("IndexedDB ontbreekt"));
    if (!databank) {
      databank = new Promise((klaar, mislukt) => {
        const verzoek = indexedDB.open(DB_NAAM, 1);
        verzoek.onupgradeneeded = () => {
          const db = verzoek.result;
          db.createObjectStore("opnames", { keyPath: "id" });
          db.createObjectStore("stukjes", { keyPath: ["opnameId", "volgnummer"] });
        };
        verzoek.onsuccess = () => klaar(verzoek.result);
        verzoek.onerror = () => mislukt(verzoek.error);
      }).catch((fout) => {
        databank = null;
        throw fout;
      });
    }
    return databank;
  }

  /** Alle stukjes van één opname (volgnummer 0 t/m oneindig). */
  function bereik(id) {
    return IDBKeyRange.bound([id, 0], [id, Infinity]);
  }

  /** Voer werk uit in een transactie; geeft het resultaat als de transactie klaar is. */
  async function transactie(modus, werk) {
    const db = await open();
    return new Promise((klaar, mislukt) => {
      const tx = db.transaction(["opnames", "stukjes"], modus);
      const uitkomst = {};
      werk(tx.objectStore("opnames"), tx.objectStore("stukjes"), uitkomst);
      tx.oncomplete = () => klaar(uitkomst.waarde);
      tx.onerror = () => mislukt(tx.error);
      tx.onabort = () => mislukt(tx.error);
    });
  }

  /** Zet een schrijfactie in de rij; fouten melden we alleen in de console. */
  function inRij(werk) {
    wachtrij = wachtrij.then(werk).catch((fout) => console.warn("Reservekopie:", fout));
    return wachtrij;
  }

  /** Pas de gegevens van een opname aan (als die nog bestaat). */
  function pasAan(opnames, id, wijziging) {
    const verzoek = opnames.get(id);
    verzoek.onsuccess = () => {
      if (verzoek.result) opnames.put(Object.assign(verzoek.result, wijziging));
    };
  }

  return {
    beschikbaar() {
      return open().then(() => true, () => false);
    },
    begin(gegevens) {
      return inRij(() => transactie("readwrite", (opnames) => opnames.put(gegevens)));
    },
    voegStukjeToe(id, volgnummer, blob, seconden) {
      return inRij(() => transactie("readwrite", (opnames, stukjes) => {
        stukjes.put({ opnameId: id, volgnummer: volgnummer, blob: blob });
        pasAan(opnames, id, { seconden: Math.round(seconden) });
      }));
    },
    markeerKlaar(id, wijziging) {
      if (!id) return Promise.resolve();
      return inRij(() => transactie("readwrite", (opnames) => {
        pasAan(opnames, id, Object.assign({ klaar: true }, wijziging));
      }));
    },
    verwijder(id) {
      if (!id) return Promise.resolve();
      return inRij(() => transactie("readwrite", (opnames, stukjes) => {
        opnames.delete(id);
        stukjes.delete(bereik(id));
      }));
    },
    /** Alle opnames die nog niet zijn ingeleverd (nieuwste eerst). */
    async lijst() {
      await wachtrij;
      const alle = await transactie("readonly", (opnames, stukjes, uitkomst) => {
        const verzoek = opnames.getAll();
        verzoek.onsuccess = () => { uitkomst.waarde = verzoek.result; };
      });
      return (alle || []).sort((a, b) => b.tijdstip - a.tijdstip);
    },
    /** Maak van de bewaarde stukjes weer één audiobestand. */
    async laadOpname(id, mimeType) {
      await wachtrij;
      const stukken = await transactie("readonly", (opnames, stukjes, uitkomst) => {
        const verzoek = stukjes.getAll(bereik(id));
        verzoek.onsuccess = () => { uitkomst.waarde = verzoek.result; };
      });
      return new Blob((stukken || []).map((s) => s.blob), { type: mimeType });
    }
  };
})();

// ---------- 7h. Scherm aan houden tijdens het opnemen (Wake Lock) ----------

async function houdSchermAan() {
  if (!("wakeLock" in navigator) || toestand.schermSlot) return;
  try {
    const slot = await navigator.wakeLock.request("screen");
    if (toestand.scherm !== "opnemen") { // intussen al weg van het opnamescherm
      slot.release().catch(() => {});
      return;
    }
    toestand.schermSlot = slot;
    slot.addEventListener("release", () => {
      if (toestand.schermSlot === slot) toestand.schermSlot = null;
    });
  } catch (fout) {
    // Niet erg: dan kan het scherm wel donker worden. De controlepagina meldt dit.
    console.warn("Scherm aan houden lukt niet:", fout);
  }
}

function laatSchermLos() {
  const slot = toestand.schermSlot;
  toestand.schermSlot = null;
  if (slot) slot.release().catch(() => {});
}

// ---------- 7i. Een opname terugzetten na een crash of herladen ----------

/** Laat op het startscherm zien welke opnames nog niet zijn ingeleverd. */
async function toonHerstelOpties() {
  const vak = $("herstel");
  const lijst = $("herstel-lijst");
  let opnames = [];
  try {
    opnames = await Reserve.lijst();
  } catch (fout) {
    opnames = [];
  }
  lijst.replaceChildren();
  vak.hidden = opnames.length === 0;

  for (const opname of opnames) {
    const item = document.createElement("li");
    item.className = "herstel-item";
    const tekst = document.createElement("span");
    const wanneer = new Date(opname.tijdstip).toLocaleString("nl-NL", {
      weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"
    });
    tekst.textContent = opname.groep + " – \"" + opname.titel + "\" (" +
      alsDuurTekst(opname.seconden || 0) + ", " + wanneer + ")";
    const terug = document.createElement("button");
    terug.type = "button";
    terug.className = "knop hoofdknop";
    terug.textContent = "▶ Terugzetten";
    terug.addEventListener("click", () => zetOpnameTerug(opname));
    const weg = document.createElement("button");
    weg.type = "button";
    weg.className = "knop klein";
    weg.textContent = "Weggooien";
    weg.addEventListener("click", () => gooiReserveWeg(opname));
    item.append(tekst, terug, weg);
    lijst.append(item);
  }
}

async function zetOpnameTerug(opname) {
  const blob = await Reserve.laadOpname(opname.id, opname.mimeType);
  if (blob.size === 0) {
    await Reserve.verwijder(opname.id);
    toonHerstelOpties();
    return;
  }
  ruimOpnameOp();
  toestand.groep = opname.groep;
  toestand.titel = opname.titel;
  toestand.script = opname.script || "";
  toestand.opnameId = opname.id;
  toestand.opnameBlob = blob;
  toestand.opnameUrl = URL.createObjectURL(blob);
  toestand.mimeType = blob.type || opname.mimeType;
  toestand.extensie = extensieVoor(toestand.mimeType);
  toestand.duurSeconden = opname.seconden || 0;
  toestand.opnameTijdstip = new Date(opname.tijdstip);
  toestand.stopReden = "hersteld";
  if (CONFIG.GROEPEN.includes(opname.groep)) $("groep-keuze").value = opname.groep;
  $("titel-invoer").value = opname.titel;
  toonLuisteren();
}

async function gooiReserveWeg(opname) {
  const zeker = await vraagBevestiging(
    "Opname weggooien?",
    "Weet je het zeker? De opname \"" + opname.titel + "\" van " + opname.groep +
      " is dan echt weg. Dit kun je niet terugdraaien.",
    "Ja, weggooien"
  );
  if (!zeker) return;
  await Reserve.verwijder(opname.id);
  toonHerstelOpties();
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

  for (const id of ["download-audio", "klein-download-audio", "gmail-download-audio"]) {
    $(id).href = toestand.opnameUrl;
    $(id).download = audioNaam;
  }
  for (const id of ["download-script", "klein-download-script", "gmail-download-script"]) {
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
  } else if (toestand.stopReden === "hersteld") {
    melding.textContent = "Deze opname is teruggezet uit de reservekopie. Luister even of alles " +
      "erop staat. Is hij goed? Lever hem dan in.";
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

/** Gooi de huidige opname weg: uit het geheugen én uit de reservekopie. */
function gooiOpnameWeg() {
  if (toestand.opnameId) Reserve.verwijder(toestand.opnameId);
  toestand.opnameId = null;
  ruimOpnameOp();
}

/** Haal de huidige opname uit het geheugen (de reservekopie blijft staan). */
function ruimOpnameOp() {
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

/** Een uniek nummer voor elke opname (om dubbel inleveren te herkennen). */
function nieuwId() {
  if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * De "vingerafdruk" (SHA-256) van de opname. Apps Script rekent die na:
 * is er onderweg ook maar één byte veranderd of weggevallen, dan klopt
 * hij niet meer en weten we dat de opname niet goed is aangekomen.
 */
async function vingerafdruk(blob) {
  if (!window.crypto || !crypto.subtle) return undefined;
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Stuur gegevens naar Apps Script en geef het JSON-antwoord terug.
 * Gebruikt door het inleveren én door de controlepagina, zodat de
 * controle precies dezelfde route test.
 */
async function stuurNaarAppsScript(gegevens, timeoutSeconden) {
  const afbreker = new AbortController();
  const wekker = setTimeout(() => afbreker.abort(), timeoutSeconden * 1000);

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
      throw inleverFout("Apps Script gaf na " + timeoutSeconden +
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
  try {
    return JSON.parse(tekst);
  } catch (fout) {
    throw inleverFout("Apps Script stuurde geen JSON terug (misschien een inlogpagina). " +
      "Controleer of de URL op /exec eindigt en of de toegang op 'Anyone' staat.");
  }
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
  $("inleveren-gmail").hidden = true;
  $("knop-naar-begin").hidden = true;

  try {
    if (!inleverenIngesteld()) {
      // Geen Apps Script: inleveren gaat met Gmail (of anders met downloaden).
      if (gmailIngesteld()) {
        toonGmailRoute("hoofdroute");
      } else {
        toonMislukt(null);
      }
      return;
    }
    if (toestand.opnameBlob.size > MAX_UPLOAD_MB * 1024 * 1024) {
      throw inleverFout("De opname is groter dan " + MAX_UPLOAD_MB + " MB en kan niet worden geüpload.");
    }
    // Elke opname houdt bij elke poging hetzelfde nummer. Zo maakt Apps
    // Script geen dubbele bestanden als het antwoord de eerste keer niet aankwam.
    if (!toestand.opnameId) toestand.opnameId = nieuwId();

    const gegevens = {
      code: CONFIG.GEDEELDE_CODE,
      groep: toestand.groep,
      titel: toestand.titel,
      script: toestand.script,
      duurSeconden: toestand.duurSeconden,
      mimeType: toestand.mimeType,
      inleverId: toestand.opnameId,
      audioBytes: toestand.opnameBlob.size,               // voor de controle: compleet?
      audioSha256: await vingerafdruk(toestand.opnameBlob), // voor de controle: onbeschadigd?
      audioBase64: await blobNaarBase64(toestand.opnameBlob)
    };

    const uitkomst = await stuurNaarAppsScript(gegevens, CONFIG.UPLOAD_TIMEOUT_SECONDEN);
    if (!uitkomst || uitkomst.ok !== true) {
      throw inleverFout("Apps Script meldt: " + ((uitkomst && uitkomst.fout) || "onbekende fout"));
    }
    if (uitkomst.inleverId && uitkomst.inleverId !== toestand.opnameId) {
      throw inleverFout("Apps Script gaf een antwoord voor een andere opname terug. Probeer het opnieuw.");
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
  $("gelukt-kop").textContent = t("gelukt-kop");
  $("inleveren-gmail").hidden = true;
  $("inleveren-bezig").hidden = true;
  $("inleveren-mislukt").hidden = true;
  $("inleveren-gelukt").hidden = false;
  let details = "\"" + toestand.titel + "\" van " + toestand.groep + " (" +
    alsDuurTekst(toestand.duurSeconden) + ") is nu bij " + CONFIG.LEERKRACHTEN + ".";
  if (uitkomst && uitkomst.mailVerstuurd === false) {
    details += " (Voor " + aanspreek() + ": het bestand staat in Drive, maar de e-mail kon niet worden verstuurd.)";
  }
  $("gelukt-details").textContent = details;

  // Extra zekerheid: Apps Script heeft nagerekend dat alles compleet is.
  const controle = $("gelukt-controle");
  if (uitkomst && uitkomst.gecontroleerd === true) {
    controle.textContent = "✓ Gecontroleerd: de opname is compleet aangekomen (" +
      Math.round((uitkomst.bytes || toestand.opnameBlob.size) / 1024) + " kB)." +
      (uitkomst.dubbel ? " Hij was er al: er is niets dubbel opgeslagen." : "");
    controle.hidden = false;
  } else {
    controle.hidden = true;
  }

  // Ingeleverd, dus de reservekopie op deze Chromebook is niet meer nodig.
  Reserve.verwijder(toestand.opnameId);
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
}

/** Inleveren lukte niet (of staat uit): laat de downloadknoppen zien. */
function toonMislukt(fout) {
  zetDownloadsKlaar();
  $("inleveren-bezig").hidden = true;
  $("inleveren-gelukt").hidden = true;
  $("inleveren-mislukt").hidden = false;
  $("inleveren-gmail").hidden = true;
  $("mislukt-gedownload").hidden = true;
  $("knop-naar-gmail").hidden = !gmailIngesteld();

  if (fout === null) {
    // Er is geen Apps Script-adres ingevuld: alleen-downloaden-stand.
    $("kop-inleveren").textContent = "Inleveren met downloaden";
    $("mislukt-kop").textContent = "Inleveren gaat vandaag met downloaden.";
    $("mislukt-uitleg").textContent = "Download allebei de bestanden hieronder en lever ze in " +
      "zoals " + aanspreek() + " het heeft uitgelegd.";
    $("knop-opnieuw-inleveren").hidden = true;
    $("mislukt-technisch").textContent = "APPS_SCRIPT_URL in config.js is leeg.";
  } else {
    $("kop-inleveren").textContent = "Inleveren lukte niet";
    $("mislukt-kop").textContent = "Oeps, het inleveren is niet gelukt.";
    $("mislukt-uitleg").replaceChildren();
    const sterk = document.createElement("strong");
    sterk.textContent = "Geen paniek: jullie werk is niet weg! ";
    $("mislukt-uitleg").append(sterk, document.createTextNode(
      "Download allebei de bestanden hieronder en vertel " + aanspreek() + " dat het inleveren niet lukte."));
    $("knop-opnieuw-inleveren").hidden = false;
    $("mislukt-technisch").textContent = (fout && (fout.voorMeester || fout.message)) || "onbekende fout";
  }
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
}

function downloadGeklikt(soort) {
  if (soort === "audio") toestand.audioGedownload = true;
  if (toestand.scherm === "inleveren" && !$("inleveren-gmail").hidden) {
    const melding = $("gmail-gedownload");
    melding.textContent = toestand.audioGedownload
      ? "✓ De opname staat in de map Downloads. Ga door naar stap 2."
      : "✓ Het script staat in de map Downloads. Download ook de opname.";
    melding.hidden = false;
    werkGmailKnopBij();
    return;
  }
  if (toestand.scherm === "inleveren") {
    const melding = $("mislukt-gedownload");
    melding.textContent = soort === "audio"
      ? "✓ De opname wordt gedownload. Je vindt hem in de map Downloads."
      : "✓ Het script wordt gedownload. Je vindt het in de map Downloads.";
    melding.hidden = false;
  }
}

// ---------- 9b. Versturen met Gmail ----------
//
// Een link naar Gmail kan de ontvangers, het onderwerp en de tekst al
// invullen, maar GEEN bijlage meesturen (dat staat geen enkele browser toe).
// Daarom: 1) opname downloaden, 2) Gmail openen, 3) bijlage toevoegen.

// Gmail-links mogen niet te lang worden; is het script te lang, dan zetten
// we het niet in de mail (het zit dan alleen in de bijlage).
const GMAIL_MAX_LINK_LENGTE = 7000;

/** De geldige mailadressen uit config.js. */
function gmailOntvangers() {
  const lijst = Array.isArray(CONFIG.GMAIL_ONTVANGERS) ? CONFIG.GMAIL_ONTVANGERS : [];
  return lijst.map((adres) => String(adres).trim()).filter((adres) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(adres));
}

function gmailIngesteld() {
  return gmailOntvangers().length > 0;
}

/** De tekst van de mail. Met of zonder het hele script erin. */
function gmailTekst(metScript) {
  const basis = basisBestandsnaam();
  const tijdstip = (toestand.opnameTijdstip || new Date()).toLocaleString("nl-NL", {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
  const regels = [
    t("mail-aanhef"),
    "",
    t("mail-intro"),
    "",
    "Groep: " + toestand.groep,
    "Titel: " + toestand.titel,
    "Duur: " + alsDuurTekst(toestand.duurSeconden),
    "Opgenomen op: " + tijdstip,
    "",
    "In de bijlage:",
    "- de opname: " + basis + "." + toestand.extensie,
    "- het script: " + basis + ".txt",
    "",
    t("mail-groet") + " " + toestand.groep,
    ""
  ];
  if (metScript) {
    regels.push("----- Ons script -----", "", toestand.script, "");
  } else {
    regels.push("(Ons script is te lang voor in de mail. Het zit in de bijlage.)", "");
  }
  regels.push("Verstuurd vanuit de Podcaststudio.");
  return regels.join("\n");
}

/** De link die Gmail opent met een kant-en-klare nieuwe mail. */
function gmailLink() {
  const maak = (tekst) => "https://mail.google.com/mail/?view=cm&fs=1" +
    "&to=" + encodeURIComponent(gmailOntvangers().join(",")) +
    "&su=" + encodeURIComponent(t("mail-onderwerp") + " " + toestand.groep + " – " + toestand.titel) +
    "&body=" + encodeURIComponent(tekst);
  const metScript = maak(gmailTekst(true));
  return metScript.length <= GMAIL_MAX_LINK_LENGTE ? metScript : maak(gmailTekst(false));
}

/** "Open Gmail" werkt pas als de opname gedownload is (anders valt er niets toe te voegen). */
function werkGmailKnopBij() {
  const knop = $("gmail-openen");
  const klaar = toestand.audioGedownload && toestand.opnameBlob !== null;
  if (klaar) {
    knop.href = gmailLink();
    knop.classList.remove("uit");
    knop.removeAttribute("aria-disabled");
  } else {
    knop.removeAttribute("href"); // een link zonder adres doet niets
    knop.classList.add("uit");
    knop.setAttribute("aria-disabled", "true");
  }
  $("gmail-eerst").hidden = klaar;
}

/**
 * Laat de drie Gmail-stappen zien.
 * reden: "hoofdroute" (geen Apps Script) of "reserve" (Apps Script lukte niet).
 */
function toonGmailRoute(reden) {
  zetDownloadsKlaar();
  $("inleveren-bezig").hidden = true;
  $("inleveren-gelukt").hidden = true;
  $("inleveren-mislukt").hidden = true;
  $("inleveren-gmail").hidden = false;
  $("gmail-gedownload").hidden = true;

  const basis = basisBestandsnaam();
  $("gmail-bestand-audio").textContent = basis + "." + toestand.extensie;
  $("gmail-bestand-script").textContent = basis + ".txt";
  $("gmail-naar").textContent = gmailOntvangers().join(", ");
  $("gmail-intro").textContent = reden === "reserve" ? t("gmail-intro-reserve") : t("gmail-intro");
  $("kop-inleveren").textContent = "Inleveren met Gmail";
  werkGmailKnopBij();
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
}

/** De kinderen zeggen dat de mail verstuurd is. */
async function gmailVerstuurd() {
  const zeker = await vraagBevestiging(
    "Is de mail verstuurd?",
    "Hebben jullie in Gmail op Verzenden geklikt, en zat de opname erbij als bijlage?",
    "Ja, verstuurd!"
  );
  if (!zeker) return;
  toestand.ingeleverd = true;
  Reserve.verwijder(toestand.opnameId); // reservekopie niet meer nodig
  $("inleveren-gmail").hidden = true;
  $("inleveren-mislukt").hidden = true;
  $("inleveren-gelukt").hidden = false;
  $("kop-inleveren").textContent = "Verstuurd!";
  $("gelukt-kop").textContent = t("gmail-gelukt-kop");
  $("gelukt-details").textContent = "\"" + toestand.titel + "\" van " + toestand.groep +
    " gaat naar " + CONFIG.LEERKRACHTEN + ". Kijk voor de zekerheid in Gmail bij Verzonden: " +
    "daar moet jullie mail staan, met de opname erbij.";
  $("gelukt-controle").hidden = true;
  $("knop-naar-begin").hidden = false;
  $("kop-inleveren").focus();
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
  toonHerstelOpties();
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
// 11. CONTROLEPAGINA VOOR DE MEESTER (…/#controle)
// =====================================================================
//
// Open https://<jouw-site>/#controle en klik op "Start de controle".
// De pagina controleert config.js, deze browser en de echte verbinding
// met Apps Script (met dezelfde route als het inleveren), maar slaat
// niets op en verstuurt geen mail.

const CONTROLE_STATUS = {
  goed: { icoon: "✓", woord: "In orde" },
  letop: { icoon: "!", woord: "Let op" },
  fout: { icoon: "✗", woord: "Probleem" }
};
const STANDAARD_CODE = "verander-mij-podcast-2026";

/** Maak een kopje met een lijst; geeft een functie om regels toe te voegen. */
function controleGroep(vak, kop, telling) {
  const sectie = document.createElement("section");
  sectie.className = "kaart controle-groep";
  const titel = document.createElement("h2");
  titel.textContent = kop;
  const lijst = document.createElement("ul");
  lijst.className = "controle-lijst";
  sectie.append(titel, lijst);
  vak.append(sectie);

  return function meld(status, wat, uitleg) {
    telling[status] = (telling[status] || 0) + 1;
    const regel = document.createElement("li");
    regel.className = "controle-item " + status;
    const label = document.createElement("span");
    label.className = "controle-label";
    label.textContent = CONTROLE_STATUS[status].icoon + " " + CONTROLE_STATUS[status].woord;
    const tekst = document.createElement("span");
    const sterk = document.createElement("strong");
    sterk.textContent = wat;
    tekst.append(sterk);
    if (uitleg) tekst.append(document.createTextNode(" – " + uitleg));
    regel.append(label, tekst);
    lijst.append(regel);
  };
}

function controleerInstellingen(meld) {
  // Groepen
  const groepen = Array.isArray(CONFIG.GROEPEN) ? CONFIG.GROEPEN : [];
  const dubbel = groepen.filter((g, i) => groepen.indexOf(g) !== i);
  if (groepen.length === 0) {
    meld("fout", "Er staan geen groepen in GROEPEN.", "Vul de groepsnamen in config.js in.");
  } else if (dubbel.length > 0) {
    meld("fout", "Dubbele groepsnaam: " + dubbel.join(", ") + ".", "Elke groep moet een eigen naam hebben.");
  } else if (groepen.some((g) => /[\\/:*?"<>|]/.test(g))) {
    meld("letop", "Een groepsnaam bevat een teken als / : * ? \" < > |.",
      "Die tekens vallen weg in bestandsnamen. Kies liever alleen letters, cijfers en spaties.");
  } else {
    meld("goed", groepen.length + " groepen:", groepen.join(", "));
  }

  // Apps Script-URL
  const url = (CONFIG.APPS_SCRIPT_URL || "").trim();
  if (!url) {
    meld("letop", "APPS_SCRIPT_URL is leeg.",
      "De app werkt nu in downloadstand: kinderen downloaden hun opname en script zelf (handleiding stap c).");
  } else if (/\/dev(\?|$)/.test(url)) {
    meld("fout", "Dit is de /dev-testlink van Apps Script.",
      "Die werkt alleen als jij zelf bent ingelogd. Gebruik de web-app-URL die eindigt op /exec (handleiding stap b).");
  } else if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    meld("fout", "De Apps Script-URL lijkt niet te kloppen.",
      "Hij moet beginnen met https://script.google.com/ en eindigen op /exec.");
  } else {
    meld("goed", "De Apps Script-URL ziet er goed uit.", "Hij eindigt op /exec.");
  }

  // Gmail
  const gmail = gmailOntvangers();
  const opgegeven = Array.isArray(CONFIG.GMAIL_ONTVANGERS) ? CONFIG.GMAIL_ONTVANGERS : [];
  if (opgegeven.length > gmail.length) {
    meld("fout", "Een adres in GMAIL_ONTVANGERS klopt niet.", "Controleer: " + opgegeven.join(", "));
  } else if (gmail.length === 0) {
    meld(inleverenIngesteld() ? "goed" : "letop", "Versturen met Gmail staat uit (GMAIL_ONTVANGERS is leeg).",
      inleverenIngesteld() ? "" : "Zonder Apps Script en zonder Gmail moeten kinderen hun bestanden zelf inleveren.");
  } else {
    meld("goed", "Versturen met Gmail: de mail gaat naar " + gmail.join(", ") + ".",
      (inleverenIngesteld() ? "Gmail is de reserve als inleveren via Apps Script mislukt. "
        : "Gmail is nu de manier van inleveren. ") +
      "Test met een leerlingaccount of mailen naar buiten de school mag (handleiding: Versturen met Gmail).");
  }

  // Gedeelde code
  if (!CONFIG.GEDEELDE_CODE) {
    meld("fout", "GEDEELDE_CODE is leeg.", "Vul in config.js en Code.gs dezelfde code in.");
  } else if (CONFIG.GEDEELDE_CODE === STANDAARD_CODE) {
    meld("letop", "GEDEELDE_CODE is nog de standaardcode.",
      "Verander hem in config.js én in Code.gs (dezelfde code). Het is geen echte beveiliging, maar wel beter.");
  } else {
    meld("goed", "GEDEELDE_CODE is aangepast.", "");
  }

  // Tijden en grootte
  const max = Number(CONFIG.MAX_MINUTEN);
  const waarschuwing = Number(CONFIG.WAARSCHUWING_MINUTEN_VOOR_EINDE);
  const wpm = Number(CONFIG.WOORDEN_PER_MINUUT);
  if (!(max > 0 && max <= 30) || !(waarschuwing > 0 && waarschuwing < max) || !(wpm >= 60 && wpm <= 250)) {
    meld("letop", "Controleer MAX_MINUTEN, WAARSCHUWING_MINUTEN_VOOR_EINDE en WOORDEN_PER_MINUUT.",
      "Nu: " + CONFIG.MAX_MINUTEN + " min, " + CONFIG.WAARSCHUWING_MINUTEN_VOOR_EINDE + " min, " +
      CONFIG.WOORDEN_PER_MINUUT + " woorden per minuut.");
  } else {
    meld("goed", "Maximaal " + max + " minuten opnemen.",
      "Waarschuwing " + waarschuwing + " min van tevoren; spreektijd geschat met " + wpm + " woorden per minuut.");
  }
  const geschatMb = (Number(CONFIG.AUDIO_BITS_PER_SECONDE) * max * 60) / 8 / 1024 / 1024;
  if (!(geschatMb > 0) || geschatMb > MAX_UPLOAD_MB) {
    meld("fout", "Een opname van " + max + " minuten wordt te groot (ongeveer " + geschatMb.toFixed(1) + " MB).",
      "Maximaal " + MAX_UPLOAD_MB + " MB. Verlaag AUDIO_BITS_PER_SECONDE of MAX_MINUTEN.");
  } else {
    meld("goed", "Een opname van " + max + " minuten is ongeveer " + geschatMb.toFixed(1).replace(".", ",") + " MB.",
      "Dat past ruim (maximaal " + MAX_UPLOAD_MB + " MB).");
  }
}

async function controleerBrowser(meld) {
  if (!window.isSecureContext) {
    meld("fout", "De pagina is niet via https geopend.", "Opnemen werkt alleen via https:// (of localhost).");
  } else if (!browserKanOpnemen()) {
    meld("fout", "Deze browser kan niet opnemen.", "Gebruik Google Chrome op de Chromebook.");
  } else {
    meld("goed", "Deze browser kan opnemen.", "");
  }

  if (typeof window.MediaRecorder === "function") {
    const formaat = kiesOpnameFormaat();
    if (formaat.startsWith("audio/mp4;codecs=mp4a")) {
      meld("goed", "Opnameformaat: AAC in .m4a.", "Speelt op bijna alle telefoons en computers af.");
    } else if (formaat.startsWith("audio/mp4")) {
      meld("letop", "Opnameformaat: MP4 zonder AAC (meestal Opus in .m4a).",
        "Speelt in Chrome af. Controleer of het bestand ook in Drive en op een telefoon afspeelt.");
    } else if (formaat.startsWith("audio/webm")) {
      meld("letop", "Opnameformaat: WebM (Opus).",
        "Speelt in Chrome af, op een iPhone soms niet. Speelt Drive het niet af? Download het bestand.");
    } else {
      meld("letop", "De browser kiest zelf een opnameformaat.", "Test of het bestand afspeelt.");
    }
  }

  const proefSleutel = "podcaststudio:v1:controle";
  if (schrijfOpslag(proefSleutel, "ok") && leesOpslag(proefSleutel) === "ok") {
    meld("goed", "Scripts worden automatisch bewaard.", "Ook na herladen of dichtklappen.");
    try { localStorage.removeItem(proefSleutel); } catch (fout) { /* niet erg */ }
  } else {
    meld("fout", "Automatisch bewaren werkt niet in deze browser.",
      "Is dit een incognitovenster of gastsessie? Gebruik een gewoon venster met een leerlingaccount.");
  }

  if (await Reserve.beschikbaar()) {
    meld("goed", "Reservekopie van opnames werkt.",
      "Sluit de pagina per ongeluk, dan kan de opname worden teruggezet.");
  } else {
    meld("letop", "Reservekopie van opnames werkt niet.",
      "Opnemen kan wel, maar een opname is weg als de pagina sluit vóór het inleveren.");
  }

  if ("wakeLock" in navigator) {
    meld("goed", "Het scherm blijft aan tijdens het opnemen.", "");
  } else {
    meld("letop", "Deze browser kan het scherm niet aan houden.",
      "Het scherm kan donker worden tijdens lang voorlezen. Laat kinderen af en toe het touchpad aanraken.");
  }

  if (!navigator.onLine) {
    meld("fout", "Deze Chromebook is niet met internet verbonden.", "");
  }
}

async function controleerAppsScript(meld) {
  if (!inleverenIngesteld()) {
    meld("letop", "Overgeslagen: er is geen Apps Script-URL ingevuld.", "De app werkt in downloadstand.");
    return;
  }

  const begin = performance.now();
  let antwoord;
  try {
    antwoord = await stuurNaarAppsScript({ code: CONFIG.GEDEELDE_CODE, actie: "controle" }, 60);
  } catch (fout) {
    meld("fout", "Geen goed antwoord van Apps Script.", fout.voorMeester || fout.message);
    return;
  }
  const seconden = ((performance.now() - begin) / 1000).toFixed(1).replace(".", ",");

  if (!antwoord || antwoord.ok !== true) {
    const bericht = (antwoord && antwoord.fout) || "onbekende fout";
    if (/code klopt niet/i.test(bericht)) {
      meld("goed", "Apps Script is bereikbaar.", "Antwoord in " + seconden + " seconden.");
      meld("fout", "GEDEELDE_CODE is niet gelijk in config.js en Code.gs.", "Maak ze precies hetzelfde.");
    } else if (/onbekende groep/i.test(bericht)) {
      meld("goed", "Apps Script is bereikbaar.", "Antwoord in " + seconden + " seconden.");
      meld("fout", "Er draait een oude versie van Code.gs.",
        "Plak de nieuwste Code.gs en implementeer een nieuwe versie (handleiding stap b, tip).");
    } else {
      meld("fout", "Apps Script meldt: " + bericht, "");
    }
    return;
  }

  meld("goed", "Apps Script is bereikbaar en antwoordt.",
    "Backendversie " + (antwoord.versie || "onbekend") + ", antwoord in " + seconden + " seconden.");
  meld("goed", "GEDEELDE_CODE is gelijk in config.js en Code.gs.", "");

  const hier = Array.isArray(CONFIG.GROEPEN) ? CONFIG.GROEPEN : [];
  const daar = Array.isArray(antwoord.groepen) ? antwoord.groepen : [];
  const alleenHier = hier.filter((g) => !daar.includes(g));
  const alleenDaar = daar.filter((g) => !hier.includes(g));
  if (alleenHier.length === 0 && alleenDaar.length === 0) {
    meld("goed", "De groepen zijn gelijk in config.js en Code.gs.", "");
  } else {
    const delen = [];
    if (alleenHier.length) delen.push("alleen in config.js: " + alleenHier.join(", "));
    if (alleenDaar.length) delen.push("alleen in Code.gs: " + alleenDaar.join(", "));
    meld("fout", "De groepen zijn niet gelijk.",
      delen.join("; ") + ". Inleveren mislukt voor groepen die alleen in config.js staan.");
  }

  if (antwoord.ontvangersIngevuld) {
    meld("goed", "Mailadressen (ONTVANGERS) zijn ingevuld.", "");
  } else {
    meld("fout", "Mailadressen (ONTVANGERS) zijn nog niet ingevuld in Code.gs.",
      "Bestanden komen wel in Drive, maar er gaat geen mail weg.");
  }

  if (antwoord.mapBereikbaar) {
    meld("goed", "De Drive-map is bereikbaar.", "");
  } else {
    meld("fout", "De Drive-map is niet bereikbaar.", "Kijk bij Uitvoeringen in Apps Script voor details.");
  }

  if (typeof antwoord.mailQuotum === "number") {
    if (antwoord.mailQuotum < 20) {
      meld("letop", "Apps Script kan vandaag nog maar " + antwoord.mailQuotum + " mails versturen.",
        "Bij elke inlevering gaat er één mail weg.");
    } else {
      meld("goed", "Apps Script kan vandaag nog " + antwoord.mailQuotum + " mails versturen.", "");
    }
  }
}

async function voerControleUit() {
  const knop = $("knop-controle-start");
  const vak = $("controle-resultaten");
  const samenvatting = $("controle-samenvatting");
  knop.disabled = true;
  vak.replaceChildren();
  samenvatting.className = "controle-uitslag";
  samenvatting.textContent = "Bezig met controleren…";
  samenvatting.hidden = false;

  const telling = { goed: 0, letop: 0, fout: 0 };
  try {
    controleerInstellingen(controleGroep(vak, "1. Instellingen in config.js", telling));
    await controleerBrowser(controleGroep(vak, "2. Deze browser en Chromebook", telling));
    await controleerAppsScript(controleGroep(vak, "3. Verbinding met Apps Script", telling));
  } catch (fout) {
    console.error("Controle mislukt:", fout);
    controleGroep(vak, "Onverwachte fout", telling)("fout", "De controle zelf liep vast.", String(fout && fout.message));
  }

  if (telling.fout > 0) {
    samenvatting.className = "controle-uitslag fout";
    samenvatting.textContent = "✗ " + telling.fout + (telling.fout === 1 ? " probleem" : " problemen") +
      " gevonden. Los " + (telling.fout === 1 ? "dat" : "die") + " eerst op en controleer opnieuw.";
  } else if (telling.letop > 0) {
    samenvatting.className = "controle-uitslag letop";
    samenvatting.textContent = "! Geen problemen, wel " + telling.letop +
      (telling.letop === 1 ? " aandachtspunt" : " aandachtspunten") + ". Lees ze even na.";
  } else {
    samenvatting.className = "controle-uitslag goed";
    samenvatting.textContent = "✓ Alles in orde. Doe nu nog één echte proefopname met inleveren (handleiding stap f).";
  }
  knop.disabled = false;
}

/** Test 5 seconden lang of de microfoon geluid hoort. */
async function testMicrofoonVoorControle() {
  const knop = $("knop-controle-microfoon");
  const uitslag = $("controle-microfoon-uitslag");
  uitslag.hidden = false;
  uitslag.className = "controle-uitslag";
  if (!browserKanOpnemen()) {
    uitslag.className = "controle-uitslag fout";
    uitslag.textContent = "✗ Deze browser kan niet opnemen. Gebruik Google Chrome.";
    return;
  }
  knop.disabled = true;
  uitslag.textContent = "Praat 5 seconden hardop, op de afstand waarop de kinderen straks praten…";

  let stroom = null;
  let context = null;
  try {
    stroom = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const AudioContextKlasse = window.AudioContext || window.webkitAudioContext;
    context = new AudioContextKlasse();
    if (context.state === "suspended") await context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stroom).connect(analyser);
    const metingen = new Float32Array(analyser.fftSize);
    let piek = -100;
    const einde = performance.now() + 5000;
    while (performance.now() < einde) {
      analyser.getFloatTimeDomainData(metingen);
      let som = 0;
      for (let i = 0; i < metingen.length; i++) som += metingen[i] * metingen[i];
      piek = Math.max(piek, 20 * Math.log10(Math.sqrt(som / metingen.length) || 0.000001));
      await wacht(100);
    }
    const spoor = stroom.getAudioTracks()[0];
    const naam = (spoor && spoor.label) || "onbekende microfoon";
    if (piek > -36) {
      uitslag.className = "controle-uitslag goed";
      uitslag.textContent = "✓ De microfoon werkt (" + naam + "; hardste geluid " + Math.round(piek) + " dB).";
    } else if (piek > -60) {
      uitslag.className = "controle-uitslag letop";
      uitslag.textContent = "! De microfoon hoort maar heel weinig (" + naam + "; " + Math.round(piek) +
        " dB). Praat harder, kom dichterbij, of kies in ChromeOS een andere microfoon.";
    } else {
      uitslag.className = "controle-uitslag fout";
      uitslag.textContent = "✗ De microfoon hoort niets (" + naam + "). Is hij gedempt of is de " +
        "verkeerde microfoon gekozen? (ChromeOS: klok rechtsonder → pijltje bij het volume.)";
    }
  } catch (fout) {
    uitslag.className = "controle-uitslag fout";
    uitslag.textContent = "✗ " + uitlegBijMicrofoonFout(fout);
  } finally {
    if (stroom) stroom.getTracks().forEach((spoor) => spoor.stop());
    if (context) context.close().catch(() => {});
    knop.disabled = false;
  }
}

/** Laat de controlepagina zien als het adres eindigt op #controle. */
function volgAdres() {
  if (location.hash === "#controle") {
    if (toestand.status === "uit") toonScherm("controle");
  } else if (toestand.scherm === "controle") {
    toonScherm("start");
  }
}


// =====================================================================
// 12. OPSTARTEN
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
  $("knop-naar-gmail").addEventListener("click", () => toonGmailRoute("reserve"));
  $("gmail-klaar").addEventListener("click", gmailVerstuurd);
  $("gmail-download-audio").addEventListener("click", () => downloadGeklikt("audio"));
  $("gmail-download-script").addEventListener("click", () => downloadGeklikt("script"));
  $("gmail-openen").addEventListener("click", (gebeurtenis) => {
    if (!$("gmail-openen").hasAttribute("href")) gebeurtenis.preventDefault();
  });
  $("knop-terug-luisteren").addEventListener("click", () => toonScherm("luisteren"));
  $("knop-naar-begin").addEventListener("click", naarBegin);

  // Downloads (groot en klein)
  $("download-audio").addEventListener("click", () => downloadGeklikt("audio"));
  $("klein-download-audio").addEventListener("click", () => downloadGeklikt("audio"));
  $("download-script").addEventListener("click", () => downloadGeklikt("script"));
  $("klein-download-script").addEventListener("click", () => downloadGeklikt("script"));

  // Controlepagina
  $("knop-controle-start").addEventListener("click", voerControleUit);
  $("knop-controle-microfoon").addEventListener("click", testMicrofoonVoorControle);
  window.addEventListener("hashchange", volgAdres);

  // Scherm weer aan houden als de kinderen terugkomen naar dit tabblad.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && toestand.scherm === "opnemen") houdSchermAan();
  });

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

// ---------- Instellingen uit het bedieningspaneel toepassen ----------

/**
 * Voorbeeldstand: het bedieningspaneel opent de site met "?concept" erachter.
 * Dan gebruiken we de (nog niet opgeslagen) wijzigingen uit dit apparaat.
 */
function laadConcept() {
  if (!new URLSearchParams(location.search).has("concept")) return false;
  try {
    const concept = JSON.parse(leesOpslag("podcaststudio:concept"));
    if (!concept || typeof concept !== "object") return false;
    Object.assign(CONFIG, concept);
    return true;
  } catch (fout) {
    return false;
  }
}

/** Zet alle eigen teksten uit config.js (TEKSTEN) op de pagina. */
function pasTekstenToe() {
  const eigen = CONFIG.TEKSTEN || {};
  document.querySelectorAll("[data-tekst]").forEach((element) => {
    const tekst = eigen[element.dataset.tekst];
    if (typeof tekst !== "string" || tekst.trim() === "") {
      // Geen eigen tekst: de standaard laten staan, maar wel met de juiste aanspreekvorm.
      if (element.dataset.tekstAttr) {
        element.setAttribute(element.dataset.tekstAttr, metAanspreekvorm(element.getAttribute(element.dataset.tekstAttr) || ""));
      } else {
        const loper = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (loper.nextNode()) loper.currentNode.nodeValue = metAanspreekvorm(loper.currentNode.nodeValue);
      }
      return;
    }
    if (element.dataset.tekstAttr) {
      element.setAttribute(element.dataset.tekstAttr, tekst.replace(/\*\*/g, ""));
    } else {
      zetTekstMetVet(element, tekst);
    }
  });
  document.title = t("sitenaam") || document.querySelector('[data-tekst="sitenaam"]').textContent;
}

/** Een iets donkerdere versie van een kleur (voor als je met de muis over een knop gaat). */
function donkerder(hex, factor) {
  const getal = parseInt(hex.slice(1), 16);
  const kanaal = (schuif) => Math.round(((getal >> schuif) & 255) * factor);
  return "#" + [16, 8, 0].map((schuif) => kanaal(schuif).toString(16).padStart(2, "0")).join("");
}

/** Zet de kleuren uit config.js (KLEUREN) in de CSS-variabelen. */
function pasKleurenToe() {
  const kleuren = CONFIG.KLEUREN || {};
  const isKleur = (k) => typeof k === "string" && /^#[0-9a-f]{6}$/i.test(k);
  const wortel = document.documentElement.style;
  if (isKleur(kleuren.hoofdkleur)) {
    wortel.setProperty("--hoofdkleur", kleuren.hoofdkleur);
    wortel.setProperty("--hoofdkleur-donker", donkerder(kleuren.hoofdkleur, 0.75));
    const thema = document.querySelector('meta[name="theme-color"]');
    if (thema) thema.setAttribute("content", kleuren.hoofdkleur);
  }
  if (isKleur(kleuren.achtergrond)) wortel.setProperty("--achtergrond", kleuren.achtergrond);
  if (isKleur(kleuren.autocue)) wortel.setProperty("--autocue-achtergrond", kleuren.autocue);
  if (Array.isArray(kleuren.sprekers)) {
    kleuren.sprekers.slice(0, AANTAL_SPREKERKLEUREN).forEach((kleur, i) => {
      if (isKleur(kleur)) wortel.setProperty("--spreker-" + i, kleur);
    });
  }
}

function start() {
  const isConcept = laadConcept();
  const problemen = controleerConfig();
  if (problemen.length > 0) {
    const melding = $("melding-browser");
    melding.textContent = "De Podcaststudio is nog niet goed ingesteld. Vraag " + aanspreek() + " om hulp. " +
      "(Voor " + aanspreek() + ": " + problemen.join(" ") + ")";
    melding.hidden = false;
    if (typeof CONFIG === "undefined") return;
  }

  pasTekstenToe();
  pasKleurenToe();
  vulGroepenlijst();
  koppelKnoppen();

  if (isConcept) {
    const melding = document.createElement("div");
    melding.className = "melding info concept-melding";
    melding.setAttribute("role", "status");
    melding.textContent = "Voorbeeld uit het bedieningspaneel: je ziet de wijzigingen die nog niet zijn " +
      "opgeslagen. Alleen op deze computer. Inleveren werkt wel echt.";
    $("hoofd").prepend(melding);
  }

  // Standaardinstellingen voor de autocue uit config.js.
  const standaardGrootte = Number(instelling("LETTERGROOTTE", LETTER.standaard));
  if (standaardGrootte >= LETTER.min && standaardGrootte <= LETTER.max) LETTER.standaard = standaardGrootte;
  toestand.lettergrootte = LETTER.standaard;
  const standaardSnelheid = Number(instelling("SCROLLSNELHEID", 3));
  if (standaardSnelheid >= 1 && standaardSnelheid <= 10) $("scroll-snelheid").value = String(standaardSnelheid);
  $("autoscroll-aan").checked = instelling("AUTOSCROLL_AAN", false) === true;
  $("scroll-snelheid").disabled = !$("autoscroll-aan").checked;

  // Bewaarde keuzes van deze Chromebook terugzetten (die gaan voor).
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
      "schrijven. Gebruik Google Chrome op de Chromebook om op te nemen, of vraag " + aanspreek() + ".";
    melding.hidden = false;
  }

  toonScherm("start", false);
  toonHerstelOpties();
  if (location.hash === "#controle") volgAdres();
}

start();
