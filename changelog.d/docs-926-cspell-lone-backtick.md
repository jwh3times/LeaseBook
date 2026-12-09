### Fixed

- The docs spell check no longer loses track of code after a lone backtick inside a fenced block,
  such as a PowerShell line continuation. Before, the rest of the file had its code spell-checked
  and its prose skipped, so a typo there passed. Fences of backticks or tildes, nested fences,
  double-backtick spans and spans that wrap a line are now all kept out of the check, and
  `pgadmin` and `dpage` are no longer needed in its word list (#926).
