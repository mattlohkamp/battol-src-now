# Plan

Status and roadmap for battol-src-now. Last updated 2026-12-03, at release 0.9.0+1.

## Where we are

- Templates for 43 of 109 formats; the folder names in `templates/` say which formats get what
- Battle list: current and upcoming majors and XHBs of any format, with status, countdown, host and formats
- Selected battle: full format list; multi-round majors get a section per round with its own downloads
- Zip download: folder per format for multi-format battles; notes where a template is missing
- Download names and the zip README skip the `(format)` ending when the title or round name already has it
- Bitpack links to BotB's download page once the battle or round starts
- Majors and rounds without a bitpack link to the battle page for the prompt or rules
- Long zip file lists are cut to 10 lines, with a "+X more" link
- API caching, paste-a-URL dialog, `?battle-id=<id>` deep links, `?mock` mode
- Hosted at the domain in `CNAME`

## Roadmap (not yet prioritized)

### More formats
- [ ] Choose which formats come next
- [ ] Add a template folder for each new format
- [ ] Give `wildchip` its own FL Studio template

### Downloads
- [ ] Zip README: for majors, stop naming only the first format in the title line
- [ ] Confirm bitpack links work for rounds of a multi-round battle

### Robustness
- [ ] Fix the profile link for battles with several hosts (and the README line when there's no host)
- [ ] Give the battle list request a timeout, as deep links have
- [ ] Add tests to the repo (zip contents, time labels, format fitting, caching)
- [ ] Decide how to treat older battle types (`1`, `2`, `4`), which currently show as unsupported

### Ideas
- [ ] Ask BotB for battle and round descriptions in the API (it has none today)
- [ ] Load `mock-majors.js` only in mock mode
- [ ] Add a favicon
