// =====================================================================
//  Test voor apps-script/Code.gs – draait in Node, ZONDER Google.
//  We doen alsof we Google Drive, Gmail enz. zijn (nep-versies), en
//  controleren dan of doPost de juiste dingen doet.
//
//  Uitvoeren:  node tests/code-gs.test.js
// =====================================================================

"use strict";
const assert = require("assert");

const { laadCode, ECHTE_ADRESSEN } = require("./nep-google");

function post(context, gegevens) {
  const e = gegevens === undefined ? {} : { postData: { contents: JSON.stringify(gegevens), type: "text/plain" } };
  const uit = context.__doPost(e);
  assert.strictEqual(uit.mime, "application/json", "antwoord moet JSON zijn");
  return JSON.parse(uit.getContent());
}

const AUDIO = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 200, 255]);
const sha256 = (buf) => require("crypto").createHash("sha256").update(buf).digest("hex");

const geldig = () => ({
  code: "verander-mij-podcast-2026",
  groep: "Groepje 3",
  titel: "Alles over Japan",
  script: "Sanne: Welkom bij onze podcast over Japan!\nDaan: Vandaag: sushi.",
  duurSeconden: 205,
  mimeType: "audio/webm;codecs=opus",
  audioBase64: AUDIO.toString("base64"),
  audioBytes: AUDIO.length,
  audioSha256: sha256(AUDIO),
  inleverId: "3f2b9c1e-1111-4abc-9def-000000000001"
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
  assert.strictEqual(audio.inhoud.length, AUDIO.length);
  assert.strictEqual(uit.gecontroleerd, true, "volledigheid gecontroleerd");
  assert.strictEqual(uit.bytes, AUDIO.length);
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
  post(context, { ...geldig(), inleverId: "id-aaaaaaaa-1" });
  post(context, { ...geldig(), inleverId: "id-aaaaaaaa-2" });
  post(context, { ...geldig(), groep: "Groepje 1", inleverId: "id-aaaaaaaa-3" });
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

test("controle: geeft versie, groepen en status terug, en slaat niets op", () => {
  const { context, root, mails } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { code: "verander-mij-podcast-2026", actie: "controle" });
  assert.strictEqual(uit.ok, true);
  assert.match(uit.versie, /^\d{4}-\d{2}-\d{2}/);
  assert.strictEqual(uit.groepen.length, 8);
  assert.strictEqual(uit.ontvangersIngevuld, true);
  assert.strictEqual(uit.mapBereikbaar, true);
  assert.strictEqual(uit.mailQuotum, 1500);
  assert.strictEqual(mails.length, 0, "controle mag niet mailen");
  const hoofdmap = root.submappen.find((m) => m.naam === "Podcasts groep 7-8");
  assert.strictEqual(hoofdmap.submappen.length, 0, "controle maakt geen groepsmappen of bestanden");
  assert.ok(!JSON.stringify(uit).includes("@"), "geen mailadressen in het antwoord");
});

test("controle: placeholders in ONTVANGERS worden gemeld", () => {
  const { context } = laadCode();
  const uit = post(context, { code: "verander-mij-podcast-2026", actie: "controle" });
  assert.strictEqual(uit.ontvangersIngevuld, false);
});

test("controle: verkeerde code wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { code: "fout", actie: "controle" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /code klopt niet/);
});

test("onvolledige opname (aantal bytes klopt niet) wordt geweigerd", () => {
  const { context, root } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), audioBytes: AUDIO.length + 5 });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /niet compleet aangekomen/);
  assert.strictEqual(root.submappen.length, 0, "er mag niets in Drive komen");
});

test("beschadigde opname (SHA-256 klopt niet) wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), audioSha256: sha256(Buffer.from("iets anders")) });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /beschadigd/);
});

test("dubbele inzending (zelfde inleverId): één keer opslaan en mailen", () => {
  const { context, root, mails } = laadCode(ECHTE_ADRESSEN);
  const eerste = post(context, geldig());
  const tweede = post(context, geldig());
  assert.strictEqual(eerste.ok, true);
  assert.strictEqual(tweede.ok, true);
  assert.strictEqual(tweede.dubbel, true);
  assert.strictEqual(tweede.bestand, eerste.bestand);
  assert.strictEqual(root.submappen[0].submappen[0].bestanden.length, 2, "maar één audio + één script");
  assert.strictEqual(mails.length, 1, "maar één mail");
});

test("inzending die nog bezig is: tweede poging krijgt 'wacht even'", () => {
  const { context, cache } = laadCode(ECHTE_ADRESSEN);
  cache.set("inlevering:" + geldig().inleverId, "bezig");
  const uit = post(context, geldig());
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /al verwerkt/);
});

test("mislukt opslaan: een nieuwe poging met hetzelfde id kan daarna wél", () => {
  const { context, cache } = laadCode(ECHTE_ADRESSEN);
  context.DriveApp.getRootFolder = () => { throw new Error("Drive tijdelijk stuk"); };
  const eerste = post(context, geldig());
  assert.strictEqual(eerste.ok, false);
  assert.strictEqual(cache.has("inlevering:" + geldig().inleverId), false, "id is weer vrijgegeven");
});

test("ongeldig inleverId wordt geweigerd", () => {
  const { context } = laadCode(ECHTE_ADRESSEN);
  const uit = post(context, { ...geldig(), inleverId: "<script>" });
  assert.strictEqual(uit.ok, false);
  assert.match(uit.fout, /inleverId/);
});

console.log(process.exitCode ? "\nEr zijn tests mislukt." : "\nAlle " + geslaagd + " tests geslaagd.");
