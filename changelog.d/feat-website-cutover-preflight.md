### Added

- Operators can check that everything is in place before the public website first moves to its own
  hosting. The new `npm run site:preflight` command compares a saved baseline with fresh
  observations of routing, certificates, DNS, mail and the demo. It refuses the switch and names
  each record that is missing, changed or unsafe, without showing recorded values. It works offline,
  changes nothing and does not replace the owner's approval.
- The website package rehearsal now covers the switch itself. It confirms that only approved staff
  bookmarks are redirected from the website's two addresses, that every other link tested stops
  there, and that a switch that is then undone leaves the stand-in demo unchanged.
