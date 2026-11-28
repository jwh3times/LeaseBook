### Fixed

- **A property's management-fee override is gone, because no fee run ever applied it** (#785). A
  property could be given its own management-fee rate through the API, but the owner disbursement
  run always assessed the fee at the owner's default rate, on the owner's whole equity (ADR-018). So
  an override was stored, read back and silently ignored. The fee rate now lives only on the owner;
  a per-property rate waits for per-property equity decomposition (#310).

### Removed

- The `mgmtFeeBps` field on a property: the `properties.mgmt_fee_bps` column (migration
  `M8_DropPropertyMgmtFeeBps`), the field on the property create, edit and detail API, and the
  unused Directory fee resolver. Property create and edit now answer an unknown field, a stale
  `mgmtFeeBps` included, with a 400 `invalid_request` instead of dropping it.
