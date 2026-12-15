// =====================================================================
//  End-to-endtest van de Podcaststudio in Chromium (Playwright).
//
//  - Een nep-microfoon (Chromium-vlaggen) speelt een toon af.
//  - Een nep-"Apps Script"-server draait lokaal op HTTPS en doet zich voor
//    als script.google.com en script.googleusercontent.com (via
//    --host-resolver-rules). Zo testen we het echte netwerkpad: CORS,
//    de 302-doorverwijzing en de Content-Security-Policy.
//  - We controleren de opgenomen bestanden met ffmpeg.
//
//  Nodig: Node, Playwright met Chromium, openssl en ffmpeg/ffprobe.
//  Uitvoeren:  node tests/e2e.test.js
//  Screenshots komen in tests/screenshots/.
// =====================================================================

"use strict";
const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execSync, execFileSync, spawnSync } = require("child_process");
const assert = require("assert");
const { chromium } = require("playwright");
const { laadCode, ECHTE_ADRESSEN } = require("./nep-google");

const ROOT = path.join(__dirname, "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "podcaststudio-e2e-"));
const SCREENSHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SCREENSHOTS, { recursive: true });

const APP_POORT = 8765;
const NEP_GOOGLE_POORT = 8766;
const EXEC_URL = "https://script.google.com/macros/s/TEST-ID/exec";

// ---------------------------------------------------------------------
// 1. Testgeluid en certificaat maken
// ---------------------------------------------------------------------
const TOON = path.join(TMP, "toon.wav");
execSync(`ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=60" -af "volume=0.5" -ar 48000 -ac 1 "${TOON}"`);

const SLEUTEL = path.join(TMP, "sleutel.pem");
const CERT = path.join(TMP, "cert.pem");
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout "${SLEUTEL}" -out "${CERT}" -days 1 ` +
  `-subj "/CN=script.google.com" -addext "subjectAltName=DNS:script.google.com,DNS:script.googleusercontent.com" 2>/dev/null`);

// ---------------------------------------------------------------------
// 2. Webserver voor de app zelf (http://localhost geldt als "veilig")
// ---------------------------------------------------------------------
// Zelfde bestandstypes als GitHub Pages gebruikt.
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json"
};
const appServer = http.createServer((req, res) => {
  const pad = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const bestand = path.join(ROOT, pad === "/" ? "index.html" : pad);
  if (!bestand.startsWith(ROOT) || !fs.existsSync(bestand) || fs.statSync(bestand).isDirectory()) {
    res.writeHead(404); res.end("niet gevonden"); return;
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(bestand)] || "application/octet-stream" });
  fs.createReadStream(bestand).pipe(res);
});

// ---------------------------------------------------------------------
// 3. Nep-Apps Script: draait de ÉCHTE apps-script/Code.gs (met nep-Drive
//    en nep-Gmail), en gedraagt zich op het netwerk zoals Google:
//    302-doorverwijzing naar script.googleusercontent.com met CORS-header.
// ---------------------------------------------------------------------
const nep = { modus: "ok", verzoeken: [], inzendingen: [], laatsteInzending: null, backend: null };

/** Start een verse backend (lege Drive, geen mails). Optioneel Code.gs aanpassen. */
function nieuweBackend(aanpassen) {
  nep.backend = laadCode((bron) => {
    const metAdressen = ECHTE_ADRESSEN(bron);
    return aanpassen ? aanpassen(metAdressen) : metAdressen;
  });
  nep.inzendingen = [];
  nep.laatsteInzending = null;
  return nep.backend;
}
function bestandenInDrive() {
  const hoofdmap = nep.backend.root.submappen.find((m) => m.naam === "Podcasts groep 7-8");
  return hoofdmap ? hoofdmap.submappen.flatMap((g) => g.bestanden.map((b) => g.naam + "/" + b.naam)) : [];
}
const antwoorden = new Map();
let teller = 0;

const nepGoogle = https.createServer({ key: fs.readFileSync(SLEUTEL), cert: fs.readFileSync(CERT) }, (req, res) => {
  const host = (req.headers.host || "").split(":")[0];
  let body = "";
  req.on("data", (d) => { body += d; });
  req.on("end", () => {
    let inleverId = null;
    try { inleverId = JSON.parse(body).inleverId || null; } catch (fout) { /* geen JSON */ }
    nep.verzoeken.push({ methode: req.method, host, pad: req.url, contentType: req.headers["content-type"] || "", origin: req.headers.origin || "", inleverId });

    // Apps Script kent geen OPTIONS: een preflight zou hier mislukken.
    if (req.method === "OPTIONS") { res.writeHead(405); res.end(); return; }

    if (host === "script.google.com" && req.method === "POST" && req.url.startsWith("/macros/s/TEST-ID/exec")) {
      if (nep.modus === "inlogpagina") {
        // Zoals wanneer de toegang NIET op "Anyone" staat: doorverwijzing naar inloggen, zonder CORS-header.
        res.writeHead(302, { Location: "https://accounts.google.com/ServiceLogin" }); res.end(); return;
      }
      if (nep.modus === "http500") { res.writeHead(500, { "Access-Control-Allow-Origin": "*" }); res.end("kapot"); return; }

      // Laat de echte doPost uit Code.gs het verzoek afhandelen.
      try {
        const gegevens = JSON.parse(body);
        if (gegevens.actie !== "controle") {
          nep.laatsteInzending = gegevens;
          nep.inzendingen.push(gegevens);
        }
      } catch (fout) { /* Code.gs meldt dit zelf */ }
      const uitvoer = nep.backend.context.__doPost({ postData: { contents: body, type: req.headers["content-type"] } });
      if (nep.modus === "antwoordKwijt") {
        // Apps Script heeft alles opgeslagen, maar het antwoord komt nooit aan
        // (bijv. wifi valt weg op het verkeerde moment).
        req.socket.destroy();
        return;
      }
      const sleutel = "k" + (++teller);
      antwoorden.set(sleutel, JSON.parse(uitvoer.getContent()));
      // Echte Apps Script: 302 naar script.googleusercontent.com, met CORS-header.
      res.writeHead(302, {
        Location: "https://script.googleusercontent.com/macros/echo?user_content_key=" + sleutel,
        "Access-Control-Allow-Origin": "*"
      });
      res.end();
      return;
    }
    if (host === "script.googleusercontent.com" && req.method === "GET" && req.url.startsWith("/macros/echo")) {
      const sleutel = new URL(req.url, "https://x").searchParams.get("user_content_key");
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify(antwoorden.get(sleutel) || { ok: false, fout: "onbekend" }));
      return;
    }
    res.writeHead(404); res.end();
  });
});

// ---------------------------------------------------------------------
// 4. Hulpjes
// ---------------------------------------------------------------------
function configMet(aanpassingen) {
  let bron = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
  for (const [sleutel, waarde] of Object.entries(aanpassingen)) {
    // Waarde is een lijst [ … ] (ook over meerdere regels) of één waarde tot de komma.
    const patroon = new RegExp("(\\n\\s*" + sleutel + ":\\s*)(\\[[\\s\\S]*?\\]|[^,\\n]+)(,?)");
    assert.ok(patroon.test(bron), "config-sleutel niet gevonden: " + sleutel);
    bron = bron.replace(patroon, (_, voor, __, komma) => voor + JSON.stringify(waarde) + komma);
  }
  return bron;
}

/** Hoe lang duurt een audiobestand echt? We decoderen het helemaal met ffmpeg. */
function decodeerDuur(bestand) {
  const res = spawnSync("ffmpeg", ["-hide_banner", "-i", bestand, "-f", "null", "-"], { encoding: "utf8" });
  if (res.status !== 0) throw new Error("ffmpeg kon het bestand niet decoderen: " + res.stderr);
  const treffers = [...res.stderr.matchAll(/time=(\d+):(\d+):(\d+\.\d+)/g)];
  assert.ok(treffers.length > 0, "geen tijd gevonden in ffmpeg-uitvoer");
  const [, u, m, s] = treffers[treffers.length - 1];
  return Number(u) * 3600 + Number(m) * 60 + Number(s);
}
function codecVan(bestand) {
  return execFileSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name",
    "-show_entries", "format=format_name", "-of", "default=nw=1", bestand]).toString().trim();
}

let browser;
const resultaten = [];

// Deze testbrowser praat alleen met 127.0.0.1 (zie --host-resolver-rules).
// Daarom halen we proxy-instellingen van de computer weg: anders probeert
// Chromium script.google.com via een proxy te bereiken in plaats van via
// onze nep-server.
const LOKALE_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)));

async function nieuwePagina(opties = {}) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 650 },   // Chromebook 1366x768 min. adresbalk en plank
    acceptDownloads: true,
    ignoreHTTPSErrors: true,
    deviceScaleFactor: 1
  });
  const pagina = await context.newPage();
  const problemen = [];
  pagina.on("console", (m) => { if (m.type() === "error") problemen.push("console: " + m.text()); });
  pagina.on("pageerror", (f) => problemen.push("pageerror: " + f.message));
  const externe = [];
  pagina.on("request", (r) => {
    const url = r.url();
    if (!/^(http:\/\/localhost:\d+|https:\/\/script\.google\.com|https:\/\/script\.googleusercontent\.com|blob:|data:)/.test(url)) {
      externe.push(url);
    }
  });
  const config = configMet(Object.assign({ APPS_SCRIPT_URL: EXEC_URL, AFTELLEN_SECONDEN: 1 }, opties.config || {}));
  await pagina.route("**/config.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: config }));
  if (opties.initScript) await pagina.addInitScript(opties.initScript);
  await pagina.goto(`http://localhost:${APP_POORT}/`);
  return { context, pagina, problemen, externe };
}

async function test(naam, fn) {
  const begin = Date.now();
  try {
    await fn();
    resultaten.push({ naam, ok: true });
    console.log(`  ✓ ${naam} (${((Date.now() - begin) / 1000).toFixed(1)} s)`);
  } catch (fout) {
    resultaten.push({ naam, ok: false });
    console.error(`  ✗ ${naam}\n    ${(fout.stack || fout).toString().split("\n").slice(0, 6).join("\n    ")}`);
    process.exitCode = 1;
  }
}

async function startTotScript(pagina, groep = "Groepje 2", titel = "Alles over Japan") {
  await pagina.selectOption("#groep-keuze", groep);
  await pagina.fill("#titel-invoer", titel);
  await pagina.click("#knop-naar-script");
  await pagina.waitForSelector("#scherm-script:not([hidden])");
}

const SCRIPT = [
  "Sanne: Welkom bij onze podcast over Japan!",
  "Daan: Vandaag vertellen we over sushi en tempels.",
  "Noor: Wist je dat Japan uit meer dan 14.000 eilanden bestaat?",
  "",
  "Sanne: Japan heeft ook heel veel vulkanen.",
  "Hier staat een regel zonder naam.",
  "Daan: Dat was het voor vandaag. Doei!"
].join("\n");

async function neemOp(pagina, { opnemenMs = 3000, pauzeMs = 2000, verderMs = 2000 } = {}) {
  await pagina.click("#knop-opnemen");
  await pagina.waitForFunction(() => document.querySelector("#opname-status").textContent.includes("Bezig met opnemen"));
  await pagina.waitForTimeout(opnemenMs);
  await pagina.click("#knop-pauze");
  await pagina.waitForFunction(() => document.querySelector("#knop-pauze").textContent.includes("Verder"));
  const timerBijPauze = await pagina.textContent("#timer");
  await pagina.waitForTimeout(pauzeMs);
  const timerNaPauze = await pagina.textContent("#timer");
  await pagina.click("#knop-pauze"); // verder
  await pagina.waitForTimeout(verderMs);
  await pagina.click("#knop-stop");
  await pagina.waitForSelector("#scherm-luisteren:not([hidden])");
  return { timerBijPauze, timerNaPauze };
}

// ---------------------------------------------------------------------
// 5. De tests
// ---------------------------------------------------------------------
async function main() {
  await new Promise((r) => appServer.listen(APP_POORT, "127.0.0.1", r));
  await new Promise((r) => nepGoogle.listen(NEP_GOOGLE_POORT, "127.0.0.1", r));

  browser = await chromium.launch({
    env: LOKALE_ENV,
    channel: "chromium",   // de volledige Chromium (zelfde motor als Chrome), niet de afgeslankte versie
    args: [
      "--use-fake-ui-for-media-stream",          // microfoontoestemming automatisch "ja"
      "--use-fake-device-for-media-stream",      // nep-microfoon
      `--use-file-for-fake-audio-capture=${TOON}`,
      "--autoplay-policy=no-user-gesture-required",
      "--no-proxy-server",
      `--host-resolver-rules=MAP script.google.com 127.0.0.1:${NEP_GOOGLE_POORT}, MAP script.googleusercontent.com 127.0.0.1:${NEP_GOOGLE_POORT}, MAP localhost 127.0.0.1:${APP_POORT}`,
      "--ignore-certificate-errors"
    ]
  });

  console.log("End-to-endtests (Chromium " + browser.version() + "):");

  // --- A. De hele route: schrijven, opnemen met pauze, luisteren, downloaden, inleveren ---
  await test("hele route: script → opnemen met pauze → terugluisteren → download → inleveren", async () => {
    nep.modus = "ok"; nep.verzoeken = []; nieuweBackend();
    const { context, pagina, problemen, externe } = await nieuwePagina();
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "1-start.png") });

    // Validatie op het startscherm
    await pagina.click("#knop-naar-script");
    assert.match(await pagina.textContent("#start-fout"), /Kies eerst/);

    await startTotScript(pagina);
    await pagina.fill("#script-invoer", SCRIPT);
    await pagina.waitForFunction(() => document.querySelector("#opgeslagen-status").textContent.includes("opgeslagen"));
    const woorden = await pagina.textContent("#woorden-teller");
    // Namen tellen niet mee: 6 + 7 + 10 + 6 + 6 + 6 = 41 woorden → 41/120 min ≈ 20 s
    assert.strictEqual(woorden, "41 woorden");
    assert.match(await pagina.textContent("#spreektijd"), /ongeveer 20 seconden \(schatting\)/);
    const chips = await pagina.$$eval(".spreker-chip", (els) => els.map((e) => e.textContent + "|" + e.className));
    assert.deepStrictEqual(chips, ["Sanne|spreker-chip spreker-0", "Daan|spreker-chip spreker-1", "Noor|spreker-chip spreker-2"]);
    assert.match(await pagina.textContent("#sprekers-lijst"), /1 regel heeft nog geen naam/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "2-script.png") });

    // Herladen: het script moet terugkomen.
    await pagina.reload();
    assert.strictEqual(await pagina.inputValue("#groep-keuze"), "Groepje 2");
    assert.strictEqual(await pagina.inputValue("#titel-invoer"), "Alles over Japan");
    assert.match(await pagina.textContent("#start-teruggevonden"), /teruggevonden \(41 woorden\)/);
    await pagina.click("#knop-naar-script");
    assert.strictEqual(await pagina.inputValue("#script-invoer"), SCRIPT);

    // Naar opnemen
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.waitForFunction(() => document.querySelector("#meter-tekst").textContent.includes("De microfoon werkt"), null, { timeout: 5000 });
    const meter = await pagina.$eval("#meter-vulling", (el) => el.style.transform);
    assert.match(meter, /scaleX\(0\.[1-9]|scaleX\(1/, "geluidsmeter beweegt: " + meter);

    // Autocue-kleuren
    const regels = await pagina.$$eval("#autocue .cue-regel", (els) => els.map((e) => e.className));
    assert.deepStrictEqual(regels, ["cue-regel spreker-0", "cue-regel spreker-1", "cue-regel spreker-2",
      "cue-regel spreker-0", "cue-regel cue-zonder-naam", "cue-regel spreker-1"]);

    // Lettergrootte
    const voor = await pagina.$eval("#autocue", (el) => getComputedStyle(el).fontSize);
    await pagina.click("#knop-groter");
    await pagina.click("#knop-groter");
    const na = await pagina.$eval("#autocue", (el) => getComputedStyle(el).fontSize);
    assert.strictEqual(parseFloat(na) - parseFloat(voor), 8);
    await pagina.click("#knop-kleiner");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-opnemen-klaar.png") });

    // Opnemen 3 s, pauze 2 s, verder 2 s
    await pagina.click("#knop-opnemen");
    await pagina.waitForFunction(() => document.querySelector("#opname-status").textContent.includes("Bezig met opnemen"));
    assert.strictEqual(await pagina.isDisabled("#knop-terug-script"), true, "terug naar script mag niet tijdens opnemen");
    await pagina.waitForTimeout(3000);
    assert.strictEqual(await pagina.isVisible("#stilte-melding"), false, "geen stiltewaarschuwing als er geluid is");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-opnemen-bezig.png") });
    await pagina.click("#knop-pauze");
    const timerBijPauze = await pagina.textContent("#timer");
    await pagina.waitForTimeout(2000);
    assert.strictEqual(await pagina.textContent("#timer"), timerBijPauze, "timer moet stilstaan tijdens pauze");
    assert.match(await pagina.textContent("#knop-pauze"), /▶ Verder/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-opnemen-pauze.png") });
    await pagina.click("#knop-pauze");
    await pagina.waitForTimeout(2000);
    await pagina.click("#knop-stop");
    await pagina.waitForSelector("#scherm-luisteren:not([hidden])");
    assert.match(await pagina.textContent("#luister-duur"), /^5 seconden$/);

    // De speler moet een echte lengte krijgen en kunnen afspelen.
    await pagina.waitForFunction(() => {
      const s = document.querySelector("#speler");
      return Number.isFinite(s.duration) && s.duration > 0 && s.currentTime === 0;
    }, null, { timeout: 5000 });
    const spelerDuur = await pagina.$eval("#speler", (s) => s.duration);
    assert.ok(spelerDuur > 4 && spelerDuur < 6.5, "spelerduur " + spelerDuur);
    await pagina.$eval("#speler", (s) => s.play());
    await pagina.waitForTimeout(1200);
    const positie = await pagina.$eval("#speler", (s) => s.currentTime);
    assert.ok(positie > 0.5, "speler speelt af (positie " + positie + ")");
    await pagina.$eval("#speler", (s) => s.pause());
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "4-luisteren.png") });

    // Kleine downloadlink op scherm 4
    const [download] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#klein-download-audio")]);
    const naam = download.suggestedFilename();
    assert.match(naam, /^Groepje 2 - Alles over Japan - \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.(m4a|webm)$/);
    const audioPad = path.join(TMP, naam);
    await download.saveAs(audioPad);
    const duur = decodeerDuur(audioPad);
    assert.ok(duur > 4 && duur < 6.5, "opname in één bestand van ±5 s (pauze niet mee), gemeten: " + duur);
    console.log(`      opname: ${naam} | ${codecVan(audioPad).replace(/\n/g, ", ")} | ${duur.toFixed(2)} s | ${fs.statSync(audioPad).size} bytes`);

    // Inleveren
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-gelukt:not([hidden])", { timeout: 15000 });
    assert.match(await pagina.textContent("#gelukt-details"), /Alles over Japan.*Groepje 2.*meester Gijs en meester Ruben/);
    assert.match(await pagina.textContent("#gelukt-controle"), /Gecontroleerd: de opname is compleet aangekomen/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-ingeleverd.png") });

    // Wat kwam er bij "Apps Script" binnen?
    const methodes = nep.verzoeken.map((v) => v.methode + " " + v.host);
    assert.ok(!methodes.some((m) => m.startsWith("OPTIONS")), "er mag GEEN preflight (OPTIONS) zijn: " + methodes);
    assert.deepStrictEqual(methodes, ["POST script.google.com", "GET script.googleusercontent.com"]);
    assert.strictEqual(nep.verzoeken[0].contentType, "text/plain;charset=utf-8");
    const inz = nep.laatsteInzending;
    assert.strictEqual(inz.code, "verander-mij-podcast-2026");
    assert.strictEqual(inz.groep, "Groepje 2");
    assert.strictEqual(inz.titel, "Alles over Japan");
    assert.strictEqual(inz.script, SCRIPT);
    assert.strictEqual(inz.duurSeconden, 5);
    assert.match(inz.mimeType, /^audio\/(mp4|webm)/);
    const ontvangen = path.join(TMP, "ontvangen." + (inz.mimeType.startsWith("audio/mp4") ? "m4a" : "webm"));
    fs.writeFileSync(ontvangen, Buffer.from(inz.audioBase64, "base64"));
    assert.strictEqual(fs.statSync(ontvangen).size, fs.statSync(audioPad).size, "geüploade audio = gedownloade audio");
    decodeerDuur(ontvangen);
    assert.strictEqual(inz.audioBytes, fs.statSync(ontvangen).size, "meegestuurd aantal bytes klopt");
    assert.strictEqual(inz.audioSha256, require("crypto").createHash("sha256").update(fs.readFileSync(ontvangen)).digest("hex"),
      "meegestuurde SHA-256 klopt");
    assert.match(inz.inleverId, /^[0-9a-f-]{36}$/);

    // Wat staat er in de (nep-)Drive en de (nep-)mail van de échte Code.gs?
    const bestanden = bestandenInDrive();
    assert.strictEqual(bestanden.length, 2, bestanden.join(", "));
    assert.match(bestanden[0], /^Groepje 2\/Groepje 2 - Alles over Japan - .*\.(m4a|webm)$/);
    assert.match(bestanden[1], /^Groepje 2\/Groepje 2 - Alles over Japan - .*\.txt$/);
    assert.strictEqual(nep.backend.mails.length, 1);
    assert.strictEqual(nep.backend.mails[0].subject, "Podcast ingeleverd: Groepje 2 – Alles over Japan");
    assert.ok(nep.backend.mails[0].body.includes("Noor: Wist je dat Japan uit meer dan 14.000 eilanden bestaat?"));

    // Terug naar begin zonder vraag (want ingeleverd), en geen reservekopie meer
    await pagina.click("#knop-naar-begin");
    await pagina.waitForSelector("#scherm-start:not([hidden])");
    await pagina.waitForTimeout(300);
    assert.strictEqual(await pagina.isVisible("#herstel"), false, "reservekopie gewist na inleveren");

    assert.deepStrictEqual(externe, [], "geen externe verzoeken");
    assert.deepStrictEqual(problemen, [], "geen fouten in de console");
    await context.close();
  });

  // --- B. Inleveren mislukt: downloadknoppen en opnieuw proberen ---
  await test("inleveren mislukt (inlogpagina / geen CORS) → twee downloadknoppen, daarna opnieuw proberen lukt", async () => {
    nep.modus = "inlogpagina"; nep.verzoeken = []; nieuweBackend();
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina, "Groepje 5", "Vulkanen");
    await pagina.fill("#script-invoer", "Ali: Vulkanen zijn bergen die vuur spuwen.");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1500, pauzeMs: 500, verderMs: 500 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])", { timeout: 15000 });
    assert.match(await pagina.textContent("#mislukt-uitleg"), /Geen paniek/);
    assert.match(await pagina.textContent("#mislukt-technisch"), /Geen verbinding met Apps Script/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-mislukt.png") });

    const [dlAudio] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#download-audio")]);
    const audioPad = path.join(TMP, dlAudio.suggestedFilename());
    await dlAudio.saveAs(audioPad);
    decodeerDuur(audioPad);
    assert.match(await pagina.textContent("#mislukt-gedownload"), /map Downloads/);

    const [dlScript] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#download-script")]);
    assert.match(dlScript.suggestedFilename(), /^Groepje 5 - Vulkanen - .*\.txt$/);
    const scriptPad = path.join(TMP, dlScript.suggestedFilename());
    await dlScript.saveAs(scriptPad);
    const tekst = fs.readFileSync(scriptPad, "utf8");
    assert.match(tekst, /^Podcast: Vulkanen\nGroep: Groepje 5\n/);
    assert.ok(tekst.includes("Ali: Vulkanen zijn bergen die vuur spuwen."));

    // Server weer "gerepareerd": opnieuw proberen
    nep.modus = "ok";
    await pagina.click("#knop-opnieuw-inleveren");
    await pagina.waitForSelector("#inleveren-gelukt:not([hidden])", { timeout: 15000 });
    const ids = nep.verzoeken.filter((v) => v.methode === "POST").map((v) => v.inleverId);
    assert.strictEqual(ids.length, 2);
    assert.strictEqual(ids[0], ids[1], "beide pogingen hebben hetzelfde inleverId");
    assert.strictEqual(bestandenInDrive().length, 2);
    await context.close();
  });

  // --- B2. Antwoord kwijt: opslaan lukte wél, nieuwe poging maakt niets dubbel ---
  await test("antwoord kwam niet aan → nieuwe poging: niets dubbel opgeslagen of gemaild", async () => {
    nep.modus = "antwoordKwijt"; nep.verzoeken = []; nieuweBackend();
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina, "Groepje 4", "Dubbeltest");
    await pagina.fill("#script-invoer", "Ali: Dit is een test.");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1500, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])", { timeout: 15000 });
    assert.strictEqual(bestandenInDrive().length, 2, "eerste poging is wél opgeslagen");
    assert.strictEqual(nep.backend.mails.length, 1);

    nep.modus = "ok";
    await pagina.click("#knop-opnieuw-inleveren");
    await pagina.waitForSelector("#inleveren-gelukt:not([hidden])", { timeout: 15000 });
    assert.match(await pagina.textContent("#gelukt-controle"), /niets dubbel opgeslagen/);
    assert.strictEqual(bestandenInDrive().length, 2, "geen dubbele bestanden");
    assert.strictEqual(nep.backend.mails.length, 1, "geen dubbele mail");
    await context.close();
  });

  await test("Apps Script meldt een fout (ok:false) → foutmelding voor de meester + downloads", async () => {
    nep.modus = "ok"; nieuweBackend();
    const { context, pagina } = await nieuwePagina({ config: { GEDEELDE_CODE: "verkeerde-code" } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])", { timeout: 15000 });
    assert.match(await pagina.textContent("#mislukt-technisch"), /Apps Script meldt: De code klopt niet/);
    assert.strictEqual(bestandenInDrive().length, 0, "niets opgeslagen bij verkeerde code");
    assert.strictEqual(await pagina.isVisible("#download-audio"), true);
    assert.strictEqual(await pagina.isVisible("#download-script"), true);
    nep.modus = "ok";
    await context.close();
  });

  // --- C. Geen URL ingevuld: alleen-downloaden-stand ---
  await test("APPS_SCRIPT_URL leeg én geen Gmail → 'inleveren met downloaden'", async () => {
    nep.verzoeken = [];
    const { context, pagina } = await nieuwePagina({ config: { APPS_SCRIPT_URL: "", GMAIL_ONTVANGERS: [] } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])");
    assert.match(await pagina.textContent("#mislukt-kop"), /Inleveren gaat vandaag met downloaden/);
    assert.strictEqual(await pagina.isVisible("#knop-opnieuw-inleveren"), false);
    assert.strictEqual(await pagina.isVisible("#knop-naar-gmail"), false, "geen Gmail-knop zonder adressen");
    assert.strictEqual(nep.verzoeken.length, 0, "er mag niets verstuurd worden");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-alleen-downloaden.png") });
    await context.close();
  });

  // --- C2. Versturen met Gmail ---
  await test("Gmail: geen Apps Script → drie stappen, mail met de juiste adressen, onderwerp en tekst", async () => {
    nep.verzoeken = [];
    const { context, pagina, problemen } = await nieuwePagina({ config: { APPS_SCRIPT_URL: "" } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", SCRIPT);
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1500, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-gmail:not([hidden])");
    assert.strictEqual(await pagina.textContent("#kop-inleveren"), "Inleveren met Gmail");
    assert.strictEqual(await pagina.textContent("#gmail-naar"), "r.zegers1@student.han.nl, GSC.fieten@student.han.nl");

    // Stap 2 werkt pas na het downloaden van de opname.
    assert.strictEqual(await pagina.getAttribute("#gmail-openen", "href"), null, "nog geen link vóór het downloaden");
    assert.strictEqual(await pagina.isVisible("#gmail-eerst"), true);
    await pagina.click("#gmail-openen");
    await pagina.waitForTimeout(400);
    assert.strictEqual(context.pages().length, 1, "er mag nog geen Gmail-tabblad open gaan");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-gmail-stap1.png"), fullPage: true });

    const [dl] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#gmail-download-audio")]);
    const audioNaam = dl.suggestedFilename();
    assert.match(await pagina.textContent("#gmail-gedownload"), /Ga door naar stap 2/);
    assert.strictEqual(await pagina.isVisible("#gmail-eerst"), false);
    assert.strictEqual(await pagina.textContent("#gmail-bestand-audio"), audioNaam, "stap 3 noemt de juiste bestandsnaam");

    // De link naar Gmail controleren.
    const href = await pagina.getAttribute("#gmail-openen", "href");
    const url = new URL(href);
    assert.strictEqual(url.origin + url.pathname, "https://mail.google.com/mail/");
    assert.strictEqual(url.searchParams.get("view"), "cm");
    assert.strictEqual(url.searchParams.get("fs"), "1");
    assert.strictEqual(url.searchParams.get("to"), "r.zegers1@student.han.nl,GSC.fieten@student.han.nl");
    assert.strictEqual(url.searchParams.get("su"), "Podcast ingeleverd: Groepje 2 – Alles over Japan");
    const body = url.searchParams.get("body");
    for (const stuk of ["Hallo meester,", "Groep: Groepje 2", "Titel: Alles over Japan", "- de opname: " + audioNaam,
      "Noor: Wist je dat Japan uit meer dan 14.000 eilanden bestaat?"]) {
      assert.ok(body.includes(stuk), "mailtekst bevat: " + stuk);
    }
    assert.strictEqual(await pagina.getAttribute("#gmail-openen", "target"), "_blank");
    assert.match(await pagina.getAttribute("#gmail-openen", "rel"), /noopener/);

    // Klikken opent Gmail in een nieuw tabblad (hier nagebootst, we gaan niet echt naar Google).
    await context.route("https://mail.google.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>nep-Gmail</p>" }));
    const [gmailTab] = await Promise.all([context.waitForEvent("page"), pagina.click("#gmail-openen")]);
    await gmailTab.waitForLoadState();
    assert.ok(gmailTab.url().startsWith("https://mail.google.com/mail/?view=cm&fs=1&to="), gmailTab.url());
    await gmailTab.close();
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-gmail.png"), fullPage: true });

    // "We hebben de mail verstuurd" vraagt eerst bevestiging.
    await pagina.click("#gmail-klaar");
    await pagina.waitForSelector("#bevestig-dialoog[open]");
    await pagina.click("#bevestig-ja");
    await pagina.waitForSelector("#inleveren-gelukt:not([hidden])");
    assert.match(await pagina.textContent("#gelukt-kop"), /Jullie mail is verstuurd/);
    assert.match(await pagina.textContent("#gelukt-details"), /Verzonden/);
    await pagina.click("#knop-naar-begin");
    await pagina.waitForSelector("#scherm-start:not([hidden])");
    await pagina.waitForTimeout(300);
    assert.strictEqual(await pagina.isVisible("#herstel"), false, "reservekopie gewist na versturen");
    assert.strictEqual(nep.verzoeken.length, 0, "niets naar Apps Script gestuurd");
    assert.deepStrictEqual(problemen, [], "geen fouten in de console");
    await context.close();
  });

  await test("Gmail: heel lang script → niet in de mail (link blijft kort), wel in de bijlage", async () => {
    const lang = Array.from({ length: 120 }, (_, i) => "Sanne: Dit is zin nummer " + (i + 1) + " van ons hele lange script over Japan.").join("\n");
    const { context, pagina } = await nieuwePagina({ config: { APPS_SCRIPT_URL: "" } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", lang);
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-gmail:not([hidden])");
    await Promise.all([pagina.waitForEvent("download"), pagina.click("#gmail-download-audio")]);
    const href = await pagina.getAttribute("#gmail-openen", "href");
    assert.ok(href.length <= 7000, "link niet te lang: " + href.length);
    const body = new URL(href).searchParams.get("body");
    assert.match(body, /te lang voor in de mail\. Het zit in de bijlage/);
    assert.ok(!body.includes("zin nummer 120"));
    await context.close();
  });

  await test("Gmail als reserve: inleveren via Apps Script mislukt → 'Verstuur het met Gmail'", async () => {
    nep.modus = "inlogpagina"; nep.verzoeken = []; nieuweBackend();
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])", { timeout: 15000 });
    assert.strictEqual(await pagina.isVisible("#knop-naar-gmail"), true);
    await pagina.click("#knop-naar-gmail");
    await pagina.waitForSelector("#inleveren-gmail:not([hidden])");
    assert.match(await pagina.textContent("#gmail-intro"), /Geen zorgen/);
    nep.modus = "ok";
    await context.close();
  });

  // --- D. Maximale duur met waarschuwing ---
  await test("maximale duur: waarschuwing vooraf en automatisch stoppen", async () => {
    // 0,1 minuut = 6 s maximaal, waarschuwing 0,05 minuut = 3 s van tevoren
    const { context, pagina } = await nieuwePagina({ config: { MAX_MINUTEN: 0.1, WAARSCHUWING_MINUTEN_VOOR_EINDE: 0.05 } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.click("#knop-opnemen");
    await pagina.waitForSelector("#opname-waarschuwing:not([hidden])", { timeout: 8000 });
    assert.match(await pagina.textContent("#opname-waarschuwing"), /Rond jullie podcast af/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-opnemen-waarschuwing.png") });
    await pagina.waitForSelector("#scherm-luisteren:not([hidden])", { timeout: 8000 });
    assert.match(await pagina.textContent("#luister-melding"), /vanzelf gestopt/);
    assert.match(await pagina.textContent("#luister-duur"), /^6 seconden$/);
    await context.close();
  });

  // --- E. Opnieuw opnemen met bevestiging ---
  await test("opnieuw opnemen vraagt eerst bevestiging", async () => {
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });

    await pagina.click("#knop-opnieuw");
    await pagina.waitForSelector("#bevestig-dialoog[open]");
    assert.strictEqual(await pagina.evaluate(() => document.activeElement.id), "bevestig-nee", "veilige knop heeft focus");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "4-bevestigen.png") });
    await pagina.keyboard.press("Escape");                    // Esc = nee
    await pagina.waitForSelector("#bevestig-dialoog:not([open])", { state: "attached" });
    assert.strictEqual(await pagina.isVisible("#scherm-luisteren"), true);

    await pagina.click("#knop-opnieuw");
    await pagina.click("#bevestig-ja");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    assert.strictEqual(await pagina.textContent("#timer"), "00:00");
    await context.close();
  });

  // --- F. Automatisch scrollen ---
  await test("automatisch scrollen: standaard uit, scrolt alleen tijdens opnemen", async () => {
    const lang = Array.from({ length: 40 }, (_, i) => (i % 2 ? "Daan" : "Sanne") + ": Dit is regel nummer " + (i + 1) + " van ons lange script.").join("\n");
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", lang);
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    assert.strictEqual(await pagina.isChecked("#autoscroll-aan"), false, "standaard uit");
    assert.strictEqual(await pagina.isDisabled("#scroll-snelheid"), true);
    await pagina.check("#autoscroll-aan");
    await pagina.fill("#scroll-snelheid", "10");
    await pagina.waitForTimeout(800);
    assert.strictEqual(await pagina.$eval("#autocue", (e) => e.scrollTop), 0, "niet scrollen zonder opname");
    await pagina.click("#knop-opnemen");
    await pagina.waitForTimeout(2500);
    const tijdensOpname = await pagina.$eval("#autocue", (e) => e.scrollTop);
    assert.ok(tijdensOpname > 20, "scrolt tijdens opnemen: " + tijdensOpname);
    await pagina.click("#knop-pauze");
    const bijPauze = await pagina.$eval("#autocue", (e) => e.scrollTop);
    await pagina.waitForTimeout(800);
    assert.strictEqual(await pagina.$eval("#autocue", (e) => e.scrollTop), bijPauze, "stopt bij pauze");
    await pagina.click("#knop-stop");
    await pagina.waitForSelector("#scherm-luisteren:not([hidden])");
    await context.close();
  });

  // --- G. Formaat: WebM als MP4 niet kan ---
  await test("valt terug op audio/webm;codecs=opus als audio/mp4 niet kan", async () => {
    nep.modus = "ok";
    const { context, pagina } = await nieuwePagina({
      initScript: () => {
        const echt = MediaRecorder.isTypeSupported.bind(MediaRecorder);
        MediaRecorder.isTypeSupported = (t) => (t.startsWith("audio/mp4") ? false : echt(t));
      }
    });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 2000, pauzeMs: 1000, verderMs: 1000 });
    await pagina.waitForFunction(() => Number.isFinite(document.querySelector("#speler").duration), null, { timeout: 5000 });
    const [dl] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#klein-download-audio")]);
    assert.match(dl.suggestedFilename(), /\.webm$/);
    const pad = path.join(TMP, "fallback.webm");
    await dl.saveAs(pad);
    const duur = decodeerDuur(pad);
    assert.ok(duur > 2.3 && duur < 4, "webm-duur " + duur);
    console.log(`      webm: ${codecVan(pad).replace(/\n/g, ", ")} | ${duur.toFixed(2)} s`);
    await context.close();
  });

  // --- H. Microfoonfouten in kindertaal ---
  for (const [foutnaam, verwacht] of [
    ["NotAllowedError", /mag de microfoon niet gebruiken/],
    ["NotFoundError", /geen microfoon vinden/],
    ["NotReadableError", /ander programma/]
  ]) {
    await test("microfoonfout " + foutnaam + " → uitleg in kindertaal", async () => {
      const { context, pagina } = await nieuwePagina({
        initScript: `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("test", "${foutnaam}"));`
      });
      await startTotScript(pagina);
      await pagina.fill("#script-invoer", "Sanne: Hallo!");
      await pagina.click("#knop-naar-opnemen");
      await pagina.waitForSelector("#mic-fout:not([hidden])");
      assert.match(await pagina.textContent("#mic-fout-tekst"), verwacht);
      if (foutnaam === "NotAllowedError") await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-microfoon-geweigerd.png") });
      await context.close();
    });
  }

  await test("browser zonder MediaRecorder → duidelijke melding, schrijven kan nog", async () => {
    const { context, pagina } = await nieuwePagina({ initScript: "delete window.MediaRecorder;" });
    assert.match(await pagina.textContent("#melding-browser"), /kan niet opnemen/);
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#mic-fout:not([hidden])");
    assert.match(await pagina.textContent("#mic-fout-tekst"), /Google Chrome/);
    assert.strictEqual(await pagina.isDisabled("#knop-opnemen"), true);
    await context.close();
  });

  // --- I. Echte toestemming geweigerd (via de toestemmingsinstelling van Chromium zelf) ---
  await test("echte Chromium-toestemming geweigerd → NotAllowedError-uitleg", async () => {
    const b2 = await chromium.launch({ env: LOKALE_ENV, channel: "chromium", args: ["--use-fake-device-for-media-stream",
      `--host-resolver-rules=MAP localhost 127.0.0.1:${APP_POORT}`] });
    const ctx = await b2.newContext();
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    // Zoals wanneer een kind (of de beheerder) "Blokkeren" heeft gekozen.
    await cdp.send("Browser.setPermission", { permission: { name: "microphone" }, setting: "denied", origin: `http://localhost:${APP_POORT}` });
    await p.goto(`http://localhost:${APP_POORT}/`);
    await startTotScript(p);
    await p.fill("#script-invoer", "Sanne: Hallo!");
    await p.click("#knop-naar-opnemen");
    await p.waitForSelector("#mic-fout:not([hidden])", { timeout: 8000 });
    assert.match(await p.textContent("#mic-fout-tekst"), /mag de microfoon niet gebruiken/);
    await b2.close();
  });

  // --- L. Reservekopie: pagina sluit midden in een opname ---
  await test("pagina sluit tijdens het opnemen → opname terugzetten en inleveren", async () => {
    nep.modus = "ok"; nep.verzoeken = []; nieuweBackend();
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina, "Groepje 6", "Crashtest");
    await pagina.fill("#script-invoer", "Sanne: We testen de reservekopie.");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.click("#knop-opnemen");
    await pagina.waitForFunction(() => document.querySelector("#opname-status").textContent.includes("Bezig met opnemen"));
    await pagina.waitForTimeout(3500);
    await pagina.close(); // zoals een crash of een dichtgeklapte klep: geen kans meer om iets te bewaren

    const pagina2 = await context.newPage();
    const config = configMet({ APPS_SCRIPT_URL: EXEC_URL, AFTELLEN_SECONDEN: 1 });
    await pagina2.route("**/config.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: config }));
    await pagina2.goto(`http://localhost:${APP_POORT}/`);
    await pagina2.waitForSelector("#herstel:not([hidden])", { timeout: 5000 });
    assert.match(await pagina2.textContent("#herstel-lijst"), /Groepje 6 – "Crashtest" \((2|3) seconden/);
    await pagina2.screenshot({ path: path.join(SCREENSHOTS, "1-start-herstel.png") });
    await pagina2.click("#herstel-lijst .hoofdknop");
    await pagina2.waitForSelector("#scherm-luisteren:not([hidden])");
    assert.match(await pagina2.textContent("#luister-melding"), /teruggezet uit de reservekopie/);

    const [dl] = await Promise.all([pagina2.waitForEvent("download"), pagina2.click("#klein-download-audio")]);
    const pad = path.join(TMP, "hersteld-" + dl.suggestedFilename());
    await dl.saveAs(pad);
    const duur = decodeerDuur(pad);
    assert.ok(duur > 1.5 && duur < 4.5, "teruggezette opname is speelbaar, duur " + duur);
    console.log(`      teruggezet: ${codecVan(pad).replace(/\n/g, ", ")} | ${duur.toFixed(2)} s`);

    await pagina2.click("#knop-inleveren");
    await pagina2.waitForSelector("#inleveren-gelukt:not([hidden])", { timeout: 15000 });
    assert.strictEqual(nep.laatsteInzending.groep, "Groepje 6");
    assert.strictEqual(nep.laatsteInzending.script, "Sanne: We testen de reservekopie.");
    await pagina2.click("#knop-naar-begin");
    await pagina2.waitForTimeout(300);
    assert.strictEqual(await pagina2.isVisible("#herstel"), false, "na inleveren is de reservekopie weg");
    await context.close();
  });

  await test("reservekopie weggooien vraagt bevestiging en wist hem", async () => {
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina, "Groepje 7", "Weggooitest");
    await pagina.fill("#script-invoer", "Daan: Hallo.");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1500, pauzeMs: 300, verderMs: 300 }); // gestopt, niet ingeleverd
    await pagina.close();
    const pagina2 = await context.newPage();
    await pagina2.goto(`http://localhost:${APP_POORT}/`);
    await pagina2.waitForSelector("#herstel:not([hidden])", { timeout: 5000 });
    await pagina2.click("#herstel-lijst .klein");
    await pagina2.waitForSelector("#bevestig-dialoog[open]");
    await pagina2.click("#bevestig-ja");
    await pagina2.waitForSelector("#herstel", { state: "hidden" });
    await pagina2.reload();
    await pagina2.waitForTimeout(500);
    assert.strictEqual(await pagina2.isVisible("#herstel"), false, "na herladen nog steeds weg");
    await context.close();
  });

  // --- M. Stiltewaarschuwing ---
  await test("stiltewaarschuwing als de microfoon niets hoort, weg bij pauze", async () => {
    const { context, pagina } = await nieuwePagina({
      config: { STILTE_WAARSCHUWING_SECONDEN: 2 },
      initScript: () => {
        // Een "microfoon" die alleen stilte geeft.
        navigator.mediaDevices.getUserMedia = async () => {
          const ctx = new AudioContext();
          const bron = ctx.createConstantSource();
          bron.offset.value = 0;
          const doel = ctx.createMediaStreamDestination();
          bron.connect(doel);
          bron.start();
          return doel.stream;
        };
      }
    });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.waitForFunction(() => !document.querySelector("#knop-opnemen").disabled);
    await pagina.click("#knop-opnemen");
    await pagina.waitForSelector("#stilte-melding:not([hidden])", { timeout: 6000 });
    assert.match(await pagina.textContent("#stilte-melding"), /We horen bijna niets/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "3-opnemen-stilte.png") });
    await pagina.click("#knop-pauze");
    await pagina.waitForSelector("#stilte-melding", { state: "hidden" });
    await pagina.click("#knop-stop");
    await pagina.waitForSelector("#scherm-luisteren:not([hidden])");
    await context.close();
  });

  // --- N. Scherm aan houden ---
  await test("scherm blijft aan op het opnamescherm (Wake Lock) en wordt daarna losgelaten", async () => {
    const { context, pagina } = await nieuwePagina({
      initScript: () => {
        window.__wakeLock = [];
        Object.defineProperty(navigator, "wakeLock", {
          configurable: true,
          value: {
            request: async (soort) => {
              window.__wakeLock.push("aan:" + soort);
              return { release: async () => { window.__wakeLock.push("los"); }, addEventListener() {} };
            }
          }
        });
      }
    });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.waitForFunction(() => window.__wakeLock.includes("aan:screen"));
    await pagina.waitForFunction(() => !document.querySelector("#knop-terug-script").disabled);
    await pagina.click("#knop-terug-script");
    await pagina.waitForFunction(() => window.__wakeLock.includes("los"));
    assert.deepStrictEqual(await pagina.evaluate(() => window.__wakeLock), ["aan:screen", "los"]);
    await context.close();
  });

  // --- O. Controlepagina voor de meester ---
  await test("controlepagina: alles goed ingesteld → geen problemen, niets opgeslagen of gemaild", async () => {
    nep.modus = "ok"; nep.verzoeken = [];
    nieuweBackend((bron) => bron.replace("const GEDEELDE_CODE = 'verander-mij-podcast-2026';", "const GEDEELDE_CODE = 'zonnebloem-47';"));
    const { context, pagina, problemen } = await nieuwePagina({ config: { GEDEELDE_CODE: "zonnebloem-47" } });
    await pagina.goto(`http://localhost:${APP_POORT}/#controle`);
    await pagina.waitForSelector("#scherm-controle:not([hidden])");
    await pagina.click("#knop-controle-start");
    await pagina.waitForFunction(() => !document.querySelector("#knop-controle-start").disabled &&
      document.querySelectorAll(".controle-groep").length === 3, null, { timeout: 15000 });
    const fouten = await pagina.$$eval(".controle-item.fout", (els) => els.map((e) => e.textContent));
    assert.deepStrictEqual(fouten, [], "geen problemen verwacht");
    const tekst = await pagina.textContent("#controle-resultaten");
    for (const verwacht of ["De Apps Script-URL ziet er goed uit", "GEDEELDE_CODE is aangepast", "Apps Script is bereikbaar en antwoordt",
      "Backendversie 2026-", "GEDEELDE_CODE is gelijk", "De groepen zijn gelijk", "Mailadressen (ONTVANGERS) zijn ingevuld",
      "De Drive-map is bereikbaar", "nog 1500 mails", "Reservekopie van opnames werkt", "Scripts worden automatisch bewaard"]) {
      assert.ok(tekst.includes(verwacht), "verwacht in controle: " + verwacht);
    }
    assert.match(await pagina.textContent("#controle-samenvatting"), /^(✓ Alles in orde|! Geen problemen)/);
    assert.strictEqual(bestandenInDrive().length, 0, "controle slaat niets op");
    assert.strictEqual(nep.backend.mails.length, 0, "controle verstuurt geen mail");
    assert.ok(!nep.verzoeken.some((v) => v.methode === "OPTIONS"), "ook de controle zonder preflight");

    await pagina.click("#knop-controle-microfoon");
    await pagina.waitForSelector("#controle-microfoon-uitslag.goed", { timeout: 10000 });
    assert.match(await pagina.textContent("#controle-microfoon-uitslag"), /De microfoon werkt/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "6-controle-goed.png"), fullPage: true });
    assert.deepStrictEqual(problemen, [], "geen fouten in de console");

    await pagina.click("text=← Naar de Podcaststudio");
    await pagina.waitForSelector("#scherm-start:not([hidden])");
    await context.close();
  });

  await test("controlepagina: verschillende groepen, lege mailadressen, standaardcode → duidelijk gemeld", async () => {
    nep.modus = "ok";
    nieuweBackend((bron) => bron
      .replace("'Groepje 8'", "'Groepje 9'")
      .replace("gijs@school.example", "VUL-IN-mailadres-gijs@voorbeeld.nl"));
    const { context, pagina } = await nieuwePagina();
    await pagina.goto(`http://localhost:${APP_POORT}/#controle`);
    await pagina.click("#knop-controle-start");
    await pagina.waitForSelector("#controle-samenvatting.fout", { timeout: 15000 });
    const fouten = (await pagina.$$eval(".controle-item.fout", (els) => els.map((e) => e.textContent))).join("\n");
    assert.match(fouten, /groepen zijn niet gelijk.*alleen in config\.js: Groepje 8; alleen in Code\.gs: Groepje 9/);
    assert.match(fouten, /ONTVANGERS\) zijn nog niet ingevuld/);
    const letop = (await pagina.$$eval(".controle-item.letop", (els) => els.map((e) => e.textContent))).join("\n");
    assert.match(letop, /nog de standaardcode/);
    assert.match(await pagina.textContent("#controle-samenvatting"), /2 problemen gevonden/);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "6-controle-problemen.png"), fullPage: true });
    await context.close();
  });

  await test("controlepagina: verkeerde code, /dev-link en lege URL worden herkend", async () => {
    nieuweBackend();
    let r = await nieuwePagina({ config: { GEDEELDE_CODE: "andere-code" } });
    await r.pagina.goto(`http://localhost:${APP_POORT}/#controle`);
    await r.pagina.click("#knop-controle-start");
    await r.pagina.waitForSelector("#controle-samenvatting.fout", { timeout: 15000 });
    assert.match(await r.pagina.textContent("#controle-resultaten"), /GEDEELDE_CODE is niet gelijk in config\.js en Code\.gs/);
    await r.context.close();

    r = await nieuwePagina({ config: { APPS_SCRIPT_URL: "https://script.google.com/macros/s/TEST-ID/dev" } });
    await r.pagina.goto(`http://localhost:${APP_POORT}/#controle`);
    await r.pagina.click("#knop-controle-start");
    await r.pagina.waitForSelector("#controle-samenvatting.fout", { timeout: 15000 });
    assert.match(await r.pagina.textContent("#controle-resultaten"), /Dit is de \/dev-testlink/);
    await r.context.close();

    r = await nieuwePagina({ config: { APPS_SCRIPT_URL: "" } });
    await r.pagina.goto(`http://localhost:${APP_POORT}/#controle`);
    await r.pagina.click("#knop-controle-start");
    await r.pagina.waitForFunction(() => document.querySelectorAll(".controle-groep").length === 3, null, { timeout: 15000 });
    const tekst = await r.pagina.textContent("#controle-resultaten");
    assert.match(tekst, /APPS_SCRIPT_URL is leeg/);
    assert.match(tekst, /Overgeslagen: er is geen Apps Script-URL ingevuld/);
    await r.context.close();
  });

  // --- P. Iconen, manifest en deelafbeelding (voor een tegel of snelkoppeling) ---
  await test("iconen, manifest en deelafbeelding laden en hebben de juiste maten", async () => {
    const { context, pagina, problemen, externe } = await nieuwePagina();
    // Chromium zelf: wordt het manifest zonder fouten gelezen?
    const cdp = await context.newCDPSession(pagina);
    const manifest = await cdp.send("Page.getAppManifest");
    assert.deepStrictEqual(manifest.errors, [], "manifest zonder fouten");
    const gegevens = JSON.parse(manifest.data);
    assert.strictEqual(gegevens.name, "Podcaststudio");

    // Elk icoon uit het manifest en uit <head> moet laden met de opgegeven maat.
    const uitkomst = await pagina.evaluate(async (iconen) => {
      const laad = (src) => new Promise((klaar) => {
        const img = new Image();
        img.onload = () => klaar({ src, ok: true, b: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => klaar({ src, ok: false });
        img.src = src;
      });
      const uitHead = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')]
        .map((l) => ({ src: l.href, sizes: l.getAttribute("sizes") || (l.rel === "apple-touch-icon" ? "180x180" : "any") }));
      const alle = iconen.map((i) => ({ src: new URL(i.src, location.href).href, sizes: i.sizes })).concat(uitHead);
      return Promise.all(alle.map(async (i) => Object.assign(await laad(i.src), { sizes: i.sizes })));
    }, gegevens.icons);
    for (const icoon of uitkomst) {
      assert.ok(icoon.ok, "laadt niet: " + icoon.src);
      if (icoon.sizes !== "any") assert.strictEqual(icoon.b + "x" + icoon.h, icoon.sizes, icoon.src);
    }

    // De deelafbeelding uit og:image moet bestaan en 1200x630 zijn.
    const ogUrl = await pagina.getAttribute('meta[property="og:image"]', "content");
    assert.match(ogUrl, /^https:\/\/fiete-onderw\.github\.io\/podcastmaker\/afbeeldingen\/deelafbeelding\.jpg$/);
    const lokaal = ogUrl.replace("https://fiete-onderw.github.io/podcastmaker/", `http://localhost:${APP_POORT}/`);
    const og = await pagina.evaluate((src) => new Promise((klaar) => {
      const img = new Image();
      img.onload = () => klaar(img.naturalWidth + "x" + img.naturalHeight);
      img.onerror = () => klaar("fout");
      img.src = src;
    }), lokaal);
    assert.strictEqual(og, "1200x630");
    const grootte = fs.statSync(path.join(ROOT, "afbeeldingen", "deelafbeelding.jpg")).size;
    assert.ok(grootte < 300 * 1024, "deelafbeelding kleiner dan 300 kB (voor WhatsApp-voorbeelden): " + grootte);

    // Het logo in de kop is zichtbaar.
    assert.strictEqual(await pagina.$eval(".logo-icoon", (img) => img.complete && img.naturalWidth > 0), true);
    assert.deepStrictEqual(problemen, [], "geen fouten in de console (ook geen CSP-fouten)");
    assert.deepStrictEqual(externe, [], "geen externe verzoeken");
    console.log("      " + uitkomst.length + " iconen gecontroleerd, deelafbeelding " + og + ", " + Math.round(grootte / 1024) + " kB");
    await context.close();
  });

  // --- Q. Bedieningspaneel (beheer.html) ---
  async function openPaneel() {
    const context = await browser.newContext({ viewport: { width: 1366, height: 650 }, acceptDownloads: true, ignoreHTTPSErrors: true });
    const pagina = await context.newPage();
    const problemen = [];
    pagina.on("console", (m) => { if (m.type() === "error") problemen.push("console: " + m.text()); });
    pagina.on("pageerror", (f) => problemen.push("pageerror: " + f.message));
    pagina.on("dialog", (d) => d.accept()); // "pagina verlaten?" bij het sluiten
    await pagina.goto(`http://localhost:${APP_POORT}/beheer.html`);
    await pagina.waitForSelector("#sectie-groepen");
    return { context, pagina, problemen };
  }
  async function vulVeld(pagina, pad, waarde) {
    const id = "#veld-" + pad.replace(/[^a-zA-Z0-9]/g, "-");
    await pagina.fill(id, String(waarde));
    await pagina.dispatchEvent(id, "change");
  }

  await test("bedieningspaneel laadt alle instellingen en alle teksten, zonder fouten", async () => {
    const { context, pagina, problemen } = await openPaneel();
    const secties = await pagina.$$eval(".beheer-sectie h2", (h) => h.map((x) => x.textContent));
    for (const verwacht of ["Inleveren", "Groepen", "Opnemen", "Script en autocue", "Namen", "Kleuren", "Teksten – 1. Start", "Teksten – De mail"]) {
      assert.ok(secties.includes(verwacht), "sectie ontbreekt: " + verwacht + " (" + secties.join(", ") + ")");
    }
    const aantalTekstvelden = await pagina.$$eval('.veld[data-pad^="TEKSTEN."]', (v) => v.length);
    const aantalInHtml = (fs.readFileSync(path.join(ROOT, "index.html"), "utf8").match(/data-tekst="/g) || []).length;
    assert.ok(aantalTekstvelden >= aantalInHtml, "alle teksten aanpasbaar: " + aantalTekstvelden + " velden, " + aantalInHtml + " in index.html");
    assert.strictEqual(await pagina.inputValue("#veld-GROEPEN"), "Groepje 1\nGroepje 2\nGroepje 3\nGroepje 4\nGroepje 5\nGroepje 6\nGroepje 7\nGroepje 8");
    assert.strictEqual(await pagina.inputValue("#veld-TEKSTEN-start-kop"), "Welkom in de Podcaststudio!");
    assert.strictEqual(await pagina.textContent("#balk-tekst"), "Nog niets veranderd");
    assert.strictEqual(await pagina.isDisabled("#knop-github"), true, "opslaan kan pas na een wijziging");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "7-beheer.png") });
    console.log("      " + secties.length + " onderdelen, " + aantalTekstvelden + " tekstvelden");
    assert.deepStrictEqual(problemen, []);
    await context.close();
  });

  await test("bedieningspaneel: controles bij foute invoer blokkeren opslaan", async () => {
    const { context, pagina } = await openPaneel();
    await vulVeld(pagina, "GMAIL_ONTVANGERS", "r.zegers1@student.han.nl\ngeen-mailadres");
    await vulVeld(pagina, "MAX_MINUTEN", 5);
    await vulVeld(pagina, "WAARSCHUWING_MINUTEN_VOOR_EINDE", 6);
    await vulVeld(pagina, "APPS_SCRIPT_URL", "https://script.google.com/macros/s/ABC/dev");
    await vulVeld(pagina, "KLEUREN.sprekers.0", "#333333"); // donker op donker
    const meldingen = await pagina.$$eval(".veld-melding .fout", (l) => l.map((x) => x.textContent));
    const alles = meldingen.join("\n");
    assert.match(alles, /Geen geldig mailadres: geen-mailadres/);
    assert.match(alles, /korter zijn dan de maximale opnameduur/);
    assert.match(alles, /\/dev-testlink/);
    assert.match(alles, /Slecht te lezen op de autocue/);
    assert.match(await pagina.textContent("#samenvatting"), /4 problemen/);
    assert.strictEqual(await pagina.isDisabled("#knop-github"), true);
    assert.strictEqual(await pagina.isDisabled("#knop-download"), true);
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "7-beheer-fouten.png") });
    await context.close();
  });

  await test("bedieningspaneel: wijzigen → voorbeeld in de app (alleen deze computer)", async () => {
    const { context, pagina } = await openPaneel();
    await vulVeld(pagina, "GROEPEN", "De Leeuwen\nDe Tijgers");
    await vulVeld(pagina, "MAX_MINUTEN", 5);
    await vulVeld(pagina, "TEKSTEN.start-kop", "Welkom, podcastmakers!");
    await vulVeld(pagina, "TEKSTEN.knop-inleveren", "✓ Inleveren bij de juf");
    await vulVeld(pagina, "KLEUREN.hoofdkleur", "#0b6e4f");
    await vulVeld(pagina, "LEERKRACHT_AANSPREEKVORM", "de juf");
    assert.match(await pagina.textContent("#balk-tekst"), /^6 wijzigingen · nog niet opgeslagen$/);
    assert.match(await pagina.textContent("#wijzigingen-lijst"), /Groepsnamen: Groepje 1, .*\s→\s+De Leeuwen, De Tijgers/);

    const [voorbeeld] = await Promise.all([context.waitForEvent("page"), pagina.click("#knop-voorbeeld")]);
    await voorbeeld.waitForSelector("#kop-start");
    assert.ok(voorbeeld.url().endsWith("/index.html?concept=1"), voorbeeld.url());
    assert.strictEqual(await voorbeeld.textContent("#kop-start"), "Welkom, podcastmakers!");
    assert.deepStrictEqual(await voorbeeld.$$eval("#groep-keuze option", (o) => o.slice(1).map((x) => x.value)), ["De Leeuwen", "De Tijgers"]);
    assert.strictEqual(await voorbeeld.textContent("#knop-inleveren"), "✓ Inleveren bij de juf");
    assert.strictEqual(await voorbeeld.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--hoofdkleur").trim()), "#0b6e4f");
    assert.strictEqual(await voorbeeld.evaluate(() => CONFIG.MAX_MINUTEN), 5);
    assert.match(await voorbeeld.textContent(".concept-melding"), /Voorbeeld uit het bedieningspaneel/);
    await voorbeeld.screenshot({ path: path.join(SCREENSHOTS, "7-voorbeeld.png") });

    // Zonder ?concept ziet de site er nog gewoon uit zoals altijd.
    const gewoon = await context.newPage();
    await gewoon.goto(`http://localhost:${APP_POORT}/`);
    assert.strictEqual(await gewoon.textContent("#kop-start"), "Welkom in de Podcaststudio!");

    // Na herladen van het paneel: de vraag of je verder wilt met de wijzigingen.
    await pagina.reload();
    await pagina.waitForSelector("#concept-melding:not([hidden])");
    await pagina.click("#knop-concept-verder");
    assert.strictEqual(await pagina.inputValue("#veld-GROEPEN"), "De Leeuwen\nDe Tijgers");
    await context.close();
  });

  await test("bedieningspaneel: gedownloade config.js is geldig en werkt in de app", async () => {
    const { context, pagina } = await openPaneel();
    await vulVeld(pagina, "GROEPEN", "De Leeuwen\nDe Tijgers\nDe Haaien");
    await vulVeld(pagina, "TEKSTEN.start-kop", 'Welkom "podcastmakers" – met \\ en \' tekens!');
    await vulVeld(pagina, "TEKSTEN.voorbeeld-script", "Ruben: Welkom bij onze podcast!\nGijs: Vandaag: de savanne.");
    await vulVeld(pagina, "TEKSTEN.mail-aanhef", "Beste juf,");
    await pagina.check("#veld-AUTOSCROLL-AAN");
    const [dl] = await Promise.all([pagina.waitForEvent("download"), pagina.click("#knop-download")]);
    assert.strictEqual(dl.suggestedFilename(), "config.js");
    const pad = path.join(TMP, "nieuwe-config.js");
    await dl.saveAs(pad);
    execFileSync("node", ["--check", pad]); // geldige JavaScript?
    const nieuw = fs.readFileSync(pad, "utf8");
    assert.match(nieuw, /\/\/ Groepsnamen\. Eén groep per regel/);

    // De app met precies deze config.js.
    const app = await context.newPage();
    await app.route("**/config.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: nieuw }));
    await app.goto(`http://localhost:${APP_POORT}/`);
    assert.strictEqual(await app.textContent("#kop-start"), 'Welkom "podcastmakers" – met \\ en \' tekens!');
    assert.deepStrictEqual(await app.$$eval("#groep-keuze option", (o) => o.slice(1).map((x) => x.value)), ["De Leeuwen", "De Tijgers", "De Haaien"]);
    assert.strictEqual(await app.textContent(".voorbeeld"), "Ruben: Welkom bij onze podcast!\nGijs: Vandaag: de savanne.");
    assert.strictEqual(await app.isChecked("#autoscroll-aan"), true);
    assert.strictEqual(await app.evaluate(() => t("mail-aanhef")), "Beste juf,");
    await context.close();
  });

  await test("bedieningspaneel: opslaan op GitHub (nagebootst) stuurt de juiste config.js", async () => {
    const { context, pagina } = await openPaneel();
    const origineel = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
    const verzoeken = [];
    let antwoordStatus = 200;
    await context.route("https://api.github.com/**", async (route) => {
      const r = route.request();
      verzoeken.push({ methode: r.method(), url: r.url(), auth: r.headers()["authorization"], body: r.postData() });
      if (r.method() === "GET") {
        return route.fulfill({ status: antwoordStatus, contentType: "application/json",
          body: JSON.stringify({ sha: "sha-123", content: Buffer.from(origineel).toString("base64").replace(/(.{60})/g, "$1\n") }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json",
        body: JSON.stringify({ commit: { html_url: "https://github.com/fiete-onderw/podcastmaker/commit/abc" } }) });
    });

    await vulVeld(pagina, "GROEPEN", "De Leeuwen\nDe Tijgers");
    await vulVeld(pagina, "TEKSTEN.sitenaam", "Podcaststudio 7/8");

    // Zonder sleutel: duidelijke melding.
    await pagina.click("#knop-github");
    assert.match(await pagina.textContent("#github-uitslag"), /Vul eerst je GitHub-sleutel/);

    // Verkeerde sleutel: 401.
    antwoordStatus = 401;
    await pagina.fill("#gh-token", "fout-token");
    await pagina.click("#knop-github");
    await pagina.click("#bevestig-ja");
    await pagina.waitForFunction(() => /sleutel klopt niet/.test(document.querySelector("#github-uitslag").textContent));

    // Goede sleutel: opslaan.
    antwoordStatus = 200;
    verzoeken.length = 0;
    await pagina.fill("#gh-token", "github_pat_test123");
    await pagina.click("#knop-github");
    await pagina.click("#bevestig-ja");
    await pagina.waitForFunction(() => /Opgeslagen!/.test(document.querySelector("#github-uitslag").textContent), null, { timeout: 5000 });
    assert.deepStrictEqual(verzoeken.map((v) => v.methode), ["GET", "PUT"]);
    assert.ok(verzoeken[0].url.startsWith("https://api.github.com/repos/fiete-onderw/podcastmaker/contents/config.js?ref=main"));
    assert.strictEqual(verzoeken[1].auth, "Bearer github_pat_test123");
    const body = JSON.parse(verzoeken[1].body);
    assert.strictEqual(body.sha, "sha-123");
    assert.strictEqual(body.branch, "main");
    assert.match(body.message, /bedieningspaneel \(2 wijzigingen\)/);
    const opgeslagen = Buffer.from(body.content, "base64").toString("utf8");
    assert.match(opgeslagen, /"De Leeuwen",\n\s*"De Tijgers"/);
    assert.match(opgeslagen, /"sitenaam": "Podcaststudio 7\/8"/);
    const nieuwBestand = path.join(TMP, "github-config.js");
    fs.writeFileSync(nieuwBestand, opgeslagen);
    execFileSync("node", ["--check", nieuwBestand]);
    assert.strictEqual(await pagina.textContent("#balk-tekst"), "Nog niets veranderd", "na opslaan is alles 'live'");
    assert.strictEqual(await pagina.evaluate(() => localStorage.getItem("podcaststudio:concept")), null, "concept gewist");
    assert.strictEqual(await pagina.evaluate(() => sessionStorage.getItem("podcaststudio:github-token")), null, "sleutel niet onthouden");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "7-beheer-opgeslagen.png") });
    await context.close();
  });

  await test("bedieningspaneel: config.js intussen veranderd op GitHub → eerst waarschuwen", async () => {
    const { context, pagina } = await openPaneel();
    const puts = [];
    await context.route("https://api.github.com/**", async (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json",
          body: JSON.stringify({ sha: "sha-nieuwer", content: Buffer.from("const CONFIG = { ANDERS: true };").toString("base64") }) });
      }
      puts.push(route.request().postData());
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await vulVeld(pagina, "MAX_MINUTEN", 8);
    await pagina.fill("#gh-token", "github_pat_test123");
    await pagina.click("#knop-github");
    await pagina.click("#bevestig-ja");
    await pagina.waitForFunction(() => document.querySelector("#bevestig-titel").textContent.includes("intussen veranderd"));
    await pagina.click("#bevestig-nee");
    await pagina.waitForFunction(() => /Niet opgeslagen/.test(document.querySelector("#github-uitslag").textContent));
    assert.strictEqual(puts.length, 0, "niets overschreven");
    await context.close();
  });

  await test("bedieningspaneel herkent de repository uit het adres; geen testmelding", async () => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    // Doe alsof de bestanden op GitHub Pages staan (zowel de echte als de testsite).
    await context.route("https://fiete-onderw.github.io/**", (route) => {
      const pad = new URL(route.request().url()).pathname.split("/").slice(2).join("/") || "index.html";
      const bestand = path.join(ROOT, pad);
      if (!fs.existsSync(bestand)) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ status: 200, contentType: TYPES[path.extname(bestand)] || "application/octet-stream", body: fs.readFileSync(bestand) });
    });
    const pagina = await context.newPage();
    await pagina.goto("https://fiete-onderw.github.io/podcastmaker-test/beheer.html");
    await pagina.waitForSelector("#sectie-groepen");
    assert.strictEqual(await pagina.inputValue("#gh-eigenaar"), "fiete-onderw");
    assert.strictEqual(await pagina.inputValue("#gh-repo"), "podcastmaker-test");
    assert.strictEqual(await pagina.$(".testversie-melding"), null);
    await pagina.goto("https://fiete-onderw.github.io/podcastmaker-test/");
    await pagina.waitForSelector("#kop-start");
    assert.strictEqual(await pagina.$(".testversie-melding"), null);

    await pagina.goto("https://fiete-onderw.github.io/podcastmaker/beheer.html");
    await pagina.waitForSelector("#sectie-groepen");
    assert.strictEqual(await pagina.inputValue("#gh-repo"), "podcastmaker");
    assert.strictEqual(await pagina.$(".testversie-melding"), null, "echte site: geen testmelding");
    await pagina.goto("https://fiete-onderw.github.io/podcastmaker/");
    await pagina.waitForSelector("#kop-start");
    assert.strictEqual(await pagina.$(".testversie-melding"), null);
    await context.close();
  });

  await test("aanspreekvorm overal hetzelfde en **vet** in eigen teksten", async () => {
    const { context, pagina, problemen } = await nieuwePagina({ config: {
      APPS_SCRIPT_URL: "",
      LEERKRACHT_AANSPREEKVORM: "juf Sofie",
      TEKSTEN: { "uitleg-tekst": "Begin **elke regel** met een naam.", "titel-voorbeeld": "Bijvoorbeeld: **Japan**" }
    } });
    assert.strictEqual(await pagina.textContent("#knop-inleveren"), "✓ Inleveren bij juf Sofie");
    assert.match(await pagina.textContent('[data-tekst="gmail-stap-2-uitleg"]'), /adressen van juf Sofie erin/);
    assert.match(await pagina.textContent("#stilte-melding"), /Vraag dan juf Sofie\./);
    assert.strictEqual(await pagina.evaluate(() => t("mail-aanhef")), "Hallo juf Sofie,");
    assert.strictEqual(await pagina.evaluate(() => t("gmail-intro")), "Zo komt jullie podcast bij juf Sofie. Doe de stappen één voor één.");
    assert.deepStrictEqual(await pagina.$$eval('[data-tekst="uitleg-tekst"] strong', (s) => s.map((x) => x.textContent)), ["elke regel"]);
    assert.strictEqual(await pagina.textContent('[data-tekst="uitleg-tekst"]'), "Begin elke regel met een naam.");
    assert.strictEqual(await pagina.getAttribute("#titel-invoer", "placeholder"), "Bijvoorbeeld: Japan", "geen sterretjes in een invulvak");
    assert.strictEqual(await pagina.$('[data-tekst="uitleg-tekst"] script'), null);
    assert.deepStrictEqual(problemen, []);
    await context.close();

    // Met de standaard (de meester) verandert er niets.
    const r = await nieuwePagina();
    assert.strictEqual(await r.pagina.textContent("#knop-inleveren"), "✓ Inleveren bij meester");
    assert.strictEqual(await r.pagina.$$eval('[data-tekst="uitleg-tekst"] strong', (s) => s.length), 4, "standaarduitleg blijft vet");
    await r.context.close();
  });

  await test("bedieningspaneel toont vetgedrukte standaardtekst met **sterretjes**", async () => {
    const { context, pagina } = await openPaneel();
    assert.strictEqual(await pagina.inputValue("#veld-TEKSTEN-uitleg-tekst"),
      "Zet op **elke regel** eerst **wie** er praat, dan een **dubbele punt (:)**, en dan **wat** diegene zegt.");
    assert.strictEqual(await pagina.textContent("#balk-tekst"), "Nog niets veranderd", "ongewijzigd = geen wijziging");
    await context.close();
  });

  // --- J. Toetsenbord ---
  await test("alles werkt met het toetsenbord en de focus is zichtbaar", async () => {
    const { context, pagina } = await nieuwePagina();
    await pagina.keyboard.press("Tab"); // skiplink
    assert.strictEqual(await pagina.evaluate(() => document.activeElement.className), "skiplink");
    await pagina.keyboard.press("Tab");
    assert.strictEqual(await pagina.evaluate(() => document.activeElement.id), "groep-keuze");
    const outline = await pagina.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + " " + getComputedStyle(document.activeElement).outlineWidth);
    assert.strictEqual(outline, "solid 4px", "focusrand zichtbaar");
    await pagina.keyboard.press("ArrowDown");  // eerste groep kiezen
    await pagina.keyboard.press("Tab");
    await pagina.keyboard.type("Toetsenbordtest");
    await pagina.keyboard.press("Enter");
    await pagina.waitForSelector("#scherm-script:not([hidden])");
    await pagina.keyboard.press("Tab");
    assert.strictEqual(await pagina.evaluate(() => document.activeElement.id), "script-invoer");
    await pagina.keyboard.type("Sanne: Hallo allemaal!");
    // naar de knop "Klaar, naar opnemen" tabben
    for (let i = 0; i < 10; i++) {
      if (await pagina.evaluate(() => document.activeElement.id) === "knop-naar-opnemen") break;
      await pagina.keyboard.press("Tab");
    }
    assert.strictEqual(await pagina.evaluate(() => document.activeElement.id), "knop-naar-opnemen");
    await pagina.keyboard.press("Enter");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await pagina.waitForFunction(() => !document.querySelector("#knop-opnemen").disabled);
    await pagina.focus("#knop-opnemen");
    await pagina.keyboard.press("Enter");
    await pagina.waitForFunction(() => !document.querySelector("#knop-stop").disabled, null, { timeout: 5000 });
    await pagina.waitForTimeout(1000);
    await pagina.focus("#knop-stop");
    await pagina.keyboard.press("Space");
    await pagina.waitForSelector("#scherm-luisteren:not([hidden])");
    // Alle knoppen hebben tekst (niet alleen een icoon)
    const zonderTekst = await pagina.$$eval("button", (ks) => ks.filter((k) => !/[A-Za-z]/.test(k.textContent + (k.getAttribute("aria-label") || ""))).map((k) => k.id));
    assert.deepStrictEqual(zonderTekst, [], "knoppen zonder tekst: " + zonderTekst);
    await context.close();
  });

  // --- K. Kleuren: contrast van sprekerkleuren op de autocue ---
  await test("sprekerkleuren hebben voldoende contrast (≥ 7:1) op de autocue", async () => {
    const { context, pagina } = await nieuwePagina();
    const ratios = await pagina.evaluate(() => {
      const lum = (rgb) => {
        const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map(Number).map((v) => {
          v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const cue = document.createElement("div");
      cue.className = "autocue";
      document.body.append(cue);
      const achter = lum(getComputedStyle(cue).backgroundColor);
      const uit = {};
      for (let i = 0; i < 6; i++) {
        const p = document.createElement("p");
        p.className = "cue-regel spreker-" + i;
        cue.append(p);
        const l = lum(getComputedStyle(p).color);
        uit["spreker-" + i] = (Math.max(l, achter) + 0.05) / (Math.min(l, achter) + 0.05);
      }
      return uit;
    });
    for (const [k, v] of Object.entries(ratios)) assert.ok(v >= 7, k + " contrast " + v.toFixed(2));
    console.log("      contrast: " + Object.entries(ratios).map(([k, v]) => k.replace("spreker-", "") + "=" + v.toFixed(1)).join(", "));
    await context.close();
  });

  await browser.close();
  appServer.close();
  nepGoogle.close();
  const mislukt = resultaten.filter((r) => !r.ok).length;
  console.log(mislukt ? `\n${mislukt} van ${resultaten.length} tests mislukt.` : `\nAlle ${resultaten.length} tests geslaagd. Screenshots: tests/screenshots/`);
  fs.rmSync(TMP, { recursive: true, force: true });
}

main().catch((fout) => {
  console.error(fout);
  process.exit(1);
});
