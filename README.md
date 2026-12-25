# battol-src-now

Makes a starter project for a [Battle of the Bits](https://battleofthebits.com) battle.

**Input:** a battle (picked from the list or pasted URL)

**Output:** a zip with a project file, README, and the bitpack link (botbr must donload the bitpack themselves)

**Formats supported so far (78 of 110):** 0cc, allgear, amigamod, ansi, ascii, aym, bespoke, boom, channelf, chipbattle_art, clipnote, deflemask, draw, fakebit, famiplus, famistudio, famitracker, furnace, gamebattle_art, gameboy, gbstudio, hes, html, html5, liveplay, mariopaint, mariopantse, midi, mixbattle_art, moai, mod04k, mod08k, mod12k, mod16k, mod24k, mod32k, mod48k, mod64k, mptm, msxplus, nexxt, nsf, nsf_classic, nsfplus, opl2, orcapilot, orgmaker, osctet, panda, pc-x801, pdf, photo, photomash, pixel, plaintext, pxtone, remix, renoise, s3xmodit, sample, sc55, sgen, sid, snibbetracker, spc, sunvox, svg, teletext, tic80, vcv_rack, vgm, visualbattle_art, visuall, vocal, wavetracker, wildchip, xg, zxbeep

## Features

- Current and upcoming majors and X Hour Battles, with countdowns in your local time
- Multi-round majors get a zip and bitpack link for each round
- No bitpack on a major? You get a link to the battle page for the prompt
- Multi-format zips get a folder for each format
- Finished battles show the winners, tin cans and shadow cans for each format

## Development

No build step. For a local server with auto reload (needs Node.js):

    .\dev

Then open http://127.0.0.1:8000. Add `?mock` to the URL for sample battles.

To pull the latest code, update Claude Code and start it:

    .\quickstart

## Adding a format

Make a folder in `templates/` named after the format and put its files in it. To share files, name a folder after several formats, with spaces between:

    templates/nsf nsf_classic nsfplus/project.dnm
    templates/nsfplus/extra.txt

Here `nsfplus` gets both files. If both folders have the same file, the `nsfplus` one wins.

A format can be in several shared folders and gets files from all of them. Just don't put the same file in two of those, or the zip won't build. Also don't name a file `README.txt`, we make that one.

Running locally with `.\dev`, new templates show up right away. On the live site, give it about 10 minutes after you push.
