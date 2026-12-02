// =====================================================================
//  Test voor apps-script/Code.gs – draait in Node, ZONDER Google.
//  We doen alsof we Google Drive, Gmail enz. zijn (nep-versies), en
//  controleren dan of doPost de juiste dingen doet.
//
//  Uitvoeren:  node tests/code-gs.test.js
// =====================================================================

"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const CODE_PAD = path.join(__dirname, "..", "apps-script", "Code.gs");

// ---------- Nep-versies van de Apps Script-diensten ----------
function maakNepGoogle() {
  let volgnummer = 0;
  const mails = [];
  const eigenschappen = {};
  const alleMappen = [];

  function maakIterator(lijst) {
    let i = 0;
    return { hasNext: () => i < lijst.length, next: () => lijst[i++] };
  }

  function maakMap(naam) {
    const map = {
      id: "map" + (++volgnummer),
      naam,
      submappen: [],
      bestanden: [],
      getId() { return this.id; },
      getName() { return this.naam; },
      getUrl() { return "https://drive.google.com/drive/folders/" + this.id; },
      isTrashed() { return false; },
      getFoldersByName(n) { return maakIterator(this.submappen.filter((m) => m.naam === n)); },
      createFolder(n) { const m = maakMap(n); this.submappen.push(m); return m; },
      createFile(a, b, c) {
        const bestand = typeof a === "string"
          ? { naam: a, inhoud: b, mime: c }
          : { naam: a.name, inhoud: a.bytes, mime: a.mime };
        bestand.getUrl = () => "https://drive.google.com/file/d/bestand" + (++volgnummer);
        this.bestanden.push(bestand);
        return bestand;
      }
    };
    alleMappen.push(map);
    return map;
  }
  const root = maakMap("Mijn Drive");

  function formatDate(datum, tijdzone, patroon) {
    const delen = {};
    new Intl.DateTimeFormat("nl-NL", {
      timeZone: tijdzone, year: "numeric", month: "numeric", day: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(datum).forEach((p) => { delen[p.type] = p.value; });
    const twee = (s) => String(s).padStart(2, "0");
    return patroon
      .replace(/'([^']*)'/g, (_, t) => "\u0001" + t + "\u0002")
      .replace("yyyy", delen.year)
      .replace("MM", twee(delen.month))
      .replace("dd", twee(delen.day))
      .replace("HH", twee(delen.hour))
      .replace("mm", twee(delen.minute))
      .replace(/(^|[^\u0001\w])M(?=[^\w])/, (m, voor) => voor + Number(delen.month))
      .replace(/(^|[^\u0001\w])d(?=[^\w])/, (m, voor) => voor + Number(delen.day))
      .replace(/\u0001|\u0002/g, "");
  }

  const nep = {
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput(tekst) {
        return {
          tekst, mime: "text/plain",
          setMimeType(m) { this.mime = m; return this; },
          getContent() { return this.tekst; }
        };
      }
    },
    Utilities: {
      base64Decode(s) {
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error("Invalid base64");
        return Array.from(Buffer.from(s, "base64")).map((b) => (b > 127 ? b - 256 : b));
      },
      newBlob(bytes, mime, name) { return { bytes, mime, name }; },
      formatDate
    },
    DriveApp: {
      getRootFolder: () => root,
      getFolderById(id) {
        const m = alleMappen.find((x) => x.id === id);
        if (!m) throw new Error("Not found");
        return m;
      },
      createFolder(n) { return root.createFolder(n); }
    },
    MimeType: { PLAIN_TEXT: "text/plain" },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in eigenschappen ? eigenschappen[k] : null),
        setProperty: (k, v) => { eigenschappen[k] = v; }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: {
      sendEmail(opties) { mails.push(opties); },
      getRemainingDailyQuota: () => 1500
    },
    console: { log() {}, error() {}, warn() {} }
  };
  return { nep, mails, root };
}

/** Laad Code.gs in een afgeschermde omgeving. Optioneel de bron aanpassen. */
function laadCode(aanpassen) {
  let bron = fs.readFileSync(CODE_PAD, "utf8");
  if (aanpassen) bron = aanpassen(bron);
  const google = maakNepGoogle();
  const context = vm.createContext({ ...google.nep, JSON, Math, Date, Number, String, Error, isFinite });
  // "const" bovenin Code.gs is niet zichtbaar als eigenschap; daarom exporteren we de functies.
  vm.runInContext(bron + "\n;this.__doPost = doPost; this.__doGet = doGet;", context);
  return { context, ...google };
}

function post(context, gegevens) {
  const e = gegevens === undefined ? {} : { postData: { contents: JSON.stringify(gegevens), type: "text/plain" } };
  const uit = context.__doPost(e);
  assert.strictEqual(uit.mime, "application/json", "antwoord moet JSON zijn");
  return JSON.parse(uit.getContent());
}

const ECHTE_ADRESSEN = (bron) => bron
  .replace("VUL-IN-mailadres-gijs@voorbeeld.nl", "gijs@school.example")
  .replace("VUL-IN-mailadres-ruben@voorbeeld.nl", "ruben@school.example");

const geldig = () => ({
  code: "verander-mij-podcast-2026",
  groep: "Groepje 3",
  titel: "Alles over Japan",
  script: "Sanne: Welkom bij onze podcast over Japan!\nDaan: Vandaag: sushi.",
  duurSeconden: 205,
  mimeType: "audio/webm;codecs=opus",
  audioBase64: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]).toString("base64")
});

let geslaagd = 0;
function test(naam, fn) {
  try {
    fn();
    geslaagd++;
    console.log("  ✓ " + naam);
  } catch (fout) {
    console.error("  ✗ " + naam + "\n    " + (fout.stack || fout));
    process.exitCode = 1;
  }
}

console.log("Code.gs-tests:");

test("doGet geeft 'Podcaststudio-backend werkt'", () => {
  const { context } = laadCode();
  assert.strictEqual(context.__doGet().getContent(), "Podcaststudio-backend werkt");
});

test("geldige inzending: bestanden in Drive en mail verstuurd", () => {
  const { context, mails, root } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, geldig());
  assert.deepStrictEqual([uit.ok, uit.mailVerstuurd], [true, true], JSON.stringify(uit));

  const hoofdmap = root.submappen.find((m) => m.naam === "Podcasts groep 7-8");
  assert.ok(hoofdmap, "hoofdmap moet bestaan");
  const groepsmap = hoofdmap.submappen.find((m) => m.naam === "Groepje 3");
  assert.ok(groepsmap, "groepsmap moet bestaan");
  assert.strictEqual(groepsmap.bestanden.length, 2);
  const [audio, txt] = groepsmap.bestanden;
  assert.match(audio.naam, /^Groepje 3 - Alles over Japan - \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.webm$/);
  assert.strictEqual(audio.mime, "audio/webm");
  assert.strictEqual(audio.inhoud.length, 8);
  assert.strictEqual(txt.naam, audio.naam.replace(/\.webm$/, ".txt"));
  assert.ok(txt.inhoud.includes("Sanne: Welkom bij onze podcast over Japan!"));
  assert.ok(txt.inhoud.includes("3:25 (min:sec)"));

  assert.strictEqual(mails.length, 1);
  const mail = mails[0];
  assert.strictEqual(mail.to, "gijs@school.example,ruben@school.example");
  assert.strictEqual(mail.subject, "Podcast ingeleverd: Groepje 3 – Alles over Japan");
  assert.ok(mail.body.includes("Groep:          Groepje 3"));
  assert.ok(mail.body.includes("Duur:           3:25 (min:sec)"));
  assert.ok(mail.body.includes("Daan: Vandaag: sushi."));
  assert.ok(mail.body.includes(groepsmap.getUrl()), "link naar de map");
});

test("mp4 krijgt extensie .m4a", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), mimeType: "audio/mp4;codecs=mp4a.40.2" });
  assert.strictEqual(uit.ok, true);
  const bestand = root.submappen[0].submappen[0].bestanden[0];
  assert.match(bestand.naam, /\.m4a$/);
  assert.strictEqual(bestand.mime, "audio/mp4");
});

test("tweede inzending gebruikt dezelfde hoofdmap en groepsmap", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  post(context, geldig());
  post(context, geldig());
  post(context, { ...geldig(), groep: "Groepje 1" });
  const hoofdmappen = root.submappen.filter((m) => m.naam === "Podcasts groep 7-8");
  assert.strictEqual(hoofdmappen.length, 1);
  assert.strictEqual(hoofdmappen[0].submappen.length, 2);
  assert.strictEqual(hoofdmappen[0].submappen.find((m) => m.naam === "Groepje 3").bestanden.length, 4);
});

test("placeholders in ONTVANGERS: bestanden wel bewaard, mailVerstuurd=false", () => {
  const { context, mails } = laadCode();
  const uit = post(context, geldig());
  assert.strictEqual(uit.ok, true);
  assert.strictEqual(uit.mailVerstuurd, false);
  assert.strictEqual(mails.length, 0);
});

test("verkeerde code wordt geweigerd", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), code: "fout" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /code klopt niet/);
  assert.strictEqual(root.submappen.length, 0, "er mag niets in Drive komen");
});

test("onbekende groep wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), groep: "Hackers" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /Onbekende groep/);
});

test("onbekend audioformaat wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), mimeType: "application/x-msdownload" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /audioformaat/);
});

test("te grote opname wordt geweigerd vóór het decoderen", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const groot = "A".repeat(Math.ceil(26 * 1024 * 1024 * 4 / 3));
  const uit = post(context, { ...geldig(), audioBase64: groot });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /te groot/);
});

test("ongeldige base64 wordt netjes geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), audioBase64: "dit is geen base64!!" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /base64/);
});

test("lege body en kapotte JSON geven een nette fout", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  assert.strictEqual(post(context, undefined).ok, false);
  const uit = JSON.parse(context.__doPost({ postData: { contents: "{kapot" } }).getContent());
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /geen geldige JSON/);
});

test("titel met rare tekens wordt veilig gemaakt", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), titel: '  Japan/China: "top"?  <script>  ' });
  assert.strictEqual(uit.ok, true);
  const naam = root.submappen[0].submappen[0].bestanden[0].naam;
  assert.match(naam, /^Groepje 3 - JapanChina top script - /);
});

test("lege titel wordt 'Zonder titel'", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  post(context, { ...geldig(), titel: "   " });
  assert.match(root.submappen[0].submappen[0].bestanden[0].naam, / - Zonder titel - /);
});

test("te lang script wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), script: "a".repeat(50001) });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /te lang/);
});

console.log(process.exitCode ? "\nEr zijn tests mislukt." : "\nAlle " + geslaagd + " tests geslaagd.");
