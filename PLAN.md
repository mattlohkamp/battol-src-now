# Plan

Status and roadmap for battol-src-now. Last updated 2026-11-28, at release 0.4.0+1.

## Where we are

- NSF template (1 of 110 formats)
- Battle list: current and upcoming majors and XHBs of any format, with status, countdown, host and formats
- Selected battle: full format list; multi-round majors get a section per round with its own downloads
- Zip download: folder per format for multi-format battles; notes where a template is missing
- Bitpack links to BotB's download page once the battle or round starts
- API caching, paste-a-URL dialog, `?battle-id=<id>` deep links, `?mock` mode
- Hosted at the domain in `CNAME`

## Roadmap (not yet prioritized)

### More formats
- [ ] Choose which formats come next
- [ ] Allow a different project filename per format (`project.dnm` is hardcoded)
- [ ] Add a template for each new format under `templates/<slug>/`
- [ ] Decide whether `nsf_classic` and `nsfplus` can share the NSF template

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
