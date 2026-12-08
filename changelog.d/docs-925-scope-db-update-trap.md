### Added

- The dotnet-api agent guidance now warns that outside `scope.RunAsync`, a test's `OrgScope` context
  silently reaches no org-scoped rows, so an `ExecuteUpdateAsync` there updates nothing without an
  error, and names the two ways to write that work (#925).

### Fixed

- The dotnet-api agent guidance's integration-test sample now uses the real `OrgScope` API and
  Shouldly, and its `ApiFactory` note names both contexts the factory re-points.
