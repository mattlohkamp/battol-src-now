// Mock battles for layout testing. Only used when the page URL has ?mock.
// Shapes match the BotB API: battle/current entries and battle/load responses.
// Times are relative to now, so the states (upcoming, open, voting) stay right.
const MOCK_BATTLES = (() => {
  const now = Math.floor(Date.now() / 1000);
  const H = 3600;
  const cover = { OHB: "ohb600.jpg", "2HB": "2hb600.jpg", "4HB": "4hb600.jpg" };
  const art = sub => `https://battleofthebits.com/disk/debris/${cover[sub]}`;
  const battle = (id, title, host, formats, period, subtypeHours, start, bitpack, done) => {
    const end = start + subtypeHours * H;
    return {
      id: String(id),
      title,
      type: "3",
      format_tokens: formats,
      hosts_names: host,
      period,
      cover_art_url: art(subtypeHours === 1 ? "OHB" : subtypeHours === 2 ? "2HB" : subtypeHours === 4 ? "4HB" : "OHB"),
      url: `https://battleofthebits.com/arena/Battle/${id}`,
      start: new Date(start * 1000).toISOString().slice(0, 19).replace("T", " "),
      end: new Date(end * 1000).toISOString().slice(0, 19).replace("T", " "),
      period_data: [{ type: "entry", start, end, bitpack, done }],
    };
  };
  return [
    // open to entries now (1 hour window)
    battle(90001, "Pixel Ferry Crossing", "chillx-95", ["nsf"], "entry", 1, now - 0.5 * H, "XHB90001 pixel ferry crossing.it", false),
    // upcoming (2 hour window, starts in 2 hours, bitpack not released)
    battle(90002, "Dungeon Drum Loop", "puke7", ["nsf", "nsfplus"], "warmup", 2, now + 2 * H, "XHB90002 dungeon drum loop.it", false),
    // voting now (4 hour window that finished entries an hour ago)
    battle(90003, "Sunset Over Pachinko", "Lasertooth", ["nsf"], "vote", 4, now - 5 * H, "XHB90003 sunset over pachinko.it", true),
    // open to entries now, odd length: falls back to XHB
    battle(90004, "Ambient Kitchen Sink", "kleeder", ["nsf"], "entry", 5, now - 1 * H, "XHB90004 ambient kitchen sink.it", false),
    // upcoming 1 hour battle
    battle(90005, "Brave Little Tuba", "mirageofher", ["nsf"], "warmup", 1, now + 6 * H, "XHB90005 brave little tuba.it", false),
  ];
})();
