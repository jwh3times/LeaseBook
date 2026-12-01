### Fixed

- Renaming a bank account in Settings now renames it everywhere: on Banking's account tabs, the
  dashboard's bank rows, the report and compliance-pack bank pickers, and the message that refuses a
  void for lack of held management fees. They used to keep the name the account was created with.
  Banking lists its accounts by their current names, ignoring case.
- A bank account created or renamed in Settings shows on Banking and the dashboard straight away,
  instead of up to 30 seconds later. A rename also refreshes the owner statement and the command
  palette's results.
