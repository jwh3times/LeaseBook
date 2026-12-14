# PDF fallback fonts

- **Audience:** Maintainers changing what LeaseBook's PDFs can draw
- **Status:** Living reference
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-13

Every LeaseBook PDF draws text with QuestPDF's bundled Lato first, then these fallbacks, so names
in Arabic, Hebrew, Chinese, Japanese and Korean render as entered (#876,
[ADR-059](../../../../docs/adr/ADR-059-refund-check-printability.md)). `PdfFonts.cs` names the chain
and registers the faces; `PdfFonts.targets` embeds them in `LeaseBook.Web.dll`. Text none of them
can draw still fails the render with the actionable `pdf_text_unsupported` error.

| Face                                  | Version | Source                                            | SHA-256                                                            |
| ------------------------------------- | ------- | ------------------------------------------------- | ------------------------------------------------------------------ |
| `NotoSansArabic-Regular.ttf`          | 2.013   | `notofonts/arabic`, release `NotoSansArabic-v2.013`, `unhinted/ttf` | `bd86ca02f087d7f3c3788ba458fb6b73744c7639ed276b8d870dba6def6c40d0` |
| `NotoSansArabic-Bold.ttf`             | 2.013   | as above                                          | `f4cb79f842a07d1bcf597879574358fb7010f73761396d1d0f2445dfedb4d2ca` |
| `NotoSansHebrew-Regular.ttf`          | 3.001   | `notofonts/hebrew`, release `NotoSansHebrew-v3.001`, `unhinted/ttf` | `04272f5600d0ec816d31d0df73b23aa8d3501ea359ebe820da31c11ffcf00853` |
| `NotoSansHebrew-Bold.ttf`             | 3.001   | as above                                          | `dfdb3056de1f4542b888c77a1a8a750548a802e271479f56e52152423b64dde8` |
| `NotoSansCJKsc-Regular.otf` (fetched) | 2.004   | `notofonts/noto-cjk`, tag `Sans2.004`, `Sans/OTF/SimplifiedChinese` | `2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b` |
| `NotoSansCJKsc-Bold.otf` (fetched)    | 2.004   | as above                                          | `b5f0d1a190a7f9b43c310a8850630af12553df32c4c050543f9059732d9b4c0a` |

All six are under the SIL Open Font License 1.1, whose text sits beside them (`*-OFL.txt`) and is
copied to `licenses/fonts/` in the build output.

## The fetched faces

The two Noto Sans CJK SC faces are about 16 MB each, so they are not committed. The build downloads
them from the commit the `Sans2.004` tag names
(`523d033d6cb47f4a80c58a35753646f5c3608a78`) and fails unless each matches its pinned hash. A copy
is cached once per machine, in a folder named for its hash under
`%LOCALAPPDATA%\LeaseBook\pdf-fonts` (`~/.local/share/LeaseBook/pdf-fonts` on Linux), so worktrees
and rebuilds reuse it (an image build caches them inside its SDK stage, so each fresh image build
downloads them again). Where the system reports no local application data folder, the cache falls
back to `obj/pdf-fonts` in the project. Set the `LeaseBookPdfFontCache` MSBuild property or
environment variable to move it. A first build on a machine needs network access to
`raw.githubusercontent.com`.

In CI, every job that sets up .NET outside the deploy workflows restores that Linux folder from the
Actions cache before it builds, under a key that hashes `PdfFonts.targets`, so changing a pin
downloads the new face once. A run on a branch restores what `main` saved. A cache miss or an
unavailable cache service just downloads, as a fresh machine does. The step is copied into each job
rather than shared, because Dependabot updates the action's pin only in workflow files;
`PdfFontCacheWorkflowTests` fails when a job lacks it or a copy differs. The Docker image builds
(the container smoke and the deploy workflows) still download the faces on every run, and so does
the `deploy-dev` job.

A cached copy is re-hashed on every build. One that no longer matches is deleted and the build
fails; building again downloads it afresh. If the mismatch repeats, the source has changed: review
the new file before updating the pin.

## Why these faces

- **One CJK face for four languages.** Noto Sans CJK SC carries Simplified and Traditional
  Chinese, Japanese kana and Korean Hangul. Han characters shared between the languages take
  Simplified Chinese forms, because untagged text has no language to choose a regional face by.
- **Regular and bold.** Owner, bank and organization names print in bold, so each fallback has
  both weights rather than a synthesized bold.
- **Unhinted TrueType** for Arabic and Hebrew: PDF output is vector, so hinting adds nothing.

## What to expect in the output

- QuestPDF's PDF backend embeds the CJK face, which has CFF outlines, as a Type3 font: vector glyphs
  with no font name.
- Text copied out of a PDF can differ from what was entered where a font draws several code points
  with one glyph. 山 and 田 copy as the identical Kangxi radicals ⼭ and ⽥. Arabic copies as its
  presentation forms. A letter Noto builds from a dotless base plus a dot, such as final ي or ن,
  copies as the dotless form.
- The fallback faces declare taller lines than Lato: Noto Sans Arabic about 2.1 em, CJK 1.45 and
  Hebrew 1.36, against Lato's 1.2. A refund check fits each fixed field by line height, so a field
  on the check above its stubs whose text needs a fallback face takes Lato's 1.2 line height and
  prints at full size (#882); the stubs keep the fallback faces' own line heights.
  A field of Lato text alone keeps the font's own metrics, so its output is unchanged. Arabic marks
  below the letters (kasra, hamza below) then hang up to about 2 pt below the field, which can touch
  the rule under a blank-stock field but stays clear of the next field and the MICR clear band.

## Changing a face

Change `PdfFonts.cs` (the chain and file list), `PdfFonts.targets` (a committed file, or a fetched
URL and hash) and this table together, and bring the license beside it. `THIRD_PARTY_NOTICES.md` is
the owner's to edit, so report the change to them. `PdfScriptCoverageTests` pins the registered
faces and the rendered output of each language; a new face that covers
`PdfGlyphFixture.Unsupported` needs a new fixture character.

Lato itself comes with QuestPDF. `PdfFonts.LatoCoverage` copies its character map, which decides
whether a check field needs the compact line height, and `PdfFontCoverageTests` fails when a QuestPDF
upgrade changes it, printing the table to paste in.
