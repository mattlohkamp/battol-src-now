# Plan

Status and roadmap for battol-src-now. Last updated 2026-12-24, at release 0.17.0+1.

## Where we are

- Templates for 78 of 110 formats; the folder names in `templates/` say which formats get what
- Battle list: current and upcoming majors and XHBs of any format, with status, countdown, host and formats
- Selected battle: full format list; multi-round majors get a section per round with its own downloads
- Zip download: folder per format for multi-format battles; notes where a template is missing
- Download names and the zip README skip the `(format)` ending when the title or round name already has it
- Upcoming battles show a countdown and start time, and say the bitpack comes once they start (BotB no longer sends either ahead of time)
- Bitpack links to BotB's download page once the battle or round starts
- Zip and big bitpack card only for upcoming and open battles and rounds; once entries close, the bitpack is a small link in the header
- Finished battles list results per format (entries, gold/silver/bronze, tin cans, shadow cans), with special awards on top; rounds hold their own formats
- Rounds that have closed while the battle still runs are plain rows with their bitpack link; they open up again once there are results
- Entry counts on battles and rounds ("so far" while open); the list shows upcoming first, voting last
- Majors and rounds without a bitpack link to the battle page for the prompt or rules
- Long zip file lists are cut to 10 lines, with a "+X more" link
- API caching, paste-a-URL dialog, `?battle-id=<id>` deep links, `?mock` mode
- Hosted at the domain in `CNAME`

## Releasing

Every release gets a tag. 0.10 to 0.16 went out without one and were tagged afterwards, so don't just copy the last release.

1. Set the new number in `VERSION` and at the top of this file, and update the format count here and in the README
2. Commit everything, new and changed templates included, as `Release X.Y.Z+1`, with what changed in the message
3. Tag that commit: `git tag -a vX.Y.Z+1 -m "X.Y.Z+1"`
4. Push both together: `git push --atomic origin main vX.Y.Z+1`
5. Check that `git ls-remote --tags origin` lists the new tag, and that `/VERSION` on the live site shows the new number (it takes a minute or so)

## Roadmap (not yet prioritized)

### More formats
- [ ] Choose which formats come next
- [ ] Add a template folder for each new format
- [ ] Give `wildchip` its own FL Studio template

### Downloads
- [ ] Zip README: for majors, stop naming only the first format in the title line
- [ ] Confirm bitpack links work for rounds of a multi-round battle

### Robustness
- [ ] Results rely on BotB's POST `entry/list`, which guests can use but the GET filter blocks; watch for it closing
- [ ] Fix the profile link for battles with several hosts (and the README line when there's no host)
- [ ] Give the battle list request a timeout, as deep links have
- [ ] Add tests to the repo (zip contents, time labels, format fitting, caching)
- [ ] Decide how to treat older battle types (`1`, `2`, `4`), which currently show as unsupported

### Ideas
- [ ] Ask BotB for battle and round descriptions in the API (it has none today)
- [ ] Ask BotB for results on `battle/load`, or an "am I logged in" check, so we don't need the entry list
- [ ] Voting-category tin cans and shadow cans (the entry data doesn't say where a can came from)
- [ ] Load `mock-majors.js` only in mock mode
- [ ] Add a favicon
