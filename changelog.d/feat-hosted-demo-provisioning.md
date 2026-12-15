### Added

- Operators can use `provision-demo` to create the hosted demo with their own administrator
  credentials. The command verifies the database target and rolls back the organization, account
  and synthetic books if accounting checks fail. Repeat runs verify the existing installation.

### Security

- The local demo seeder refuses to add development credentials to a provisioned hosted demo.
