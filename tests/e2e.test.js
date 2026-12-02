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
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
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
// 3. Nep-Apps Script (gedraagt zich zoals de echte web-app)
// ---------------------------------------------------------------------
const nep = { modus: "ok", verzoeken: [], laatsteInzending: null };
const antwoorden = new Map();
let teller = 0;

const nepGoogle = https.createServer({ key: fs.readFileSync(SLEUTEL), cert: fs.readFileSync(CERT) }, (req, res) => {
  const host = (req.headers.host || "").split(":")[0];
  let body = "";
  req.on("data", (d) => { body += d; });
  req.on("end", () => {
    nep.verzoeken.push({ methode: req.method, host, pad: req.url, contentType: req.headers["content-type"] || "", origin: req.headers.origin || "" });

    // Apps Script kent geen OPTIONS: een preflight zou hier mislukken.
    if (req.method === "OPTIONS") { res.writeHead(405); res.end(); return; }

    if (host === "script.google.com" && req.method === "POST" && req.url.startsWith("/macros/s/TEST-ID/exec")) {
      if (nep.modus === "inlogpagina") {
        // Zoals wanneer de toegang NIET op "Anyone" staat: doorverwijzing naar inloggen, zonder CORS-header.
        res.writeHead(302, { Location: "https://accounts.google.com/ServiceLogin" }); res.end(); return;
      }
      if (nep.modus === "http500") { res.writeHead(500, { "Access-Control-Allow-Origin": "*" }); res.end("kapot"); return; }

      let antwoord;
      try {
        const gegevens = JSON.parse(body);
        nep.laatsteInzending = gegevens;
        antwoord = nep.modus === "weigeren"
          ? { ok: false, fout: "De code klopt niet." }
          : { ok: true, bestand: "test.m4a", mailVerstuurd: true };
      } catch (fout) {
        antwoord = { ok: false, fout: "geen json" };
      }
      const sleutel = "k" + (++teller);
      antwoorden.set(sleutel, antwoord);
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
    const patroon = new RegExp("(\\n\\s*" + sleutel + ":\\s*)([^,\\n]+)(,?)");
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
    nep.modus = "ok"; nep.verzoeken = []; nep.laatsteInzending = null;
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

    // Terug naar begin zonder vraag (want ingeleverd)
    await pagina.click("#knop-naar-begin");
    await pagina.waitForSelector("#scherm-start:not([hidden])");

    assert.deepStrictEqual(externe, [], "geen externe verzoeken");
    assert.deepStrictEqual(problemen, [], "geen fouten in de console");
    await context.close();
  });

  // --- B. Inleveren mislukt: downloadknoppen en opnieuw proberen ---
  await test("inleveren mislukt (inlogpagina / geen CORS) → twee downloadknoppen, daarna opnieuw proberen lukt", async () => {
    nep.modus = "inlogpagina"; nep.verzoeken = [];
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
    await context.close();
  });

  await test("Apps Script meldt een fout (ok:false) → foutmelding voor de meester + downloads", async () => {
    nep.modus = "weigeren";
    const { context, pagina } = await nieuwePagina();
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])", { timeout: 15000 });
    assert.match(await pagina.textContent("#mislukt-technisch"), /Apps Script meldt: De code klopt niet/);
    assert.strictEqual(await pagina.isVisible("#download-audio"), true);
    assert.strictEqual(await pagina.isVisible("#download-script"), true);
    nep.modus = "ok";
    await context.close();
  });

  // --- C. Geen URL ingevuld: alleen-downloaden-stand ---
  await test("APPS_SCRIPT_URL leeg → 'inleveren met downloaden'", async () => {
    nep.verzoeken = [];
    const { context, pagina } = await nieuwePagina({ config: { APPS_SCRIPT_URL: "" } });
    await startTotScript(pagina);
    await pagina.fill("#script-invoer", "Sanne: Hallo!");
    await pagina.click("#knop-naar-opnemen");
    await pagina.waitForSelector("#scherm-opnemen:not([hidden])");
    await neemOp(pagina, { opnemenMs: 1000, pauzeMs: 300, verderMs: 300 });
    await pagina.click("#knop-inleveren");
    await pagina.waitForSelector("#inleveren-mislukt:not([hidden])");
    assert.match(await pagina.textContent("#mislukt-kop"), /Inleveren gaat vandaag met downloaden/);
    assert.strictEqual(await pagina.isVisible("#knop-opnieuw-inleveren"), false);
    assert.strictEqual(nep.verzoeken.length, 0, "er mag niets verstuurd worden");
    await pagina.screenshot({ path: path.join(SCREENSHOTS, "5-alleen-downloaden.png") });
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
