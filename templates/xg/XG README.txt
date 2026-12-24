XG FL KIT
Write Yamaha XG music in FL Studio with the S-YXG50, with working XG effects,
and export a .mid that carries the same effect settings.

Windows only. Tested with FL Studio 2026. Older versions may not open the project.


SET UP (once; skip it if FL already has the kit from an earlier battle)
 1. Unzip everything to a folder where it can stay.
 2. Download "S-YXG50 Portable VSTi" from https://veg.by/en/projects/syxg50/
    and put its syxg50.dll in the "plugins" folder.
    It is Yamaha's software, so it is not included here.
 3. Close FL Studio and run "1 Setup.bat". It adds the plugins folder to FL's
    plugin search list for your Windows user, and nothing else.
    To do it by hand instead: Options > Manage plugins, add the folder.
 4. Start FL Studio: Options > Manage plugins > Find installed plugins.

Windows may warn about these files because they are not signed. The full source
is in the "source" folder.


WRITE
 - Open "project.flp".
 - XG 1 to XG 16 are the 16 parts. XG 10 is drums. Pick sounds with Patch and
   Bank on each MIDI Out.
 - XG GLOBAL has the effect knobs for the whole song. They can be automated.
   Its Variation page sets time, feedback, depth, tone and wet for the variation
   effect, and can put the effect on a single part.
 - XG PANEL shows the names of the chosen effects. It is display only.
   Alt+click a channel to keep both windows open.
 - Each part has its own send knobs for reverb, chorus and variation. Its Vibrato
   page has vibrato and portamento.
 - "XG Sounds.html" is a searchable list of the sounds, with their Bank and Patch.
 - plugins\xg-knobs.txt lists every knob value.


EXPORT
 1. File > Export > MIDI file.
 2. Drag the .mid onto "Add XG SysEx.exe". It makes yoursong_xg.mid.
 3. Listen to yoursong_xg.mid all the way through in a MIDI player that uses the
    ORIGINAL syxg50.dll. That is the file to share.
    The music starts about a second later than in FL. The effects need that time.


GOOD TO KNOW
 - Only the 16 parts and the XG GLOBAL knobs reach the .mid. FL's mixer effects,
   samples and other plugins do not.
 - Do not rename XG GLOBAL. The export tool finds it by name.
 - Automate effect types in steps, not ramps. A new type fades in over about
   half a second.
 - If you edit plugins\xg-setup.txt, export again. The file applies to every
   project that uses the kit.
 - Work in one kit project at a time.
 - Do not keep two copies of the kit in FL's plugin list. FL may use either one.
 - To uninstall, remove the folder in Options > Manage plugins, then delete it.


These tools were written with AI help (Claude). They contain no music and do not
write any. Check the rules of your competition if that matters for your entry.
