# Noto Sans CJK PDF fonts

These static OpenType CFF fonts are for PDF embedding:

- `NotoSansCJKjp-Regular.otf` (weight 400, 16,467,736 bytes)
- `NotoSansCJKjp-Bold.otf` (weight 700, 17,032,620 bytes)

They come from the Japanese language-specific OTF directory in the official
Noto CJK repository. The files were copied without conversion from commit
`f8d157532fbfaeda587e826d4cd5b21a49186f7c`:

- [Regular source](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/Japanese/NotoSansCJKjp-Regular.otf)
- [Bold source](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/Japanese/NotoSansCJKjp-Bold.otf)
- [Official license](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/LICENSE)

SHA-256 checksums:

- Regular: `68a3fc98800b2a27b371f2fb79991daf3633bd89309d4ffaa6946fd587f375b5`
- Bold: `e53dcb0dcb2922e45d01aae1ebd2f382bb81d4229b18b6b883bd170678af1f76`

Both fonts are licensed under the SIL Open Font License 1.1. The full license
is included in `LICENSE.txt`.

## Probe results

`fontkit` opened both files. Each contained glyphs for every character in
`日本語 中文 한국어 漢字 繁體 简体` (19 characters). A PDF generated with
pdfmake 0.3.11 embedded the fonts. `pdftotext` recovered the full sample from
regular and bold text. Browser PDF export also preserves CJK text in bold,
code, mentions, mixed-script text with a combining dakuten, and links.

The fonts contain Japanese-oriented CJK glyph forms. They cover the tested
Japanese, Chinese, and Korean characters, but some shared Han characters can
have region-specific shapes. The JP font can therefore show Japanese forms
where a Chinese or Korean regional font might use a different form.

The files total 33,500,356 bytes (about 32.0 MiB or 33.5 MB). The PDF
serializer fetches both files only when rendered text needs CJK fallback. It
allows up to 20 MiB per CJK font file. Other PDF exports do not fetch them.

The serializer segments text by grapheme and preserves marks and links across
CJK and non-CJK runs. It uses the Japanese font forms for shared Han
characters. Chinese and Korean regional glyph forms can differ. Italic CJK
text uses the regular face, and bold italic CJK text uses the bold face,
because separate italic files are not provided.
Arabic shaping, bidirectional layout, and emoji fonts are not covered by this
fallback. Font coverage does not prove that those scripts render correctly.
