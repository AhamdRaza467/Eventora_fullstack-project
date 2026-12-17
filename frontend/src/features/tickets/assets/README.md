# Ticket document fonts

Local static instances of the existing Afterhours typefaces, used only by ticket exports:

- `DMSans-Regular.ttf`: DM Sans, weight 400, optical size 14.
- `SpaceGrotesk-SemiBold.ttf`: Space Grotesk, weight 600.

Sources: [DM Sans](https://github.com/google/fonts/tree/main/ofl/dmsans), [Space Grotesk](https://github.com/google/fonts/tree/main/ofl/spacegrotesk).
Instanced from the upstream variable TTF files with FontTools. See the accompanying SIL Open Font License notices.

PDF fonts are embedded/subset and text remains selectable. If a ticket contains glyphs absent from these fonts, PDF generation fails clearly and offers native printing, which retains browser font fallback. Do not replace missing glyphs or truncate ticket data.
