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
    const stamp = t => new Date(t * 1000).toISOString().slice(0, 19).replace("T", " ");
    // Upcoming battles (period "warmup") come with no periods and no bitpack, only the start
    // as seconds from now. Others carry their periods, with the current one repeated alongside.
    if (period === "warmup") {
      return {
        id: String(id),
        title,
        type: "3",
        format_tokens: formats,
        hosts_names: host,
        period,
        period_count: 1,
        period_visible_count: 0,
        period_current: [],
        period_data: [],
        period_end: stamp(start),
        period_end_seconds: start - now,
        cover_art_url: art(subtypeHours === 1 ? "OHB" : subtypeHours === 2 ? "2HB" : subtypeHours === 4 ? "4HB" : "OHB"),
        url: `https://battleofthebits.com/arena/Battle/${id}`,
        start: stamp(start),
        end: stamp(end),
        entry_count: "0",
      };
    }
    const data = [{ type: "entry", start, end, tally: end + 24 * H, bitpack, done }];
    return {
      id: String(id),
      title,
      type: "3",
      format_tokens: formats,
      hosts_names: host,
      period,
      cover_art_url: art(subtypeHours === 1 ? "OHB" : subtypeHours === 2 ? "2HB" : subtypeHours === 4 ? "4HB" : "OHB"),
      url: `https://battleofthebits.com/arena/Battle/${id}`,
      start: stamp(start),
      end: stamp(end),
      entry_count: period === "entry" ? "7" : period === "vote" ? "23" : "0",
      period_count: 1,
      period_visible_count: 1,
      period_current: data[0],
      period_data: data,
    };
  };
  // A major: weeks long, many formats, no bitpack.
  const major = (id, title, host, formats) => ({
    ...battle(id, title, host, formats, "entry", 14 * 24, now - 48 * H, undefined, false),
    type: "0",
    cover_art_url: art("OHB"),
  });
  // A major whose entries closed a day ago, with a week of voting left.
  const votingMajor = {
    ...major(90008, "Major Mock Ballot", "kleeder", ["vgm", "spc"]),
    period: "vote",
    period_data: [{ type: "entry", start: now - 15 * 24 * H, end: now - 24 * H, tally: now + 7 * 24 * H }],
  };
  // A major in legs: a finished bit period, one round done, one open, two still to come.
  const D = 24 * H;
  const leg = (type, name, formats, from, to) =>
    ({ type, name, formats, start: now + from * D, end: now + to * D, tally: now + 30 * D,
      bitpack: type === "bit" ? undefined : `mock leg ${formats[0]}.txt` });
  const legged = {
    ...major(90010, "Mock Smackdown of the Legs", "puke7", ["sample", "sunvox", "bytebeat", "buzz", "pd"]),
    period_data: [
      leg("bit", "Bit Period", ["sample"], -12, -9),
      leg("entry", "SunVox", ["sunvox"], -9, -5),
      leg("entry", "Bytebeat", ["bytebeat"], -2, 2),
      leg("entry", "Buzz", ["buzz"], 3, 7),
      leg("entry", false, ["pd", "sunvox", "bytebeat", "buzz", "sample", "nsf", "sid", "gameboy", "lsdj", "amigamod", "vgm", "spc"], 8, 12),
    ],
  };
  // Real past majors (mock-majors.js) moved to look current: one round, picked at random on each
  // page load, is open now. Rounds keep their spacing, so earlier ones are past and later ones
  // still to come. Dates move by whole days where possible, which keeps their clock times.
  const makeCurrent = b => {
    const rounds = b.period_data;
    const pick = rounds[Math.floor(Math.random() * rounds.length)];
    const first = Math.ceil((now - pick.end + 1) / D); // whole-day shifts that leave it open
    const last = Math.floor((now - pick.start) / D);
    const shift = first <= last
      ? D * (first + Math.floor(Math.random() * (last - first + 1)))
      : now - Math.floor((pick.start + pick.end) / 2); // a round shorter than a day
    const period_data = rounds.map(p => {
      const moved = { ...p, start: p.start + shift, end: p.end + shift };
      if (p.tally) moved.tally = p.tally + shift;
      moved.done = moved.end <= now;
      return moved;
    });
    return { ...b, period_data };
  };
  return [
    ...PAST_MAJORS.map(makeCurrent),
    legged,
    votingMajor,
    // finished: entries and voting are both over
    battle(90009, "Yesterday's News", "Lasertooth", ["sid"], "completed", 1, now - 72 * H, "XHB90009 yesterdays news.sid", true),
    major(90007, "The Grand Mock Major", "puke7", ["nsf", "sid", "gameboy", "lsdj", "amigamod", "vgm", "html5", "spc", "adlib", "sunvox", "bytebeat", "midi"]),
    // open to entries now (1 hour window)
    battle(90001, "Pixel Ferry Crossing", "chillx-95", ["nsf"], "entry", 1, now - 0.5 * H, "XHB90001 pixel ferry crossing.it", false),
    // upcoming (2 hour window, starts in 2 hours, bitpack not released)
    battle(90002, "Dungeon Drum Loop", "puke7", ["nsf", "nsfplus"], "warmup", 2, now + 2 * H, undefined, false),
    // an upcoming major (an advent calendar before it starts): no rounds or formats revealed yet
    {
      ...battle(90011, "Mock Advent Calendar", "kleeder", [], "warmup", 24, now + 3 * D, undefined, false),
      type: "0",
    },
    // voting now (4 hour window that finished entries an hour ago)
    battle(90003, "Sunset Over Pachinko", "Lasertooth", ["nsf"], "vote", 4, now - 5 * H, "XHB90003 sunset over pachinko.it", true),
    // open to entries now, odd length: falls back to XHB
    battle(90004, "Ambient Kitchen Sink", "kleeder", ["nsf"], "entry", 5, now - 1 * H, "XHB90004 ambient kitchen sink.it", false),
    // upcoming 1 hour battle
    battle(90005, "Brave Little Tuba", "mirageofher", ["nsf"], "warmup", 1, now + 6 * H, undefined, false),
    // a format with no project template
    battle(90006, "Handheld Lullaby", "Prestune", ["lsdj"], "entry", 2, now - 0.5 * H, "XHB90006 handheld lullaby.txt", false),
  ];
})();
