# Inter PDF fonts

These static TrueType fonts are for PDF embedding:

- `Inter-Regular.ttf` (weight 400)
- `Inter-Bold.ttf` (weight 700)
- `Inter-Italic.ttf` (weight 400 italic)
- `Inter-BoldItalic.ttf` (weight 700 italic)

The files come from the official Inter v4.1 release at
<https://github.com/rsms/inter/releases/tag/v4.1>. They were copied without
conversion from `extras/ttf/` in `Inter-4.1.zip`. The source archive SHA-256 is
`9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e`.

These files are static because pdfmake's fontkit path fails while encoding
glyphs from the existing variable WOFF2 font files. They use the same Inter
family, but they are from the official v4.1 static release. They are not
claimed to be instances of the variable WOFF2 files already in
`public/fonts/inter/`.

The fonts are licensed under the SIL Open Font License 1.1. The full license
is included in `LICENSE.txt`.
