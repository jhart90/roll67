import type { ChapterPack, PackHandout, PackToken } from './chapterPack.js';

/**
 * CSB Chapter 3, the opening: auditions for the Ordinary Citizens' Council.
 *
 * Two finished maps, both measured in the pixels of their own art. The
 * courtyard is where the Agents arrive among the applicants and work out what
 * they have been entered into; the hall is where the auditions happen, under a
 * latticed gallery Severin can see out of and nobody can see into.
 *
 * Quintus and Severin already have sheets if Chapter 3 is loaded, so their
 * tokens here are those same two people rather than second copies.
 */

const NAMED = '#b06cd2';
const GUARD = '#ff9b00';
const CROWD = '#7cd16b';
const CLERK = '#6c9bd2';
const ACT = '#d3b20d';

const citizen = (name: string, x: number, y: number, dmNote: string, opts: Partial<PackToken> = {}): PackToken =>
  ({ npc: 'Roman Citizen', name, at: { x, y }, color: CROWD, folder: 'crowd', dmNote, ...opts });

interface Identity { agent: string; roman: string; registered: string; trade: string; sponsor: string; entry: string; note: string }
const IDENTITIES: Identity[] = [
  {
    agent: 'Chad Slowikowski', roman: 'Gaius Cadius Slovicus', registered: 'Ostia, the harbor district', trade: 'Cook, proprietor of a hot-food counter',
    sponsor: 'Titus Garius, wholesaler of fish sauce', entry: 'Freeborn. One counter, four stools, no complaints upheld. Distinguishing feature: one eye.',
    note: 'He really is a line cook, so the trade holds up to any question. The eye is in the census because Patch noticed it.',
  },
  {
    agent: 'Truman Abegnale', roman: 'Lucius Trumanius Mutus', registered: 'Rome, the Subura', trade: 'Actor in pantomime',
    sponsor: 'The theatrical guild of the Campus Martius', entry: 'Freeborn. Performs without speaking. The guild regards this as a professional choice.',
    note: 'Pantomime is the respectable Roman word for exactly what he does.',
  },
  {
    agent: 'Othmar Koch', roman: 'Publius Ottomarus Cocus', registered: 'Augusta Treverorum, on the Moselle', trade: 'Tutor of history and northern languages',
    sponsor: 'Decimus Valerius, retired tribune', entry: 'Citizenship by grant to his father, an interpreter for the Rhine legions.',
    note: 'Explains the accent. His history lessons should stop before the year 39.',
  },
  {
    agent: 'Hendrick "White Fox" Vos', roman: 'Marcus Henricius Vulpes', registered: 'Puteoli, on the Bay', trade: 'Master of a coastal trading vessel',
    sponsor: 'The shippers’ association of Puteoli', entry: 'Freeborn. One ship, cargo various. Port fees paid, eventually.',
    note: '“Vulpes” is fox. A seaman from the Bay of Baiae is a gift to the end of this scene, when Caligula asks about his ride across it.',
  },
  {
    agent: 'Isiah "Cuss" Freeman', roman: 'Quintus Isaius Liber', registered: 'Mediolanum, in the north', trade: 'Tracker and guide for hunting parties',
    sponsor: 'Sextus Aulius, landowner', entry: 'Citizen in good standing. Signs with his mark.',
    note: 'He cannot read, so someone else should read him his packet. “Liber” is the Latin for a free man, and the census says so in ink.',
  },
  {
    agent: 'Shamus O\'Hoolihan', roman: 'Titus Seamus Olanus', registered: 'Rome, the Aventine', trade: 'Member of the night watch, fire company',
    sponsor: 'The prefect of the Vigiles', entry: 'Commended twice for fires extinguished, cautioned once for how.',
    note: 'The Vigiles are Rome’s fire brigade, so his trade is his own. He should not mention approaching from above.',
  },
  {
    agent: 'Boldo \'Golden Shaft\' Garrafian', roman: 'Aulus Baldus Garrafianus', registered: 'Capua', trade: 'Javelin instructor at a gymnasium',
    sponsor: 'The gymnasium of Capua', entry: 'Second place, regional games, on four occasions.',
    note: 'The fourth line is accurate in spirit and he will not enjoy it.',
  },
];

const packet = (i: Identity): PackHandout => ({
  title: `Citizenship Packet: ${i.agent}`,
  folder: 'packets',
  body: [
    'EXTRACT FROM THE ROMAN CENSUS',
    '',
    `NAME: ${i.roman}`,
    `REGISTERED AT: ${i.registered}`,
    `OCCUPATION: ${i.trade}`,
    `CITIZEN SPONSOR: ${i.sponsor}`,
    '',
    `ENTRY: ${i.entry}`,
    '',
    'Enclosed: one bronze citizenship tessera. One wax-tablet copy of this entry.',
  ].join('\n'),
  dmNotes: `For ${i.agent}. Share with that player only.\n\n${i.note}\n\nThe documentation is excellent. The Agent still has to explain who they are.`,
});

export const CSB_AUDITIONS: ChapterPack = {
  id: 'csb-ch3-citizens-council',
  name: 'CSB Chapter 3 opening: Auditions for the Ordinary Citizens’ Council',
  system: 'swade',
  summary: '2 finished maps (the applicants’ courtyard and the audition hall) with art, walls, doors and a one-way gallery screen; applicants, clerks and guards placed; citizenship packets, the painted sign and DM guides as handouts. Adds only; nothing already in the campaign is touched.',
  itemCategory: 'Rome',

  // No compendium entries: players can read the compendium, and a wooden token
  // numbered 112 sitting in it would give the scene away before it starts.
  items: [],

  maps: [
    // ------------------------------------------------------------------
    {
      name: 'Rome: Applicants’ Courtyard',
      scene: false,
      art: 'rome-applicants-courtyard.webp',
      grid: { cols: 61, rows: 40, hexSize: 16 },
      spawn: { x: 560, y: 530 },
      folders: [
        { key: 'guide', name: 'DM Guide' },
        { key: 'handouts', name: 'Courtyard Handouts' },
        { key: 'packets', name: 'Citizenship Packets' },
        { key: 'officials', name: 'Officials & Guards' },
        { key: 'crowd', name: 'Applicants' },
      ],
      walls: [
        // The compound wall, from the gate round to the north-east pier.
        { points: [[150, 800], [0, 800]] },
        { points: [[1088, 800], [1088, 895], [1672, 895]] },
        { points: [[38, 800], [38, 78], [1075, 78], [1075, 287], [888, 287], [888, 356]] },
        // The call booth: open on its left, counter along the front.
        { points: [[888, 356], [1236, 356], [1236, 553]] },
        { points: [[935, 500], [1236, 500]], type: 'window' },
        // The forecourt outside the hall, reached past the end of that wall.
        { points: [[1236, 445], [1300, 445], [1300, 388], [1405, 388], [1405, 445], [1535, 445], [1535, 388], [1630, 388], [1630, 445], [1672, 445]] },
        { points: [[1672, 592], [1088, 592], [1088, 800], [1005, 800]] },
        // Street side: the stall's alcove between two lattice panels.
        { points: [[385, 800], [447, 800]] },
        { points: [[447, 800], [542, 800]], type: 'window' },
        { points: [[542, 800], [570, 800], [570, 845], [880, 845], [880, 800], [910, 800]] },
        { points: [[910, 800], [1005, 800]], type: 'window' },
        // The latrine, behind its wicker screens, and the animal pen.
        { points: [[175, 78], [175, 186], [305, 186]] },
        { points: [[360, 186], [372, 186], [372, 78]] },
        { points: [[718, 78], [718, 190], [870, 190]], type: 'window' },
        { points: [[922, 190], [922, 78]], type: 'window' },
      ],
      doors: [
        { a: [150, 800], b: [385, 800], type: 'gate', open: true },
        { a: [305, 186], b: [360, 186], open: true },
        { a: [870, 190], b: [922, 190], type: 'gate' },
        { a: [1300, 445], b: [1405, 445], open: true },
        { a: [1535, 445], b: [1630, 445], open: true },
      ],
      tokens: [
        citizen('Clerk with the Speaking Trumpet', 1040, 435, 'Calls applicants by number and sounds the gong. READ: “Applicants one hundred twelve through one hundred seventeen! Prepare yourselves!” He knows the rules on the sign by heart and nothing else whatsoever.', { color: CLERK, folder: 'officials' }),
        { npc: 'Praetorian Guard', name: 'Courtyard Guard 1', at: { x: 1120, y: 560 }, color: GUARD, folder: 'officials', dmNote: 'On the way through to the hall. Nobody passes until their number is called.' },
        { npc: 'Praetorian Guard', name: 'Courtyard Guard 2', at: { x: 1330, y: 520 }, color: GUARD, folder: 'officials', dmNote: 'At the hall doors.' },
        { npc: 'Praetorian Guard', name: 'Gate Guard', at: { x: 410, y: 745 }, color: GUARD, folder: 'officials', dmNote: 'Letting people in. Has stopped counting.' },
        { ...citizen('Refreshment Vendor', 725, 745, 'Has been here since dawn and has heard every rumour in the queue: six seats, a very strict clerk, and nobody knows whose idea it was.'), key: 'vendor' },
        citizen('Goat Owner', 660, 525, 'Insists the goat is applying independently. It has its own token, and its own number.', { color: ACT }),
        { npc: 'Goat', at: { x: 695, y: 540 }, color: ACT, folder: 'crowd', size: 1, dmNote: 'Applying independently.' },
        citizen('Farmer', 480, 320, 'Came about a drainage dispute and joined the wrong queue.'),
        citizen('Merchant', 650, 320, 'Working out what a council seat would be worth.'),
        citizen('Veteran', 520, 405, 'Waiting in formation, alone.'),
        citizen('Artisan', 665, 405, 'A potter, still dusty.'),
        citizen('Widow', 110, 425, 'Has run her late husband’s business for eleven years and is the best candidate in the courtyard.'),
        citizen('Actor', 385, 495, 'Rehearsing sincerity in front of the notice board.'),
        citizen('Scribe', 420, 665, 'Copying the sign out in full, in case it changes.'),
        citizen('Applicant 109', 770, 530, 'Next but two.'),
        citizen('Applicant 110', 825, 520, 'Next but one.'),
        citizen('Applicant 111', 880, 535, 'Next. Regretting everything.'),
      ],
      chests: [
        {
          name: 'The Agents’ Packets', description: 'Already concealed in your clothing: numbered tokens and citizenship documents.', at: { x: 560, y: 600 },
          items: [
            ...[112, 113, 114, 115, 116, 117].map((n) => ({ name: `Applicant Token ${n}`, description: 'A small wooden token bearing its number.' })),
            { name: 'Bronze Citizenship Tessera', description: 'Proof of Roman citizenship, and indistinguishable from a real one.', qty: 6 },
            { name: 'Census Extract (Wax Tablet)', description: 'A copy of the bearer’s entry in the Roman census.', qty: 6, dmNote: 'What each one says is in the Citizenship Packets folder, one handout per Agent.' },
          ],
        },
      ],
      shops: [
        {
          name: 'Applicants’ Refreshments', description: 'Fruit, bread and watered wine, at queue prices.', keeper: 'vendor',
          items: [
            { name: 'Apple', price: 1, qty: 30, notes: '' },
            { name: 'Figs (handful)', price: 1, qty: 30, notes: '' },
            { name: 'Honey Cake', price: 2, qty: 12, notes: 'Going fast.' },
            { name: 'Watered Wine (cup)', price: 1, qty: 40, notes: 'Mostly the water.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'GM Guide: Auditions for the Ordinary Citizens’ Council', folder: 'guide', body: '',
          dmNotes: [
            'NEVER SHARE.',
            '',
            'This opening gets all six agents into Caligula’s company while introducing Roman bureaucracy, giving every character a spotlight, and allowing Severin to identify the squad before they identify him.',
            '',
            'Expected running time: 60–90 minutes',
            'Intended tone: American Idol filtered through Roman civic administration',
            'Likely endpoint: Caligula asks the newly selected council whether he should revive his proposed ride across the Bay of Baiae.',
            '',
            'THE UNDERLYING SITUATION',
            'Caligula has become frustrated with senators, aristocrats and professional courtiers telling him whatever they think he wants to hear. On Severin’s advice, he has ordered the creation of an Ordinary Citizens’ Council: six Roman citizens from different trades who will periodically offer candid advice.',
            '',
            'Quintus Formulatus has been made head of the selection tribunal because he is:',
            '• Meticulous enough to verify every applicant',
            '• Unimpressed by status or theatrical speeches',
            '• Almost pathologically committed to orderly proceedings',
            '• Considered incapable of accepting a bribe because bribes create unrecorded income',
            '',
            'What nobody in the crowd knows is that Imperial Physician Marcus Severin controls the final selection. He wants competent, prudent people who will resist Caligula’s more destructive impulses.',
            '',
            'When he notices six suspiciously well-documented citizens behaving like trained field operatives, his motive changes: he wants them on the council where he can watch them.',
          ].join('\n'),
        },
        {
          title: 'GM Scene 1: Deployment Among the Applicants', folder: 'guide', body: '',
          dmNotes: [
            'READ ALOUD',
            'The blue-white extraction field vanishes.',
            '',
            'Heat, sunlight and the smell of several hundred tightly packed Romans replace the sterile air of the Nexus.',
            '',
            'You are standing in the courtyard of a large administrative building. Farmers, merchants, veterans, artisans, widows, actors, scribes and at least one man carrying a live goat crowd around you.',
            '',
            'Everyone holds a small wooden token bearing a number.',
            '',
            'A clerk standing on a platform raises a speaking trumpet.',
            '“Applicants one hundred twelve through one hundred seventeen! Prepare yourselves!”',
            '',
            'Six numbered tokens are already resting in your hands. They read: 112. 113. 114. 115. 116. 117.',
            '',
            'Your chronometers vibrate.',
            'PATCH: “Deployment complete. Your citizenship records have been entered into the Roman census and matched to the documents concealed inside your clothing.”',
            '“I may also have entered you into a civic selection process.”',
            '',
            'A gong sounds.',
            'PATCH: “You should probably determine which one.”',
            '',
            'THEN let the players inspect their packets (the Citizenship Packets folder, one handout each). Each contains a Romanized name, place of census registration, occupation, citizen sponsor or patron, a bronze citizenship tessera, and a wax-tablet extract of the census entry.',
            '',
            'The documentation is excellent. The agents still need to explain who they are.',
            '',
            'ON THE MAP: player tokens spawn in the queue. The clerk and his gong are in the booth, and the way through to the hall is past the end of the booth’s wall. “The Agents’ Packets” chest holds the six tokens and documents.',
          ].join('\n'),
        },
        {
          title: 'GM Scene 2: Understanding the Contest', folder: 'guide', body: '',
          dmNotes: [
            'Share “The Painted Sign” when someone reads it.',
            '',
            'ESTABLISH THE ATMOSPHERE',
            'Run several very short auditions while the agents wait. They are on the hall map, one token each, with their routine in the token’s DM notes:',
            '• A baker promises to advise Caligula because he has “successfully managed twelve employees and only poisoned one neighborhood.”',
            '• A married couple auditions together. The husband claims to be exceptionally ordinary. His wife interrupts: “He is giving himself too much credit.”',
            '• Three bath attendants perform a harmonized song about municipal drainage. Quintus stops them during the second verse.',
            '• A retired legionary answers every question by recommending an invasion of Parthia.',
            '• A wealthy man dressed as a laborer is disqualified when his personal slave adjusts his costume.',
            '• The goat owner insists that the goat is applying independently.',
            '',
            'Use this to show what Quintus values: brief answers, practical thinking and applicants who are not obviously flattering the emperor.',
          ].join('\n'),
        },
        {
          title: 'The Painted Sign', folder: 'handouts',
          body: [
            'BY ORDER OF CAESAR',
            '',
            'APPLICATIONS ACCEPTED FOR THE IMPERIAL COUNCIL OF ORDINARY CITIZENS',
            '',
            'Six seats available.',
            'Groups and individuals welcome.',
            '',
            'Successful citizens must demonstrate:',
            '1. Honest judgment',
            '2. Useful experience',
            '3. Appropriate respect for Caesar',
            '4. Willingness to disagree with Caesar',
            '5. Freedom from excessive ambition',
            '6. Proof of citizenship',
            '',
            '(added beneath, in a different hand)',
            'NO PHILOSOPHERS WITHOUT A PRACTICAL TRADE',
          ].join('\n'),
          dmNotes: 'On the notice boards in the courtyard. Points 3 and 4 are both meant sincerely, which is the whole problem with the job.',
        },
        {
          title: 'Your Applicant Tokens', folder: 'handouts',
          body: 'Six small wooden tokens, already in your hands.\n\n112 · 113 · 114 · 115 · 116 · 117\n\nThe clerk has just called all six.',
          dmNotes: 'Share at the end of the Scene 1 read-aloud.',
        },
        ...IDENTITIES.map(packet),
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Council Audition Hall',
      scene: false,
      art: 'rome-audition-hall.webp',
      grid: { cols: 61, rows: 40, hexSize: 16 },
      spawn: { x: 835, y: 800 },
      folders: [
        { key: 'guide', name: 'DM Guide' },
        { key: 'tribunal', name: 'The Tribunal' },
        { key: 'acts', name: 'Auditions' },
        { key: 'guards', name: 'Praetorians' },
      ],
      walls: [
        // Outer walls, broken by the main doors and the south-east office's.
        { points: [[755, 868], [68, 868], [68, 14], [1605, 14], [1605, 768]] },
        { points: [[1605, 848], [1605, 868], [915, 868]] },
        // North-west office, the corridor below it and its side rooms.
        { points: [[68, 208], [160, 208]] },
        { points: [[245, 208], [315, 208], [315, 14]] },
        { points: [[150, 208], [150, 432]] },
        { points: [[150, 545], [150, 686]] },
        // Waiting room, south-west.
        { points: [[68, 686], [265, 686], [265, 722], [325, 722], [325, 785]] },
        { points: [[325, 850], [325, 868]] },
        { points: [[265, 640], [265, 686]] },
        // North-east office, corridor and side rooms.
        { points: [[1358, 14], [1358, 208], [1430, 208]] },
        { points: [[1515, 208], [1605, 208]] },
        { points: [[1526, 208], [1526, 432]] },
        { points: [[1526, 545], [1526, 696]] },
        // South-east office: in from the side room, or from the street.
        { points: [[1605, 696], [1592, 696]] },
        { points: [[1530, 696], [1358, 696], [1358, 868]] },
        { points: [[1410, 640], [1410, 696]] },
        // The back of the hall, and the gallery screen above the tribunal:
        // whoever is behind the lattice sees the whole room, and the room sees
        // a lattice.
        { points: [[315, 168], [475, 168], [475, 14]] },
        { points: [[475, 168], [475, 190]] },
        { points: [[475, 190], [1125, 190]], type: 'oneway', flip: true },
        { points: [[1125, 190], [1125, 150]] },
        // The stair up to it.
        { points: [[1125, 150], [1245, 172], [1245, 375]], type: 'window' },
        { points: [[1125, 60], [1240, 60]] },
        { points: [[1290, 60], [1358, 60]] },
        { points: [[1335, 208], [1335, 375]], type: 'window' },
        { points: [[1335, 208], [1358, 208]] },
        // The bar between the public benches and the floor.
        { points: [[265, 640], [550, 640]], type: 'window' },
        { points: [[622, 640], [1055, 640]], type: 'window' },
        { points: [[1132, 640], [1410, 640]], type: 'window' },
      ],
      doors: [
        { a: [755, 868], b: [915, 868], open: true },
        { a: [160, 208], b: [245, 208], open: true },
        { a: [1430, 208], b: [1515, 208], open: true },
        { a: [150, 432], b: [150, 545] },
        { a: [1526, 432], b: [1526, 545] },
        { a: [325, 785], b: [325, 850], open: true },
        { a: [1530, 696], b: [1592, 696] },
        { a: [1605, 768], b: [1605, 848], locked: true },
        { a: [550, 640], b: [622, 640], type: 'gate' },
        { a: [1055, 640], b: [1132, 640], type: 'gate' },
        // Severin's way in, and the one thing between the stair and him.
        { a: [1125, 60], b: [1125, 150], locked: true },
        { a: [1240, 60], b: [1290, 60], locked: true },
      ],
      lights: [{ at: [920, 62], bright: 4, dim: 8, color: '#ffc46b', name: 'Gallery lamp' }],
      tokens: [
        { npc: 'Quintus Formulatus', reuse: true, at: { x: 828, y: 222 }, color: NAMED, folder: 'tribunal', dmNote: 'Head of the selection tribunal. Values brief answers, practical thinking, and applicants who are not obviously flattering the emperor.' },
        { npc: 'Marcus Severin, ex-Agent 0006', name: 'Marcus Severin', reuse: true, hidden: true, at: { x: 828, y: 75 }, color: NAMED, folder: 'tribunal', dmNote: 'Behind the gallery lattice. Controls the final selection.' },
        citizen('Tribunal Assessor (Left)', 712, 222, 'Reads out each applicant’s number and stated trade. Has not looked up since the second hour.', { color: CLERK, folder: 'tribunal' }),
        citizen('Tribunal Assessor (Right)', 937, 222, 'Works the abacus. Nobody has asked what is being counted.', { color: CLERK, folder: 'tribunal' }),
        citizen('Gong Attendant', 1070, 285, 'Ends auditions. Enjoys it.', { color: CLERK, folder: 'tribunal' }),
        { npc: 'Praetorian Guard', name: 'Hall Guard 1', at: { x: 735, y: 820 }, color: GUARD, folder: 'guards' },
        { npc: 'Praetorian Guard', name: 'Hall Guard 2', at: { x: 935, y: 820 }, color: GUARD, folder: 'guards' },
        { npc: 'Praetorian Guard', name: 'Stair Guard', at: { x: 1290, y: 410 }, color: GUARD, folder: 'guards', dmNote: 'Guarding the stair to the gallery. Says the gallery is closed for repairs, and has been told to say nothing else.' },

        citizen('Baker', 835, 515, 'ON THE FLOOR NOW. Promises to advise Caligula because he has “successfully managed twelve employees and only poisoned one neighborhood.”', { color: ACT, folder: 'acts' }),
        citizen('Exceptionally Ordinary Husband', 490, 735, 'Auditions with his wife. Claims to be exceptionally ordinary.', { color: ACT, folder: 'acts' }),
        citizen('His Wife', 545, 735, '“He is giving himself too much credit.”', { color: ACT, folder: 'acts' }),
        citizen('Bath Attendant 1', 648, 745, 'Harmonized song about municipal drainage (melody). Quintus stops them during the second verse.', { color: ACT, folder: 'acts' }),
        citizen('Bath Attendant 2', 705, 745, 'Harmonized song about municipal drainage (the high part).', { color: ACT, folder: 'acts' }),
        citizen('Bath Attendant 3', 762, 745, 'Harmonized song about municipal drainage (the pipes).', { color: ACT, folder: 'acts' }),
        { npc: 'Roman Legionary', name: 'Retired Legionary', at: { x: 965, y: 735 }, color: ACT, folder: 'acts', dmNote: 'Answers every question by recommending an invasion of Parthia. Not a combatant.' },
        citizen('Wealthy “Laborer”', 1120, 745, 'A wealthy man dressed as a laborer. Disqualified when his personal slave adjusts his costume.', { color: ACT, folder: 'acts' }),
        citizen('Laborer’s Personal Slave', 1180, 745, 'Cannot leave a badly draped tunic alone.', { color: ACT, folder: 'acts' }),
        citizen('Goat Owner', 1110, 785, '', { reuse: true, hidden: true, color: ACT, folder: 'acts' }),
        { npc: 'Goat', reuse: true, hidden: true, at: { x: 1165, y: 790 }, color: ACT, folder: 'acts', size: 1 },
      ],
      handouts: [
        {
          title: 'GM: Running the Hall', folder: 'guide', body: '',
          dmNotes: [
            'WHAT QUINTUS VALUES: brief answers, practical thinking, and applicants who are not obviously flattering the emperor.',
            '',
            'THE GALLERY: the lattice above the tribunal is a one-way wall. Severin’s token is there on the GM layer. Anyone behind the screen sees the whole hall; nobody in the hall can see in. The slot under the lattice is how his choices reach Quintus. The stair is guarded and both gallery doors are locked.',
            '',
            'THE BAR: applicants wait on the benches and come through one of the two gates to the marble circle when called. The gates are closed but not locked.',
            '',
            'THE GOAT OWNER and his goat are on the GM layer by the right-hand benches, for when you want them to arrive. They are the same two characters as in the courtyard.',
            '',
            'OTHER DOORS: the street door of the south-east office is locked. The two side rooms off the corridors are shut but open to anyone who tries them.',
          ].join('\n'),
        },
      ],
      tables: [
        {
          name: 'Quick Auditions',
          items: [
            'A baker has “successfully managed twelve employees and only poisoned one neighborhood.”',
            'A married couple. He claims to be exceptionally ordinary. She says: “He is giving himself too much credit.”',
            'Three bath attendants, a harmonized song about municipal drainage. Quintus stops them during the second verse.',
            'A retired legionary recommends an invasion of Parthia. To everything.',
            'A wealthy man dressed as a laborer, undone when his personal slave adjusts his costume.',
            'The goat owner, who insists the goat is applying independently.',
          ],
        },
      ],
    },
  ],
};
