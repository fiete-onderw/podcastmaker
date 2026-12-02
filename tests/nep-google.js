// =====================================================================
//  Nep-versies van de Google Apps Script-diensten (Drive, Gmail, enz.)
//  Hiermee draait de échte apps-script/Code.gs in Node, zonder Google.
//  Gebruikt door tests/code-gs.test.js en tests/e2e.test.js.
// =====================================================================

"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const CODE_PAD = path.join(__dirname, "..", "apps-script", "Code.gs");

// ---------- Nep-versies van de Apps Script-diensten ----------
function maakNepGoogle() {
  let volgnummer = 0;
  const mails = [];
  const eigenschappen = {};
  const cache = new Map();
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
      formatDate,
      DigestAlgorithm: { SHA_256: "sha256" },
      computeDigest(algoritme, bytes) {
        const buffer = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
        return Array.from(require("crypto").createHash(algoritme).update(buffer).digest()).map((b) => (b > 127 ? b - 256 : b));
      }
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, v); },
        remove: (k) => { cache.delete(k); }
      })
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
  return { nep, mails, root, cache };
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

const ECHTE_ADRESSEN = (bron) => bron
  .replace("VUL-IN-mailadres-gijs@voorbeeld.nl", "gijs@school.example")
  .replace("VUL-IN-mailadres-ruben@voorbeeld.nl", "ruben@school.example");

module.exports = { maakNepGoogle, laadCode, ECHTE_ADRESSEN };
