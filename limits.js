// What guests, free accounts and Pro get. The numbers and switches live only here: the app reads this file, and the server will too.
// Every switch is off, so the app gives everyone everything. Add ?try=guest, ?try=free or ?try=pro to the address to try it all with pretend data that never leaves the tab.
globalThis.golfLimits={
 on:{
  limits:false,  // how many plans a guest and a free account can save
  prompts:false, // the two small notes that suggest an account
  data:false,    // the Your data page, and the question about what to keep after signing out
  pro:false,     // everything that needs a paid tier to exist: terrain and clubs for Pro only, and one course at a time for everyone else. Needs `checkout`.
 },
 plans:{guest:3,free:18,pro:Infinity},
 price:'$29.99 a year or $4.99 a month',
 checkout:'', // the address that starts a payment
};
