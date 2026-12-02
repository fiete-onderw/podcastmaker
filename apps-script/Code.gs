/**
 * =====================================================================
 *  PODCASTSTUDIO – BACKEND (Google Apps Script)
 * =====================================================================
 *
 *  Wat doet dit script?
 *  - De Podcaststudio-website stuurt een opname + script hierheen.
 *  - Dit script zet de bestanden in jouw Google Drive (map per groep)
 *    en stuurt een mail naar de leerkrachten.
 *
 *  Belangrijk:
 *  - Publiceer als web-app met "Execute as: Me" en "Who has access: Anyone".
 *    Dan hoeven leerlingen niet in te loggen; alles draait onder JOUW account.
 *  - De bestanden blijven privé in jouw Drive. Deel de hoofdmap zelf met
 *    je collega (zie HANDLEIDING.md).
 *  - Pas je dit bestand aan? Maak dan een NIEUWE VERSIE van de deployment
 *    (Deploy > Manage deployments > potloodje > Version: New version).
 *    Anders blijft de oude code draaien.
 *
 *  Hoe praat de website met dit script?
 *  - De website stuurt een POST met Content-Type "text/plain" en JSON als
 *    tekst. Dat voorkomt een CORS-"preflight" (die Apps Script niet kan
 *    beantwoorden). De tekst staat hieronder in e.postData.contents.
 *  - Wij antwoorden met ContentService (JSON). Google stuurt dat antwoord
 *    via een doorverwijzing naar script.googleusercontent.com; de browser
 *    volgt die vanzelf.
 * =====================================================================
 */


// =====================================================================
//  ▼▼▼ VUL HIER JE EIGEN GEGEVENS IN ▼▼▼
// =====================================================================

/** Wie krijgt een mail bij elke ingeleverde podcast? (VUL IN) */
const ONTVANGERS = [
  'VUL-IN-mailadres-gijs@voorbeeld.nl',
  'VUL-IN-mailadres-ruben@voorbeeld.nl'
];

/** Naam van de hoofdmap in Google Drive. */
const MAP_NAAM = 'Podcasts groep 7-8';

/**
 * De groepsnamen. Moet PRECIES hetzelfde zijn als GROEPEN in config.js.
 * Alleen groepsnamen, geen namen van kinderen.
 */
const GELDIGE_GROEPEN = [
  'Groepje 1',
  'Groepje 2',
  'Groepje 3',
  'Groepje 4',
  'Groepje 5',
  'Groepje 6',
  'Groepje 7',
  'Groepje 8'
];

/**
 * Een eenvoudige sleutel. Moet PRECIES hetzelfde zijn als GEDEELDE_CODE
 * in config.js.
 *
 * EERLIJK GEZEGD: dit is GEEN echte beveiliging. De code staat in
 * config.js en iedereen kan die lezen via "Paginabron bekijken". Het
 * houdt alleen robots en toevallige bezoekers tegen die de URL vinden.
 * Verander de code wel, dan werkt een gelekte oude URL+code-combinatie niet.
 */
const GEDEELDE_CODE = 'verander-mij-podcast-2026';

// =====================================================================
//  ▲▲▲ HIERONDER HOEF JE MEESTAL NIETS AAN TE PASSEN ▲▲▲
// =====================================================================

/**
 * Versie van deze backend. De controlepagina van de website laat dit zien,
 * zodat je ziet of de nieuwste Code.gs echt is geïmplementeerd.
 */
const BACKEND_VERSIE = '2026-12-02.2';

/** Maximale grootte van één opname in MB (10 minuten is ongeveer 5 MB). */
const MAX_AUDIO_MB = 25;

/** Maximale lengtes, zodat niemand enorme hoeveelheden tekst kan sturen. */
const MAX_TITEL_TEKENS = 80;
const MAX_SCRIPT_TEKENS = 50000;
const MAX_DUUR_SECONDEN = 30 * 60;

/** Tijdzone voor datums in bestandsnamen en mails. */
const TIJDZONE = 'Europe/Amsterdam';

/** Welke audioformaten we accepteren, en welke extensie ze krijgen. */
const TOEGESTANE_FORMATEN = {
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg'
};

/** Hier onthouden we het ID van de hoofdmap (in de scripteigenschappen). */
const EIGENSCHAP_HOOFDMAP_ID = 'HOOFDMAP_ID';


// =====================================================================
//  doGet: om te testen of de web-app werkt.
//  Open de /exec-URL in je browser: je ziet dan "Podcaststudio-backend werkt".
// =====================================================================
function doGet() {
  return ContentService.createTextOutput('Podcaststudio-backend werkt');
}


// =====================================================================
//  doPost: hier komt een ingeleverde podcast binnen.
//  Met { actie: "controle" } doet de controlepagina van de website
//  (…/#controle) alleen een controle; er wordt dan niets opgeslagen.
// =====================================================================
function doPost(e) {
  try {
    // 1. Lees de gegevens en controleer de code.
    const gegevens = leesJson_(e);
    controleerCode_(gegevens.code);

    if (gegevens.actie === 'controle') {
      return jsonAntwoord_(controleAntwoord_());
    }

    // 2. Controleer alles van de inzending.
    const groep = controleerGroep_(gegevens.groep);
    const titel = maakTitelVeilig_(gegevens.titel);
    const script = controleerScript_(gegevens.script);
    const duurSeconden = controleerDuur_(gegevens.duurSeconden);
    const formaat = controleerFormaat_(gegevens.mimeType);
    const audioBytes = decodeerAudio_(gegevens.audioBase64);
    const gecontroleerd = controleerCompleet_(audioBytes, gegevens.audioBytes, gegevens.audioSha256);

    // 3. Is deze opname al eerder aangekomen (tweede poging na een time-out)?
    //    Dan niet nóg een keer opslaan en mailen.
    const inleverId = controleerInleverId_(gegevens.inleverId);
    const eerder = markeerInleveringBezig_(inleverId);
    if (eerder) {
      console.log('Dubbele inzending genegeerd: ' + inleverId);
      eerder.dubbel = true;
      return jsonAntwoord_(eerder);
    }

    try {
      // 4. Zet de bestanden in Drive.
      const opgeslagen = bewaarInDrive_({
        groep: groep,
        titel: titel,
        script: script,
        duurSeconden: duurSeconden,
        formaat: formaat,
        audioBytes: audioBytes
      });

      // 5. Stuur de mail. Lukt dat niet, dan staan de bestanden wél in Drive,
      //    dus melden we toch "gelukt" (met een waarschuwing).
      let mailVerstuurd = true;
      try {
        stuurMail_(opgeslagen);
      } catch (mailFout) {
        mailVerstuurd = false;
        console.error('Mail versturen mislukt: ' + mailFout);
      }

      const antwoord = {
        ok: true,
        bestand: opgeslagen.audioNaam,
        bytes: audioBytes.length,
        gecontroleerd: gecontroleerd,
        mailVerstuurd: mailVerstuurd,
        inleverId: inleverId
      };
      onthoudInlevering_(inleverId, antwoord);
      console.log('Ingeleverd: ' + opgeslagen.audioNaam + ' (' + audioBytes.length + ' bytes, id ' + inleverId + ')');
      return jsonAntwoord_(antwoord);
    } catch (opslagFout) {
      vergeetInlevering_(inleverId); // zodat een nieuwe poging wél kan
      throw opslagFout;
    }
  } catch (fout) {
    // Controlefouten (bijv. verkeerde code) geven we letterlijk door.
    // Andere fouten houden we algemeen, en de details staan in de logboeken.
    console.error('doPost-fout: ' + (fout && fout.stack ? fout.stack : fout));
    const bericht = fout && fout.isControlefout
      ? fout.message
      : 'Er ging iets mis op de server. Kijk in Apps Script bij "Uitvoeringen" voor details.';
    return jsonAntwoord_({ ok: false, fout: bericht });
  }
}


// =====================================================================
//  Controle vanaf de website (…/#controle). Slaat niets op.
//  Geeft alleen terug wat de controlepagina nodig heeft: geen
//  mailadressen en geen links naar mappen.
// =====================================================================
function controleAntwoord_() {
  let ontvangersIngevuld = true;
  try {
    controleerOntvangers_();
  } catch (fout) {
    ontvangersIngevuld = false;
  }

  let mapBereikbaar = true;
  const slot = LockService.getScriptLock();
  try {
    slot.waitLock(30000);
    try {
      haalHoofdmap_();
    } finally {
      slot.releaseLock();
    }
  } catch (fout) {
    mapBereikbaar = false;
    console.error('Controle: hoofdmap niet bereikbaar: ' + fout);
  }

  let mailQuotum = null;
  try {
    mailQuotum = MailApp.getRemainingDailyQuota();
  } catch (fout) {
    // geen probleem voor de controle zelf
  }

  return {
    ok: true,
    versie: BACKEND_VERSIE,
    groepen: GELDIGE_GROEPEN,
    ontvangersIngevuld: ontvangersIngevuld,
    mapBereikbaar: mapBereikbaar,
    mailQuotum: mailQuotum,
    maxAudioMb: MAX_AUDIO_MB
  };
}


// =====================================================================
//  Dubbele inzendingen voorkomen
//  Elke opname heeft een eigen inleverId. Komt hetzelfde id binnen 6 uur
//  nog een keer binnen (bijv. omdat het antwoord de eerste keer niet
//  aankwam), dan sturen we het eerdere antwoord terug in plaats van alles
//  opnieuw op te slaan en te mailen.
// =====================================================================
const INLEVER_ONTHOUD_SECONDEN = 6 * 60 * 60;

function controleerInleverId_(inleverId) {
  if (inleverId === undefined || inleverId === null || inleverId === '') return '';
  if (typeof inleverId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(inleverId)) {
    throw controlefout_('Ongeldig inleverId.');
  }
  return inleverId;
}

/**
 * Markeer een inlevering als "bezig". Geeft het eerdere antwoord terug als
 * deze inlevering al klaar was, of null als we verder kunnen.
 */
function markeerInleveringBezig_(inleverId) {
  if (!inleverId) return null;
  const sleutel = 'inlevering:' + inleverId;
  const cache = CacheService.getScriptCache();
  const slot = LockService.getScriptLock();
  slot.waitLock(30000);
  try {
    const eerder = cache.get(sleutel);
    if (eerder === 'bezig') {
      throw controlefout_('Deze opname wordt op dit moment al verwerkt. Wacht een minuut en probeer het dan opnieuw.');
    }
    if (eerder) return JSON.parse(eerder);
    cache.put(sleutel, 'bezig', 15 * 60);
    return null;
  } finally {
    slot.releaseLock();
  }
}

function onthoudInlevering_(inleverId, antwoord) {
  if (!inleverId) return;
  CacheService.getScriptCache().put('inlevering:' + inleverId, JSON.stringify(antwoord), INLEVER_ONTHOUD_SECONDEN);
}

function vergeetInlevering_(inleverId) {
  if (!inleverId) return;
  try {
    CacheService.getScriptCache().remove('inlevering:' + inleverId);
  } catch (fout) {
    console.error('Kon inlevering niet vergeten: ' + fout);
  }
}


// =====================================================================
//  Controles
// =====================================================================

/** Maak een fout waarvan de tekst naar de website mag. */
function controlefout_(bericht) {
  const fout = new Error(bericht);
  fout.isControlefout = true;
  return fout;
}

function leesJson_(e) {
  if (!e || !e.postData || typeof e.postData.contents !== 'string' || !e.postData.contents) {
    throw controlefout_('Er zijn geen gegevens ontvangen.');
  }
  try {
    return JSON.parse(e.postData.contents);
  } catch (fout) {
    throw controlefout_('De ontvangen gegevens zijn geen geldige JSON.');
  }
}

function controleerCode_(code) {
  if (typeof code !== 'string' || code !== GEDEELDE_CODE) {
    throw controlefout_('De code klopt niet. Is GEDEELDE_CODE in config.js en Code.gs hetzelfde?');
  }
}

function controleerGroep_(groep) {
  if (typeof groep !== 'string' || GELDIGE_GROEPEN.indexOf(groep) === -1) {
    throw controlefout_('Onbekende groep. Staan de groepen in config.js en Code.gs precies hetzelfde?');
  }
  return maakNaamVeilig_(groep, 'Groep');
}

/** Haal tekens weg die niet handig zijn in een bestandsnaam. */
function maakNaamVeilig_(tekst, reserve) {
  const schoon = String(tekst || '')
    .replace(/[\\\/:*?"<>|\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITEL_TEKENS);
  return schoon || reserve;
}

function maakTitelVeilig_(titel) {
  if (titel !== undefined && typeof titel !== 'string') {
    throw controlefout_('De titel is ongeldig.');
  }
  return maakNaamVeilig_(titel, 'Zonder titel');
}

function controleerScript_(script) {
  if (script === undefined || script === null) return '';
  if (typeof script !== 'string') throw controlefout_('Het script is ongeldig.');
  if (script.length > MAX_SCRIPT_TEKENS) {
    throw controlefout_('Het script is te lang (meer dan ' + MAX_SCRIPT_TEKENS + ' tekens).');
  }
  return script;
}

function controleerDuur_(duur) {
  const getal = Number(duur);
  if (!isFinite(getal) || getal < 0 || getal > MAX_DUUR_SECONDEN) return 0; // onbekend
  return Math.round(getal);
}

/** Geeft { mime: 'audio/mp4', ext: 'm4a' } terug. */
function controleerFormaat_(mimeType) {
  // "audio/webm;codecs=opus" → "audio/webm"
  const basis = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = TOEGESTANE_FORMATEN[basis];
  if (!ext) throw controlefout_('Onbekend audioformaat: ' + basis);
  return { mime: basis, ext: ext };
}

function decodeerAudio_(audioBase64) {
  if (typeof audioBase64 !== 'string' || audioBase64.length === 0) {
    throw controlefout_('Er zit geen opname in het verzoek.');
  }
  // Eerst de grootte schatten (base64 is 4/3 keer zo groot als het bestand).
  const geschatteBytes = Math.floor(audioBase64.length * 3 / 4);
  if (geschatteBytes > MAX_AUDIO_MB * 1024 * 1024) {
    throw controlefout_('De opname is te groot (maximaal ' + MAX_AUDIO_MB + ' MB).');
  }
  let bytes;
  try {
    bytes = Utilities.base64Decode(audioBase64);
  } catch (fout) {
    throw controlefout_('De opname kon niet worden gelezen (ongeldige base64).');
  }
  if (!bytes || bytes.length === 0) throw controlefout_('De opname is leeg.');
  return bytes;
}


/**
 * Controleer of de opname compleet en onbeschadigd is aangekomen.
 * De website stuurt het aantal bytes en een SHA-256-"vingerafdruk" mee.
 * Wij rekenen die hier opnieuw uit; is er één byte anders, dan klopt de
 * vingerafdruk niet meer. Geeft true terug als er gecontroleerd is.
 */
function controleerCompleet_(bytes, verwachtAantal, verwachteSha256) {
  let gecontroleerd = false;
  if (verwachtAantal !== undefined && verwachtAantal !== null) {
    if (Number(verwachtAantal) !== bytes.length) {
      throw controlefout_('De opname is niet compleet aangekomen (' + bytes.length + ' van ' +
        verwachtAantal + ' bytes). Probeer het opnieuw.');
    }
    gecontroleerd = true;
  }
  if (verwachteSha256 !== undefined && verwachteSha256 !== null && verwachteSha256 !== '') {
    if (typeof verwachteSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(verwachteSha256)) {
      throw controlefout_('Ongeldige controlecode (SHA-256) meegestuurd.');
    }
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
    const hex = digest.map(function (b) {
      const waarde = (b < 0 ? b + 256 : b).toString(16);
      return waarde.length === 1 ? '0' + waarde : waarde;
    }).join('');
    if (hex !== verwachteSha256.toLowerCase()) {
      throw controlefout_('De opname is beschadigd aangekomen (controlecode klopt niet). Probeer het opnieuw.');
    }
    gecontroleerd = true;
  }
  return gecontroleerd;
}


// =====================================================================
//  Google Drive
// =====================================================================

/**
 * Zoek de hoofdmap, of maak hem als hij nog niet bestaat.
 * We onthouden het ID, zodat hernoemen of verplaatsen van de map geen
 * probleem is.
 */
function haalHoofdmap_() {
  const eigenschappen = PropertiesService.getScriptProperties();
  const id = eigenschappen.getProperty(EIGENSCHAP_HOOFDMAP_ID);
  if (id) {
    try {
      const map = DriveApp.getFolderById(id);
      if (!map.isTrashed()) return map;
    } catch (fout) {
      // Map bestaat niet meer: hieronder maken we een nieuwe.
    }
  }
  // Staat er al een map met deze naam in "Mijn Drive"? Gebruik die dan.
  const bestaande = DriveApp.getRootFolder().getFoldersByName(MAP_NAAM);
  const map = bestaande.hasNext() ? bestaande.next() : DriveApp.createFolder(MAP_NAAM);
  eigenschappen.setProperty(EIGENSCHAP_HOOFDMAP_ID, map.getId());
  return map;
}

/** Zoek de submap van een groep, of maak hem. */
function haalGroepsmap_(hoofdmap, groep) {
  const bestaande = hoofdmap.getFoldersByName(groep);
  return bestaande.hasNext() ? bestaande.next() : hoofdmap.createFolder(groep);
}

/** Zet de audio en het script in Drive. */
function bewaarInDrive_(info) {
  // Een slot voorkomt dat twee groepen tegelijk een dubbele map maken.
  const slot = LockService.getScriptLock();
  slot.waitLock(30000);
  let hoofdmap, groepsmap;
  try {
    hoofdmap = haalHoofdmap_();
    groepsmap = haalGroepsmap_(hoofdmap, info.groep);
  } finally {
    slot.releaseLock();
  }

  const nu = new Date();
  const tijdVoorNaam = Utilities.formatDate(nu, TIJDZONE, 'yyyy-MM-dd HH.mm');
  const tijdLeesbaar = Utilities.formatDate(nu, TIJDZONE, "d-M-yyyy 'om' HH.mm 'uur'");
  const basisNaam = info.groep + ' - ' + info.titel + ' - ' + tijdVoorNaam;
  const audioNaam = basisNaam + '.' + info.formaat.ext;
  const scriptNaam = basisNaam + '.txt';

  const audioBlob = Utilities.newBlob(info.audioBytes, info.formaat.mime, audioNaam);
  const audioBestand = groepsmap.createFile(audioBlob);

  const scriptTekst = [
    'Podcast: ' + info.titel,
    'Groep: ' + info.groep,
    'Ingeleverd op: ' + tijdLeesbaar,
    'Duur van de opname: ' + duurAlsTekst_(info.duurSeconden),
    'Audiobestand: ' + audioNaam,
    '----------------------------------------',
    '',
    info.script,
    ''
  ].join('\n');
  const scriptBestand = groepsmap.createFile(scriptNaam, scriptTekst, MimeType.PLAIN_TEXT);

  return {
    groep: info.groep,
    titel: info.titel,
    script: info.script,
    duurSeconden: info.duurSeconden,
    tijdLeesbaar: tijdLeesbaar,
    audioNaam: audioNaam,
    audioBestand: audioBestand,
    scriptBestand: scriptBestand,
    groepsmap: groepsmap,
    hoofdmap: hoofdmap
  };
}

/** 205 seconden → "3:25 (min:sec)" */
function duurAlsTekst_(seconden) {
  if (!seconden) return 'onbekend';
  const minuten = Math.floor(seconden / 60);
  const rest = seconden % 60;
  return minuten + ':' + (rest < 10 ? '0' : '') + rest + ' (min:sec)';
}


// =====================================================================
//  Mail
// =====================================================================

function controleerOntvangers_() {
  if (!ONTVANGERS || ONTVANGERS.length === 0) {
    throw new Error('ONTVANGERS is leeg.');
  }
  ONTVANGERS.forEach(function (adres) {
    if (/VUL-IN/i.test(adres) || adres.indexOf('@') === -1) {
      throw new Error('Vul eerst echte mailadressen in bij ONTVANGERS (nu: ' + adres + ').');
    }
  });
}

function stuurMail_(info) {
  controleerOntvangers_();
  const onderwerp = 'Podcast ingeleverd: ' + info.groep + ' – ' + info.titel;
  const tekst = [
    'Hallo,',
    '',
    'Er is een nieuwe podcast ingeleverd in de Podcaststudio.',
    '',
    'Groep:          ' + info.groep,
    'Titel:          ' + info.titel,
    'Duur:           ' + duurAlsTekst_(info.duurSeconden),
    'Ingeleverd op:  ' + info.tijdLeesbaar,
    'Bestand:        ' + info.audioNaam,
    '',
    'Luisteren:            ' + info.audioBestand.getUrl(),
    'Map van deze groep:   ' + info.groepsmap.getUrl(),
    'Hoofdmap (alle groepen): ' + info.hoofdmap.getUrl(),
    '',
    '(Werken de links niet voor je collega? Deel dan de hoofdmap met je collega: zie HANDLEIDING.md, stap e.)',
    '',
    '=============== HET SCRIPT ===============',
    '',
    info.script || '(geen script meegestuurd)',
    '',
    '==========================================',
    '',
    'Dit is een automatisch bericht van de Podcaststudio.'
  ].join('\n');

  // Gewone tekstmail (geen HTML): veilig, want kinderen typen het script.
  MailApp.sendEmail({
    to: ONTVANGERS.join(','),
    subject: onderwerp,
    body: tekst,
    name: 'Podcaststudio'
  });
}


// =====================================================================
//  Antwoord terug naar de website (JSON)
// =====================================================================
function jsonAntwoord_(object) {
  return ContentService
    .createTextOutput(JSON.stringify(object))
    .setMimeType(ContentService.MimeType.JSON);
}


// =====================================================================
//  TESTFUNCTIE – voer deze één keer uit in de Apps Script-editor.
//  Kies bovenaan "testInstellingen" en klik op "Uitvoeren" (▶).
//  - Google vraagt dan om toestemming (Drive en Gmail): keur goed.
//  - De hoofdmap wordt gemaakt en je krijgt een testmail.
//  - Bekijk het resultaat onderaan in het "Uitvoeringslogboek".
// =====================================================================
function testInstellingen() {
  const meldingen = ['Podcaststudio-backend, versie ' + BACKEND_VERSIE];

  // Ontvangers
  try {
    controleerOntvangers_();
    meldingen.push('✓ Ontvangers: ' + ONTVANGERS.join(', '));
  } catch (fout) {
    meldingen.push('✗ ' + fout.message);
  }

  // Code
  if (GEDEELDE_CODE === 'verander-mij-podcast-2026') {
    meldingen.push('! Tip: verander GEDEELDE_CODE (en zet dezelfde code in config.js).');
  } else {
    meldingen.push('✓ GEDEELDE_CODE is aangepast.');
  }

  // Groepen
  meldingen.push('✓ Groepen (' + GELDIGE_GROEPEN.length + '): ' + GELDIGE_GROEPEN.join(', '));

  // Drive
  const hoofdmap = haalHoofdmap_();
  meldingen.push('✓ Hoofdmap in Drive: ' + hoofdmap.getName() + ' → ' + hoofdmap.getUrl());

  // Mail
  try {
    controleerOntvangers_();
    MailApp.sendEmail({
      to: ONTVANGERS.join(','),
      subject: 'Testmail Podcaststudio',
      body: 'Als je deze mail krijgt, kan de Podcaststudio mails versturen.\n\n' +
        'Hoofdmap: ' + hoofdmap.getUrl(),
      name: 'Podcaststudio'
    });
    meldingen.push('✓ Testmail verstuurd. Kijk in jullie inbox (en spammap).');
    meldingen.push('  Je kunt vandaag nog ' + MailApp.getRemainingDailyQuota() + ' mails versturen.');
  } catch (fout) {
    meldingen.push('✗ Testmail niet verstuurd: ' + fout.message);
  }

  console.log(meldingen.join('\n'));
  return meldingen.join('\n');
}
