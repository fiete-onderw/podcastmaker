// =====================================================================
//  Maakt alle afbeeldingen (PNG) uit icoon.svg.
//  Alleen nodig als je icoon.svg verandert. De PNG's staan al in deze map.
//
//  Nodig: Node.js en Playwright met Chromium.
//  Uitvoeren (vanuit de hoofdmap van het project):
//      node afbeeldingen/maak-afbeeldingen.js
//
//  Wat wordt er gemaakt?
//   icoon-32.png, icoon-192.png, icoon-512.png  → icoon in het tabblad en op de Chromebook-plank
//   icoon-maskable-512.png                      → icoon dat ChromeOS/Android zelf rond mag afsnijden
//   apple-touch-icon.png (180×180)              → icoon op iPhone/iPad
//   tegel.png (512×512, met tekst)              → om zelf te uploaden als tegel in een schoolportaal
//   deelafbeelding.jpg (1200×630)               → plaatje bij een gedeelde link (Classroom, Teams, …)
//
//  Daarna zijn de PNG's nog kleiner gemaakt (256 kleuren) met Python/Pillow:
//      python3 afbeeldingen/verklein.py
//  Dat is niet verplicht; zonder verkleinen werkt alles ook, maar laden ze trager.
// =====================================================================

"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const MAP = __dirname;
const svg = fs.readFileSync(path.join(MAP, "icoon.svg"), "utf8");

// De binnenkant van het icoon (alles behalve de afgeronde achtergrond).
const ACHTERGROND = '<rect width="512" height="512" rx="112" fill="url(#achtergrond)"/>';
if (!svg.includes(ACHTERGROND)) throw new Error("Achtergrond niet gevonden in icoon.svg");
const [voor, na] = svg.split(ACHTERGROND);
const binnenkant = na.replace("</svg>", "");
const defs = voor.slice(voor.indexOf("<defs>"), voor.indexOf("</defs>") + 7);

/** Icoon met een vierkante achtergrond tot in de hoeken, inhoud kleiner (veilige zone). */
function volleVariant(schaal) {
  const marge = (512 * (1 - schaal)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}
    <rect width="512" height="512" fill="url(#achtergrond)"/>
    <g transform="translate(${marge} ${marge}) scale(${schaal})">${binnenkant}</g></svg>`;
}

const LETTERTYPE = 'font-family: "Inter", "Roboto", system-ui, "Segoe UI", Arial, sans-serif;';

/** Vierkante tegel met de naam eronder. */
const tegel = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}
  <rect width="512" height="512" fill="url(#achtergrond)"/>
  <g transform="translate(96 26) scale(0.625)">${binnenkant}</g>
  <text x="256" y="400" text-anchor="middle" fill="#ffffff" style='${LETTERTYPE} font-weight: 800; font-size: 66px;'>Podcaststudio</text>
  <text x="256" y="458" text-anchor="middle" fill="#e4defc" style='${LETTERTYPE} font-weight: 600; font-size: 34px;'>groep 7/8</text>
</svg>`;

/** Deelafbeelding (Open Graph) van 1200×630. */
const deelafbeelding = `<!DOCTYPE html><html><head><style>
  html, body { margin: 0; }
  .vlak { width: 1200px; height: 630px; box-sizing: border-box; padding: 0 70px;
    display: flex; align-items: center; gap: 56px; color: #fff; ${LETTERTYPE}
    background: linear-gradient(135deg, #5d40f2 0%, #36209e 100%); }
  .icoon { width: 320px; height: 320px; flex: none; border-radius: 70px;
    box-shadow: 0 20px 60px rgba(10, 5, 40, 0.45), 0 0 0 6px rgba(255, 255, 255, 0.85); }
  .icoon svg { width: 100%; height: 100%; display: block; }
  h1 { font-size: 88px; line-height: 1; margin: 0 0 24px; font-weight: 800; letter-spacing: -2px; }
  p { font-size: 36px; line-height: 1.3; margin: 0 0 28px; color: #ece8ff; font-weight: 600; }
  .stappen { display: flex; gap: 14px; flex-wrap: wrap; }
  .stappen span { font-size: 27px; font-weight: 700; padding: 7px 18px; border-radius: 999px;
    background: rgba(255, 255, 255, 0.16); border: 2px solid rgba(255, 255, 255, 0.35); }
  .stappen .geel { color: #ffd966; } .stappen .blauw { color: #7fd8ff; } .stappen .roze { color: #ffa3cf; }
</style></head><body><div class="vlak">
  <div class="icoon">${svg}</div>
  <div>
    <h1>Podcaststudio</h1>
    <p>Maak je eigen podcast in de klas, voor groep 7/8.</p>
    <div class="stappen"><span class="geel">✏️ schrijven</span><span class="blauw">🎙️ opnemen</span><span class="roze">✓ inleveren</span></div>
  </div>
</div></body></html>`;

/** Maak van SVG- of HTML-code een PNG van precies de gevraagde grootte. */
async function maakPng(pagina, inhoud, breedte, hoogte, bestand, doorzichtig) {
  const jpeg = bestand.endsWith(".jpg");
  const html = inhoud.startsWith("<!DOCTYPE")
    ? inhoud
    : `<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent}
        svg{display:block;width:${breedte}px;height:${hoogte}px}</style></head><body>${inhoud}</body></html>`;
  await pagina.setViewportSize({ width: breedte, height: hoogte });
  await pagina.setContent(html);
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.screenshot({
    path: path.join(MAP, bestand),
    clip: { x: 0, y: 0, width: breedte, height: hoogte },
    ...(jpeg ? { type: "jpeg", quality: 88 } : { omitBackground: doorzichtig })
  });
  console.log("  ✓ " + bestand + " (" + breedte + "×" + hoogte + ")");
}

(async () => {
  const browser = await chromium.launch();
  const pagina = await browser.newPage({ deviceScaleFactor: 1 });
  console.log("Afbeeldingen maken in " + MAP + ":");
  await maakPng(pagina, svg, 32, 32, "icoon-32.png", true);
  await maakPng(pagina, svg, 192, 192, "icoon-192.png", true);
  await maakPng(pagina, svg, 512, 512, "icoon-512.png", true);
  await maakPng(pagina, volleVariant(0.8), 512, 512, "icoon-maskable-512.png", false);
  await maakPng(pagina, volleVariant(0.86), 180, 180, "apple-touch-icon.png", false);
  await maakPng(pagina, tegel, 512, 512, "tegel.png", false);
  // JPEG: veel kleiner, en sommige apps (bijv. WhatsApp) tonen geen voorbeeld bij grote plaatjes.
  await maakPng(pagina, deelafbeelding, 1200, 630, "deelafbeelding.jpg", false);
  await browser.close();
})().catch((fout) => {
  console.error(fout);
  process.exit(1);
});
