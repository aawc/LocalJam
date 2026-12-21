import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_STATIONS,
  DEPRECATED_STATIONS,
  loadStations,
  addCustomStation,
  toggleFavoriteStation,
  recordStationPlay,
  HIGH_LEVEL_GENRES,
  RADIO_GENRES,
  getStationCategory,
  getStationFallbackArtwork,
  formatBitrate
} from '../../src/radio/stations.js';

class MockRadioDB {
  constructor() {
    this.stations = [];
  }
  async getStations() {
    return [...this.stations];
  }
  async saveStations(list, options) {
    this.stations = [...list];
  }
  async deleteStation(id) {
    this.stations = this.stations.filter((s) => s.id !== id);
  }
}


test('Internet Radio Stations Suite', async (t) => {
  await t.test('Curated stations contain valid names, genres, providers, popularity, and HTTPS stream URLs', () => {
    assert.ok(CURATED_STATIONS.length >= 60, `Expected at least 60 curated stations, got ${CURATED_STATIONS.length}`);

    for (const station of CURATED_STATIONS) {
      assert.ok(station.id, 'Station must have an ID');
      assert.ok(station.name, 'Station must have a name');
      assert.ok(station.streamUrl, 'Station must have a streamUrl');
      assert.ok(station.streamUrl.startsWith('https://'), `Stream URL must use HTTPS: ${station.streamUrl}`);
      assert.ok(station.genre, 'Station must have a genre');
      assert.ok(station.provider && typeof station.provider === 'string', `Station ${station.name} must specify non-empty provider string`);
      assert.ok(
        typeof station.popularity === 'number' && station.popularity >= 0 && station.popularity <= 100,
        `Station ${station.name} popularity must be a number between 0 and 100, got ${station.popularity}`
      );
    }
  });

  await t.test('High-level genre taxonomy and getStationCategory classification', () => {
    assert.deepEqual(RADIO_GENRES, HIGH_LEVEL_GENRES);
    assert.ok(HIGH_LEVEL_GENRES.includes('Ambient'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Rock'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Classical'));
    assert.ok(HIGH_LEVEL_GENRES.includes('College & University'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Jazz'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Kids & Family'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Electronic'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Folk & Roots'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Lo-Fi'));
    assert.ok(HIGH_LEVEL_GENRES.includes('News & Talk'));
    assert.ok(HIGH_LEVEL_GENRES.includes('Pop'));

    for (const station of CURATED_STATIONS) {
      const cat = getStationCategory(station);
      assert.ok(
        HIGH_LEVEL_GENRES.includes(cat),
        `Station ${station.name} (${station.genre}) mapped to invalid category: ${cat}`
      );
    }

    // Specific category assertions
    assert.equal(getStationCategory({ genre: 'Ambient / Drone' }), 'Ambient');
    assert.equal(getStationCategory({ genre: 'Rock / Alternative' }), 'Rock');
    assert.equal(getStationCategory({ genre: 'Rock / Indie' }), 'Rock');
    assert.equal(getStationCategory({ genre: 'Classical / Instrumental' }), 'Classical');
    assert.equal(getStationCategory({ genre: 'College & University / Freeform', name: 'KZSU Stanford' }), 'College & University');
    assert.equal(getStationCategory({ genre: 'College & University / Eclectic', name: 'KALX Berkeley' }), 'College & University');
    assert.equal(getStationCategory({ genre: 'College & University / Pop & Rock', name: 'KOHL Ohlone' }), 'College & University');
    assert.equal(getStationCategory({ genre: 'Jazz / Blues' }), 'Jazz');
    assert.equal(getStationCategory({ genre: 'Kids & Family / Pop & Learning' }), 'Kids & Family');
    assert.equal(getStationCategory({ genre: 'Kids & Family / Sleep & Bedtime' }), 'Kids & Family');
    assert.equal(getStationCategory({ genre: 'Lo-Fi / Chillhop', name: 'Chillsky' }), 'Lo-Fi');
    assert.equal(getStationCategory({ genre: 'Lo-Fi / Beats', name: 'Lofi Radio' }), 'Lo-Fi');
    assert.equal(getStationCategory({ genre: 'Pop / Electropop', name: 'PopTron' }), 'Pop');
    assert.equal(getStationCategory({ genre: 'Pop / Dance', name: 'Dance Wave!' }), 'Pop');
    assert.equal(getStationCategory({ genre: 'Electronic / Industrial' }), 'Electronic');
    assert.equal(getStationCategory({ genre: 'Folk / Americana' }), 'Folk & Roots');
    assert.equal(getStationCategory({ genre: 'Spy / Lounge / Trip-Hop' }), 'Lounge');
    assert.equal(getStationCategory({ genre: 'News / English Talk' }), 'News & Talk');
    assert.equal(getStationCategory({ genre: 'News / Public Radio' }), 'News & Talk');
    assert.equal(getStationCategory({ genre: 'Soul / Funk' }), 'Soul & Funk');
    assert.equal(getStationCategory({ genre: 'World Fusion' }), 'World');
    assert.equal(getStationCategory({ genre: 'World Fusion / Asian Chill' }), 'World');
    assert.equal(getStationCategory({ genre: 'Future Lounge / Chill' }), 'Lounge');
    assert.equal(getStationCategory({ genre: 'Synthwave / Instrumental' }), 'Electronic');
  });

  await t.test('Includes Radio Paradise, SomaFM, Classical, Jazz, News, Kids, University, Rock, Pop, and Lo-Fi stations with verified URLs', () => {
    const ids = CURATED_STATIONS.map((s) => s.id);
    assert.ok(ids.includes('rp_main'));
    assert.ok(ids.includes('rp_mellow'));
    assert.ok(ids.includes('soma_groove_salad'));
    assert.ok(ids.includes('soma_defcon'));
    assert.ok(ids.includes('soma_lush'));
    assert.ok(ids.includes('soma_deepspaceone'));
    assert.ok(ids.includes('soma_synphaera'));
    assert.ok(ids.includes('kusc_classical'));
    assert.ok(ids.includes('king_classical'));
    assert.ok(ids.includes('wqxr_classical'));
    assert.ok(ids.includes('jazz24'));
    assert.ok(ids.includes('knkx_jazz_npr'));
    assert.ok(ids.includes('wnyc_fm'));
    assert.ok(ids.includes('bbc_world_service'));
    assert.ok(ids.includes('npr_news'));
    assert.ok(ids.includes('kqed_fm'));
    assert.ok(ids.includes('wbez_chicago'));
    assert.ok(ids.includes('rfi_english'));
    assert.ok(ids.includes('wgbh_boston'));
    assert.ok(ids.includes('fun_kids_uk'));
    assert.ok(ids.includes('fun_kids_junior'));
    assert.ok(ids.includes('radio_art_lullaby'));
    assert.ok(ids.includes('radio_art_solo_piano'));
    assert.ok(ids.includes('radio_art_mozart'));
    assert.ok(ids.includes('soma_covers'));
    assert.ok(ids.includes('stanford_kzsu'));
    assert.ok(ids.includes('ohlone_kohl'));
    assert.ok(ids.includes('berkeley_kalx'));
    assert.ok(ids.includes('scu_kscu'));
    assert.ok(ids.includes('princeton_wprb'));
    assert.ok(ids.includes('mit_wmbr'));
    assert.ok(ids.includes('the_current_mpr'));
    assert.ok(ids.includes('soma_indiepop'));
    assert.ok(ids.includes('soma_seventies'));
    assert.ok(!ids.includes('soma_left_coast_70s'));
    assert.ok(ids.includes('soma_poptron'));
    assert.ok(ids.includes('dance_wave'));
    assert.ok(ids.includes('chillsky_lofi'));
    assert.ok(ids.includes('lofi_radio_chill'));

    // Verify university and specialized station stream endpoints
    const kzsu = CURATED_STATIONS.find((s) => s.id === 'stanford_kzsu');
    assert.equal(kzsu.streamUrl, 'https://kzsu-streams.stanford.edu/kzsu-1-128.mp3');

    const kohl = CURATED_STATIONS.find((s) => s.id === 'ohlone_kohl');
    assert.equal(kohl.streamUrl, 'https://ice10.securenetsystems.net/KOHL');

    const kalx = CURATED_STATIONS.find((s) => s.id === 'berkeley_kalx');
    assert.equal(kalx.streamUrl, 'https://stream.kalx.berkeley.edu:8443/kalx-128.mp3');

    const theCurrent = CURATED_STATIONS.find((s) => s.id === 'the_current_mpr');
    assert.equal(theCurrent.streamUrl, 'https://current.stream.publicradio.org/current.mp3');

    const poptron = CURATED_STATIONS.find((s) => s.id === 'soma_poptron');
    assert.equal(poptron.streamUrl, 'https://ice1.somafm.com/poptron-128-mp3');

    const danceWave = CURATED_STATIONS.find((s) => s.id === 'dance_wave');
    assert.equal(danceWave.streamUrl, 'https://dancewave.online/dance.mp3');

    const chillsky = CURATED_STATIONS.find((s) => s.id === 'chillsky_lofi');
    assert.equal(chillsky.streamUrl, 'https://stream.zeno.fm/f3wvbbqmdg8uv');

    // Verify critical station stream endpoints
    const kusc = CURATED_STATIONS.find((s) => s.id === 'kusc_classical');
    assert.ok(kusc.streamUrl.includes('streamtheworld.com'));

    const king = CURATED_STATIONS.find((s) => s.id === 'king_classical');
    assert.ok(king.streamUrl.includes('classicalking.streamguys1.com'));

    const jazz24 = CURATED_STATIONS.find((s) => s.id === 'jazz24');
    assert.ok(jazz24.streamUrl.includes('audiocdn.com'));

    const secretAgent = CURATED_STATIONS.find((s) => s.id === 'soma_secret_agent');
    assert.equal(secretAgent.streamUrl, 'https://ice1.somafm.com/secretagent-128-mp3');

    const illinoisStreet = CURATED_STATIONS.find((s) => s.id === 'soma_illinois_street');
    assert.equal(illinoisStreet.streamUrl, 'https://ice1.somafm.com/illstreet-128-mp3');

    const lush = CURATED_STATIONS.find((s) => s.id === 'soma_lush');
    assert.equal(lush.streamUrl, 'https://ice1.somafm.com/lush-128-mp3');

    const spaceStation = CURATED_STATIONS.find((s) => s.id === 'soma_spacestation');
    assert.equal(spaceStation.streamUrl, 'https://ice1.somafm.com/spacestation-128-mp3');

    const deepSpace = CURATED_STATIONS.find((s) => s.id === 'soma_deepspaceone');
    assert.equal(deepSpace.streamUrl, 'https://ice1.somafm.com/deepspaceone-128-mp3');

    const suburbs = CURATED_STATIONS.find((s) => s.id === 'soma_suburbs');
    assert.equal(suburbs.streamUrl, 'https://ice1.somafm.com/suburbsofgoa-128-mp3');

    const nts = CURATED_STATIONS.find((s) => s.id === 'nts_radio_1');
    assert.equal(nts.streamUrl, 'https://stream-relay-geo.ntslive.net/stream');
    assert.equal(getStationCategory(nts), 'Rock', 'NTS Radio 1 must be classified under Rock');
  });

  await t.test('Includes curated Washington DC stations with valid streams, providers, and popularity', () => {
    const dcIds = ['wamu_dc', 'weta_dc', 'wtop_dc', 'wpfw_dc'];
    for (const id of dcIds) {
      const station = CURATED_STATIONS.find((s) => s.id === id);
      assert.ok(station, `Curated catalog must include DC station ${id}`);
      assert.ok(station.name, `DC station ${id} must have a name`);
      assert.ok(station.streamUrl.startsWith('https://'), `DC station ${id} streamUrl must use HTTPS`);
      assert.ok(station.provider, `DC station ${id} must specify provider`);
      assert.ok(typeof station.popularity === 'number' && station.popularity > 0, `DC station ${id} must have positive popularity`);
    }

    const wamu = CURATED_STATIONS.find((s) => s.id === 'wamu_dc');
    assert.equal(wamu.streamUrl, 'https://wamu.cdnstream1.com/wamu.mp3');
    assert.equal(wamu.provider, 'American University / WAMU');
    assert.equal(wamu.popularity, 87);
    assert.equal(wamu.bitrate, '96 kbps');

    const weta = CURATED_STATIONS.find((s) => s.id === 'weta_dc');
    assert.equal(weta.streamUrl, 'https://weta.streamguys1.com/wetaclassical-icy');
    assert.equal(weta.provider, 'WETA');
    assert.equal(weta.popularity, 82);
    assert.equal(weta.bitrate, '128 kbps AAC');

    const wtop = CURATED_STATIONS.find((s) => s.id === 'wtop_dc');
    assert.equal(wtop.streamUrl, 'https://playerservices.streamtheworld.com/api/livestream-redirect/WTOPFM.mp3');
    assert.equal(wtop.provider, 'Hubbard Radio / WTOP');
    assert.equal(wtop.popularity, 88);
    assert.equal(wtop.bitrate, '96 kbps');

    const wpfw = CURATED_STATIONS.find((s) => s.id === 'wpfw_dc');
    assert.equal(wpfw.streamUrl, 'https://streams.pacifica.org:9000/wpfw_128');
    assert.equal(wpfw.provider, 'Pacifica Radio / WPFW');
    assert.equal(wpfw.popularity, 76);
    assert.equal(wpfw.bitrate, '128 kbps');
  });

  await t.test('Includes curated Global / International stations with valid streams, providers, and popularity', () => {
    const globalIds = ['fip_paris', 'worldwide_fm', 'triple_j', 'france_inter'];
    for (const id of globalIds) {
      const station = CURATED_STATIONS.find((s) => s.id === id);
      assert.ok(station, `Curated catalog must include global station ${id}`);
      assert.ok(station.name, `Global station ${id} must have a name`);
      assert.ok(station.streamUrl.startsWith('https://'), `Global station ${id} streamUrl must use HTTPS`);
      assert.ok(station.provider, `Global station ${id} must specify provider`);
      assert.ok(typeof station.popularity === 'number' && station.popularity > 0, `Global station ${id} must have positive popularity`);
    }

    const fip = CURATED_STATIONS.find((s) => s.id === 'fip_paris');
    assert.equal(fip.streamUrl, 'https://icecast.radiofrance.fr/fip-midfi.mp3');
    assert.equal(fip.provider, 'Radio France');
    assert.equal(fip.popularity, 90);

    const worldwide = CURATED_STATIONS.find((s) => s.id === 'worldwide_fm');
    assert.equal(worldwide.streamUrl, 'https://worldwide-fm.radiocult.fm/stream');
    assert.equal(worldwide.provider, 'Worldwide FM');
    assert.equal(worldwide.popularity, 83);
    assert.equal(worldwide.bitrate, '320 kbps');

    const tripleJ = CURATED_STATIONS.find((s) => s.id === 'triple_j');
    assert.equal(tripleJ.streamUrl, 'https://abc.streamguys1.com/live/triplejnsw/icecast.audio');
    assert.equal(tripleJ.provider, 'ABC Australia');
    assert.equal(tripleJ.popularity, 86);
    assert.equal(tripleJ.bitrate, '64 kbps AAC');

    const franceInter = CURATED_STATIONS.find((s) => s.id === 'france_inter');
    assert.equal(franceInter.streamUrl, 'https://icecast.radiofrance.fr/franceinter-midfi.mp3');
    assert.equal(franceInter.provider, 'Radio France');
    assert.equal(franceInter.popularity, 85);

    const bbcWorld = CURATED_STATIONS.find((s) => s.id === 'bbc_world_service');
    assert.equal(bbcWorld.provider, 'BBC');
    assert.equal(bbcWorld.popularity, 96);
    assert.equal(bbcWorld.bitrate, '56 kbps');

    // Verify none of the curated stations use bbc_radio_6 or decommissioned URLs
    for (const station of CURATED_STATIONS) {
      assert.notEqual(station.id, 'bbc_radio_6', 'No station should have deprecated ID bbc_radio_6');
      assert.ok(!station.streamUrl.includes('bbc_6music'), 'No station should use decommissioned bbc_6music URL');
    }
  });

  await t.test('getStationFallbackArtwork produces valid, accessible SVG data URIs for each genre', () => {
    const genres = [
      'Classical / Instrumental',
      'Jazz / Blues',
      'Ambient / Drone',
      'Rock / Alternative',
      'Electropop / Indie Dance',
      'News / Public Radio',
      'Soul / Funk',
      'Unknown Genre'
    ];

    for (const g of genres) {
      const uri = getStationFallbackArtwork({ genre: g, name: `Test ${g}` });
      assert.ok(uri.startsWith('data:image/svg+xml;utf8,'), `Expected SVG data URI for ${g}`);
      assert.ok(uri.includes('%3Csvg') || uri.includes('<svg'), `Must contain valid SVG for ${g}`);
    }
  });

  await t.test('Loads stations and initializes mock database with curated list', async () => {
    const db = new MockRadioDB();
    const stations = await loadStations(db);
    assert.equal(stations.length, CURATED_STATIONS.length);
    assert.equal(db.stations.length, CURATED_STATIONS.length);
  });

  await t.test('Automatically merges newly added curated stations into existing DB records and updates outdated URLs', async () => {
    const db = new MockRadioDB();
    // Simulate DB that has 1 station saved with an obsolete stream URL and isFavorite=true
    await db.saveStations([
      {
        id: 'king_classical',
        name: 'Classical KING FM (Seattle)',
        streamUrl: 'https://king.streamguys1.com/king-aac-128',
        isFavorite: true
      }
    ]);

    const loaded = await loadStations(db);
    assert.equal(loaded.length, CURATED_STATIONS.length);

    // User's favorite state must be preserved
    const king = loaded.find((s) => s.id === 'king_classical');
    assert.equal(king.isFavorite, true);
    // Outdated URL must be updated to the new working URL
    assert.equal(king.streamUrl, 'https://classicalking.streamguys1.com/king-fm-aac');
  });

  await t.test('loadStations reconciles provider and popularity on older database records while preserving favorites and history', async () => {
    const db = new MockRadioDB();
    // Simulate DB that has older records missing provider and popularity
    await db.saveStations([
      {
        id: 'kexp_seattle',
        name: 'KEXP 90.3 FM (Seattle)',
        streamUrl: 'https://kexp.streamguys1.com/kexp160.aac',
        genre: 'Alternative / Indie',
        country: 'USA',
        bitrate: '160 kbps AAC',
        favicon: 'https://kexp.org/favicon.ico',
        description: 'Where the music matters. Independent listener-powered radio.',
        homepageUrl: 'https://kexp.org',
        isCustom: false,
        isFavorite: true,
        lastPlayedAt: 1726000000000
        // Missing provider and popularity
      },
      {
        id: 'bbc_world_service',
        name: 'BBC World Service',
        streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service',
        genre: 'News / English Talk',
        country: 'UK',
        bitrate: '128 kbps',
        favicon: 'https://www.bbc.co.uk/favicon.ico',
        description: 'International news, analysis, in-depth reports, and discussions from the BBC.',
        homepageUrl: 'https://www.bbc.co.uk/worldserviceradio',
        isCustom: false,
        isFavorite: false,
        lastPlayedAt: null,
        provider: 'Old Provider',
        popularity: 10
      }
    ]);

    const loaded = await loadStations(db);
    const kexp = loaded.find((s) => s.id === 'kexp_seattle');
    assert.equal(kexp.provider, 'KEXP');
    assert.equal(kexp.popularity, 98);
    assert.equal(kexp.isFavorite, true, 'User favorite must be preserved');
    assert.equal(kexp.lastPlayedAt, 1726000000000, 'User lastPlayedAt must be preserved');

    const bbc = loaded.find((s) => s.id === 'bbc_world_service');
    assert.equal(bbc.provider, 'BBC');
    assert.equal(bbc.popularity, 96);

    // Verify DB was updated
    const savedKexp = db.stations.find((s) => s.id === 'kexp_seattle');
    assert.equal(savedKexp.provider, 'KEXP');
    assert.equal(savedKexp.popularity, 98);
    assert.equal(savedKexp.isFavorite, true);
  });

  await t.test('Adds custom radio stations and toggles favorites with provider and popularity defaults', async () => {
    const db = new MockRadioDB();
    await loadStations(db);

    const custom = await addCustomStation(
      {
        name: 'My Ambient Station',
        streamUrl: 'https://stream.example.com/live',
        genre: 'Ambient'
      },
      db
    );

    assert.ok(custom.id.startsWith('custom_'));
    assert.equal(custom.name, 'My Ambient Station');
    assert.equal(custom.isCustom, true);
    assert.equal(custom.provider, 'Custom');
    assert.equal(custom.popularity, 0);

    const customWithProvider = await addCustomStation(
      {
        name: 'Independent Campus Station',
        streamUrl: 'https://stream.example.com/live2',
        genre: 'College',
        provider: 'Campus Radio Network'
      },
      db
    );
    assert.equal(customWithProvider.provider, 'Campus Radio Network');
    assert.equal(customWithProvider.popularity, 0);

    const isFav = await toggleFavoriteStation(custom.id, db);
    assert.equal(isFav, true);

    const unFav = await toggleFavoriteStation(custom.id, db);
    assert.equal(unFav, false);
  });

  await t.test('recordStationPlay updates lastPlayedAt timestamp on station', async () => {
    const db = new MockRadioDB();
    await loadStations(db);

    const updated = await recordStationPlay('rp_main', db);
    assert.ok(updated);
    assert.equal(updated.id, 'rp_main');
    assert.ok(typeof updated.lastPlayedAt === 'number' && updated.lastPlayedAt > 0);

    const reloaded = await loadStations(db);
    const rp = reloaded.find((s) => s.id === 'rp_main');
    assert.equal(rp.lastPlayedAt, updated.lastPlayedAt);
  });


  await t.test('getStationCategory categorizes Bollywood and Hindi stations correctly', () => {
    assert.equal(getStationCategory({ genre: 'Bollywood' }), 'Bollywood & Hindi');
    assert.equal(getStationCategory({ genre: 'Hindi' }), 'Bollywood & Hindi');
    assert.equal(getStationCategory({ name: 'MixiFy' }), 'Bollywood & Hindi');
    assert.equal(getStationCategory({ name: 'Humm Radio' }), 'Bollywood & Hindi');
    assert.equal(getStationCategory({ name: 'Radio Mirchi' }), 'Bollywood & Hindi');
  });

  await t.test('Seamlessly upgrades legacy DB stations while preserving custom stations', async () => {
    const db = new MockRadioDB();
    // Simulate legacy DB with 23 old stations + 1 user custom station
    const legacyStations = CURATED_STATIONS.slice(0, 23).map((s) => ({
      ...s,
      description: 'Old legacy description'
    }));

    const customUserStation = {
      id: 'custom_user_stream_1',
      name: 'My Personal Radio',
      streamUrl: 'https://stream.myradio.org/live',
      genre: 'Custom Ambient',
      isCustom: true,
      isFavorite: true,
      lastPlayedAt: 1700000000000
    };
    legacyStations.push(customUserStation);

    await db.saveStations(legacyStations);
    assert.equal(db.stations.length, 24);

    // Run loadStations (simulating app boot on new version)
    const loaded = await loadStations(db);

    // Total should now be 34 curated stations + 1 custom station = 35 stations
    assert.equal(loaded.length, CURATED_STATIONS.length + 1);

    // Verify Kids & Family stations are present
    const kidsStations = loaded.filter((s) => getStationCategory(s) === 'Kids & Family');
    assert.equal(kidsStations.length, 6);
    assert.ok(kidsStations.some((s) => s.id === 'fun_kids_uk'));
    assert.ok(kidsStations.some((s) => s.id === 'fun_kids_junior'));
    assert.ok(kidsStations.some((s) => s.id === 'radio_art_lullaby'));
    assert.ok(kidsStations.some((s) => s.id === 'radio_art_solo_piano'));
    assert.ok(kidsStations.some((s) => s.id === 'radio_art_mozart'));
    assert.ok(kidsStations.some((s) => s.id === 'soma_covers'));

    // Verify News & Talk stations are present (original 7 + wamu_dc, wtop_dc, france_inter = 10)
    const newsStations = loaded.filter((s) => getStationCategory(s) === 'News & Talk');
    assert.equal(newsStations.length, 10);
    assert.ok(newsStations.some((s) => s.id === 'npr_news'));
    assert.ok(newsStations.some((s) => s.id === 'kqed_fm'));
    assert.ok(newsStations.some((s) => s.id === 'wbez_chicago'));
    assert.ok(newsStations.some((s) => s.id === 'rfi_english'));
    assert.ok(newsStations.some((s) => s.id === 'wgbh_boston'));
    assert.ok(newsStations.some((s) => s.id === 'wamu_dc'));
    assert.ok(newsStations.some((s) => s.id === 'wtop_dc'));
    assert.ok(newsStations.some((s) => s.id === 'france_inter'));

    // Verify custom user station is preserved intact
    const customInLoaded = loaded.find((s) => s.id === 'custom_user_stream_1');
    assert.ok(customInLoaded);
    assert.equal(customInLoaded.name, 'My Personal Radio');
    assert.equal(customInLoaded.isFavorite, true);
    assert.equal(customInLoaded.lastPlayedAt, 1700000000000);

    // Verify legacy station metadata was refreshed to new curated description
    const rpMain = loaded.find((s) => s.id === 'rp_main');
    assert.notEqual(rpMain.description, 'Old legacy description');
    assert.equal(rpMain.description, CURATED_STATIONS.find((s) => s.id === 'rp_main').description);
  });

  await t.test('DEPRECATED_STATIONS registry defines dead Bollywood stations and replacements', () => {
    assert.ok(DEPRECATED_STATIONS, 'DEPRECATED_STATIONS must be exported');
    assert.equal(typeof DEPRECATED_STATIONS, 'object');

    // Dead Bollywood stations from commit fcaee32
    assert.ok(DEPRECATED_STATIONS.mirchi_edge, 'mirchi_edge must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.mirchi_edge.replacementId, 'mixify_hindi');

    assert.ok(DEPRECATED_STATIONS.radio_city_hindi, 'radio_city_hindi must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.radio_city_hindi.replacementId, 'humm_radio');

    assert.ok(DEPRECATED_STATIONS.bollywood_gaane, 'bollywood_gaane must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.bollywood_gaane.replacementId, 'bollywood_2010s');

    assert.ok(DEPRECATED_STATIONS.bollywood_bangers, 'bollywood_bangers must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.bollywood_bangers.replacementId, 'bollywood_2010s');

    assert.ok(DEPRECATED_STATIONS.soma_left_coast_70s, 'soma_left_coast_70s must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.soma_left_coast_70s.replacementId, 'soma_seventies');

    // BBC Radio 6
    assert.ok(DEPRECATED_STATIONS.bbc_radio_6, 'bbc_radio_6 must be marked deprecated');
    assert.equal(DEPRECATED_STATIONS.bbc_radio_6.replacementId, 'nts_radio_1');
  });

  await t.test('Reconciliation engine migrates legacy 70-station DB, prunes dead stations, transfers favorites, preserves custom stations, and is idempotent', async () => {
    const db = new MockRadioDB();

    // Construct a legacy 70-station database:
    // 67 current curated stations + 3 obsolete dead Bollywood stations = 70 stations
    const legacyDBStations = CURATED_STATIONS.map((s) => ({ ...s, isFavorite: false }));

    // Add the 3 obsolete dead stations from previous releases
    legacyDBStations.push({
      id: 'mirchi_edge',
      name: 'Radio Mirchi Edge',
      streamUrl: 'https://per-mirchiedge-radio.streamguys1.com/mirchiedge',
      genre: 'Bollywood / Hindi',
      isFavorite: true,
      lastPlayedAt: 1710000000000
    });
    legacyDBStations.push({
      id: 'radio_city_hindi',
      name: 'Radio City Hindi',
      streamUrl: 'https://stream.radiocity.in/hindi',
      genre: 'Bollywood / Hindi',
      isFavorite: true,
      lastPlayedAt: null
    });
    legacyDBStations.push({
      id: 'bollywood_gaane',
      name: 'Bollywood Gaane Purane',
      streamUrl: 'https://stream.zeno.fm/bollywoodgaane',
      genre: 'Bollywood / Classics',
      isFavorite: false,
      lastPlayedAt: null
    });

    // Also add a custom station to verify user-added streams are preserved
    legacyDBStations.push({
      id: 'custom_user_stream_xyz',
      name: 'My Indie Radio',
      streamUrl: 'https://stream.myindie.org/live',
      genre: 'Indie',
      isCustom: true,
      isFavorite: true,
      lastPlayedAt: 1720000000000
    });

    // Total in legacy store: 67 curated + 3 obsolete + 1 custom = 71 stations
    assert.equal(legacyDBStations.length, CURATED_STATIONS.length + 3 + 1);
    await db.saveStations(legacyDBStations);
    assert.equal(db.stations.length, CURATED_STATIONS.length + 4);

    // Run reconciliation via loadStations
    const migrated = await loadStations(db);

    // Must prune the 3 dead Bollywood stations while preserving all 67 curated + 1 custom = 68 stations
    assert.equal(migrated.length, CURATED_STATIONS.length + 1, `Expected ${CURATED_STATIONS.length + 1} stations after pruning, got ${migrated.length}`);
    assert.equal(db.stations.length, CURATED_STATIONS.length + 1, `DB store must have exactly ${CURATED_STATIONS.length + 1} stations after pruning`);

    // Verify obsolete stations are completely removed
    assert.ok(!migrated.some((s) => s.id === 'mirchi_edge'), 'mirchi_edge must be pruned');
    assert.ok(!migrated.some((s) => s.id === 'radio_city_hindi'), 'radio_city_hindi must be pruned');
    assert.ok(!migrated.some((s) => s.id === 'bollywood_gaane'), 'bollywood_gaane must be pruned');
    assert.ok(!db.stations.some((s) => s.id === 'mirchi_edge'), 'mirchi_edge must be pruned from DB');
    assert.ok(!db.stations.some((s) => s.id === 'radio_city_hindi'), 'radio_city_hindi must be pruned from DB');
    assert.ok(!db.stations.some((s) => s.id === 'bollywood_gaane'), 'bollywood_gaane must be pruned from DB');

    // Verify favorite states and lastPlayedAt were transferred to replacements
    const mixify = migrated.find((s) => s.id === 'mixify_hindi');
    assert.ok(mixify, 'mixify_hindi replacement must be present');
    assert.equal(mixify.isFavorite, true, 'mixify_hindi must inherit isFavorite from mirchi_edge');
    assert.equal(mixify.lastPlayedAt, 1710000000000, 'mixify_hindi must inherit lastPlayedAt from mirchi_edge');

    const humm = migrated.find((s) => s.id === 'humm_radio');
    assert.ok(humm, 'humm_radio replacement must be present');
    assert.equal(humm.isFavorite, true, 'humm_radio must inherit isFavorite from radio_city_hindi');

    const bollywood2010s = migrated.find((s) => s.id === 'bollywood_2010s');
    assert.ok(bollywood2010s, 'bollywood_2010s replacement must be present');

    // Verify custom station was preserved intact
    const custom = migrated.find((s) => s.id === 'custom_user_stream_xyz');
    assert.ok(custom, 'custom station must be preserved');
    assert.equal(custom.name, 'My Indie Radio');
    assert.equal(custom.isFavorite, true);
    assert.equal(custom.lastPlayedAt, 1720000000000);

    // Test Idempotence: running loadStations a second time must produce identical result without mutations
    const secondPass = await loadStations(db);
    assert.equal(secondPass.length, CURATED_STATIONS.length + 1);
    assert.deepEqual(
      secondPass.map((s) => s.id),
      migrated.map((s) => s.id),
      'Second loadStations pass must return identical station IDs'
    );
    assert.equal(secondPass.find((s) => s.id === 'mixify_hindi')?.isFavorite, true);
    assert.equal(secondPass.find((s) => s.id === 'humm_radio')?.isFavorite, true);
    assert.equal(secondPass.find((s) => s.id === 'custom_user_stream_xyz')?.isFavorite, true);
  });

  await t.test('formatBitrate normalizes bare numbers, raw bps, pre-formatted strings, codec suffixes, and edge cases', () => {
    // bare numbers / numeric strings
    assert.equal(formatBitrate(320), '320 kbps');
    assert.equal(formatBitrate(128), '128 kbps');
    assert.equal(formatBitrate('320'), '320 kbps');
    assert.equal(formatBitrate('256'), '256 kbps');

    // raw bits-per-second (bps >= 10000)
    assert.equal(formatBitrate(128000), '128 kbps');
    assert.equal(formatBitrate(320000), '320 kbps');
    assert.equal(formatBitrate('256000'), '256 kbps');
    assert.equal(formatBitrate('256000 bps'), '256 kbps');
    assert.equal(formatBitrate('128000 bps MP3'), '128 kbps MP3');

    // pre-formatted strings
    assert.equal(formatBitrate('320 kbps'), '320 kbps');
    assert.equal(formatBitrate('128kbps'), '128 kbps');
    assert.equal(formatBitrate('64 kbps'), '64 kbps');

    // codec-tagged bitrates
    assert.equal(formatBitrate('160 kbps AAC'), '160 kbps AAC');
    assert.equal(formatBitrate('96kbps aac'), '96 kbps AAC');
    assert.equal(formatBitrate('128 kbps MP3'), '128 kbps MP3');

    // null / undefined / empty / unknown / invalid values
    assert.equal(formatBitrate(null), '128 kbps');
    assert.equal(formatBitrate(undefined), '128 kbps');
    assert.equal(formatBitrate(''), '128 kbps');
    assert.equal(formatBitrate('unknown'), '128 kbps');
    assert.equal(formatBitrate('high'), '128 kbps');
    assert.equal(formatBitrate(-10), '128 kbps');
    assert.equal(formatBitrate(0), '128 kbps');
    assert.equal(formatBitrate(NaN), '128 kbps');
  });

  await t.test('Catalog has exact count of 73 stations with zero duplicate IDs or streamUrls', () => {
    assert.equal(CURATED_STATIONS.length, 73, `Expected exactly 73 curated stations, got ${CURATED_STATIONS.length}`);
    const ids = CURATED_STATIONS.map((s) => s.id);
    assert.equal(new Set(ids).size, CURATED_STATIONS.length, 'Duplicate station IDs found in CURATED_STATIONS');
    const urls = CURATED_STATIONS.map((s) => s.streamUrl);
    assert.equal(new Set(urls).size, CURATED_STATIONS.length, 'Duplicate streamUrls found in CURATED_STATIONS');
    assert.ok(!ids.includes('bollywood_bangers'), 'bollywood_bangers must be removed from CURATED_STATIONS');
    assert.ok(!ids.includes('soma_left_coast_70s'), 'soma_left_coast_70s must be removed from CURATED_STATIONS');
  });

  await t.test('Includes bollywood_2010s, 5 new PASS_CORS stations, and 2 Christmas/Holiday stations', () => {
    const expectedStations = [
      {
        id: 'bollywood_2010s',
        name: "Bollywood 2010's",
        streamUrl: 'https://drive.uber.radio/uber/bollywood2010s/icecast.audio',
        bitrate: '128 kbps',
        provider: 'Uber Radio',
        popularity: 85,
        category: 'Bollywood & Hindi'
      },
      {
        id: 'nightride_fm',
        name: 'Nightride FM',
        streamUrl: 'https://stream.nightride.fm/nightride.mp3',
        bitrate: '320 kbps',
        provider: 'Nightride FM',
        popularity: 89,
        category: 'Electronic'
      },
      {
        id: 'classic_fm_uk',
        name: 'Classic FM (UK)',
        streamUrl: 'https://media-ice.musicradio.com/ClassicFMMP3',
        bitrate: '128 kbps',
        provider: 'Global',
        popularity: 91,
        category: 'Classical'
      },
      {
        id: 'wfuv_nyc',
        name: 'WFUV 90.7 FM (New York)',
        streamUrl: 'https://onair.wfuv.org/onair-hi',
        bitrate: '128 kbps',
        provider: 'Public Radio',
        popularity: 86,
        category: 'Rock'
      },
      {
        id: 'tsf_jazz',
        name: 'TSF Jazz (Paris)',
        streamUrl: 'https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3',
        bitrate: '128 kbps',
        provider: 'TSF Jazz',
        popularity: 88,
        category: 'Jazz'
      },
      {
        id: 'nightwave_plaza',
        name: 'Nightwave Plaza',
        streamUrl: 'https://radio.plaza.one/mp3',
        bitrate: '128 kbps',
        provider: 'Nightwave Plaza',
        popularity: 87,
        category: 'Lo-Fi'
      },
      {
        id: 'xmas_181fm_classics',
        name: '181.FM: Christmas Classics',
        streamUrl: 'https://listen.181fm.com/181-xtraditional_128k.mp3',
        bitrate: '128 kbps',
        provider: '181.FM',
        popularity: 88,
        category: 'Holiday'
      },
      {
        id: 'soma_christmas_lounge',
        name: 'SomaFM: Christmas Lounge',
        streamUrl: 'https://ice1.somafm.com/christmas-256-mp3',
        bitrate: '256 kbps',
        provider: 'SomaFM',
        popularity: 90,
        category: 'Holiday'
      }
    ];

    for (const expected of expectedStations) {
      const station = CURATED_STATIONS.find((s) => s.id === expected.id);
      assert.ok(station, `Missing curated station ${expected.id}`);
      assert.equal(station.name, expected.name);
      assert.equal(station.streamUrl, expected.streamUrl);
      assert.equal(station.bitrate, expected.bitrate);
      assert.equal(station.provider, expected.provider);
      assert.equal(station.popularity, expected.popularity);
      assert.equal(station.isCustom, false);
      assert.equal(station.isFavorite, false);
      assert.equal(getStationCategory(station), expected.category);
    }
  });

  await t.test('Holiday genre taxonomy and colorblind-safe HOLIDAY SVG artwork', () => {
    const folkIdx = HIGH_LEVEL_GENRES.indexOf('Folk & Roots');
    const holidayIdx = HIGH_LEVEL_GENRES.indexOf('Holiday');
    const jazzIdx = HIGH_LEVEL_GENRES.indexOf('Jazz');
    assert.ok(holidayIdx !== -1, 'HIGH_LEVEL_GENRES must include Holiday');
    assert.equal(holidayIdx, folkIdx + 1, 'Holiday must be directly after Folk & Roots');
    assert.equal(jazzIdx, holidayIdx + 1, 'Jazz must be directly after Holiday');

    assert.equal(getStationCategory({ genre: 'Holiday / Classic Christmas', name: '181.FM: Christmas Classics' }), 'Holiday');
    assert.equal(getStationCategory({ genre: 'Holiday / Christmas Lounge', name: 'SomaFM: Christmas Lounge' }), 'Holiday');
    assert.equal(getStationCategory({ genre: 'Seasonal', name: 'Xmas Radio' }), 'Holiday');

    const xmasArt = getStationFallbackArtwork({
      genre: 'Holiday / Christmas Lounge',
      name: 'SomaFM: Christmas Lounge'
    });
    assert.ok(xmasArt.startsWith('data:image/svg+xml;utf8,'));
    const decoded = decodeURIComponent(xmasArt.slice('data:image/svg+xml;utf8,'.length));
    assert.ok(decoded.includes('HOLIDAY'), 'Holiday fallback SVG must include HOLIDAY badge label');
    assert.ok(decoded.includes('#0284c7') || decoded.includes('#38bdf8'), 'Holiday fallback SVG must use colorblind-safe cyan/sky colors');
    assert.ok(decoded.includes('#fbbf24'), 'Holiday fallback SVG must use amber/gold accent');
  });

  await t.test('Clears 11 dead 404 favicons and corrects 5 mismatched bitrates', () => {
    const clearedFaviconIds = [
      'kusc_classical',
      'king_classical',
      'ohlone_kohl',
      'princeton_wprb',
      'dance_wave',
      'chillsky_lofi',
      'lofi_radio_chill',
      'wamu_dc',
      'weta_dc',
      'wtop_dc',
      'worldwide_fm'
    ];
    for (const id of clearedFaviconIds) {
      const station = CURATED_STATIONS.find((s) => s.id === id);
      assert.ok(station, `Missing station ${id}`);
      assert.equal(station.favicon, '', `Expected empty favicon for ${id}, got ${station.favicon}`);
    }

    const expectedBitrates = {
      nts_radio_1: '256 kbps',
      king_classical: '256 kbps AAC',
      kqed_fm: '32 kbps',
      ohlone_kohl: '32 kbps AAC',
      lofi_radio_chill: '192 kbps'
    };
    for (const [id, bitrate] of Object.entries(expectedBitrates)) {
      const station = CURATED_STATIONS.find((s) => s.id === id);
      assert.ok(station, `Missing station ${id}`);
      assert.equal(station.bitrate, bitrate, `Expected bitrate ${bitrate} for ${id}, got ${station.bitrate}`);
    }
  });

  await t.test('loadStations reconciles bollywood_bangers, bollywood_gaane, and soma_left_coast_70s preserving favorites and lastPlayedAt', async () => {
    const db = new MockRadioDB();
    await db.saveStations([
      {
        id: 'bollywood_bangers',
        name: 'Bollywood Bangers',
        streamUrl: 'https://mml2.prostream.se/listen/bollywood_bangers/radio.mp3',
        isFavorite: true,
        lastPlayedAt: 1730000001000
      },
      {
        id: 'bollywood_gaane',
        name: 'Bollywood Gaane Purane',
        streamUrl: 'https://stream.zeno.fm/bollywoodgaane',
        isFavorite: false,
        lastPlayedAt: 1730000002000
      },
      {
        id: 'soma_left_coast_70s',
        name: 'SomaFM: Left Coast 70s',
        streamUrl: 'https://ice1.somafm.com/seventies-128-mp3',
        isFavorite: true,
        lastPlayedAt: 1730000003000
      }
    ]);

    const loaded = await loadStations(db);
    assert.equal(loaded.length, CURATED_STATIONS.length);
    assert.ok(!loaded.some((s) => s.id === 'bollywood_bangers'));
    assert.ok(!loaded.some((s) => s.id === 'bollywood_gaane'));
    assert.ok(!loaded.some((s) => s.id === 'soma_left_coast_70s'));

    const bollywood2010s = loaded.find((s) => s.id === 'bollywood_2010s');
    assert.ok(bollywood2010s);
    assert.equal(bollywood2010s.isFavorite, true);
    assert.equal(bollywood2010s.lastPlayedAt, 1730000002000);

    const somaSeventies = loaded.find((s) => s.id === 'soma_seventies');
    assert.ok(somaSeventies);
    assert.equal(somaSeventies.isFavorite, true);
    assert.equal(somaSeventies.lastPlayedAt, 1730000003000);
  });
});


