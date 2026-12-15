// =====================================================================
//  PODCASTSTUDIO – beheer.js (het bedieningspaneel)
//
//  Hoe het werkt:
//   1. We lezen de huidige instellingen uit config.js (de variabele CONFIG)
//      en de standaardteksten uit index.html (elementen met data-tekst).
//   2. Uit de lijst VELDEN hieronder maken we het formulier.
//   3. Bij elke wijziging controleren we alles en bewaren we een "concept"
//      op deze computer (localStorage). index.html?concept laat dat zien.
//   4. Opslaan: we maken een nieuwe config.js. Die kun je downloaden, of
//      we zetten hem met de GitHub-API direct in de repository.
//
//  Inhoud:
//   1. Hulpfuncties   2. Velden (wat is aanpasbaar)   3. Controles
//   4. Formulier maken   5. Concept en wijzigingen   6. config.js maken
//   7. Opslaan (download, kopiëren, GitHub)   8. Opstarten
// =====================================================================

"use strict";

const CONCEPT_SLEUTEL = "podcaststudio:concept";
const CONCEPT_TIJD_SLEUTEL = "podcaststudio:concept-tijd";
const TOKEN_SLEUTEL = "podcaststudio:github-token"; // alleen in sessionStorage
const STANDAARD_CODE = "verander-mij-podcast-2026";
const MAX_UPLOAD_MB = 25; // gelijk aan app.js en Code.gs

// =====================================================================
// 1. HULPFUNCTIES
// =====================================================================

function $(id) {
  return document.getElementById(id);
}

/** Een diepe kopie (zodat wijzigingen het origineel niet raken). */
function kopie(waarde) {
  return JSON.parse(JSON.stringify(waarde === undefined ? null : waarde));
}

/** Waarde ophalen via een pad als "KLEUREN.sprekers.2". */
function haal(object, pad) {
  return pad.split(".").reduce((o, deel) => (o === null || o === undefined ? undefined : o[deel]), object);
}

/** Waarde zetten via een pad; ontbrekende tussenstukken worden gemaakt. */
function zet(object, pad, waarde) {
  const delen = pad.split(".");
  let o = object;
  delen.slice(0, -1).forEach((deel, i) => {
    if (o[deel] === undefined || o[deel] === null) o[deel] = /^\d+$/.test(delen[i + 1]) ? [] : {};
    o = o[deel];
  });
  o[delen[delen.length - 1]] = waarde;
}

/** Relatieve helderheid (WCAG) van een #rrggbb-kleur. */
function helderheid(hex) {
  const getal = parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((schuif) => {
    const c = ((getal >> schuif) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }).reduce((som, c, i) => som + c * [0.2126, 0.7152, 0.0722][i], 0);
}

/** Contrast tussen twee kleuren (1 = geen contrast, 21 = zwart op wit). */
function contrast(a, b) {
  const la = helderheid(a);
  const lb = helderheid(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const isKleur = (k) => typeof k === "string" && /^#[0-9a-f]{6}$/i.test(k);
const isMail = (a) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(a);

/** Tekst (UTF-8) naar base64, voor de GitHub-API. */
function naarBase64(tekst) {
  let binair = "";
  new TextEncoder().encode(tekst).forEach((b) => { binair += String.fromCharCode(b); });
  return btoa(binair);
}

/** Base64 van de GitHub-API terug naar tekst. */
function vanBase64(b64) {
  const binair = atob(String(b64).replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binair, (c) => c.charCodeAt(0)));
}

/** "Weet je het zeker?"-venster (zelfde als in de app). */
function vraagBevestiging(titel, tekst, jaTekst) {
  const venster = $("bevestig-dialoog");
  $("bevestig-titel").textContent = titel;
  $("bevestig-tekst").textContent = tekst;
  $("bevestig-ja").textContent = jaTekst || "Ja";
  venster.returnValue = "";
  return new Promise((klaar) => {
    venster.addEventListener("close", () => klaar(venster.returnValue === "ja"), { once: true });
    venster.showModal();
    $("bevestig-nee").focus();
  });
}


// =====================================================================
// 2. VELDEN: alles wat in het paneel aanpasbaar is
// =====================================================================
//
// soort: "tekst" | "getal" | "keuze" | "janee" | "lijst" (één per regel) | "kleur"
// Elk veld heeft een label (vet) en een uitleg (klein eronder). Die komen
// ook als commentaar in de nieuwe config.js.

const VELDEN = [
  {
    sectie: "Inleveren",
    velden: [
      { pad: "APPS_SCRIPT_URL", soort: "tekst", label: "Apps Script-URL",
        uitleg: "De web-app-URL van Apps Script (eindigt op /exec). Leeg = geen Apps Script; dan wordt Gmail of downloaden gebruikt." },
      { pad: "GEDEELDE_CODE", soort: "tekst", label: "Gedeelde code",
        uitleg: "Moet precies gelijk zijn aan GEDEELDE_CODE in Code.gs. Geen echte beveiliging: iedereen kan hem lezen." },
      { pad: "GMAIL_ONTVANGERS", soort: "lijst", label: "Gmail: naar wie gaat de mail?",
        uitleg: "Eén mailadres per regel. Leeg = geen Gmail-knop. Let op: deze adressen zijn openbaar." },
      { pad: "UPLOAD_TIMEOUT_SECONDEN", soort: "getal", min: 30, max: 600, stap: 10, label: "Wachttijd inleveren (seconden)",
        uitleg: "Zo lang wachten we op Apps Script voordat we het inleveren als mislukt zien." }
    ]
  },
  {
    sectie: "Groepen",
    velden: [
      { pad: "GROEPEN", soort: "lijst", label: "Groepsnamen",
        uitleg: "Eén groep per regel. Geen namen van kinderen. Gebruik je Apps Script? Zet dezelfde namen in GELDIGE_GROEPEN in Code.gs." }
    ]
  },
  {
    sectie: "Opnemen",
    velden: [
      { pad: "MAX_MINUTEN", soort: "getal", min: 1, max: 30, stap: 1, label: "Maximale opnameduur (minuten)", uitleg: "Daarna stopt de opname vanzelf." },
      { pad: "WAARSCHUWING_MINUTEN_VOOR_EINDE", soort: "getal", min: 0.5, max: 10, stap: 0.5, label: "Waarschuwing vóór het einde (minuten)", uitleg: "Zo lang vóór het einde verschijnt 'Rond jullie podcast af'." },
      { pad: "AFTELLEN_SECONDEN", soort: "getal", min: 0, max: 10, stap: 1, label: "Aftellen vóór het opnemen (seconden)", uitleg: "0 = niet aftellen." },
      { pad: "STILTE_WAARSCHUWING_SECONDEN", soort: "getal", min: 3, max: 60, stap: 1, label: "Stiltewaarschuwing na (seconden)", uitleg: "Hoort de microfoon zo lang niets, dan verschijnt 'We horen bijna niets'." },
      { pad: "AUDIO_BITS_PER_SECONDE", soort: "keuze", label: "Geluidskwaliteit",
        opties: [[32000, "32 kbit/s – klein bestand, spraak nog goed"], [48000, "48 kbit/s"], [64000, "64 kbit/s – aangeraden"], [96000, "96 kbit/s"], [128000, "128 kbit/s – groot bestand"]],
        uitleg: "Hoger = beter geluid, maar grotere bestanden." }
    ]
  },
  {
    sectie: "Script en autocue",
    velden: [
      { pad: "WOORDEN_PER_MINUUT", soort: "getal", min: 60, max: 250, stap: 5, label: "Woorden per minuut", uitleg: "Alleen voor de GESCHATTE spreektijd bij het script." },
      { pad: "LETTERGROOTTE", soort: "getal", min: 20, max: 80, stap: 4, label: "Standaard lettergrootte autocue (pixels)", uitleg: "Kinderen kunnen het zelf nog groter of kleiner maken." },
      { pad: "SCROLLSNELHEID", soort: "getal", min: 1, max: 10, stap: 1, label: "Standaard scrollsnelheid (1 t/m 10)", uitleg: "Snelheid van automatisch scrollen." },
      { pad: "AUTOSCROLL_AAN", soort: "janee", label: "Automatisch scrollen staat standaard aan", uitleg: "Uit = de kinderen zetten het zelf aan." }
    ]
  },
  {
    sectie: "Namen",
    velden: [
      { pad: "LEERKRACHTEN", soort: "tekst", label: "Naam van de leerkrachten", uitleg: "Bijvoorbeeld in 'is nu bij meester Gijs en meester Ruben'." },
      { pad: "LEERKRACHT_AANSPREEKVORM", soort: "tekst", label: "Hoe kinderen de leerkracht noemen", uitleg: "Bijvoorbeeld 'de meester' of 'de juf', in 'Vraag de meester om hulp'." }
    ]
  },
  {
    sectie: "Kleuren",
    velden: [
      { pad: "KLEUREN.hoofdkleur", soort: "kleur", label: "Hoofdkleur", uitleg: "Kop bovenaan en grote knoppen (met witte tekst erop)." },
      { pad: "KLEUREN.achtergrond", soort: "kleur", label: "Achtergrond", uitleg: "Achtergrond van de pagina (met donkere tekst erop)." },
      { pad: "KLEUREN.autocue", soort: "kleur", label: "Achtergrond autocue", uitleg: "Achter het script tijdens het opnemen. Donker leest het rustigst." },
      { pad: "KLEUREN.sprekers.0", soort: "kleur", label: "Spreker 1", uitleg: "Wie als eerste praat." },
      { pad: "KLEUREN.sprekers.1", soort: "kleur", label: "Spreker 2", uitleg: "" },
      { pad: "KLEUREN.sprekers.2", soort: "kleur", label: "Spreker 3", uitleg: "" },
      { pad: "KLEUREN.sprekers.3", soort: "kleur", label: "Spreker 4", uitleg: "" },
      { pad: "KLEUREN.sprekers.4", soort: "kleur", label: "Spreker 5", uitleg: "" },
      { pad: "KLEUREN.sprekers.5", soort: "kleur", label: "Spreker 6", uitleg: "Zijn er meer sprekers, dan begint het weer bij spreker 1." }
    ]
  }
  // De sectie "Teksten" wordt hieronder automatisch gemaakt uit index.html.
];

// Standaardwaarden voor instellingen die in een oude config.js misschien ontbreken.
const STANDAARD = {
  APPS_SCRIPT_URL: "", GEDEELDE_CODE: STANDAARD_CODE, GMAIL_ONTVANGERS: [], UPLOAD_TIMEOUT_SECONDEN: 180,
  GROEPEN: [], MAX_MINUTEN: 10, WAARSCHUWING_MINUTEN_VOOR_EINDE: 1, AFTELLEN_SECONDEN: 3,
  STILTE_WAARSCHUWING_SECONDEN: 8, AUDIO_BITS_PER_SECONDE: 64000, WOORDEN_PER_MINUUT: 120,
  LETTERGROOTTE: 36, SCROLLSNELHEID: 3, AUTOSCROLL_AAN: false,
  LEERKRACHTEN: "meester Gijs en meester Ruben", LEERKRACHT_AANSPREEKVORM: "de meester",
  KLEUREN: { hoofdkleur: "#4b2fd0", achtergrond: "#f4f2fb", autocue: "#14161f",
    sprekers: ["#ffd966", "#7fd8ff", "#ffa3cf", "#9feb9f", "#ffbd80", "#cdbfff"] },
  TEKSTEN: {}
};

// Wordt gevuld bij het opstarten.
let ORIGINEEL = null;      // de instellingen zoals ze nu live staan
let waarden = null;        // de instellingen zoals ze in het paneel staan
let geladenTekst = "";     // de tekst van config.js zoals die geladen is
let teksten = [];          // [{ sleutel, standaard, scherm, omschrijving, lang }]
let conceptOpen = false;   // staat er nog een oud concept waar nog niet over beslist is?


// =====================================================================
// 3. CONTROLES – geeft per veld een lijst { niveau: "fout"|"letop", tekst }
// =====================================================================

function controleerVeld(pad, w) {
  const v = haal(w, pad);
  const uit = [];
  const fout = (tekst) => uit.push({ niveau: "fout", tekst });
  const letop = (tekst) => uit.push({ niveau: "letop", tekst });
  const veld = alleVelden().find((x) => x.pad === pad);

  if (veld && veld.soort === "getal") {
    if (typeof v !== "number" || !isFinite(v)) fout("Vul een getal in.");
    else if (v < veld.min || v > veld.max) fout("Kies een getal van " + veld.min + " t/m " + veld.max + ".");
  }
  if (veld && veld.soort === "kleur" && !isKleur(v)) fout("Kies een kleur.");

  switch (pad) {
    case "APPS_SCRIPT_URL":
      if (v && /\/dev(\?|$)/.test(v)) fout("Dit is de /dev-testlink. Gebruik de web-app-URL die eindigt op /exec.");
      else if (v && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(v)) fout("Moet beginnen met https://script.google.com/ en eindigen op /exec.");
      break;
    case "GEDEELDE_CODE":
      if (!v) fout("Vul een code in.");
      else if (v === STANDAARD_CODE) letop("Dit is nog de standaardcode. Verander hem (ook in Code.gs).");
      break;
    case "GMAIL_ONTVANGERS":
      (v || []).filter((a) => !isMail(a)).forEach((a) => fout("Geen geldig mailadres: " + a));
      if ((v || []).length === 0 && !w.APPS_SCRIPT_URL) letop("Geen Apps Script en geen Gmail: kinderen moeten hun bestanden zelf inleveren.");
      break;
    case "GROEPEN": {
      const lijst = v || [];
      if (lijst.length === 0) fout("Vul minstens één groep in.");
      const dubbel = lijst.filter((g, i) => lijst.indexOf(g) !== i);
      if (dubbel.length) fout("Dubbele groepsnaam: " + [...new Set(dubbel)].join(", "));
      if (lijst.some((g) => /[\\/:*?"<>|]/.test(g))) letop("Tekens als / : * ? \" < > | vallen weg in bestandsnamen.");
      if (lijst.some((g) => g.length > 40)) letop("Een groepsnaam is erg lang (meer dan 40 tekens).");
      if (w.APPS_SCRIPT_URL) letop("Gebruik je Apps Script? Zet precies dezelfde groepen in GELDIGE_GROEPEN in Code.gs.");
      break;
    }
    case "MAX_MINUTEN": {
      const mb = (Number(w.AUDIO_BITS_PER_SECONDE) * v * 60) / 8 / 1024 / 1024;
      if (mb > MAX_UPLOAD_MB) fout("Zo wordt een opname ongeveer " + mb.toFixed(1) + " MB; maximaal " + MAX_UPLOAD_MB + " MB. Kies korter of een lagere kwaliteit.");
      break;
    }
    case "WAARSCHUWING_MINUTEN_VOOR_EINDE":
      if (typeof v === "number" && v >= w.MAX_MINUTEN) fout("Moet korter zijn dan de maximale opnameduur.");
      break;
    case "LEERKRACHTEN":
    case "LEERKRACHT_AANSPREEKVORM":
      if (!v || !String(v).trim()) fout("Vul dit in.");
      break;
    case "KLEUREN.hoofdkleur":
      if (isKleur(v)) {
        const c = contrast(v, "#ffffff");
        if (c < 3) fout("Witte tekst is hierop slecht te lezen (contrast " + c.toFixed(1) + ":1). Kies een donkerdere kleur.");
        else if (c < 4.5) letop("Witte tekst is hierop matig te lezen (contrast " + c.toFixed(1) + ":1; beter is 4,5:1 of meer).");
      }
      break;
    case "KLEUREN.achtergrond":
      if (isKleur(v)) {
        const c = contrast(v, "#1d1b2e");
        if (c < 4.5) fout("De donkere tekst is hierop slecht te lezen (contrast " + c.toFixed(1) + ":1). Kies een lichtere kleur.");
        else if (c < 7) letop("De tekst is hierop wat minder goed te lezen (contrast " + c.toFixed(1) + ":1).");
      }
      break;
    case "KLEUREN.autocue":
      if (isKleur(v) && contrast(v, "#f2f2f2") < 7) letop("De autocue leest het best met een donkere achtergrond.");
      break;
    default:
      if (pad.startsWith("KLEUREN.sprekers.") && isKleur(v) && isKleur(haal(w, "KLEUREN.autocue"))) {
        const c = contrast(v, w.KLEUREN.autocue);
        if (c < 4.5) fout("Slecht te lezen op de autocue (contrast " + c.toFixed(1) + ":1). Kies een lichtere kleur.");
        else if (c < 7) letop("Matig te lezen op de autocue (contrast " + c.toFixed(1) + ":1; beter is 7:1 of meer).");
      }
      if (pad.startsWith("TEKSTEN.") && typeof v === "string" && v.length > 600) letop("Deze tekst is erg lang.");
  }
  return uit;
}

function alleVelden() {
  return VELDEN.flatMap((s) => s.velden);
}

/** Alle controles van het hele formulier. */
function controleerAlles() {
  const uit = [];
  for (const veld of alleVelden()) {
    controleerVeld(veld.pad, waarden).forEach((m) => uit.push(Object.assign({ pad: veld.pad, label: veld.label }, m)));
  }
  for (const tekst of teksten) {
    controleerVeld("TEKSTEN." + tekst.sleutel, waarden).forEach((m) =>
      uit.push(Object.assign({ pad: "TEKSTEN." + tekst.sleutel, label: tekst.scherm + ": " + tekst.omschrijving }, m)));
  }
  return uit;
}


// =====================================================================
// 4. HET FORMULIER MAKEN
// =====================================================================

/** Lees de standaardteksten uit index.html (alles met data-tekst). */
async function leesTeksten() {
  const antwoord = await fetch("index.html", { cache: "no-store" });
  if (!antwoord.ok) throw new Error("index.html kon niet worden geladen (" + antwoord.status + ")");
  const pagina = new DOMParser().parseFromString(await antwoord.text(), "text/html");
  const gevonden = new Map();
  pagina.querySelectorAll("[data-tekst]").forEach((el) => {
    const sleutel = el.dataset.tekst;
    if (gevonden.has(sleutel)) return;
    const isPre = el.tagName === "PRE";
    const ruw = el.dataset.tekstAttr ? el.getAttribute(el.dataset.tekstAttr) : el.textContent;
    gevonden.set(sleutel, isPre ? ruw.trim() : ruw.replace(/\s+/g, " ").trim());
  });
  // Teksten die de app zelf maakt (zoals de mail).
  Object.entries(typeof STANDAARD_TEKSTEN === "object" ? STANDAARD_TEKSTEN : {}).forEach(([k, v]) => {
    if (!gevonden.has(k)) gevonden.set(k, v);
  });
  const plekken = typeof TEKST_PLEKKEN === "object" ? TEKST_PLEKKEN : {};
  const volgorde = Object.keys(plekken);
  return [...gevonden.entries()]
    .map(([sleutel, standaard]) => ({
      sleutel,
      standaard,
      scherm: (plekken[sleutel] || ["Overig"])[0],
      omschrijving: (plekken[sleutel] || ["", sleutel])[1],
      lang: standaard.length > 70 || standaard.includes("\n")
    }))
    .sort((a, b) => {
      const ia = volgorde.indexOf(a.sleutel);
      const ib = volgorde.indexOf(b.sleutel);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
}

/** Maak een veld-id dat geldig is in HTML. */
const veldId = (pad) => "veld-" + pad.replace(/[^a-zA-Z0-9]/g, "-");

/** Eén invoerveld met label, uitleg en een plek voor meldingen. */
function maakVeld(veld) {
  const id = veldId(veld.pad);
  const blok = document.createElement("div");
  blok.className = "veld veld-" + veld.soort;
  blok.dataset.pad = veld.pad;

  const label = document.createElement("label");
  label.htmlFor = id;
  label.textContent = veld.label;
  let invoer;

  if (veld.soort === "lijst" || veld.soort === "langetekst") {
    invoer = document.createElement("textarea");
    invoer.rows = veld.soort === "lijst" ? 4 : 3;
  } else if (veld.soort === "keuze") {
    invoer = document.createElement("select");
    veld.opties.forEach(([waarde, tekst]) => {
      const optie = document.createElement("option");
      optie.value = String(waarde);
      optie.textContent = tekst;
      invoer.append(optie);
    });
  } else {
    invoer = document.createElement("input");
    invoer.type = { getal: "number", janee: "checkbox", kleur: "color" }[veld.soort] || "text";
    if (veld.soort === "getal") {
      invoer.min = veld.min;
      invoer.max = veld.max;
      invoer.step = veld.stap || 1;
    }
    if (veld.soort === "tekst" || veld.soort === "korttekst") {
      invoer.autocomplete = "off";
      invoer.spellcheck = veld.soort === "korttekst";
    }
  }
  invoer.id = id;
  if (veld.standaard !== undefined) invoer.placeholder = veld.standaard;

  const uitleg = document.createElement("p");
  uitleg.className = "veld-uitleg";
  uitleg.id = id + "-uitleg";
  uitleg.textContent = veld.uitleg || "";
  invoer.setAttribute("aria-describedby", uitleg.id + " " + id + "-melding");

  const melding = document.createElement("ul");
  melding.className = "veld-melding";
  melding.id = id + "-melding";
  melding.setAttribute("aria-live", "polite");

  if (veld.soort === "janee") {
    const rij = document.createElement("label");
    rij.className = "vinkje";
    rij.htmlFor = id;
    rij.append(invoer, document.createTextNode(" " + veld.label));
    blok.append(rij, uitleg, melding);
  } else if (veld.soort === "kleur") {
    // Kleurkiezer + het kleurnummer als tekst (handig om te kopiëren).
    const hex = document.createElement("input");
    hex.type = "text";
    hex.className = "kleur-tekst";
    hex.maxLength = 7;
    hex.setAttribute("aria-label", veld.label + " als kleurnummer (#rrggbb)");
    const rij = document.createElement("div");
    rij.className = "kleur-rij";
    rij.append(invoer, hex);
    blok.append(label, rij, uitleg, melding);
    hex.addEventListener("input", () => {
      if (isKleur(hex.value)) {
        invoer.value = hex.value.toLowerCase();
        veldVeranderd(veld, invoer.value);
      }
    });
  } else {
    blok.append(label, invoer, uitleg, melding);
  }

  if (veld.isTekst) {
    const terug = document.createElement("button");
    terug.type = "button";
    terug.className = "knop klein standaard-knop";
    terug.textContent = "Standaardtekst";
    terug.addEventListener("click", () => {
      invoer.value = veld.standaard;
      veldVeranderd(veld, invoer.value);
    });
    blok.append(terug);
  }

  const gebeurtenis = veld.soort === "janee" || veld.soort === "keuze" || veld.soort === "kleur" ? "change" : "input";
  invoer.addEventListener(gebeurtenis, () => veldVeranderd(veld, leesInvoer(veld, invoer)));
  if (veld.soort === "kleur") invoer.addEventListener("input", () => veldVeranderd(veld, invoer.value));
  return blok;
}

/** Lees de waarde uit een invoerveld, in het juiste type. */
function leesInvoer(veld, invoer) {
  switch (veld.soort) {
    case "getal": return invoer.value === "" ? NaN : Number(invoer.value);
    case "janee": return invoer.checked;
    case "keuze": return Number(invoer.value);
    case "lijst": return invoer.value.split("\n").map((r) => r.trim()).filter(Boolean);
    default: return invoer.value;
  }
}

/** Zet een waarde in een invoerveld. */
function vulInvoer(veld) {
  const id = veldId(veld.pad);
  const invoer = $(id);
  const v = veld.isTekst ? tekstWaarde(veld.sleutel) : haal(waarden, veld.pad);
  if (veld.soort === "janee") invoer.checked = v === true;
  else if (veld.soort === "lijst") invoer.value = (v || []).join("\n");
  else invoer.value = v === undefined || v === null || (typeof v === "number" && isNaN(v)) ? "" : String(v);
  if (veld.soort === "kleur") invoer.parentElement.querySelector(".kleur-tekst").value = invoer.value;
}

/** De tekst die in het paneel staat: eigen tekst, of anders de standaard. */
function tekstWaarde(sleutel) {
  const eigen = waarden.TEKSTEN && waarden.TEKSTEN[sleutel];
  if (typeof eigen === "string" && eigen.trim()) return eigen;
  const t = teksten.find((x) => x.sleutel === sleutel);
  return t ? t.standaard : "";
}

/** Iemand heeft iets veranderd. */
function veldVeranderd(veld, waarde) {
  if (veld.isTekst) {
    // Alleen bewaren als het anders is dan de standaard (houdt config.js klein).
    const schoon = waarde.trim();
    if (!schoon || schoon === veld.standaard.trim()) delete waarden.TEKSTEN[veld.sleutel];
    else waarden.TEKSTEN[veld.sleutel] = waarde;
  } else {
    zet(waarden, veld.pad, waarde);
  }
  if (veld.soort === "kleur") {
    const hex = $(veldId(veld.pad)).parentElement.querySelector(".kleur-tekst");
    if (document.activeElement !== hex) hex.value = waarde;
  }
  werkAllesBij();
}

/** Bouw het hele formulier. */
function bouwFormulier() {
  const formulier = $("beheer-formulier");
  const inhoud = $("inhoud-lijst");
  formulier.replaceChildren();
  inhoud.replaceChildren();

  // Tekstvelden per scherm toevoegen aan de lijst met secties.
  const tekstSecties = [];
  for (const t of teksten) {
    let sectie = tekstSecties.find((s) => s.sectie === "Teksten – " + t.scherm);
    if (!sectie) {
      sectie = { sectie: "Teksten – " + t.scherm, velden: [] };
      tekstSecties.push(sectie);
    }
    sectie.velden.push({
      pad: "TEKSTEN." + t.sleutel, sleutel: t.sleutel, isTekst: true, standaard: t.standaard,
      soort: t.lang ? "langetekst" : "korttekst", label: t.omschrijving,
      uitleg: "Standaard: " + (t.standaard.length > 140 ? t.standaard.slice(0, 140) + "…" : t.standaard)
    });
  }

  for (const sectie of VELDEN.concat(tekstSecties)) {
    const id = "sectie-" + sectie.sectie.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const blok = document.createElement("section");
    blok.className = "kaart beheer-sectie";
    blok.id = id;
    const kop = document.createElement("h2");
    kop.textContent = sectie.sectie;
    blok.append(kop);
    if (sectie.sectie.startsWith("Teksten")) {
      const tip = document.createElement("p");
      tip.className = "tip";
      tip.textContent = "Maak je een vak leeg, dan komt de standaardtekst terug.";
      blok.append(tip);
    }
    const raster = document.createElement("div");
    raster.className = "velden-raster";
    sectie.velden.forEach((veld) => raster.append(maakVeld(veld)));
    blok.append(raster);
    formulier.append(blok);

    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = "#" + id;
    link.textContent = sectie.sectie;
    item.append(link);
    inhoud.append(item);
    sectie.velden.forEach(vulInvoer);
  }
  const opslaanItem = document.createElement("li");
  const opslaanLink = document.createElement("a");
  opslaanLink.href = "#opslaan";
  opslaanLink.textContent = "Controleren en opslaan";
  opslaanItem.append(opslaanLink);
  inhoud.append(opslaanItem);

  // Om alle velden later terug te vinden (ook de tekstvelden).
  bouwFormulier.alle = VELDEN.concat(tekstSecties).flatMap((s) => s.velden);
}


// =====================================================================
// 5. CONCEPT, WIJZIGINGEN EN MELDINGEN
// =====================================================================

/** Lijst van wat er anders is dan wat nu live staat. */
function wijzigingen() {
  const lijst = [];
  const toon = (v) => {
    if (Array.isArray(v)) return v.length ? v.join(", ") : "(leeg)";
    if (v === true) return "aan";
    if (v === false) return "uit";
    if (v === "" || v === undefined || v === null) return "(leeg)";
    const s = String(v).replace(/\s+/g, " ");
    return s.length > 60 ? s.slice(0, 60) + "…" : s;
  };
  for (const veld of bouwFormulier.alle || []) {
    const oud = veld.isTekst ? (ORIGINEEL.TEKSTEN && ORIGINEEL.TEKSTEN[veld.sleutel]) || veld.standaard : haal(ORIGINEEL, veld.pad);
    const nieuw = veld.isTekst ? tekstWaarde(veld.sleutel) : haal(waarden, veld.pad);
    if (JSON.stringify(oud) !== JSON.stringify(nieuw)) {
      lijst.push({ label: veld.isTekst ? "Tekst – " + veld.label : veld.label, oud: toon(oud), nieuw: toon(nieuw), pad: veld.pad });
    }
  }
  return lijst;
}

/** Na elke wijziging: meldingen, samenvatting en concept bijwerken. */
function werkAllesBij() {
  const problemen = controleerAlles();

  // Meldingen bij elk veld.
  document.querySelectorAll(".veld").forEach((blok) => {
    const eigen = problemen.filter((p) => p.pad === blok.dataset.pad);
    const lijst = blok.querySelector(".veld-melding");
    lijst.replaceChildren(...eigen.map((p) => {
      const li = document.createElement("li");
      li.className = p.niveau;
      li.textContent = (p.niveau === "fout" ? "✗ " : "! ") + p.tekst;
      return li;
    }));
    blok.classList.toggle("heeft-fout", eigen.some((p) => p.niveau === "fout"));
  });

  // Samenvatting en problemenlijst bij Opslaan.
  const fouten = problemen.filter((p) => p.niveau === "fout");
  const letops = problemen.filter((p) => p.niveau === "letop");
  const samenvatting = $("samenvatting");
  if (fouten.length) {
    samenvatting.className = "controle-uitslag fout";
    samenvatting.textContent = "✗ " + fouten.length + (fouten.length === 1 ? " probleem" : " problemen") +
      ". Los " + (fouten.length === 1 ? "dat" : "die") + " eerst op; daarna kun je opslaan.";
  } else if (letops.length) {
    samenvatting.className = "controle-uitslag letop";
    samenvatting.textContent = "! Geen problemen, wel " + letops.length + (letops.length === 1 ? " aandachtspunt." : " aandachtspunten.");
  } else {
    samenvatting.className = "controle-uitslag goed";
    samenvatting.textContent = "✓ Alles in orde.";
  }
  const lijst = document.createElement("ul");
  lijst.className = "controle-lijst";
  problemen.forEach((p) => {
    const li = document.createElement("li");
    li.className = "controle-item " + p.niveau;
    const label = document.createElement("span");
    label.className = "controle-label";
    label.textContent = p.niveau === "fout" ? "✗ Probleem" : "! Let op";
    const link = document.createElement("a");
    link.href = "#" + veldId(p.pad);
    link.textContent = p.label;
    const tekst = document.createElement("span");
    tekst.append(link, document.createTextNode(" – " + p.tekst));
    li.append(label, tekst);
    lijst.append(li);
  });
  $("problemen-lijst").replaceChildren(lijst);

  // Wat verandert er?
  const wijz = wijzigingen();
  $("wijzigingen-lijst").replaceChildren(...(wijz.length ? wijz.map((w) => {
    const li = document.createElement("li");
    const sterk = document.createElement("strong");
    sterk.textContent = w.label + ": ";
    li.append(sterk, document.createTextNode(w.oud + "  →  " + w.nieuw));
    return li;
  }) : [Object.assign(document.createElement("li"), { textContent: "Nog niets veranderd." })]));

  $("balk-tekst").textContent = (wijz.length === 0 ? "Nog niets veranderd" :
    wijz.length + (wijz.length === 1 ? " wijziging" : " wijzigingen")) +
    (fouten.length ? " · " + fouten.length + (fouten.length === 1 ? " probleem" : " problemen") : "") +
    (wijz.length ? " · nog niet opgeslagen" : "");
  $("knop-github").disabled = fouten.length > 0 || wijz.length === 0;
  $("knop-download").disabled = fouten.length > 0;
  $("knop-kopieer").disabled = fouten.length > 0;

  // Concept bewaren op deze computer (alleen als er iets veranderd is).
  // Staat er nog een oud concept waarover de gebruiker niet heeft beslist,
  // dan laten we dat staan zolang hier nog niets veranderd is.
  try {
    if (conceptOpen && !wijz.length) {
      // niets doen
    } else if (wijz.length) {
      localStorage.setItem(CONCEPT_SLEUTEL, JSON.stringify(waarden));
      localStorage.setItem(CONCEPT_TIJD_SLEUTEL, String(Date.now()));
    } else {
      localStorage.removeItem(CONCEPT_SLEUTEL);
      localStorage.removeItem(CONCEPT_TIJD_SLEUTEL);
    }
  } catch (fout) { /* niet erg */ }
  return { fouten, wijz };
}


// =====================================================================
// 6. EEN NIEUWE config.js MAKEN
// =====================================================================

const VOLGORDE = ["APPS_SCRIPT_URL", "GEDEELDE_CODE", "GMAIL_ONTVANGERS", "GROEPEN", "MAX_MINUTEN",
  "WOORDEN_PER_MINUUT", "WAARSCHUWING_MINUTEN_VOOR_EINDE", "STILTE_WAARSCHUWING_SECONDEN",
  "AFTELLEN_SECONDEN", "LEERKRACHTEN", "AUDIO_BITS_PER_SECONDE", "UPLOAD_TIMEOUT_SECONDEN",
  "LEERKRACHT_AANSPREEKVORM", "LETTERGROOTTE", "SCROLLSNELHEID", "AUTOSCROLL_AAN", "KLEUREN", "TEKSTEN"];

/** Commentaar over meerdere regels, netjes afgebroken. */
function commentaar(tekst) {
  const woorden = tekst.split(/\s+/);
  const regels = [];
  let regel = "  //";
  for (const woord of woorden) {
    if ((regel + " " + woord).length > 78 && regel !== "  //") {
      regels.push(regel);
      regel = "  //";
    }
    regel += " " + woord;
  }
  regels.push(regel);
  return regels.join("\n");
}

/** JSON met inspringing, passend binnen het CONFIG-object. */
function alsJs(waarde) {
  return JSON.stringify(waarde, null, 2).replace(/\n/g, "\n  ");
}

function maakConfigJs(w) {
  const datum = new Date().toLocaleString("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const delen = [
    "// =====================================================================",
    "//  PODCASTSTUDIO – INSTELLINGEN",
    "//  Gemaakt met het bedieningspaneel (beheer.html) op " + datum + ".",
    "//  Je kunt dit bestand ook met de hand aanpassen: let dan goed op",
    "//  aanhalingstekens en komma's. Makkelijker: gebruik beheer.html.",
    "//",
    "//  Let op: alles in dit bestand is voor iedereen te lezen (Ctrl+U).",
    "//  Zet hier NOOIT wachtwoorden of namen van kinderen in.",
    "// =====================================================================",
    "",
    "const CONFIG = {"
  ];
  const sleutels = VOLGORDE.concat(Object.keys(w).filter((k) => !VOLGORDE.includes(k)));
  const regels = [];
  for (const sleutel of sleutels) {
    if (w[sleutel] === undefined) continue;
    const veld = alleVelden().find((v) => v.pad === sleutel);
    let uitleg = veld ? veld.label + ". " + veld.uitleg : "";
    if (sleutel === "KLEUREN") uitleg = "Kleuren als #rrggbb. Sprekers: de kleuren in de autocue, in de volgorde waarin ze voor het eerst praten.";
    if (sleutel === "TEKSTEN") uitleg = "Eigen teksten op de schermen. Staat een tekst hier niet, dan gebruikt de app de standaardtekst.";
    regels.push((uitleg ? commentaar(uitleg) + "\n" : "") + "  " + sleutel + ": " + alsJs(w[sleutel]));
  }
  return delen.join("\n") + "\n" + regels.join(",\n\n") + "\n};\n";
}


// =====================================================================
// 7. OPSLAAN: voorbeeld, download, kopiëren, GitHub
// =====================================================================

function meldActie(tekst) {
  const p = $("actie-uitslag");
  p.textContent = tekst;
  p.hidden = false;
}

function bekijkVoorbeeld() {
  try {
    localStorage.setItem(CONCEPT_SLEUTEL, JSON.stringify(waarden));
    localStorage.setItem(CONCEPT_TIJD_SLEUTEL, String(Date.now()));
  } catch (fout) {
    meldActie("Een voorbeeld bekijken lukt niet in deze browser (opslag geblokkeerd).");
    return;
  }
  window.open("index.html?concept=1", "_blank", "noopener");
  meldActie("✓ Het voorbeeld is geopend in een nieuw tabblad. Alleen jij ziet het, op deze computer.");
}

function download() {
  const blob = new Blob([maakConfigJs(waarden)], { type: "text/javascript;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "config.js";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  meldActie("✓ config.js is gedownload. Zet hem op GitHub: open config.js op github.com (branch main) → potloodje → " +
    "alles vervangen door de nieuwe inhoud → Commit changes. Of: Add file → Upload files.");
}

async function kopieer() {
  try {
    await navigator.clipboard.writeText(maakConfigJs(waarden));
    meldActie("✓ De nieuwe config.js staat op het klembord. Plak hem op github.com in config.js (branch main).");
  } catch (fout) {
    meldActie("Kopiëren lukt niet in deze browser. Gebruik 'Download config.js'.");
  }
}

async function terugzetten() {
  const zeker = await vraagBevestiging("Alles terugdraaien?",
    "Alle wijzigingen in het paneel gaan weg. Je ziet dan weer wat er nu live staat.", "Ja, terugdraaien");
  if (!zeker) return;
  waarden = kopie(ORIGINEEL);
  bouwFormulier.alle.forEach(vulInvoer);
  werkAllesBij();
  meldActie("✓ Alles staat weer zoals het nu live is.");
}

function meldGitHub(niveau, tekst, link) {
  const p = $("github-uitslag");
  p.className = "controle-uitslag " + niveau;
  p.replaceChildren(document.createTextNode(tekst));
  if (link) {
    const a = document.createElement("a");
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = " Bekijk de wijziging op GitHub.";
    p.append(a);
  }
  p.hidden = false;
}

/** Leg een GitHub-foutcode uit in gewone taal. */
function githubFout(status, bericht) {
  if (status === 401) return "De sleutel klopt niet of is verlopen. Maak een nieuwe sleutel (handleiding).";
  if (status === 403) return "Deze sleutel mag niet schrijven in deze repository. Geef de sleutel 'Contents: Read and write' (handleiding).";
  if (status === 404) return "Repository, branch of config.js niet gevonden, of de sleutel heeft geen toegang tot deze repository.";
  if (status === 409 || status === 422) return "config.js is net door iemand anders veranderd. Laad deze pagina opnieuw en probeer het nog eens.";
  return "GitHub gaf een fout (" + status + (bericht ? ": " + bericht : "") + ").";
}

async function slaOpOpGitHub() {
  const { fouten, wijz } = werkAllesBij();
  if (fouten.length) return meldGitHub("fout", "Los eerst de problemen op.");
  const eigenaar = $("gh-eigenaar").value.trim();
  const repo = $("gh-repo").value.trim();
  const branch = $("gh-branch").value.trim() || "main";
  const token = $("gh-token").value.trim();
  if (!token) return meldGitHub("fout", "Vul eerst je GitHub-sleutel (token) in.");
  if (!/^[\w.-]+$/.test(eigenaar) || !/^[\w.-]+$/.test(repo) || !/^[\w./-]+$/.test(branch)) {
    return meldGitHub("fout", "Eigenaar, repository of branch klopt niet.");
  }
  if ($("gh-onthoud").checked) sessionStorage.setItem(TOKEN_SLEUTEL, token);
  else sessionStorage.removeItem(TOKEN_SLEUTEL);

  const zeker = await vraagBevestiging("Opslaan op GitHub?",
    wijz.length + (wijz.length === 1 ? " wijziging gaat" : " wijzigingen gaan") + " live voor alle Chromebooks, " +
    "na een paar minuten. Heb je het voorbeeld bekeken?", "Ja, opslaan");
  if (!zeker) return;

  const knop = $("knop-github");
  knop.disabled = true;
  meldGitHub("", "Bezig met opslaan…");
  const adres = "https://api.github.com/repos/" + eigenaar + "/" + repo + "/contents/config.js";
  const koppen = {
    Accept: "application/vnd.github+json",
    Authorization: "Bearer " + token,
    "X-GitHub-Api-Version": "2022-11-28"
  };
  try {
    // 1. De huidige versie ophalen (we hebben de "sha" nodig om te mogen vervangen).
    const huidig = await fetch(adres + "?ref=" + encodeURIComponent(branch), { headers: koppen, cache: "no-store" });
    if (!huidig.ok) return meldGitHub("fout", githubFout(huidig.status));
    const gegevens = await huidig.json();
    const tekstOpGitHub = vanBase64(gegevens.content);

    // 2. Is config.js intussen veranderd? Dan eerst vragen.
    if (geladenTekst && tekstOpGitHub.trim() !== geladenTekst.trim()) {
      const toch = await vraagBevestiging("config.js is intussen veranderd",
        "Op GitHub staat een andere config.js dan toen je dit paneel opende. Misschien heeft iemand anders " +
        "net iets aangepast, of was de site nog niet bijgewerkt. Opslaan overschrijft die versie.",
        "Toch overschrijven");
      if (!toch) return meldGitHub("letop", "Niet opgeslagen. Laad de pagina opnieuw om de nieuwste instellingen te zien.");
    }

    // 3. De nieuwe versie opslaan.
    const nieuweTekst = maakConfigJs(waarden);
    const opslaan = await fetch(adres, {
      method: "PUT",
      headers: Object.assign({ "Content-Type": "application/json" }, koppen),
      body: JSON.stringify({
        message: "Instellingen aangepast via het bedieningspaneel (" + wijz.length + (wijz.length === 1 ? " wijziging)" : " wijzigingen)"),
        content: naarBase64(nieuweTekst),
        sha: gegevens.sha,
        branch: branch
      })
    });
    if (!opslaan.ok) {
      let bericht = "";
      try { bericht = (await opslaan.json()).message; } catch (fout) { /* niet erg */ }
      return meldGitHub("fout", githubFout(opslaan.status, bericht));
    }
    const resultaat = await opslaan.json();
    geladenTekst = nieuweTekst;
    ORIGINEEL = kopie(waarden);
    werkAllesBij();
    meldGitHub("goed", "✓ Opgeslagen! Na een paar minuten (soms tot 10) zien alle Chromebooks de wijzigingen; " +
      "herlaad de pagina met Ctrl+Shift+R. Controleer daarna even met de controlepagina.", resultaat.commit && resultaat.commit.html_url);
  } catch (fout) {
    meldGitHub("fout", "Geen verbinding met GitHub (" + fout.message + "). Probeer het opnieuw, of gebruik 'Download config.js'.");
  } finally {
    knop.disabled = false;
    werkAllesBij();
  }
}


// =====================================================================
// 8. OPSTARTEN
// =====================================================================

/** Vul ontbrekende instellingen aan met de standaard (voor een oude config.js). */
function metStandaard(config) {
  const uit = kopie(STANDAARD);
  Object.entries(kopie(config)).forEach(([k, v]) => {
    if (k === "KLEUREN" && v && typeof v === "object") uit.KLEUREN = Object.assign(uit.KLEUREN, v);
    else uit[k] = v;
  });
  if (!uit.TEKSTEN || typeof uit.TEKSTEN !== "object") uit.TEKSTEN = {};
  return uit;
}

function toonConceptMelding() {
  let concept = null;
  let tijd = 0;
  try {
    concept = JSON.parse(localStorage.getItem(CONCEPT_SLEUTEL));
    tijd = Number(localStorage.getItem(CONCEPT_TIJD_SLEUTEL));
  } catch (fout) { concept = null; }
  if (!concept || JSON.stringify(metStandaard(concept)) === JSON.stringify(ORIGINEEL)) return;
  const wanneer = tijd ? new Date(tijd).toLocaleString("nl-NL", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "eerder";
  $("concept-tekst").textContent = "Op deze computer staan nog wijzigingen die niet zijn opgeslagen (van " + wanneer + ").";
  $("concept-melding").hidden = false;
  conceptOpen = true;
  $("knop-concept-verder").onclick = () => {
    conceptOpen = false;
    waarden = metStandaard(concept);
    bouwFormulier.alle.forEach(vulInvoer);
    werkAllesBij();
    $("concept-melding").hidden = true;
  };
  $("knop-concept-weg").onclick = () => {
    conceptOpen = false;
    localStorage.removeItem(CONCEPT_SLEUTEL);
    localStorage.removeItem(CONCEPT_TIJD_SLEUTEL);
    $("concept-melding").hidden = true;
  };
}

/**
 * Welke repository hoort bij deze site? Op GitHub Pages staat dat in het
 * adres: https://<eigenaar>.github.io/<repository>/beheer.html
 * Zo slaat het paneel van de testsite op in de test-repository, en het
 * paneel van de echte site in de echte repository.
 */
function repositoryVanDezeSite() {
  const host = location.hostname.toLowerCase();
  if (!host.endsWith(".github.io")) return null;
  const eigenaar = host.slice(0, -".github.io".length);
  const repo = location.pathname.split("/").filter(Boolean)[0];
  if (!eigenaar || !repo || repo.endsWith(".html")) return null;
  return { eigenaar, repo };
}

/** Is dit een testversie? (de repository heeft "test" in de naam) */
function isTestversie(repo) {
  return /test/i.test(repo || "");
}

async function startBeheer() {
  const site = repositoryVanDezeSite();
  if (site) {
    $("gh-eigenaar").value = site.eigenaar;
    $("gh-repo").value = site.repo;
  }
  if (isTestversie($("gh-repo").value)) {
    document.body.classList.add("testversie");
    const melding = document.createElement("div");
    melding.className = "melding waarschuwing testversie-melding";
    melding.textContent = "TESTVERSIE – wijzigingen hier gaan naar de test-repository \"" + $("gh-repo").value +
      "\". De echte Podcaststudio van de kinderen verandert niet.";
    $("hoofd").prepend(melding);
  }

  if (typeof CONFIG === "undefined") {
    $("laad-fout").textContent = "config.js kon niet worden geladen. Staat er een tikfout in? Herstel config.js op GitHub (vorige versie bij History).";
    $("laad-fout").hidden = false;
    return;
  }
  try {
    teksten = await leesTeksten();
  } catch (fout) {
    $("laad-fout").textContent = "De teksten konden niet worden geladen: " + fout.message + ". Instellingen en kleuren werken wel.";
    $("laad-fout").hidden = false;
    teksten = [];
  }
  try {
    geladenTekst = await (await fetch("config.js", { cache: "no-store" })).text();
  } catch (fout) {
    geladenTekst = "";
  }

  ORIGINEEL = metStandaard(CONFIG);
  waarden = kopie(ORIGINEEL);
  bouwFormulier();
  toonConceptMelding(); // eerst kijken of er een oud concept is, dán pas bijwerken
  werkAllesBij();

  const token = sessionStorage.getItem(TOKEN_SLEUTEL);
  if (token) {
    $("gh-token").value = token;
    $("gh-onthoud").checked = true;
  }

  $("knop-voorbeeld").addEventListener("click", bekijkVoorbeeld);
  $("knop-download").addEventListener("click", download);
  $("knop-kopieer").addEventListener("click", kopieer);
  $("knop-terugzetten").addEventListener("click", terugzetten);
  $("knop-github").addEventListener("click", slaOpOpGitHub);
  $("bevestig-ja").addEventListener("click", () => $("bevestig-dialoog").close("ja"));
  $("bevestig-nee").addEventListener("click", () => $("bevestig-dialoog").close("nee"));

  // Waarschuwen bij weggaan met wijzigingen die nog niet zijn opgeslagen
  // (ze staan wel als concept op deze computer).
  window.addEventListener("beforeunload", (e) => {
    if (wijzigingen().length) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

startBeheer();
