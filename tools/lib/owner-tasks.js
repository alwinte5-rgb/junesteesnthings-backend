'use strict';
/* Tasks June asks for in a working session, put on one person's list once.
   The name is claimed in once_fixes in the same statement that adds it, so a
   restart never adds a second one, nor puts back one June deleted. */

const TASKS = [
  {
    ref: 'owner:print-pieces-2027-01',
    to: 'eleazr',
    title: 'Fix the business card, car magnet and thank-you card before we print them',
    starts_on: '2027-01-04',
    due_on: '2027-01-08',
    description: 'Three printed pieces still have old or misspelled details. Fix only what is listed here. The look is approved, so please do not redesign them.',
    how_to: [
      '1. Open the folder "New logo - product pictures for Ely", then 4 - Other rebrand files, then Print pieces. The files are flat pictures, so you will need to cover the old words and type them again in a matching font.',
      '2. Business card, front: change info@jtees.net to support@jtees.net.',
      '3. Business card, front: change the address to 3047 N Lincoln Ave #435, Chicago, IL 60657.',
      '4. Car magnet: change the address to 3047 N Lincoln Ave #435, Chicago, IL 60657. It prints at 16 x 12 inches and our picture is low quality (about 90 dots per inch), so rebuild it at 150 or more if you have the layers. If you do not, tell June.',
      '5. Thank-you card: the small line in the logo says "PRINIING". Put in the correct logo, Junes-Tees-logo-clear-background.png from the Logo, icon and colors folder. It says "CUSTOM PRINTING". If you already fixed this in your other new logo task, just check it again.',
      '6. Thank-you card: make sure no faint box shows around "Thank You". Zoom in and look at the black around it. Leave the discount line as it is; June is checking it.',
      '7. On every piece, keep 0.125 inch of extra background on each side for trimming, and keep words away from the edge.',
      '8. Print each one on paper. Read every word out loud, and scan the QR code with your phone. It should open jtees.net.',
      '9. Save the finished PDFs in 5 - Finished rebrand files, and attach them here.',
      '',
      'For your product pictures task: use only the neon YOUR DESIGN HERE words. No logo, no circle and no shirt drawing. This replaces what that task says. Ask June if you do not have the picture.',
    ].join('\n'),
    goal: 'conversion',
    brief: {
      why: 'People keep these for months. A wrong email or a missing suite number sends customers and packages to the wrong place, and nothing has been printed yet, so now is the time to fix it.',
      done: [
        'Business card says support@jtees.net and 3047 N Lincoln Ave #435, Chicago, IL 60657',
        'Car magnet says 3047 N Lincoln Ave #435, Chicago, IL 60657',
        'Thank-you card logo says CUSTOM PRINTING, with no box around "Thank You"',
        'Every QR code opens jtees.net',
      ],
      proof: 'The three finished PDFs, attached here. June checks them before anything is printed.',
      proof_required: true,
      time: 'About 2 to 3 hours',
    },
  },
];

/** Adds each task that is not there yet. Returns how many were added. A name
 *  that is not exactly one active person is an error, never a guess. */
async function addOwnerTasks(pool, { shapeBrief, tasks = TASKS }) {
  let added = 0;
  for (const t of tasks) {
    const { rows: had } = await pool.query('SELECT 1 FROM once_fixes WHERE name = $1', [t.ref]);
    if (had.length) continue;
    const { rows: who } = await pool.query(
      `SELECT id FROM staff WHERE active AND archived_at IS NULL AND lower(split_part(trim(name), ' ', 1)) = $1`, [t.to]);
    if (who.length !== 1) throw new Error(`task "${t.title}" was not added: ${who.length} active people are called ${t.to}`);
    const { rowCount } = await pool.query(
      `WITH claim AS (INSERT INTO once_fixes (name) VALUES ($7::text) ON CONFLICT DO NOTHING RETURNING name)
       INSERT INTO staff_tasks (title, assigned_to, business, description, how_to, goal, brief, auto_ref, starts_on, due_on)
       SELECT $1::text, $2::int, 'jtees', $3::text, $4::text, $5::text, $6::jsonb, name, $8::date, $9::date FROM claim
       ON CONFLICT (auto_ref) DO NOTHING`,
      [t.title, who[0].id, t.description, t.how_to, t.goal, JSON.stringify(shapeBrief(t.brief)), t.ref, t.starts_on, t.due_on]);
    added += rowCount;
  }
  return added;
}

module.exports = { TASKS, addOwnerTasks };
