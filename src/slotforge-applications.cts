'use strict';
// The SlotForge applications that write to the shared library (library 1.2.1).
// New writes name one of the known applications. Stored history accepts any "SlotForge <Name>", so an older engine copy is
// the only thing a future application has to wait for once it ships its own name (CONTRACT.md, "Applications").
const KNOWN = ['SlotForge Timing', 'SlotForge Paddock', 'SlotForge Grid'] as const;
/** Any SlotForge application name: "SlotForge" and one to three capitalised words. */
const PATTERN = '^SlotForge [A-Z][A-Za-z0-9]{0,30}( [A-Z][A-Za-z0-9]{0,30}){0,2}$';
/** What an earlier engine recorded when no application was attributed: everything before 1.2.0 came from Timing. */
const DEFAULT = 'SlotForge Timing';
const written = { enum: [...KNOWN] },
  stored = { type: 'string', maxLength: 100, pattern: PATTERN };
const isApplication = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100 && new RegExp(PATTERN).test(value);
const api = { KNOWN, PATTERN, DEFAULT, written, stored, isApplication };
module.exports = api;
export type SlotforgeApplicationsApi = typeof api;
