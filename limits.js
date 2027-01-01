// What guests, free accounts and Pro get. The numbers and switches live only here: the app reads this file, and the server will too.
// Every switch is off, so the app gives everyone everything. Add ?try=guest, ?try=free or ?try=pro to the address to try it all with pretend data that never leaves the tab.
globalThis.golfLimits={
 on:{
  limits:false,  // how many plans a guest and a free account can save
  prompts:false, // the small notes that suggest an account
  data:false,    // the Account page, and the question about what to keep after signing out
  rounds:false,  // My rounds: scorecards of rounds played. Being built, so it is only on in staging and trial runs
  estimate:false, // a handicap worked out from the rounds in My rounds. Only for staging, not even for trial runs, until a lawyer has said that it may be public
  auto:false,    // finding the shots of a round automatically, part of Pro. Only for staging until it has been right often enough on real courses
  tests:false,   // a button in My rounds that adds made-up rounds, to try the averages and club pages with. Only for staging and trial runs
  pro:false,     // everything that needs a paid tier to exist: terrain and clubs for Pro only, and one course at a time for everyone else. Needs `checkout`.
 },
 plans:{guest:3,free:18,pro:Infinity},
 rounds:{guest:1,free:5,pro:Infinity},
 prices:{year:'$29.99 a year',month:'$4.99 a month'}, // what the app says. What is charged is set in Stripe
 checkout:'', // the address that starts a payment
};
