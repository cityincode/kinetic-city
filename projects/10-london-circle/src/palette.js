// palette.js - the house palette "Neon and typhoon" (shared/house-style.json), as an ES module
// so the same scene code runs in Node and in the browser without JSON imports.
// test/rules.test.js checks these values against shared/house-style.json.

export const PALETTE = {
  night: '#0E1A2B',
  paper: '#EDEAE2',
  storm: '#6C7480',
  magenta: '#E2367A',
  cyan: '#29C4D6',
  violet: '#9B6BFF',
};

export const TINTS = {
  night_hi: '#17283F',
  night_lo: '#08111D',
  storm_hi: '#9AA1AB',
  magenta_lo: '#8C1F4D',
  cyan_lo: '#16707C',
};

export const FONT_FAMILY = 'JetBrains Mono';
