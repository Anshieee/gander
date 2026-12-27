# gander logo

A gander in the style of a propaganda poster. The slogan is the joke: "propaganda" sounds like "proper gander",
and in British slang a gander is a look.

Slogan of the logo: **Take a proper gander.** The long one, for text:
**It's not propaganda, it's a proper gander at your binaries.**

## Which file to use

| File | Use it for |
|---|---|
| `gander-logo.svg` | Light pages: goose, name and slogan |
| `gander-logo-dark.svg` | Dark pages: the same with light text |
| `gander-mark.svg` | The goose alone, 64 px and larger |
| `gander-icon.svg` | The head alone, for small sizes |
| `gander-avatar-512.png` | Square avatars |
| `gander-social.png` | Link previews, 1280x640 |

## Colors

| Name | Hex | Where |
|---|---|---|
| Red | `#DA2F26` | Background and shadows |
| Cream | `#FAEDD0` | Goose, beams, frame, and the name on dark pages |
| Ink | `#181F24` | Lines, and the name on light pages |
| Gray | `#73757C` | Slogan on light pages |
| Gray on dark | `#A9A79F` | Slogan on dark pages |
| Paper | `#F6F0DE` | Background of the link preview |

## Build it again

The font is [Jost](https://github.com/indestructible-type/Jost), with the SIL Open Font License: weight 700 for the
name and 400 for the slogan. The SVG files have the letters as shapes, so nobody needs the font to see them.
Change the scripts and not the SVG files. They need Python with `fonttools`, and `rsvg-convert` for the PNG files:

```sh
python src/build.py Jost.ttf .
rsvg-convert -w 512 gander-icon.svg -o gander-avatar-512.png
rsvg-convert gander-social.svg -o gander-social.png
```
