### Added

- **End a lease or change its rent from the tenant's ledger** (#784). Ending a lease used to be
  possible only through an import or the seeders. The tenant ledger header now has **Edit lease**,
  beside **Late fees**. It edits the lease's end date, lifecycle status, lease rent and deposit
  required, and shows the tenant, unit and start date without letting them change. It saves only
  from its button, never from Enter in a field.
  - **Ending a lease** means setting its end date. The rent run then prorates the last month by
    actual days and charges nothing after it. A future end date, for a tenant who has given notice,
    is kept with whatever status is chosen.
  - **Rent already posted** from the end date's month on is listed when the end date changes. A month
    after the end is marked as a charge to void. The end month is marked as possibly needing a
    partial credit, since it may have been charged in full before the end date was set. Nothing is
    reversed automatically, and the dialog won't save a new end date until the ledger has loaded.
  - **A changed lease rent** replaces the old one for every month not yet charged, earlier months
    included if rent is run for them. Months already charged keep their amount. The dialog says so
    before it saves.

### Changed

- A lease saved as **ended** must now have an end date (#784). The status alone left its term open,
  so the rent run kept charging a lease that read as ended. Creating or updating such a lease is
  refused with a message on the end date.
- The entity import refuses a tenant row whose lease is past, former or ended but has no lease end
  date. The row error names the missing end date, and the row's tenant is no longer created.
- Saving a lease refreshes every screen it affects: occupancy and vacancy on property, unit and owner
  pages, the tenant list, the dashboard, the rent roll, search, and the rent and late-fee run
  previews.
