### Fixed

- The frontend agent guidance's status-badge example now names badges that exist in
  `web/src/components/StatusBadge.tsx`, so an agent following it no longer writes an import that
  fails to compile. The section also describes both badge-map shapes (tone only, and tone with an
  icon) and says to type a badge over the generated contract's union when the contract has one, so
  a new contract value fails typecheck instead of rendering as a neutral badge.
