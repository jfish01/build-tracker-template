'use strict';
/* The first plan. This is an invented SAMPLE, so that you can see how the page works.
   To delete it: use "Remove the sample" on Home, or replace this whole file with this one line:
   window.PLAN = {sample: false, batches: [], releases: [], questions: []};
   Your own plan does not go here. Claude writes it to the database of the page. The README shows how. */
window.PLAN = {
  sample: true,
  batches: [
    {name: 'Batch 1 · Sample: first version', goal: 'A visitor can book a table and gets a confirmation.', ids: ['S1', 'S2', 'S3'], startedAt: '2026-01-05T09:00:00.000Z'},
    {name: 'Batch 2 · Sample: easier to run', goal: 'The restaurant can see and change its bookings.', ids: ['S4', 'S5']}
  ],
  releases: [
    {id: 'S1', order: 1, title: 'Sample: show the opening hours and the menu', short: 'Sample: hours and menu', category: 'Setup', size: 'S', type: 'Required', status: 'Done', dependencies: [], links: ['pr:1'],
      evidence: 'Sample proof: 6 tests passed, 0 failed.',
      fields: {Goal: 'A visitor can see when the restaurant is open and what it serves.', Problem: 'The page is empty.', 'How to check it': 'Open the page. The hours and the menu show.'}},
    {id: 'S2', order: 2, title: 'Sample: add a booking form', short: 'Sample: booking form', category: 'Features', size: 'M', type: 'Required', status: 'Needs your check', dependencies: ['S1'], links: ['pr:2'],
      evidence: 'Sample proof: 14 tests passed, 0 failed. A booking for a past date is refused.',
      check: {new: true, where: 'Home > Book a table', do: ['Choose a date and 4 people.', 'Press Book.'], see: 'A message with the date, the time and "4 people".'},
      fields: {Goal: 'A visitor can book a table with a date, a time and a number of people.', Problem: 'Visitors must call to book.', Decided: 'At most 8 people for each booking.', Parts: ['Make the form and its rules.', 'Save the booking and show the message.'], 'How to check it': 'Book a table for 4 people. Then try a past date: the form refuses it.', Files: ['src/booking.js', 'src/booking.css'], Tests: ['test/booking.test.js']}},
    {id: 'S3', order: 3, title: 'Sample: send a confirmation email', short: 'Sample: confirmation email', category: 'Features', size: 'M', type: 'Required', status: 'Not started', dependencies: ['S2'], links: [],
      fields: {Goal: 'The visitor gets an email with the booking.', Problem: 'Visitors forget the time.', 'How to check it': 'Book a table with a test address. One email arrives, with the correct time.', Files: ['src/email.js'], Tests: ['test/email.test.js']}},
    {id: 'S4', order: 4, title: 'Sample: show the bookings of the day', short: 'Sample: day list', category: 'Data', size: 'M', type: 'Required', status: 'Not started', dependencies: ['S2'], links: [],
      fields: {Goal: 'The restaurant sees all bookings for one day, in time order.', Problem: 'The bookings are only in the saved data.', 'How to check it': 'Make 3 bookings for one day. The list shows all 3, in time order.'}},
    {id: 'S5', order: 5, title: 'Sample: change or cancel a booking', short: 'Sample: change a booking', category: 'Features', size: 'S', type: 'Later', status: 'Not started', dependencies: ['S4'], links: [],
      fields: {Goal: 'The restaurant can move or cancel a booking.', Problem: 'A change needs a new booking.', 'How to check it': 'Move a booking by one hour. The day list shows the new time.'}}
  ],
  questions: [
    {id: 'SQ1', num: 'SQ1', title: 'Sample: how early can a visitor cancel?', text: 'This sets the text in the confirmation email.', release: 'S3', recommended: 'A', askedAt: '2026-01-06T10:00:00.000Z',
      options: [{key: 'A', text: 'Up to 2 hours before.'}, {key: 'B', text: 'Up to 1 day before.'}]}
  ]
};
