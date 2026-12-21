/**
 * LocalJam - Curated Internet Radio Stations & Station Manager
 * High-quality, reliable HTTPS audio streams.
 */

import { isValidHttpUrl, sanitizeMimeType, sanitizeText } from '../utils/sanitize.js';

export const CURATED_STATIONS = [
  {
    id: 'rp_main',
    name: 'Radio Paradise (Main Mix)',
    description: 'Eclectic mix of modern & classic rock, world, electronica, and indie.',
    streamUrl: 'https://stream.radioparadise.com/mp3-320',
    homepageUrl: 'https://radioparadise.com',
    genre: 'Eclectic / Rock',
    country: 'USA',
    bitrate: '320 kbps',
    favicon: 'https://radioparadise.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Paradise',
    popularity: 95
  },
  {
    id: 'rp_mellow',
    name: 'Radio Paradise (Mellow Mix)',
    description: 'A relaxed, warm, and chilled acoustic/ambient stream.',
    streamUrl: 'https://stream.radioparadise.com/mellow-320',
    homepageUrl: 'https://radioparadise.com',
    genre: 'Acoustic / Ambient',
    country: 'USA',
    bitrate: '320 kbps',
    favicon: 'https://radioparadise.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Paradise',
    popularity: 90
  },
  {
    id: 'rp_rock',
    name: 'Radio Paradise (Rock Mix)',
    description: 'High energy modern, alternative, and classic guitar rock.',
    streamUrl: 'https://stream.radioparadise.com/rock-320',
    homepageUrl: 'https://radioparadise.com',
    genre: 'Rock / Alternative',
    country: 'USA',
    bitrate: '320 kbps',
    favicon: 'https://radioparadise.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Paradise',
    popularity: 83
  },
  {
    id: 'rp_world',
    name: 'Radio Paradise (World / Etc)',
    description: 'Global sounds, world fusion, and eclectic rhythms.',
    streamUrl: 'https://stream.radioparadise.com/world-etc-320',
    homepageUrl: 'https://radioparadise.com',
    genre: 'World Fusion',
    country: 'USA',
    bitrate: '320 kbps',
    favicon: 'https://radioparadise.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Paradise',
    popularity: 80
  },
  {
    id: 'soma_groove_salad',
    name: 'SomaFM: Groove Salad',
    description: 'A nicely chilled plate of ambient / downtempo beats and grooves.',
    streamUrl: 'https://ice1.somafm.com/groovesalad-256-mp3',
    homepageUrl: 'https://somafm.com/groovesalad/',
    genre: 'Downtempo / Chillout',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 94
  },
  {
    id: 'soma_defcon',
    name: 'SomaFM: DEF CON Radio',
    description: 'Music for hacking, coding, cyber-culture, and late-night focus.',
    streamUrl: 'https://ice1.somafm.com/defcon-256-mp3',
    homepageUrl: 'https://somafm.com/defcon/',
    genre: 'Electronic / Industrial',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 81
  },
  {
    id: 'soma_secret_agent',
    name: 'SomaFM: Secret Agent',
    description: 'Spy, lounge, and trip-hop music with an espionage theme.',
    streamUrl: 'https://ice1.somafm.com/secretagent-128-mp3',
    homepageUrl: 'https://somafm.com/secretagent/',
    genre: 'Spy / Lounge / Trip-Hop',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 76
  },
  {
    id: 'soma_drone_zone',
    name: 'SomaFM: Drone Zone',
    description: 'Atmospheric ambient and continuous drone soundscapes.',
    streamUrl: 'https://ice1.somafm.com/dronezone-256-mp3',
    homepageUrl: 'https://somafm.com/dronezone/',
    genre: 'Ambient / Drone',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 84
  },
  {
    id: 'kexp_seattle',
    name: 'KEXP 90.3 FM (Seattle)',
    description: 'Where the music matters. Independent listener-powered radio.',
    streamUrl: 'https://kexp.streamguys1.com/kexp160.aac',
    homepageUrl: 'https://kexp.org',
    genre: 'Alternative / Indie',
    country: 'USA',
    bitrate: '160 kbps AAC',
    favicon: 'https://kexp.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'KEXP',
    popularity: 98
  },
  {
    id: 'nts_radio_1',
    name: 'NTS Radio 1 (London)',
    description: 'Independent London-based underground music, alternative, eclectic, and rare grooves.',
    streamUrl: 'https://stream-relay-geo.ntslive.net/stream',
    homepageUrl: 'https://www.nts.live',
    genre: 'Alternative / Indie',
    country: 'UK',
    bitrate: '256 kbps',
    favicon: 'https://www.nts.live/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'NTS Radio',
    popularity: 91
  },
  {
    id: 'soma_lush',
    name: 'SomaFM: Lush',
    description: 'Sensuous and mellow vocals, mostly female, with an electronic influence.',
    streamUrl: 'https://ice1.somafm.com/lush-128-mp3',
    homepageUrl: 'https://somafm.com/lush/',
    genre: 'Vocal Chill / Ambient',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 75
  },
  {
    id: 'soma_spacestation',
    name: 'SomaFM: Space Station Soma',
    description: 'Tune in, turn on, space out. Spaced-out ambient and mid-tempo electronica.',
    streamUrl: 'https://ice1.somafm.com/spacestation-128-mp3',
    homepageUrl: 'https://somafm.com/spacestation/',
    genre: 'Ambient / Electronica',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 74
  },
  {
    id: 'soma_deepspaceone',
    name: 'SomaFM: Deep Space One',
    description: 'Deep ambient electronic, experimental, and space music for exploring inner and outer space.',
    streamUrl: 'https://ice1.somafm.com/deepspaceone-128-mp3',
    homepageUrl: 'https://somafm.com/deepspaceone/',
    genre: 'Deep Ambient / Space',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 73
  },
  {
    id: 'soma_synphaera',
    name: 'SomaFM: Synphaera Radio',
    description: 'Space synth, chill synth, and ambient instrumental electronic music.',
    streamUrl: 'https://ice1.somafm.com/synphaera-256-mp3',
    homepageUrl: 'https://somafm.com/synphaera/',
    genre: 'Synthwave / Instrumental',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 61
  },
  {
    id: 'soma_sonic_universe',
    name: 'SomaFM: Sonic Universe',
    description: 'NuJazz, avant-garde, and contemporary jazz fusion.',
    streamUrl: 'https://ice1.somafm.com/sonicuniverse-256-mp3',
    homepageUrl: 'https://somafm.com/sonicuniverse/',
    genre: 'NuJazz / Modern Jazz',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 51
  },
  {
    id: 'soma_suburbs',
    name: 'SomaFM: Suburbs of Goa',
    description: 'Desi-influenced Asian world beats, sitars, and chill instrumental rhythms.',
    streamUrl: 'https://ice1.somafm.com/suburbsofgoa-128-mp3',
    homepageUrl: 'https://somafm.com/suburbsofgoa/',
    genre: 'World Fusion / Asian Chill',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 59
  },
  {
    id: 'soma_illinois_street',
    name: 'SomaFM: Illinois Street Lounge',
    description: 'Classic bachelor pad, vintage exotica, and easy listening lounge music.',
    streamUrl: 'https://ice1.somafm.com/illstreet-128-mp3',
    homepageUrl: 'https://somafm.com/illstreet/',
    genre: 'Lounge / Exotica',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 52
  },
  {
    id: 'kusc_classical',
    name: 'Classical KUSC 91.5 FM (Los Angeles)',
    description: 'Southern California premiere listener-supported classical music broadcast.',
    streamUrl: 'https://playerservices.streamtheworld.com/api/livestream-redirect/KUSCAAC96.aac',
    homepageUrl: 'https://www.kusc.org',
    genre: 'Classical / Instrumental',
    country: 'USA',
    bitrate: '96 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'KUSC',
    popularity: 85
  },
  {
    id: 'king_classical',
    name: 'Classical KING 98.1 FM (Seattle)',
    description: '24/7 commercial-free classical masterworks and orchestral performances.',
    streamUrl: 'https://classicalking.streamguys1.com/king-fm-aac',
    homepageUrl: 'https://www.king.org',
    genre: 'Classical / Instrumental',
    country: 'USA',
    bitrate: '256 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Classical KING FM',
    popularity: 82
  },
  {
    id: 'wqxr_classical',
    name: 'WQXR 105.9 FM (New York Classical)',
    description: 'New York City classical music station, live concerts, and orchestral performances.',
    streamUrl: 'https://stream.wqxr.org/wqxr-web',
    homepageUrl: 'https://www.wqxr.org',
    genre: 'Classical / Instrumental',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.wqxr.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'WQXR',
    popularity: 84
  },
  {
    id: 'jazz24',
    name: 'Jazz24 (Pacific Northwest / KNKX)',
    description: '24/7 jazz masters from Miles Davis and Ella Fitzgerald to modern icons.',
    streamUrl: 'https://knkx-live-a.edge.audiocdn.com/6285_128k',
    homepageUrl: 'https://www.jazz24.org',
    genre: 'Jazz / Blues',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.jazz24.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Jazz24 / KNKX',
    popularity: 79
  },
  {
    id: 'knkx_jazz_npr',
    name: 'KNKX 88.5 FM (Seattle / Tacoma)',
    description: 'Public radio connecting the Pacific Northwest with jazz, blues, and NPR news.',
    streamUrl: 'https://knkx-live-a.edge.audiocdn.com/6284_128k',
    homepageUrl: 'https://www.knkx.org',
    genre: 'Jazz / Blues / NPR',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.knkx.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'KNKX',
    popularity: 78
  },
  {
    id: 'soma_poptron',
    name: 'SomaFM: PopTron',
    description: 'Electropop and indie dance rock with bouncy basslines and catchy hooks.',
    streamUrl: 'https://ice1.somafm.com/poptron-128-mp3',
    homepageUrl: 'https://somafm.com/poptron/',
    genre: 'Electropop / Indie Dance',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 72
  },
  {
    id: 'soma_indiepop',
    name: 'SomaFM: Indie Pop Rocks!',
    description: 'New and classic favorite indie pop tracks with guitars and infectious melodies.',
    streamUrl: 'https://ice1.somafm.com/indiepop-128-mp3',
    homepageUrl: 'https://somafm.com/indiepop/',
    genre: 'Indie Pop / Rock',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 72
  },
  {
    id: 'soma_beatblender',
    name: 'SomaFM: Beat Blender',
    description: 'A late-night blend of deep house, downtempo, and hypnotic electronic rhythms.',
    streamUrl: 'https://ice1.somafm.com/beatblender-128-mp3',
    homepageUrl: 'https://somafm.com/beatblender/',
    genre: 'Deep House / Downtempo',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 57
  },
  {
    id: 'soma_7soul',
    name: 'SomaFM: Seven Inch Soul',
    description: 'Vintage and rare soul 45s from the 1960s and 70s on authentic vinyl.',
    streamUrl: 'https://ice1.somafm.com/7soul-128-mp3',
    homepageUrl: 'https://somafm.com/7soul/',
    genre: 'Soul / Funk',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 60
  },
  {
    id: 'soma_seventies',
    name: 'SomaFM: Left Coast 70s',
    description: 'Mellow 1970s album rock, Laurel Canyon vibes, and yacht rock harmonies.',
    streamUrl: 'https://ice1.somafm.com/seventies-128-mp3',
    homepageUrl: 'https://somafm.com/seventies/',
    genre: 'Rock / 70s Mellow',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 73
  },
  {
    id: 'soma_folkfwd',
    name: 'SomaFM: Folk Forward',
    description: 'Indie folk, acoustic songwriter melodies, and modern roots music.',
    streamUrl: 'https://ice1.somafm.com/folkfwd-128-mp3',
    homepageUrl: 'https://somafm.com/folkfwd/',
    genre: 'Folk / Americana',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 56
  },
  {
    id: 'soma_bootliquor',
    name: 'SomaFM: Boot Liquor',
    description: 'Americana roots, outlaw country, cowpunk, and roots-rock for twang lovers.',
    streamUrl: 'https://ice1.somafm.com/bootliquor-128-mp3',
    homepageUrl: 'https://somafm.com/bootliquor/',
    genre: 'Americana / Country',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 55
  },
  {
    id: 'soma_thistle',
    name: 'SomaFM: ThistleRadio',
    description: 'Celtic roots, modern trad, Irish jigs, Scottish reels, and world folk melodies.',
    streamUrl: 'https://ice1.somafm.com/thistle-128-mp3',
    homepageUrl: 'https://somafm.com/thistle/',
    genre: 'Celtic / World Folk',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 54
  },
  {
    id: 'soma_fluid',
    name: 'SomaFM: Fluid',
    description: 'Soothing instrumental hip-hop, future soul, liquid trap, and beat-centric chill.',
    streamUrl: 'https://ice1.somafm.com/fluid-128-mp3',
    homepageUrl: 'https://somafm.com/fluid/',
    genre: 'Lo-Fi / Hip-Hop / Soul',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 53
  },
  {
    id: 'soma_sf1033',
    name: 'SomaFM: SF 10-33',
    description: 'Ambient electronic soundscapes woven with San Francisco public safety scanners.',
    streamUrl: 'https://ice1.somafm.com/sf1033-128-mp3',
    homepageUrl: 'https://somafm.com/sf1033/',
    genre: 'Ambient / Police Scanner',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 40
  },
  {
    id: 'wnyc_fm',
    name: 'WNYC 93.9 FM (New York Public Radio)',
    description: 'New York flagship NPR news, culture, public affairs, and conversations.',
    streamUrl: 'https://fm939.wnyc.org/wnycfm-web',
    homepageUrl: 'https://www.wnyc.org',
    genre: 'News / Public Radio',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.wnyc.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'WNYC',
    popularity: 92
  },
  {
    id: 'bbc_world_service',
    name: 'BBC World Service',
    description: 'International news, analysis, in-depth reports, and discussions from the BBC.',
    streamUrl: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service',
    homepageUrl: 'https://www.bbc.co.uk/worldserviceradio',
    genre: 'News / English Talk',
    country: 'UK',
    bitrate: '128 kbps',
    favicon: 'https://www.bbc.co.uk/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'BBC',
    popularity: 96
  },
  {
    id: 'npr_news',
    name: 'NPR 24/7 Live Stream',
    description: 'National Public Radio live stream featuring Morning Edition, All Things Considered, and Fresh Air.',
    streamUrl: 'https://npr-ice.streamguys1.com/live.mp3',
    homepageUrl: 'https://www.npr.org',
    genre: 'News / Public Radio',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.npr.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'NPR',
    popularity: 97
  },
  {
    id: 'kqed_fm',
    name: 'KQED 88.5 FM (San Francisco)',
    description: 'Northern California public media news, Forum discussions, and NPR programming.',
    streamUrl: 'https://streams.kqed.org/kqedradio',
    homepageUrl: 'https://www.kqed.org',
    genre: 'News / Talk',
    country: 'USA',
    bitrate: '32 kbps',
    favicon: 'https://www.kqed.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'KQED',
    popularity: 88
  },
  {
    id: 'wbez_chicago',
    name: 'WBEZ 91.5 FM (Chicago)',
    description: 'Chicago public media news, investigative journalism, and birthplace of This American Life.',
    streamUrl: 'https://stream.wbez.org/wbez128.mp3',
    homepageUrl: 'https://www.wbez.org',
    genre: 'News / Public Radio',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.wbez.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'WBEZ',
    popularity: 85
  },
  {
    id: 'rfi_english',
    name: 'RFI English (Paris)',
    description: 'Radio France Internationale international news, European analysis, and global affairs.',
    streamUrl: 'https://rfienanglais64k.ice.infomaniak.ch/rfienanglais-64.mp3',
    homepageUrl: 'https://www.rfi.fr/en/',
    genre: 'News / Global Talk',
    country: 'France',
    bitrate: '64 kbps',
    favicon: 'https://www.rfi.fr/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'RFI',
    popularity: 71
  },
  {
    id: 'wgbh_boston',
    name: 'WGBH 89.7 FM (Boston)',
    description: 'Boston public radio news, ideas, and in-depth cultural conversation.',
    streamUrl: 'https://wgbh-live.streamguys1.com/wgbh',
    homepageUrl: 'https://www.wgbh.org',
    genre: 'News / Public Radio',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.wgbh.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'GBH',
    popularity: 78
  },
  {
    id: 'fun_kids_uk',
    name: 'Fun Kids Radio UK',
    description: 'The UK\'s award-winning children\'s radio station featuring pop music, stories, games, and learning.',
    streamUrl: 'https://listen-funkids.sharp-stream.com/funkids.mp3',
    homepageUrl: 'https://www.funkidslive.com',
    genre: 'Kids & Family / Pop & Learning',
    country: 'UK',
    bitrate: '128 kbps',
    favicon: 'https://www.funkidslive.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Fun Kids',
    popularity: 70
  },
  {
    id: 'fun_kids_junior',
    name: 'Fun Kids Junior',
    description: 'Gentle songs, bedtime stories, and soothing nursery rhymes for preschool children and toddlers.',
    streamUrl: 'https://listen-funkids.sharp-stream.com/funkidsjunior.mp3',
    homepageUrl: 'https://www.funkidslive.com/junior/',
    genre: 'Kids & Family / Preschool & Lullabies',
    country: 'UK',
    bitrate: '128 kbps',
    favicon: 'https://www.funkidslive.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Fun Kids',
    popularity: 65
  },
  {
    id: 'radio_art_lullaby',
    name: 'Radio Art: Lullabies for Sleep',
    description: 'Peaceful acoustic lullabies, harp, and soft piano melodies designed for children\'s sleep and rest.',
    streamUrl: 'https://live.radioart.com/fLullaby.mp3',
    homepageUrl: 'https://www.radioart.com',
    genre: 'Kids & Family / Sleep & Bedtime',
    country: 'Greece',
    bitrate: '128 kbps',
    favicon: 'https://www.radioart.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Art',
    popularity: 63
  },
  {
    id: 'radio_art_solo_piano',
    name: 'Radio Art: Peaceful Solo Piano',
    description: 'Calm and melodic solo piano compositions creating a gentle, focused background for family and study.',
    streamUrl: 'https://live.radioart.com/fSolo_piano.mp3',
    homepageUrl: 'https://www.radioart.com',
    genre: 'Kids & Family / Relaxing Piano',
    country: 'Greece',
    bitrate: '128 kbps',
    favicon: 'https://www.radioart.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Art',
    popularity: 62
  },
  {
    id: 'radio_art_mozart',
    name: 'Radio Art: Mozart for Children',
    description: 'Uplifting classical Wolfgang Amadeus Mozart works tailored for creative play, young minds, and focus.',
    streamUrl: 'https://live.radioart.com/fMozart.mp3',
    homepageUrl: 'https://www.radioart.com',
    genre: 'Kids & Family / Classical for Focus',
    country: 'Greece',
    bitrate: '128 kbps',
    favicon: 'https://www.radioart.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio Art',
    popularity: 62
  },
  {
    id: 'soma_covers',
    name: 'SomaFM: Covers',
    description: 'All-ages acoustic and creative interpretations of classic pop, rock, and folk songs.',
    streamUrl: 'https://ice1.somafm.com/covers-128-mp3',
    homepageUrl: 'https://somafm.com/covers/',
    genre: 'Kids & Family / Acoustic Covers',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://somafm.com/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 58
  },
  {
    id: 'stanford_kzsu',
    name: 'KZSU 90.1 FM (Stanford University)',
    description: 'Stanford University student and community radio. Freeform underground music, local sports, and culture.',
    streamUrl: 'https://kzsu-streams.stanford.edu/kzsu-1-128.mp3',
    homepageUrl: 'https://kzsu.stanford.edu',
    genre: 'College & University / Freeform',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://kzsu.stanford.edu/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Stanford University',
    popularity: 50
  },
  {
    id: 'ohlone_kohl',
    name: 'KOHL 89.3 FM (Ohlone College)',
    description: 'Ohlone College student-operated contemporary hit radio and modern music from Fremont, California.',
    streamUrl: 'https://ice10.securenetsystems.net/KOHL',
    homepageUrl: 'https://www.kohlradio.com',
    genre: 'College & University / Pop & Rock',
    country: 'USA',
    bitrate: '32 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Ohlone College',
    popularity: 46
  },
  {
    id: 'berkeley_kalx',
    name: 'KALX 90.7 FM (UC Berkeley)',
    description: 'University of California, Berkeley student & community radio. Independent, alternative, and educational broadcasting.',
    streamUrl: 'https://stream.kalx.berkeley.edu:8443/kalx-128.mp3',
    homepageUrl: 'https://www.kalx.berkeley.edu',
    genre: 'College & University / Eclectic',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.kalx.berkeley.edu/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'UC Berkeley',
    popularity: 50
  },
  {
    id: 'scu_kscu',
    name: 'KSCU 103.3 FM (Santa Clara University)',
    description: 'Santa Clara University underground radio broadcasting indie rock, punk, electronic, and hip hop.',
    streamUrl: 'https://kscu.streamguys1.com/live',
    homepageUrl: 'https://kscu.org',
    genre: 'College & University / Indie Rock',
    country: 'USA',
    bitrate: '128 kbps AAC',
    favicon: 'https://kscu.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Santa Clara University',
    popularity: 47
  },
  {
    id: 'princeton_wprb',
    name: 'WPRB 103.3 FM (Princeton University)',
    description: 'Princeton University student-run independent radio with eclectic and community programming since 1940.',
    streamUrl: 'https://wprb.streamguys1.com/live',
    homepageUrl: 'https://wprb.com',
    genre: 'College & University / Freeform',
    country: 'USA',
    bitrate: '128 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Princeton University',
    popularity: 49
  },
  {
    id: 'mit_wmbr',
    name: 'WMBR 88.1 FM (MIT)',
    description: 'Massachusetts Institute of Technology student and community radio from Cambridge, Massachusetts.',
    streamUrl: 'https://wmbr.org:8002/hi',
    homepageUrl: 'https://wmbr.org',
    genre: 'College & University / Eclectic',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://wmbr.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'MIT',
    popularity: 48
  },
  {
    id: 'the_current_mpr',
    name: 'The Current (89.3 FM MPR)',
    description: 'Non-commercial, member-supported music radio from Minnesota Public Radio featuring indie, rock, and alternative.',
    streamUrl: 'https://current.stream.publicradio.org/current.mp3',
    homepageUrl: 'https://www.thecurrent.org',
    genre: 'Rock / Indie',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://www.thecurrent.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Minnesota Public Radio',
    popularity: 86
  },
  {
    id: 'dance_wave',
    name: 'Dance Wave!',
    description: 'Non-stop club, dance pop, and energetic electronic music with crystal clear digital audio.',
    streamUrl: 'https://dancewave.online/dance.mp3',
    homepageUrl: 'https://dancewave.online',
    genre: 'Pop / Dance',
    country: 'Hungary',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Dance Wave!',
    popularity: 68
  },
  {
    id: 'chillsky_lofi',
    name: 'Chillsky Lo-Fi & Beats',
    description: '24/7 relaxed instrumental lo-fi hip hop, chill beats, and study soundscapes.',
    streamUrl: 'https://stream.zeno.fm/f3wvbbqmdg8uv',
    homepageUrl: 'https://chillsky.com',
    genre: 'Lo-Fi / Chillhop',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Chillsky',
    popularity: 67
  },
  {
    id: 'lofi_radio_chill',
    name: 'Lofi Radio',
    description: 'Smooth lo-fi chillout rhythms and warm vinyl textures for coding and relaxation.',
    streamUrl: 'https://play.streamafrica.net/lofiradio',
    homepageUrl: 'https://lofiradio.com',
    genre: 'Lo-Fi / Beats',
    country: 'Global',
    bitrate: '192 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Lofi Radio',
    popularity: 66
  },
  {
    id: 'wamu_dc',
    name: 'WAMU 88.5 FM (American University Radio)',
    description: 'Washington DC public radio featuring in-depth local news, NPR national programs, and 1A.',
    streamUrl: 'https://wamu.cdnstream1.com/wamu.mp3',
    homepageUrl: 'https://wamu.org',
    genre: 'News / Public Radio',
    country: 'USA',
    bitrate: '96 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'American University / WAMU',
    popularity: 87
  },
  {
    id: 'weta_dc',
    name: 'Classical WETA 90.9 FM (Washington DC)',
    description: 'The premier classical music station for the Nation\'s Capital, broadcasting masterworks and performances.',
    streamUrl: 'https://weta.streamguys1.com/wetaclassical-icy',
    homepageUrl: 'https://weta.org/classical',
    genre: 'Classical',
    country: 'USA',
    bitrate: '128 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'WETA',
    popularity: 82
  },
  {
    id: 'wtop_dc',
    name: 'WTOP 103.5 FM (Washington DC Top News)',
    description: 'Washington DC\'s top news, traffic, and weather station with continuous non-stop live local reporting.',
    streamUrl: 'https://playerservices.streamtheworld.com/api/livestream-redirect/WTOPFM.mp3',
    homepageUrl: 'https://wtop.com',
    genre: 'News / Talk',
    country: 'USA',
    bitrate: '96 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Hubbard Radio / WTOP',
    popularity: 88
  },
  {
    id: 'wpfw_dc',
    name: 'WPFW 89.3 FM (Jazz & Justice)',
    description: 'Community-supported Pacifica radio from Washington DC broadcasting jazz, blues, world music, and progressive civic dialogue.',
    streamUrl: 'https://streams.pacifica.org:9000/wpfw_128',
    homepageUrl: 'https://wpfwdc.org',
    genre: 'Jazz / Blues',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: 'https://wpfwdc.org/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Pacifica Radio / WPFW',
    popularity: 76
  },
  {
    id: 'fip_paris',
    name: 'FIP (Radio France)',
    description: 'Eclectic musical voyage curated live by Radio France, seamlessly blending jazz, funk, rock, and world sounds.',
    streamUrl: 'https://icecast.radiofrance.fr/fip-midfi.mp3',
    homepageUrl: 'https://www.radiofrance.fr/fip',
    genre: 'Eclectic / Jazz / World',
    country: 'France',
    bitrate: '128 kbps',
    favicon: 'https://www.radiofrance.fr/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio France',
    popularity: 90
  },
  {
    id: 'worldwide_fm',
    name: 'Worldwide FM (London)',
    description: 'Gilles Peterson\'s global music radio platform championing underground culture, global beats, and jazz.',
    streamUrl: 'https://worldwide-fm.radiocult.fm/stream',
    homepageUrl: 'https://worldwidefm.net',
    genre: 'Eclectic / Global Beats',
    country: 'UK',
    bitrate: '320 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Worldwide FM',
    popularity: 83
  },
  {
    id: 'triple_j',
    name: 'Triple J (ABC Australia)',
    description: 'Australia\'s iconic national youth broadcaster discovering new Australian music, alternative rock, and indie artists.',
    streamUrl: 'https://abc.streamguys1.com/live/triplejnsw/icecast.audio',
    homepageUrl: 'https://www.abc.net.au/triplej',
    genre: 'Alternative / Indie Rock',
    country: 'Australia',
    bitrate: '64 kbps AAC',
    favicon: 'https://www.abc.net.au/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'ABC Australia',
    popularity: 86
  },
  {
    id: 'france_inter',
    name: 'France Inter (Paris)',
    description: 'France\'s major public generalist station offering French and world news, cultural interviews, and eclectic music.',
    streamUrl: 'https://icecast.radiofrance.fr/franceinter-midfi.mp3',
    homepageUrl: 'https://www.radiofrance.fr/franceinter',
    genre: 'News & Talk / Culture',
    country: 'France',
    bitrate: '128 kbps',
    favicon: 'https://www.radiofrance.fr/favicon.ico',
    isCustom: false,
    isFavorite: false,
    provider: 'Radio France',
    popularity: 85
  },
  {
    id: 'mixify_hindi',
    name: 'MixiFy Hindi Hits',
    description: 'New Hindi hits and non-stop Bollywood music.',
    streamUrl: 'https://server.mixify.in/listen/new_hits/radio.mp3',
    homepageUrl: 'https://mixify.in',
    genre: 'Bollywood / Hindi',
    country: 'India',
    bitrate: '64 kbps AAC+',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'MixiFy',
    popularity: 90
  },
  {
    id: 'humm_radio',
    name: 'Humm Radio',
    description: 'Bollywood, Indian Pop, and contemporary Desi hits.',
    streamUrl: 'https://mediaworks.streamguys1.com/humm_net_icy',
    homepageUrl: 'https://hummfm.com',
    genre: 'Bollywood / Indian Pop',
    country: 'New Zealand',
    bitrate: '131 kbps AAC',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Humm Radio',
    popularity: 88
  },
  {
    id: 'bollywood_2010s',
    name: "Bollywood 2010's",
    description: 'Non-stop Bollywood hits from the 2010s — Hindi chart-toppers and film anthems',
    streamUrl: 'https://drive.uber.radio/uber/bollywood2010s/icecast.audio',
    homepageUrl: '',
    genre: 'Bollywood / Hindi',
    country: 'India',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Uber Radio',
    popularity: 85
  },
  {
    id: 'nightride_fm',
    name: 'Nightride FM',
    description: '24/7 independent Synthwave, Retrowave, and Outrun radio',
    streamUrl: 'https://stream.nightride.fm/nightride.mp3',
    homepageUrl: 'https://nightride.fm/',
    genre: 'Synthwave / Retrowave',
    country: 'USA',
    bitrate: '320 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Nightride FM',
    popularity: 89
  },
  {
    id: 'classic_fm_uk',
    name: 'Classic FM (UK)',
    description: 'Accessible classical masterpieces, orchestral favorites, and film scores from London',
    streamUrl: 'https://media-ice.musicradio.com/ClassicFMMP3',
    homepageUrl: 'https://www.classicfm.com/',
    genre: 'Classical / Film Scores',
    country: 'UK',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Global',
    popularity: 91
  },
  {
    id: 'wfuv_nyc',
    name: 'WFUV 90.7 FM (New York)',
    description: 'Listener-supported public radio from Fordham University featuring adult alternative and rock discovery',
    streamUrl: 'https://onair.wfuv.org/onair-hi',
    homepageUrl: 'https://wfuv.org/',
    genre: 'Rock / Adult Alternative',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Public Radio',
    popularity: 86
  },
  {
    id: 'tsf_jazz',
    name: 'TSF Jazz (Paris)',
    description: '24/7 jazz from Paris spanning classic hard bop, vocal standards, and contemporary European jazz',
    streamUrl: 'https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3',
    homepageUrl: 'https://www.tsfjazz.com/',
    genre: 'Jazz',
    country: 'France',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'TSF Jazz',
    popularity: 88
  },
  {
    id: 'nightwave_plaza',
    name: 'Nightwave Plaza',
    description: 'Curated vaporwave, future funk, and late-night lo-fi beats streaming continuously',
    streamUrl: 'https://radio.plaza.one/mp3',
    homepageUrl: 'https://plaza.one/',
    genre: 'Lo-Fi / Vaporwave',
    country: 'Global',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'Nightwave Plaza',
    popularity: 87
  },
  {
    id: 'xmas_181fm_classics',
    name: '181.FM: Christmas Classics',
    description: 'Timeless holiday standards, classic Christmas vocalists, and festive favorites streaming year-round',
    streamUrl: 'https://listen.181fm.com/181-xtraditional_128k.mp3',
    homepageUrl: 'https://www.181.fm/',
    genre: 'Holiday / Classic Christmas',
    country: 'USA',
    bitrate: '128 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: '181.FM',
    popularity: 88
  },
  {
    id: 'soma_christmas_lounge',
    name: 'SomaFM: Christmas Lounge',
    description: 'Chilled holiday grooves, downtempo winter beats, and classic seasonal lounge tunes (seasonal)',
    streamUrl: 'https://ice1.somafm.com/christmas-256-mp3',
    homepageUrl: 'https://somafm.com/christmas/',
    genre: 'Holiday / Christmas Lounge',
    country: 'USA',
    bitrate: '256 kbps',
    favicon: '',
    isCustom: false,
    isFavorite: false,
    provider: 'SomaFM',
    popularity: 90
  }
];

export const DEPRECATED_STATIONS = {
  mirchi_edge: {
    replacementId: 'mixify_hindi',
    reason: 'Stream decommissioned; replaced with MixiFy Hindi Hits'
  },
  radio_city_hindi: {
    replacementId: 'humm_radio',
    reason: 'Stream offline; replaced with Humm Radio'
  },
  bollywood_gaane: {
    replacementId: 'bollywood_2010s',
    reason: "Stream offline; replaced with Bollywood 2010's"
  },
  bollywood_bangers: {
    replacementId: 'bollywood_2010s',
    reason: "Stream offline (ECONNREFUSED); replaced with Bollywood 2010's"
  },
  soma_left_coast_70s: {
    replacementId: 'soma_seventies',
    reason: 'Duplicate SomaFM Left Coast 70s entry; consolidated into soma_seventies'
  },
  bbc_radio_6: {
    replacementId: 'nts_radio_1',
    reason: 'Stream geo-blocked / restricted; replaced with NTS Radio 1'
  }
};

export const HIGH_LEVEL_GENRES = [

  'All',
  'Ambient',
  'Classical',
  'College & University',
  'Electronic',
  'Folk & Roots',
  'Holiday',
  'Jazz',
  'Kids & Family',
  'Lo-Fi',
  'Lounge',
  'News & Talk',
  'Pop',
  'Rock',
  'Bollywood & Hindi',
  'Soul & Funk',
  'World'
];

export const RADIO_GENRES = HIGH_LEVEL_GENRES;

/**
 * Maps a station's specific genre, title, or metadata to a clean high-level genre category.
 * @param {Object} [station]
 * @returns {string} High-level genre category
 */
export function getStationCategory(station) {
  if (!station) return 'Other';
  const g = (station.genre || '').toLowerCase();
  const name = (station.name || '').toLowerCase();
  const desc = (station.description || '').toLowerCase();

  if (g.includes('holiday') || g.includes('christmas') || g.includes('xmas') || name.includes('holiday') || name.includes('christmas') || name.includes('xmas')) {
    return 'Holiday';
  }
  if (g.includes('kids') || g.includes('child') || g.includes('lullaby') || g.includes('preschool') || g.includes('family') || name.includes('fun kids') || name.includes('for children') || name.includes('lullabies') || name.includes('covers')) {
    return 'Kids & Family';
  }
  if (g.includes('college') || g.includes('university') || g.includes('student') || name.includes('stanford') || name.includes('berkeley') || name.includes('ohlone') || name.includes('mit') || name.includes('princeton') || name.includes('santa clara') || name.includes('kzsu') || name.includes('kalx') || name.includes('kscu') || name.includes('wprb') || name.includes('wmbr') || name.includes('kohl')) {
    return 'College & University';
  }
  if (g.includes('bollywood') || g.includes('hindi') || g.includes('desi') || name.includes('mixify') || name.includes('humm') || name.includes('mirchi') || name.includes('vividh') || name.includes('radio city')) {
    return 'Bollywood & Hindi';
  }
  if (g.includes('news') || g.includes('talk') || g.includes('public radio') || name.includes('wnyc') || name.includes('bbc world service') || name.includes('npr') || name.includes('kqed') || name.includes('wbez') || name.includes('rfi') || name.includes('wgbh')) {
    return 'News & Talk';
  }
  if (g.includes('classical') || desc.includes('classical') || name.includes('classical') || name.includes('kusc') || name.includes('wqxr') || name.includes('king fm')) {
    return 'Classical';
  }
  if (g.includes('jazz') || g.includes('nujazz') || name.includes('jazz') || name.includes('knkx') || name.includes('sonic universe') || name.includes('jazz24')) {
    return 'Jazz';
  }
  if (g.includes('world') || g.includes('asian') || g.includes('global') || g.includes('fusion') || g.includes('goa')) {
    return 'World';
  }
  if (g.includes('folk') || g.includes('americana') || g.includes('country') || g.includes('celtic') || g.includes('roots') || g.includes('boot liquor') || g.includes('thistle')) {
    return 'Folk & Roots';
  }
  if (g.includes('lo-fi') || g.includes('lofi') || g.includes('chillhop') || name.includes('chillsky') || name.includes('lofi')) {
    return 'Lo-Fi';
  }
  if (g.includes('soul') || g.includes('funk') || g.includes('hip-hop') || name.includes('seven inch')) {
    return 'Soul & Funk';
  }
  if (g.includes('pop') || g.includes('dance wave') || name.includes('poptron') || name.includes('dance wave')) {
    return 'Pop';
  }
  if (g.includes('rock') || g.includes('indie') || g.includes('alternative') || g.includes('eclectic') || g.includes('70s') || name.includes('kexp') || name.includes('the current') || name.includes('nts radio') || name.includes('bbc radio 6') || name.includes('left coast') || name.includes('indie pop')) {
    return 'Rock';
  }
  if (g.includes('lounge') || g.includes('exotica') || g.includes('spy') || g.includes('trip-hop') || g.includes('illinois street') || g.includes('secret agent')) {
    return 'Lounge';
  }
  if (g.includes('electronic') || g.includes('electropop') || g.includes('synthwave') || g.includes('house') || g.includes('dance') || g.includes('industrial') || g.includes('def con') || g.includes('beat blender') || g.includes('synphaera')) {
    return 'Electronic';
  }
  if (g.includes('drone') || g.includes('ambient') || g.includes('chill') || g.includes('downtempo') || g.includes('space') || g.includes('scanner') || g.includes('mellow') || g.includes('fluid') || g.includes('lush')) {
    return 'Ambient';
  }
  return 'Other';
}

/**
 * Generates a clean, colorblind-safe SVG fallback data URI artwork for a radio station based on its genre.
 * @param {Object} [station]
 * @returns {string} Data URI with embedded SVG
 */
export function getStationFallbackArtwork(station = {}) {
  const genre = (station.genre || '').toLowerCase();
  const name = (station.name || '').toLowerCase();

  let bgGradientStart = '#1e3a8a'; // Deep blue
  let bgGradientEnd = '#0f172a';   // Midnight
  let iconSvg = '';
  let badgeText = 'RADIO';

  if (genre.includes('holiday') || genre.includes('christmas') || genre.includes('xmas') || name.includes('holiday') || name.includes('christmas') || name.includes('xmas')) {
    bgGradientStart = '#0284c7'; // Deep Sky / Cyan
    bgGradientEnd = '#0f172a';   // Midnight Slate
    badgeText = 'HOLIDAY';
    iconSvg = `
      <circle cx="96" cy="92" r="46" stroke="#38bdf8" stroke-width="2" fill="none" opacity="0.35"/>
      <line x1="96" y1="50" x2="96" y2="134" stroke="#38bdf8" stroke-width="5" stroke-linecap="round"/>
      <line x1="60" y1="71" x2="132" y2="113" stroke="#38bdf8" stroke-width="5" stroke-linecap="round"/>
      <line x1="132" y1="71" x2="60" y2="113" stroke="#38bdf8" stroke-width="5" stroke-linecap="round"/>
      <polyline points="86,60 96,70 106,60" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="86,124 96,114 106,124" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="96,76 101,87 113,88 104,96 106,108 96,102 86,108 88,96 79,88 91,87" fill="#fbbf24"/>
    `;
  } else if (genre.includes('kid') || genre.includes('child') || genre.includes('lullaby') || genre.includes('family') || name.includes('kids') || name.includes('junior')) {
    bgGradientStart = '#d97706'; // Warm Amber
    bgGradientEnd = '#92400e';   // Deep Amber
    badgeText = 'KIDS';
    iconSvg = `
      <polygon points="96,44 112,76 148,81 122,106 128,142 96,125 64,142 70,106 44,81 80,76" fill="#fef08a"/>
      <circle cx="96" cy="96" r="14" fill="#fbbf24"/>
      <circle cx="96" cy="96" r="8" fill="#d97706"/>
    `;
  } else if (genre.includes('college') || genre.includes('university') || name.includes('kzsu') || name.includes('kalx') || name.includes('kscu') || name.includes('wprb') || name.includes('wmbr') || name.includes('kohl')) {
    bgGradientStart = '#1e3a8a'; // Deep Collegiate Blue
    bgGradientEnd = '#831843';   // Maroon / Crimson
    badgeText = 'CAMPUS';
    iconSvg = `
      <polygon points="96,48 28,84 96,120 164,84" fill="#fbbf24"/>
      <line x1="164" y1="84" x2="164" y2="128" stroke="#fbbf24" stroke-width="4"/>
      <path d="M52,97v32c0,16 20,28 44,28s44,-12 44,-28v-32" fill="none" stroke="#f8fafc" stroke-width="4"/>
    `;
  } else if (genre.includes('classical') || name.includes('mozart')) {
    bgGradientStart = '#1e3a8a';
    bgGradientEnd = '#172554';
    badgeText = 'CLASSIC';
    iconSvg = `
      <circle cx="96" cy="96" r="44" stroke="#38bdf8" stroke-width="6" fill="none" opacity="0.4"/>
      <path d="M84 60v52a16 16 0 1 1-10-15 16 16 0 0 1 10 3V72l32-10v40a16 16 0 1 1-10-15 16 16 0 0 1 10 3V54L84 60z" fill="#38bdf8"/>
    `;
  } else if (genre.includes('jazz') || genre.includes('blues')) {
    bgGradientStart = '#581c87';
    bgGradientEnd = '#2e1065';
    badgeText = 'JAZZ';
    iconSvg = `
      <path d="M72 136a20 20 0 1 0 20-20H80V56l48-12v64a20 20 0 1 0 20-20H136V36L72 52v84z" fill="#fbbf24"/>
    `;
  } else if (genre.includes('ambient') || genre.includes('drone') || genre.includes('space') || genre.includes('piano')) {
    bgGradientStart = '#0f172a';
    bgGradientEnd = '#0284c7';
    badgeText = 'AMBIENT';
    iconSvg = `
      <path d="M40 96c14-24 28-24 42 0s28 24 42 0 28-24 42 0" stroke="#38bdf8" stroke-width="8" stroke-linecap="round" fill="none"/>
      <circle cx="96" cy="64" r="8" fill="#fbbf24"/>
      <circle cx="64" cy="128" r="5" fill="#38bdf8"/>
      <circle cx="132" cy="124" r="6" fill="#38bdf8"/>
    `;
  } else if (genre.includes('lo-fi') || genre.includes('lofi') || genre.includes('chillhop')) {
    bgGradientStart = '#4c1d95'; // Deep Indigo
    bgGradientEnd = '#1e1b4b';   // Dark Midnight
    badgeText = 'LO-FI';
    iconSvg = `
      <circle cx="96" cy="96" r="46" fill="#0f172a" stroke="#a78bfa" stroke-width="4"/>
      <circle cx="96" cy="96" r="28" fill="#312e81"/>
      <circle cx="96" cy="96" r="8" fill="#fbbf24"/>
      <line x1="96" y1="50" x2="96" y2="68" stroke="#a78bfa" stroke-width="3"/>
      <line x1="96" y1="124" x2="96" y2="142" stroke="#a78bfa" stroke-width="3"/>
    `;
  } else if (genre.includes('pop') || name.includes('poptron') || name.includes('dance wave')) {
    bgGradientStart = '#ec4899'; // Bright Pink
    bgGradientEnd = '#8b5cf6';   // Purple
    badgeText = 'POP';
    iconSvg = `
      <circle cx="96" cy="96" r="44" stroke="#f472b6" stroke-width="5" fill="none"/>
      <polygon points="96,56 108,82 136,86 116,106 121,134 96,120 71,134 76,106 56,86 84,82" fill="#fbbf24"/>
    `;
  } else if (genre.includes('rock') || genre.includes('indie') || genre.includes('70s')) {
    bgGradientStart = '#7c2d12';
    bgGradientEnd = '#431407';
    badgeText = 'ROCK';
    iconSvg = `
      <path d="M128 48l16 16-16 16-16-16 16-16zm-20 36l8 8-40 40c-6 6-16 6-22 0l-6-6c-6-6-6-16 0-22l40-40 8 8 12-12-8-8 12-12 8 8 12-12-24-24z" fill="#f97316"/>
    `;
  } else if (genre.includes('electronic') || genre.includes('dance') || genre.includes('house') || genre.includes('synth')) {
    bgGradientStart = '#065f46';
    bgGradientEnd = '#022c22';
    badgeText = 'ELECTRO';
    iconSvg = `
      <rect x="52" y="80" width="12" height="48" rx="4" fill="#34d399"/>
      <rect x="76" y="56" width="12" height="72" rx="4" fill="#38bdf8"/>
      <rect x="100" y="44" width="12" height="84" rx="4" fill="#fbbf24"/>
      <rect x="124" y="68" width="12" height="60" rx="4" fill="#f43f5e"/>
    `;
  } else if (genre.includes('news') || genre.includes('talk') || genre.includes('npr') || name.includes('news') || name.includes('bbc') || name.includes('kqed')) {
    bgGradientStart = '#1e293b';
    bgGradientEnd = '#0f172a';
    badgeText = 'NEWS';
    iconSvg = `
      <circle cx="96" cy="96" r="16" fill="#38bdf8"/>
      <path d="M72 72a34 34 0 0 0 0 48M120 72a34 34 0 0 1 0 48M56 56a56 56 0 0 0 0 80M136 56a56 56 0 0 1 0 80" stroke="#94a3b8" stroke-width="6" stroke-linecap="round" fill="none"/>
    `;
  } else if (genre.includes('soul') || genre.includes('funk') || genre.includes('world') || genre.includes('folk')) {
    bgGradientStart = '#831843';
    bgGradientEnd = '#500724';
    badgeText = 'GROOVE';
    iconSvg = `
      <circle cx="96" cy="96" r="48" fill="#fda4af" opacity="0.2"/>
      <circle cx="96" cy="96" r="32" stroke="#f43f5e" stroke-width="6" fill="none"/>
      <circle cx="96" cy="96" r="10" fill="#fbbf24"/>
    `;
  } else {
    badgeText = 'RADIO';
    iconSvg = `
      <circle cx="96" cy="96" r="40" stroke="#38bdf8" stroke-width="6" fill="none"/>
      <polygon points="86,76 116,96 86,116" fill="#38bdf8"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="192" height="192">
    <defs>
      <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bgGradientStart}"/>
        <stop offset="100%" stop-color="${bgGradientEnd}"/>
      </linearGradient>
    </defs>
    <rect width="192" height="192" rx="16" fill="url(#grad)"/>
    <rect x="12" y="12" width="168" height="168" rx="12" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
    ${iconSvg}
    <rect x="24" y="148" width="144" height="24" rx="6" fill="rgba(0,0,0,0.5)"/>
    <text x="96" y="164" fill="#ffffff" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="11" font-weight="700" letter-spacing="1.5" text-anchor="middle">${badgeText}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export async function loadStations(db) {
  if (!db) return CURATED_STATIONS.map((s) => ({ ...s }));
  try {
    const saved = await db.getStations();
    if (!saved || saved.length === 0) {
      await db.saveStations(CURATED_STATIONS.map((s) => ({ ...s })), { sync: true });
      return CURATED_STATIONS.map((s) => ({ ...s }));
    }

    const curatedMap = new Map(CURATED_STATIONS.map((s) => [s.id, s]));
    let modified = false;

    // Phase 2: Differential reconciliation for deprecated stations and metadata updates
    for (let i = 0; i < saved.length; i++) {
      const station = saved[i];

      // Check if station is deprecated by ID or legacy stream URL
      let deprecation = DEPRECATED_STATIONS[station.id];
      if (!deprecation && station.streamUrl?.includes('bbc_6music')) {
        deprecation = DEPRECATED_STATIONS['bbc_radio_6'];
      }

      if (deprecation) {
        modified = true;

        if (deprecation.replacementId) {
          const replacementInSaved = saved.find((s, idx) => idx !== i && s.id === deprecation.replacementId);
          if (replacementInSaved) {
            // Replacement already exists in saved stations (e.g. legacy 70-station DB)
            // Transfer favorite and lastPlayedAt state if applicable
            if (station.isFavorite) {
              replacementInSaved.isFavorite = true;
            }
            if (station.lastPlayedAt && (!replacementInSaved.lastPlayedAt || station.lastPlayedAt > replacementInSaved.lastPlayedAt)) {
              replacementInSaved.lastPlayedAt = station.lastPlayedAt;
            }
            // Remove the deprecated station
            saved.splice(i, 1);
            i--;
            continue;
          }

          // Replacement not yet in saved stations: replace in-place with curated replacement
          const curatedReplacement = curatedMap.get(deprecation.replacementId);
          if (curatedReplacement) {
            saved[i] = {
              ...curatedReplacement,
              isFavorite: Boolean(station.isFavorite),
              lastPlayedAt: station.lastPlayedAt || null
            };
            continue;
          }
        }

        // Deprecated without replacement or replacement not in curated catalog
        saved.splice(i, 1);
        i--;
        continue;
      }

      // Check curated station metadata synchronization
      if (curatedMap.has(station.id)) {
        const curated = curatedMap.get(station.id);
        if (
          station.streamUrl !== curated.streamUrl ||
          station.name !== curated.name ||
          station.genre !== curated.genre ||
          station.favicon !== curated.favicon ||
          station.bitrate !== curated.bitrate ||
          station.description !== curated.description ||
          station.country !== curated.country ||
          station.homepageUrl !== curated.homepageUrl ||
          station.provider !== curated.provider ||
          station.popularity !== curated.popularity
        ) {
          saved[i] = {
            ...curated,
            isFavorite: Boolean(station.isFavorite),
            lastPlayedAt: station.lastPlayedAt || null
          };
          modified = true;
        }
      }
    }

    // Merge any newly introduced curated stations into existing database records
    const existingIds = new Set(saved.map((s) => s.id));
    for (const curated of CURATED_STATIONS) {
      if (!existingIds.has(curated.id)) {
        saved.push({ ...curated, lastPlayedAt: null });
        modified = true;
      }
    }

    if (modified) {
      // Atomically synchronize full station list with store
      if (typeof db.saveStations === 'function') {
        try {
          await db.saveStations(saved, { sync: true });
        } catch (saveErr) {
          console.warn(`[Stations] Notice saving stations to DB: ${saveErr?.message}`);
        }
      }
    }

    return saved.map((s) => ({ ...s }));
  } catch (err) {
    console.error(`[Stations] Failed to load stations from DB: ${err?.message}`);
    return CURATED_STATIONS.map((s) => ({ ...s }));
  }
}


export async function addCustomStation(station, db) {
  if (!station || typeof station !== 'object') {
    throw new Error('[Stations] Invalid station payload: object expected');
  }
  const streamUrl = typeof station.streamUrl === 'string' ? station.streamUrl.trim() : '';
  if (!streamUrl || !isValidHttpUrl(streamUrl) || !streamUrl.startsWith('https://')) {
    throw new Error('[Stations] Valid HTTPS stream URL is required');
  }

  const rawHomepage = typeof station.homepageUrl === 'string' ? station.homepageUrl.trim() : '';
  const homepageUrl = rawHomepage && isValidHttpUrl(rawHomepage) ? rawHomepage : '';

  const rawFavicon = typeof station.favicon === 'string' ? station.favicon.trim() : '';
  let favicon = '';
  if (rawFavicon) {
    if (isValidHttpUrl(rawFavicon)) {
      favicon = rawFavicon;
    } else if (rawFavicon.startsWith('data:image/')) {
      const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/i.exec(rawFavicon);
      if (mimeMatch) {
        const mime = mimeMatch[1].toLowerCase();
        const safeMime = sanitizeMimeType(mime, null);
        if (safeMime && safeMime !== 'image/svg+xml') {
          favicon = rawFavicon;
        }
      }
    }
  }

  const newStation = {
    id: 'custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    name: sanitizeText(station.name, 100) || 'Custom Station',
    description: sanitizeText(station.description, 250) || 'User added stream',
    streamUrl,
    homepageUrl,
    genre: sanitizeText(station.genre, 50) || 'Custom',
    country: sanitizeText(station.country, 50) || 'User',
    bitrate: sanitizeText(station.bitrate, 30) || 'Unknown',
    favicon,
    isCustom: true,
    isFavorite: false,
    lastPlayedAt: null,
    provider: sanitizeText(station.provider, 50) || 'Custom',
    popularity: 0
  };

  if (db) {
    const all = await loadStations(db);
    all.push(newStation);
    await db.saveStations(all);
  }
  return newStation;
}

export async function toggleFavoriteStation(stationId, db) {
  if (!db) return false;
  const stations = await loadStations(db);
  const target = stations.find((s) => s.id === stationId);
  if (!target) return false;

  target.isFavorite = !target.isFavorite;
  await db.saveStations(stations);
  return target.isFavorite;
}

export async function recordStationPlay(stationId, db) {
  if (!stationId || !db) return null;
  if (typeof db.recordStationPlay === 'function') {
    return db.recordStationPlay(stationId);
  }
  const stations = await loadStations(db);
  const target = stations.find((s) => s.id === stationId);
  if (!target) return null;
  target.lastPlayedAt = Date.now();
  await db.saveStations(stations);
  return target;
}

/**
 * Normalizes varied bitrate representations into a canonical "N kbps [CODEC]" string.
 *
 * @param {string|number|null|undefined} raw - Raw bitrate input from metadata or catalog.
 * @returns {string} Normalized string, e.g. "320 kbps", "160 kbps AAC", or "128 kbps".
 */
export function formatBitrate(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return '128 kbps';
  }

  // Handle numerical input
  if (typeof raw === 'number') {
    if (isNaN(raw) || raw <= 0) return '128 kbps';
    const kbps = raw >= 10000 ? Math.round(raw / 1000) : Math.round(raw);
    return `${kbps} kbps`;
  }

  const str = String(raw).trim();
  if (!str) return '128 kbps';

  // Extract primary numeric segment and optional trailing codec (e.g. AAC, MP3)
  const match = str.match(/^(\d+)\s*(?:k(?:bps)?|bps)?\s*([a-zA-Z0-9+]+)?/i);
  if (!match) {
    return '128 kbps';
  }

  let num = parseInt(match[1], 10);
  if (isNaN(num) || num <= 0) return '128 kbps';

  // Convert raw bps (e.g. 128000) to kbps
  if (num >= 10000) {
    num = Math.round(num / 1000);
  }

  const cleanCodec = (match[2] || '').trim().toLowerCase();
  // Avoid duplicating if regex captured 'kbps' or 'bps' as codec
  if (!cleanCodec || cleanCodec === 'kbps' || cleanCodec === 'bps') {
    return `${num} kbps`;
  }

  return `${num} kbps ${match[2].trim().toUpperCase()}`;
}
