# Third-party notices

- **Audience:** Maintainers and anyone redistributing this repository
- **Status:** Living reference
- **Owner:** Maintainers
- **Last reviewed:** 2026-11-30

This repository's own license is in `LICENSE`. The files below are kept here under their own license.

## Agent skills

The skills in `.agents/skills/`, and the generated copies in `.claude/skills/`, come from two
sources, and `skills-lock.json` records which skill comes from where. The ones the `shared-skills`
block in `AGENTS.md` installs come from [jwh3times/skills](https://github.com/jwh3times/skills)
(MIT). `handoff` derives in part from Matt Pocock's handoff skill and carries his notice in its
folder (`.agents/skills/handoff/LICENSE`). The rest come from
[mattpocock/skills](https://github.com/mattpocock/skills), under the license below.

```text
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## PDF fonts

The fallback fonts LeaseBook's PDFs draw with behind QuestPDF's Lato (#876) are Noto Sans Arabic,
Noto Sans Hebrew and Noto Sans CJK SC, from the [Noto project](https://github.com/notofonts), under
the SIL Open Font License 1.1. The Arabic and Hebrew faces and all three licenses are kept in
`src/LeaseBook.Web/Reporting/Fonts/`; the CJK faces are fetched by pinned hash at build time. That
folder's `README.md` records each face's version, source and hash, and the build copies the
licenses to `licenses/fonts/` beside the application.
