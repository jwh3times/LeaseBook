import { argv } from 'node:process';

// Spacemail remains the record. The only input is the last meaningful contact date.
const date = argv[2];
const contact = new Date(date);
if (
  !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
  !Number.isFinite(contact.getTime()) ||
  contact.toISOString().slice(0, 10) !== date
)
  throw new Error('Expected one valid YYYY-MM-DD date');
const month = contact.getUTCMonth();
contact.setUTCFullYear(contact.getUTCFullYear() + 1);
if (contact.getUTCMonth() !== month) contact.setUTCDate(0);
globalThis.console.log(contact.toISOString().slice(0, 10));
