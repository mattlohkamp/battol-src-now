# battol-src-now

Makes a starter project for a [Battle of the Bits](https://battleofthebits.com) battle.

**Input:** a battle picked from the list, a pasted battle URL, or a `?battle-id=<id>` link
**Output:** a zip containing a named folder with an empty project file (where we have a template) and a README with the bitpack link (botbr must donload the bitpack themselves)

**Formats supported so far (1 of 110):** nsf

## Features

- Current and upcoming majors and X Hour Battles, earliest start first, with live countdowns
- Multi-round majors: one collapsible section per round, each with its own zip and bitpack link; open rounds start expanded
- Multi-format zips get a folder per format; formats without a template get a note instead
- Bitpack links unlock when their battle or round starts
- API responses are cached in the browser for 5 minutes (completed battles for 7 days); the refresh button fetches the list fresh

Times show in your local timezone.

## Development

It's a static site with no build step. To serve it with auto reload (needs Node.js):

    .\dev

or run the `npx browser-sync` command in `dev.cmd`, then open http://127.0.0.1:8000.

Add `?mock` to the URL to use sample battles instead of the live API: made-up ones in `mock.js`, plus real past majors (`mock-majors.js`) with their dates moved to look current. `?mock&hang&battle-id=1` shows the loading timeout.

## Adding a format template

1. Add the empty project as `templates/<format>/project.dnm`.
2. Add the format to `SUPPORTED_FORMATS` in `app.js`.

The filename `project.dnm` is currently fixed, so a format with a different file type needs code changes first.
