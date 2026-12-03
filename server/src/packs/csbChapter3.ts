import type { ChapterPack, PackToken } from './chapterPack.js';

/**
 * CSB Chapter 3 — "Stable Government". Rome, 39 AD.
 *
 * Six hurdles of social comedy with no mandatory fight: get an invitation,
 * make the emperor want a spectacle, get the horse out of retirement, build a
 * bridge of ships, get emperor and horse across it, and get the horse
 * nominated consul. The antagonist, ex-Agent 0006, is a rival and never a
 * boss.
 *
 * Laid out the way the Thebes chapter is: every map at the top level, each
 * with its own folders for handouts and for groups of NPCs, and one character
 * per token. The eight named NPCs each have ONE token, on the map where they
 * first appear; the DM drags them on as the story moves.
 */

const NAMED = '#b06cd2';
const GUARD = '#ff9b00';
const CROWD = '#7cd16b';
const SENATE = '#d26c6c';
const SAILOR = '#6c9bd2';
const SHADOW = '#8a8a8a';
const STABLE = '#d3b20d';

/** A row of the same Extra, numbered, left to right. */
function row(npc: string, label: string, count: number, col: number, r: number, opts: Partial<PackToken> = {}, step = 2): PackToken[] {
  return Array.from({ length: count }, (_, i) => ({
    npc, name: count === 1 ? label : `${label} ${i + 1}`, at: { col: col + i * step, row: r }, ...opts,
  }));
}

export const CSB_CHAPTER_3: ChapterPack = {
  id: 'csb-ch3-stable-government',
  name: 'CSB Chapter 3: Stable Government (Rome, 39 AD)',
  system: 'swade',
  summary: '10 blank maps, 8 named NPCs and their supporting cast placed as tokens, 19 handouts with DM notes, 10 rollable tables, chests, a market stall and the Imperial Ego Meter. Adds only; nothing already in the campaign is touched.',
  itemCategory: 'Rome',

  items: [
    { name: 'Outdated Cover Identity Papers', description: 'Bureau-issue Roman credentials, generated from an obsolete edition of imperial procedure. Quintus rejects them on sight.' },
    { name: 'Forged Imperial Paperwork', description: 'Fraudulent, but the margins are absolutely impeccable.' },
    { name: 'Imperial Festival Invitation', description: 'Stamped by the Clerk of Admissions. Admits the bearer to Caligula’s imperial festival.' },
    { name: 'Luxury Cheese Wheel', description: 'Imported, aged, and worth more to a certain clerk than money.' },
    { name: 'Severin’s Complimentary Wine', description: 'A very good vintage, left at the Agents’ lodgings with a handwritten note.' },
    { name: 'Roman Disguise Clothing', description: 'Toga, stola or tunic, cut to pass in a crowd.' },
    { name: 'Imported Oats', description: 'Incitatus’s favourite food. Nothing else gets him out of a stall.' },
    { name: 'Pontius’s Scale Model', description: 'The floating bridge in miniature, every hull carved by hand.' },
    { name: 'Amphora of Flavia’s Finest Garum', description: 'The fish sauce preferred by emperors. Official sponsor of the Imperial Crossing.' },
    { name: 'Incitatus Approved Oats', description: 'Flavia’s exclusive equine endorsement, in a branded sack.' },
    { name: 'Sponsorship Banner', description: '“THE IMPERIAL CROSSING — presented by Flavia’s Finest Garum.”' },
    { name: 'Caligula’s Ceremonial Armor', description: 'Gilded parade armor. He may decide it makes him look fat.' },
    { name: 'Commemorative Clay Horse', description: 'An Authentic Incitatus Collectible. Sold by the hundred on crossing day.' },
    { name: 'Miniature Bridge Souvenir', description: 'A row of tiny clay ships on a string. Also an Authentic Incitatus Collectible.' },
    { name: '“Incitatus for Consul” Banner', description: 'Proudly sponsored by Flavia’s Finest Garum.' },
    { name: 'Incitatus’s Candidacy Form', description: 'An official application for the consulship. It requires a signature, not a hoofprint.' },
    { name: 'Stolen CSB Time Device', description: 'Bureau issue, serial number removed.' },
    { name: 'CSB Jammer', description: 'A palm-sized Bureau countermeasure unit.' },
  ],

  maps: [
    // ------------------------------------------------------------------
    {
      name: '3. Rome Mission Briefing (Bay of Naples)',
      scene: true,
      spawn: { col: 24, row: 28 },
      folders: [{ key: 'files', name: 'S.Y.S.T.E.M. Files' }],
      counters: [
        { name: 'Imperial Ego Meter', color: '#c9a227', max: 10, value: 3, visible: false, allMaps: true },
      ],
      chests: [
        {
          name: 'CSB Field Kit: Rome', description: 'Issued at the briefing.', at: { col: 26, row: 28 },
          items: [
            { name: 'Outdated Cover Identity Papers', description: 'Bureau-issue Roman credentials, generated from an obsolete edition of imperial procedure.', qty: 6, dmNote: 'The cover identities were built from outdated Roman administrative procedure. Quintus rejects every one of them.' },
            { name: 'Roman Disguise Clothing', description: 'Toga, stola or tunic, cut to pass in a crowd.', qty: 6 },
          ],
        },
      ],
      handouts: [
        {
          title: 'Rome Mission Parameters',
          body: [
            'TIME: 39 AD',
            'TIMELINE STABILITY: 91%',
            '',
            'TIMELINE INSTABILITY: A rift in the timeline is emerging, branching out from Ancient Rome. The tail end of Caligula’s reign is not as unstable as our timeline expects. Something (or someone) is keeping him tame, focused on civil projects, and building a traditional legacy.',
            '',
            'OBJECTIVES — ensure that Emperor Caligula of Rome:',
            '(1) Crosses the Bay of Baiae on horseback, to great public spectacle.',
            '(2) Names a horse (Incitatus) as consul.',
            '',
            'And, as always: do not leave behind any evidence of Time Travel. Remove or otherwise eliminate anything that doesn’t belong to this time & timeline.',
          ].join('\n'),
          dmNotes: [
            'THE SIX HURDLES',
            '1. Bureaucratic Barbarians — get invited to the imperial festival. Success: Quintus accepts their documents.',
            '2. The Emperor Is Boring — rekindle Caligula’s appetite for spectacle. Success: he announces he will cross the bay on horseback if someone shows it can be done.',
            '3. The Horse Has Retired — get Incitatus out of retirement. Success: the horse is available.',
            '4. A Bridge Too Far — one Dramatic Task, a single pool of 12 Task Tokens over 3 rounds. Success: the bridge is ready and Caligula has no excuse.',
            '5. The Imperial Crossing — get emperor and horse across. Success: he completes the crossing to enormous applause.',
            '6. A Consul of Excellent Breeding — get Incitatus nominated. Success: Caligula announces the appointment. The horse fouls the Senate floor; S.Y.S.T.E.M. confirms restoration.',
            '',
            'EGO METER: 0–10, starts at 3. Flattery, spectacle, adoration and clever manipulation raise it; embarrassment, logistical failure and Severin’s interventions lower it. Crossing needs 7. Consul needs 9. The counter is created hidden — show it when you want the table to see it.',
            '',
            'NO MANDATORY COMBAT, including against Severin.',
          ].join('\n'),
        },
        {
          title: 'S.Y.S.T.E.M. File: Agent 0006',
          folder: 'files',
          body: [
            'PERSONNEL RECORD — AGENT 0006, SEVERIN, MARCUS',
            'STATUS: MISSING, PRESUMED ERASED',
            '',
            'Senior field agent. Dozens of completed stabilization missions. Equipment issued on final deployment was not recovered.',
            '',
            'No further record.',
          ].join('\n'),
          dmNotes: [
            'Reveal once the Agents work out who “0006” is. Said aloud: “Triple Oh Six.”',
            '',
            'THE TRUTH: after dozens of missions like Thebes, watching civilizations, families and friendships erased for chronological stability, he concluded the Bureau’s line between legitimate and illegitimate timelines was arbitrary. He stole equipment and came to Rome to test whether a supposedly essential atrocity could be prevented without a catastrophic future. Caligula is the test case. It is working: Rome is genuinely better off.',
            '',
            'JULIA: on an earlier mission he rescued Caligula’s infant daughter, Julia Drusilla, instead of allowing her historical death, and raised her in the future, hidden from the Bureau.',
            '',
            'Keep Julia’s historical fate in the background until the end. This chapter is a comedy first.',
          ].join('\n'),
        },
        {
          title: 'DM Reference: Severin’s Playbook',
          folder: 'files',
          body: '',
          dmNotes: [
            'NEVER SHARE. Everything Severin has done and will do.',
            '',
            'HOW HE CHANGED THE TIMELINE',
            '• Became Caligula’s trusted physician — manages his health, sleep and volatility.',
            '• Manufactured favorable prophecies — removed his urge to defy the Baiae prophecy.',
            '• Arranged reconciliation banquets — repaired relations with the Senate.',
            '• Controls access to Incitatus through Lucius, the horse’s caretaker.',
            '• Feeds him intelligence on conspirators — confidence without purges.',
            '• Secretly finances public works — popularity, and somewhere for the ambition to go.',
            '• Introduced alternative spectacles — grandeur without humiliating institutions.',
            '• Recruited sympathetic Praetorians — to prevent the assassination.',
            '',
            'ONE COUNTERPLAY PER HURDLE (never cancels a success; creates a new problem)',
            '• Spread a prophecy → he produces a more credible oracle.',
            '• Bribe an official → he offers that official a legitimate promotion.',
            '• Organize a spectacle → he schedules a competing event.',
            '• Fabricate evidence → he exposes its historical inconsistencies.',
            '• Use future technology → he remotely interferes with compatible CSB equipment.',
            '• Win Caligula’s confidence → he invites the Agents to dinner and undermines them in person.',
            '',
            'HURDLE 2 — his sensible alternatives: ride around the bay; cross on a magnificent ship; build a permanent bridge over twenty years; commission a painting of himself crossing.',
            '',
            'HURDLE 4 — Severin / Julia respond to each accomplishment',
            '• Permits secured → questions whether the correct regulations were followed / suggests an independent safety review.',
            '• Vessels obtained → calculates the economic disruption / asks whether the merchants are participating voluntarily.',
            '• Financing secured → questions the revenue projections / suggests spending it on public services.',
            '• Engineering complete → requests additional structural testing / expresses concern for Incitatus.',
            '• Lucius approves → questions his professional qualifications / personally inspects the horse’s accommodations.',
            '',
            'HURDLE 1 — ways in: invent a foreign delegation; perform a public spectacle; win a sporting competition; impress a senator; forge paperwork; bribe the clerk (cheese, not money).',
            '',
            'HURDLE 6 — who comes back: Quintus certifies the candidacy if the paperwork is immaculate. Banquet guests back whoever promises the most entertaining government. Lucius withdraws for a title and runs the campaign. Flavia bankrolls it. Pontius endorses it. The Roman public already adores the horse. Nobody should have to repeat a challenge they have already won.',
            '',
            'HIS LINES: “I see you’ve discovered the Roman private sector. God help us all.” · “You’ve invented advertising. Two thousand years early. Wonderful.” · “I cannot believe I’m attending a budget meeting about a horse.” · “There is a perfectly functional road around the bay. I feel compelled to mention that again.” · “I’m not losing. I’m conducting a feasibility review.” · “You know, I’ve seen the Bureau do some extraordinary things. But rigging an election in favor of livestock is going to be difficult to top.”',
          ].join('\n'),
        },
      ],
      tables: [
        {
          name: 'Severin’s Counterplay',
          items: [
            'They spread a prophecy — he produces a more credible oracle.',
            'They bribe an official — he offers the official a legitimate promotion.',
            'They organize a spectacle — he schedules a competing event.',
            'They fabricate evidence — he exposes its historical inconsistencies.',
            'They use future technology — he remotely interferes with compatible CSB equipment.',
            'They win Caligula’s confidence — he invites them to dinner and undermines their arguments in person.',
          ],
        },
        {
          name: 'Optional Encounters (Rome)',
          items: [
            'Praetorian guards detain the Agents. Way out: produce credentials or persuade their commander.',
            'Rival charioteers challenge the Agents. Way out: win a race or negotiate a partnership.',
            'Merchant sailors refuse to cooperate. Way out: negotiate compensation.',
            'Imperial stable guards block access. Way out: obtain permission or infiltrate the estate.',
            'Severin’s private security confronts the Agents. Way out: negotiate, distract or expose their orders.',
            'Angry senators surround the Agents. Way out: win over the crowd or invoke imperial protection.',
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Imperial Chancery',
      scene: true,
      spawn: { col: 24, row: 32 },
      folders: [
        { key: 'handouts', name: 'Chancery Handouts' },
        { key: 'guards', name: 'Praetorians' },
        { key: 'queue', name: 'Applicants' },
      ],
      tokens: [
        { npc: 'Quintus Formulatus', at: { col: 24, row: 20 }, color: NAMED, dmNote: 'HURDLE 1: he keeps rejecting their documents. HURDLE 4 (Obstacle: the paperwork): he is delighted to see them again. HURDLE 6: certifies Incitatus’s candidacy.' },
        ...row('Praetorian Guard', 'Chancery Guard', 2, 18, 22, { folder: 'guards', color: GUARD }, 12),
        ...row('Roman Citizen', 'Applicant', 3, 22, 26, { folder: 'queue', color: CROWD }),
      ],
      chests: [
        {
          name: 'Quintus’s Desk', description: 'Immaculately organised. Do not touch the stamps.', at: { col: 26, row: 20 }, hidden: true,
          items: [
            { name: 'Imperial Festival Invitation', description: 'Stamped by the Clerk of Admissions. Admits the bearer to Caligula’s imperial festival.', qty: 6, dmNote: 'The success token for Hurdle 1. Hand these out when Quintus accepts their documents.' },
            { name: 'Forged Imperial Paperwork', description: 'Fraudulent, but the margins are absolutely impeccable.', qty: 1, dmNote: 'Only exists if the Agents take the forgery route. Move it to whoever forged it.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'Chancery Admission Notice',
          folder: 'handouts',
          body: [
            'BY ORDER OF THE IMPERIAL HOUSEHOLD',
            '',
            'Visitors seeking an imperial audience must demonstrate that they are one of the following:',
            '',
            '• Foreign dignitaries.',
            '• Celebrated entertainers.',
            '• Distinguished military veterans.',
            '• Religious authorities.',
            '• Merchants offering something of exceptional interest.',
            '',
            'Applications are processed in order of submission. Apply for permission to apply at the adjoining desk.',
          ].join('\n'),
          dmNotes: 'The adjoining desk is also Quintus. Severin introduced this bureaucracy; the Agents expected corruption and chaos and found efficiency instead.\n\nComedy opportunities from the outline: Boldo demonstrates his javelin skills; Othmar poses as an expert on obscure foreign civilizations; the silent film actor becomes an overnight sensation in Roman theatre.',
        },
        {
          title: 'Quintus’s Forms',
          folder: 'handouts',
          body: [
            'APPLICATION FOR A TEMPORARY EQUESTRIAN MARITIME THOROUGHFARE',
            'The following must be completed, in order, in black ink:',
            '',
            'Form VII — Temporary occupation of imperial waters',
            'Form XII — Commercial vessel requisition',
            'Form XIX — Extraordinary infrastructure expenditure',
            'Form XXIV — Public entertainment authorization',
            'Form XXIV-B — Public entertainment involving livestock',
            'Form XXIV-B-II — Public entertainment involving livestock at sea',
          ].join('\n'),
          dmNotes: 'HURDLE 4, the paperwork. Form XXIV-B-II does not exist yet, and Quintus insists somebody must design it before the application can proceed.\n\nWAYS THROUGH: help him invent the form; obtain a direct imperial exemption; classify the crossing as a military exercise; register the bridge as a temporary road rather than a maritime structure; cheese.\n\nCALLBACK: if they impressed him in Hurdle 1 he has already half-completed their paperwork. “I had a feeling you people would be back.”',
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Agents’ Lodgings',
      scene: true,
      spawn: { col: 24, row: 28 },
      folders: [
        { key: 'handouts', name: 'Lodgings Handouts' },
        { key: 'watchers', name: 'Severin’s Security' },
      ],
      tokens: [
        ...row('Severin’s Private Security', 'Watcher', 2, 34, 18, { folder: 'watchers', color: SHADOW, hidden: true, dmNote: 'Across the street. Orders: follow and report, nothing more.' }, 3),
      ],
      chests: [
        {
          name: 'A Welcome Gift', description: 'A wine amphora on the table, with a note tied to the neck.', at: { col: 25, row: 24 },
          items: [
            { name: 'Severin’s Complimentary Wine', description: 'A very good vintage, left with a handwritten note.', qty: 1, dmNote: 'Not poisoned, not bugged. He is being polite, and letting them know he knows. Show the handout “Severin’s Note” when they read the tag.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'Severin’s Note',
          folder: 'handouts',
          body: '“Welcome to Rome. Please refrain from destabilizing civilization. Complimentary wine is available at your accommodation.\n\n— 0006”',
          dmNotes: 'Severin receives a copy of every imperial guest list. Six suspicious foreigners arriving together was all he needed. He knows they are here and makes no attempt to capture them.\n\nThe handwriting is modern. Say the signature aloud as “Triple Oh Six.”',
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Forum',
      scene: false,
      grid: { cols: 60, rows: 44, hexSize: 30 },
      spawn: { col: 30, row: 38 },
      folders: [
        { key: 'market', name: 'Townsfolk / Merchants' },
        { key: 'praetorians', name: 'Praetorians' },
        { key: 'racers', name: 'Charioteers' },
        { key: 'senators', name: 'Senators' },
        { key: 'security', name: 'Severin’s Security' },
      ],
      tokens: [
        { npc: 'Roman Citizen', name: 'Crispina, Market Vendor', key: 'vendor', at: { col: 14, row: 20 }, folder: 'market', color: CROWD, dmNote: 'Keeps the market stall. Knows which cheese the Clerk of Admissions buys.' },
        ...row('Roman Citizen', 'Citizen', 5, 22, 24, { folder: 'market', color: CROWD }, 3),
        { npc: 'Praetorian Commander', name: 'Tribune Cassius', at: { col: 44, row: 12 }, folder: 'praetorians', color: GUARD, hidden: true, dmNote: 'OPTIONAL ENCOUNTER: Praetorians detain the Agents.' },
        ...row('Praetorian Guard', 'Praetorian', 4, 40, 14, { folder: 'praetorians', color: GUARD, hidden: true }),
        ...row('Rival Charioteer', 'Rival Charioteer', 2, 8, 34, { folder: 'racers', color: SAILOR, dmNote: 'OPTIONAL ENCOUNTER / the sporting route into the festival. Run the race on the chase track.' }, 4),
        ...row('Racing Chariot', 'Racing Chariot', 2, 8, 36, { folder: 'racers', color: SAILOR, size: 2 }, 4),
        ...row('Roman Senator', 'Senator', 3, 30, 10, { folder: 'senators', color: SENATE, dmNote: 'Impress one of these for an invitation as his guests (Hurdle 1). OPTIONAL ENCOUNTER: angry senators surround the Agents.' }, 3),
        ...row('Severin’s Private Security', 'Plain-Tunic Man', 3, 48, 30, { folder: 'security', color: SHADOW, hidden: true, dmNote: 'OPTIONAL ENCOUNTER: Severin’s private security confronts the Agents.' }, 3),
      ],
      shops: [
        {
          name: 'Crispina’s Market Stall',
          description: 'Cheese, wine, fish sauce and whatever the tourists are buying this week.',
          keeper: 'vendor',
          items: [
            { name: 'Luxury Cheese Wheel', price: 40, qty: 3, notes: 'Imported. The Clerk of Admissions has a standing order.' },
            { name: 'Roman Disguise Clothing', price: 15, qty: 8, notes: 'Toga, stola or tunic.' },
            { name: 'Amphora of Flavia’s Finest Garum', price: 12, qty: 10, notes: 'The fish sauce preferred by emperors.' },
            { name: 'Wine (jug)', price: 3, qty: 20, notes: '' },
            { name: 'Commemorative Clay Horse', price: 2, qty: 0, notes: 'Stock these once the crossing is announced.' },
            { name: 'Miniature Bridge Souvenir', price: 2, qty: 0, notes: 'Stock these once the bridge exists.' },
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Palatine Banquet Hall',
      scene: true,
      spawn: { col: 24, row: 36 },
      folders: [
        { key: 'handouts', name: 'Banquet Handouts' },
        { key: 'court', name: 'Imperial Court' },
        { key: 'senators', name: 'Senators' },
        { key: 'guests', name: 'Banquet Guests' },
        { key: 'guards', name: 'Praetorians' },
      ],
      tokens: [
        { npc: 'Emperor Caligula', at: { col: 24, row: 14 }, folder: 'court', color: NAMED, size: 2, dmNote: 'First seen here in Hurdle 2, presenting a detailed report on Roman sanitation. Move him to the bridge for Hurdle 5 and back for Hurdle 6.' },
        { npc: 'Marcus Severin, ex-Agent 0006', name: 'Marcus Severin', at: { col: 21, row: 14 }, folder: 'court', color: NAMED, dmNote: 'At the emperor’s right hand. His effects (time device, jammer) are in a GM-layer chest on the Imperial Gardens map.' },
        { npc: 'Julia Drusilla', at: { col: 27, row: 14 }, folder: 'court', color: NAMED },
        ...row('Roman Senator', 'Dozing Senator', 4, 16, 22, { folder: 'senators', color: SENATE }, 5),
        ...row('Roman Citizen', 'Banquet Guest', 4, 16, 27, { folder: 'guests', color: CROWD, dmNote: 'In Hurdle 6 they back whichever candidate promises the most entertaining government.' }, 5),
        ...row('Praetorian Guard', 'Hall Guard', 2, 12, 12, { folder: 'guards', color: GUARD }, 24),
      ],
      chests: [
        {
          name: 'Campaign Supplies', description: 'Delivered by Flavia’s people before anyone asked.', at: { col: 34, row: 30 }, hidden: true,
          items: [
            { name: '“Incitatus for Consul” Banner', description: 'Proudly sponsored by Flavia’s Finest Garum.', qty: 12, dmNote: 'Only exists if the Agents invented sponsorship in Hurdle 4.' },
            { name: 'Incitatus’s Candidacy Form', description: 'An official application for the consulship.', qty: 1, dmNote: 'Requires a signature rather than a hoofprint. Quintus certifies it once the Agents solve that.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'A Report on Improvements to Roman Sanitation',
          folder: 'handouts',
          body: [
            'PRESENTED BY THE EMPEROR, IN PERSON, IN FULL',
            '',
            'Part I: Drains — a survey of the Cloaca Maxima, by district, with gradients.',
            'Part II: Further drains.',
            'Part III: Public latrines per thousand citizens, compared across the last four reigns (favourably).',
            'Part IV: A proposed schedule for the rotation of sponge sticks.',
            'Part V: Projected reductions in fever, with a chart.',
            'Part VI: Questions. (There will be time for questions.)',
            '',
            'Guests are reminded that it is treason to leave before Part VI.',
          ].join('\n'),
          dmNotes: 'HURDLE 2. The Agents expected debauchery and got a public-health briefing. Severin and Julia have convinced Caligula his legacy should be infrastructure.\n\nTHE WAY IN: revive the old prediction that he had as much chance of becoming emperor as of riding a horse across the Bay of Baiae. Other routes: fabricate a prophecy; stage a play about Alexander; spread a rumour that Neptune thinks him a coward; tell him his achievements lack an opening ceremony.\n\nSUCCESS: he publicly announces he will cross the bay on horseback, if someone can show it is feasible.',
        },
        {
          title: 'The Baiae Prophecy',
          folder: 'handouts',
          body: '“Gaius has no more chance of becoming emperor than of riding a horse across the Bay of Baiae.”\n\n— attributed to the astrologer Thrasyllus, in the reign of Tiberius',
          dmNotes: 'Severin has spent months manufacturing favourable prophecies precisely so that Caligula would stop wanting to defy this one. Reviving it is the most effective lever in Hurdle 2.\n\n“Three miles? Across the sea? On a horse? ... How many people could watch?”',
        },
        {
          title: 'The Candidates',
          folder: 'handouts',
          body: [
            'INCITATUS — The People’s Candidate',
            'The beloved horse who conquered the sea. Has no political ambitions, policies or understanding of government.',
            'Strength: extraordinary public popularity. Weakness: is a horse.',
            '',
            'MARCUS SEVERIN — The Establishment Candidate',
            'Imperial physician and chief adviser. Intelligent, accomplished, charismatic and genuinely qualified to govern.',
            'Strength: months of political preparation and influential connections.',
            '',
            'LUCIUS EQUITIUS MAXIMUS — The Independent Candidate',
            'Incitatus’s stablemaster, caretaker and self-appointed spokesperson.',
            'Strength: years of experience managing an extremely demanding aristocrat. Weakness: cannot stop talking about horses.',
            '',
            'JULIA DRUSILLA — The Reluctant Candidate',
            'Put forward because somebody thought she should be.',
          ].join('\n'),
          dmNotes: 'HURDLE 6, Scene 1. Severin announces his candidacy; Julia reluctantly puts herself forward; Lucius nominates himself; the Agents nominate the horse. Caligula, entertained, declares all four will be considered.\n\nSeverin’s weakness (not on the handout): cannot emotionally handle losing to a horse.\n\nJULIA withdraws if persuaded she is more influential as a private adviser, given assurances about Incitatus’s welfare, or shown that she splits Severin’s support. She will not abandon her real goal.\n\nLUCIUS withdraws for a title: Chief Imperial Interpreter, Minister of Oats, Secretary of Equine Affairs, First Adviser to the Consul, Keeper of the Imperial Mane, Consular Chief of Staff.\n\nOTHER ROADS TO VICTORY: a horse consul would expose the Senate’s incompetence; a popular movement; a senator’s joke that gets out of hand; a legal loophole in the eligibility rules; proof of the supremacy of imperial authority; Incitatus “selects himself” in a ceremonial drawing.\n\nNOTE: the outline’s “Severin’s final intervention” is still unwritten.',
        },
        {
          title: '“Incitatus for Consul”',
          folder: 'handouts',
          body: 'INCITATUS FOR CONSUL\n\nProudly sponsored by Flavia’s Finest Garum.',
          dmNotes: 'Flavia commissioned hundreds of these if the Agents invented sponsorship in Hurdle 4. Let the table pick the slogan — roll or choose from the “Campaign Slogans” table.\n\nCAMPAIGN ACTIVITIES: a spontaneous parade; merchandise; a campaign anthem; a manifesto on the horse’s behalf; religious endorsements; persuading merchants; a glowing account of his military and naval record; a public appearance.',
        },
        {
          title: 'Application for the Consulship: Incitatus',
          folder: 'handouts',
          body: 'CANDIDATE: Incitatus\nOCCUPATION: Horse\nPRIOR OFFICE: None held\nMILITARY SERVICE: Carried the emperor across the sea\n\nSIGNATURE OF CANDIDATE: ______________________',
          dmNotes: 'The form requires a signature, not a hoofprint. Quintus wants to certify it and cannot until that is solved — and the paperwork must be immaculate.',
        },
        {
          title: 'Questions for the Candidates',
          folder: 'handouts',
          body: [
            '1. What is your position on taxation?',
            '2. What is your military experience?',
            '3. Have you ever accepted a bribe?',
            '4. What is your policy on corruption?',
            '5. What are your greatest achievements?',
            '6. What is your relationship with the emperor?',
            '7. Will you respect the Senate?',
          ].join('\n'),
          dmNotes: 'Naturally, Incitatus must participate. His advantages, in order: has never personally raised taxes; has carried the emperor into his greatest triumph; has no concept of money; cannot sign fraudulent documents; successfully crossed the sea; enjoys the emperor’s complete confidence; has never interrupted a senator’s speech.\n\nThe Agents act as campaign managers, speechwriters, translators. They can also arrange for the human candidates to embarrass themselves.\n\n“He cannot read!” — “Neither can half my army.” / “He cannot speak!” — “An improvement over most senators.” / “He is a HORSE!” — “Yes, Marcus. We have established that.”',
        },
      ],
      tables: [
        {
          name: 'Campaign Slogans',
          playersCanRoll: true,
          items: [
            'Stable Government.',
            'Four Legs. Zero Corruption.',
            'A Consul You Can Bet On.',
            'Putting Rome Back in the Saddle.',
            'Less Talking. More Trotting.',
            'A Proven Track Record.',
            'Rome Deserves a Thoroughbred.',
            'The Mane Candidate.',
          ],
        },
        {
          name: 'Titles for Lucius',
          playersCanRoll: true,
          items: [
            'Chief Imperial Interpreter',
            'Minister of Oats',
            'Secretary of Equine Affairs',
            'First Adviser to the Consul',
            'Keeper of the Imperial Mane',
            'Consular Chief of Staff',
          ],
        },
        {
          name: 'Questions for the Candidates',
          items: [
            'What is your position on taxation? (Incitatus has never personally raised taxes.)',
            'What is your military experience? (He carried the emperor into his greatest triumph.)',
            'Have you ever accepted a bribe? (He has no concept of money.)',
            'What is your policy on corruption? (He cannot sign fraudulent documents.)',
            'What are your greatest achievements? (He successfully crossed the sea.)',
            'What is your relationship with the emperor? (He enjoys his complete confidence.)',
            'Will you respect the Senate? (He has never interrupted a senator’s speech.)',
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Incitatus’s Estate',
      scene: false,
      grid: { cols: 70, rows: 50, hexSize: 30 },
      spawn: { col: 35, row: 46 },
      folders: [
        { key: 'handouts', name: 'Estate Handouts' },
        { key: 'guards', name: 'Stable Guards' },
        { key: 'staff', name: 'Attendants' },
      ],
      tokens: [
        { npc: 'Incitatus', at: { col: 35, row: 14 }, color: NAMED, size: 2, mountable: true, dmNote: 'In the marble stables. His Spirit d10 is what lures, omens and Persuasion roll against.' },
        { npc: 'Lucius Equitius Maximus', at: { col: 38, row: 16 }, color: NAMED, dmNote: 'Never more than a few paces from the horse. Any public appearance needs his approval.' },
        ...row('Imperial Stable Guard', 'Gate Guard', 2, 33, 42, { folder: 'guards', color: GUARD }, 4),
        ...row('Imperial Stable Guard', 'Stable Guard', 2, 30, 18, { folder: 'guards', color: GUARD }, 12),
        { npc: 'Imperial Stable Attendant', name: 'Groom', at: { col: 32, row: 12 }, folder: 'staff', color: STABLE },
        { npc: 'Imperial Stable Attendant', name: 'Lyre Player', at: { col: 40, row: 12 }, folder: 'staff', color: STABLE },
        { npc: 'Imperial Stable Attendant', name: 'Poetry Reader', at: { col: 42, row: 14 }, folder: 'staff', color: STABLE },
        { npc: 'Imperial Stable Attendant', name: 'Equine Massage Therapist', at: { col: 30, row: 14 }, folder: 'staff', color: STABLE, dmNote: 'On duty at the massage hour. Gossips about the horse’s favourite food.' },
      ],
      chests: [
        {
          name: 'Feed Store', description: 'Sacks stamped with a foreign merchant’s mark.', at: { col: 46, row: 18 },
          items: [
            { name: 'Imported Oats', description: 'Incitatus’s favourite food. Nothing else gets him out of a stall.', qty: 4, dmNote: 'The lure. Finding out this is his favourite is one of the six ways through Hurdle 3.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'Incitatus’s Daily Schedule',
          folder: 'handouts',
          body: [
            'THE SCHEDULE OF HIS EXCELLENCY',
            '',
            '8:00 — Imported breakfast',
            '9:00 — Grooming',
            '10:00 — Listening to poetry',
            '11:00 — Recreational grazing',
            'Noon — Nap',
            '2:00 — Massage',
            '3:00 — Second breakfast',
            '4:00 — Private contemplation',
            '',
            'No public appearance may be scheduled without the approval of L. Equitius Maximus.',
          ].join('\n'),
          dmNotes: 'HURDLE 3. Julia convinced Caligula the horse deserves a peaceful life. He is arguably the happiest creature in the Empire and has no interest in leaving.\n\nWAYS THROUGH: persuade Lucius the crossing raises the horse’s prestige; let a rival horse get more attention and provoke Caligula’s jealousy; find his favourite food and lure him; pose as renowned horse trainers; convince Caligula the horse lacks intellectual stimulation; stage a divine omen.\n\nRUNNING GAG: after every successful Persuasion roll, Lucius looks at the horse for approval. The horse does nothing. “He has reservations.” Roll on “Lucius Reads the Horse”.\n\nThe schedule tells a heist crew exactly when the stables are busiest and emptiest.',
        },
      ],
      tables: [
        {
          name: 'Lucius Reads the Horse',
          items: [
            '“He has reservations.”',
            '“He would like it noted that he was not consulted.”',
            '“He finds the proposal premature.”',
            '“He is thinking. Do not rush him.”',
            '“He has expressed reservations about the sea.”',
            '“He asks whether there will be refreshments.”',
            '“He is not opposed in principle.”',
            '“He approves. I would not have predicted it.”',
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Baiae: Harbor & Shipyard',
      scene: true,
      spawn: { col: 24, row: 36 },
      folders: [
        { key: 'handouts', name: 'Harbor Handouts' },
        { key: 'sailors', name: 'Merchant Sailors' },
        { key: 'laborers', name: 'Laborers' },
      ],
      tokens: [
        { npc: 'Flavia Maritima', at: { col: 18, row: 18 }, color: NAMED, dmNote: 'OBSTACLE: the ships. Presents an outrageously expensive estimate. Success: she agrees to provide the vessels.' },
        { npc: 'Pontius Maximus', at: { col: 30, row: 18 }, color: NAMED, dmNote: 'OBSTACLE: the engineering. Success: he produces a viable design and agrees to oversee construction.' },
        ...row('Merchant Sailor', 'Merchant Captain', 4, 12, 24, { folder: 'sailors', color: SAILOR, dmNote: 'OPTIONAL ENCOUNTER: merchant sailors refuse to cooperate.' }, 3),
        ...row('Roman Citizen', 'Laborer', 4, 28, 24, { folder: 'laborers', color: CROWD }, 3),
      ],
      chests: [
        {
          name: 'Pontius’s Worktable', description: 'Diagrams on every surface, including the table itself.', at: { col: 32, row: 16 },
          items: [
            { name: 'Pontius’s Scale Model', description: 'The floating bridge in miniature, every hull carved by hand.', qty: 1, dmNote: 'Complication 3 of the bridge project: he accidentally destroys it himself.' },
          ],
        },
        {
          name: 'Flavia’s Warehouse', description: 'Stacked to the rafters, every amphora stamped with her mark.', at: { col: 16, row: 16 },
          items: [
            { name: 'Amphora of Flavia’s Finest Garum', description: 'The fish sauce preferred by emperors.', qty: 20 },
            { name: 'Sponsorship Banner', description: '“THE IMPERIAL CROSSING — presented by Flavia’s Finest Garum.”', qty: 6, dmNote: 'Only exists once the Agents suggest sponsorship.' },
            { name: 'Incitatus Approved Oats', description: 'Flavia’s exclusive equine endorsement, in a branded sack.', qty: 6, dmNote: 'Requires the horse’s endorsement — which means Lucius’s.' },
          ],
        },
      ],
      handouts: [
        {
          title: 'Flavia’s Estimate',
          folder: 'handouts',
          body: [
            'MERCHANT ASSOCIATION OF THE BAY — ESTIMATE',
            '',
            'For: the hire of several hundred merchant vessels, for several days, to form a road for a horse.',
            'Loss of trade, per hull, per day: considerable.',
            'Disruption to commerce: total.',
            '',
            'TOTAL: outrageous. Payable in advance.',
            '',
            '— F. Maritima, President',
          ].join('\n'),
          dmNotes: 'She is not against the crossing; she refuses to lose money on it. Turn the cost into an opportunity: sell sponsorship rights; charge for premium viewing; hold a festival alongside; sell commemorative clay horses and miniature bridges; negotiate tax concessions; promise future imperial contracts; get Caligula to endorse her products.\n\nIF THEY SAY “SPONSORSHIP” she starts inventing: Official event sponsor — Flavia’s Finest Garum. Premium viewing platform — Imperial Gold Seating. Commemorative merchandise — Authentic Incitatus Collectibles. Food and drink — The Official Refreshments of Rome. Individual ship sponsorships — Sponsor a Piece of History. Exclusive horse endorsement — Incitatus Approved Oats.\n\n“What if we put the names of the businesses on the sides of the ships? People will see them while watching the emperor!”',
        },
        {
          title: 'Pontius’s Bridge Design',
          folder: 'handouts',
          body: 'A FLOATING ROAD ACROSS THE BAY OF BAIAE\nDesigned by PONTIUS MAXIMUS, Imperial Engineer\n\nMerchant hulls moored side by side, bow to stern, shore to shore. Lashed with flexible connections. Anchored against the swell. Decked in timber and covered with earth, to the width of a road.\n\n(The designer’s name to appear in letters visible from the opposite shore.)',
          dmNotes: 'His challenges, and the skills that answer them: aligning the ships (Boating, Athletics); flexible connections (Repair, Science); stabilizing against waves (Boating, Common Knowledge); a riding surface (Repair, Survival); coordinating hundreds of laborers (Persuasion, Intimidation); a ceremonial entrance (Performance, Academics).\n\nVos’s maritime experience and the helicopter firefighter’s operations experience both shine here. Pontius accepts advanced ideas as long as he gets the credit.',
        },
        {
          title: 'Lucius’s Recommendations',
          folder: 'handouts',
          body: [
            'A FEW MINOR RECOMMENDATIONS, ON BEHALF OF HIS EXCELLENCY',
            '(the scroll is six feet long)',
            '',
            'The wooden surface — “His Excellency prefers natural earth.”',
            'The width — “He requires adequate personal space.”',
            'The decorations — “Those colors clash with his ceremonial harness.”',
            'The musicians — “He dislikes excessive percussion.”',
            'The length — “Where will he take his afternoon refreshments?”',
            'The spectators — “Has anyone considered the psychological burden of celebrity?”',
            'The water — “He has expressed reservations about the sea.”',
            '',
            'The bridge must include at least one designated equine refreshment station.',
          ].join('\n'),
          dmNotes: 'OBSTACLE: the horse’s approval. Just when everything looks ready, Lucius arrives to inspect and is appalled that nobody consulted him.\n\nWAYS THROUGH: build a relaxation area halfway across; let him supervise the finishing touches; run a successful test crossing; luxurious decorations; convince him the whole project celebrates Incitatus rather than Caligula. Or have Caligula overrule him — at the cost of his support in Hurdle 6.\n\nCALLBACK: if they won him over in Hurdle 3 he arrives with helpful suggestions instead of objections.',
        },
        {
          title: 'The Imperial Crossing',
          folder: 'handouts',
          body: 'THE IMPERIAL CROSSING\n\nPresented by Flavia’s Finest Garum\n\nThe fish sauce preferred by emperors.',
          dmNotes: 'Show only if the Agents invent corporate sponsorship.\n\nHURDLE 4 CLOSES: hundreds of merchant vessels stretch across the water, decked and covered with earth. Banners advertise local businesses. Laborers raise ceremonial arches. Halfway across stands an unnecessarily luxurious equine refreshment station. Pontius admires his creation. Flavia counts her money. Quintus stamps the final authorization. Lucius inspects a bowl of imported oats. Severin looks like he has not slept in three days.\n\n“Marcus! Isn’t it magnificent?” — “It’s a road made of boats.” — “EXACTLY!”',
        },
      ],
      tables: [
        {
          name: 'Bridge Project Complications',
          items: [
            'Quintus discovers that one document was completed using the wrong color ink.',
            'Flavia demands exclusive rights to Incitatus’s likeness.',
            'Pontius accidentally destroys his own scale model.',
            'Lucius insists that the bridge needs carpeting.',
            'Severin produces a devastatingly reasonable financial report.',
            'Julia requests a live safety demonstration.',
            'Caligula announces that the bridge needs to be even more magnificent.',
            'Incitatus eats an important engineering document.',
          ],
        },
        {
          name: 'Lucius’s Objections',
          items: [
            'The wooden surface: “His Excellency prefers natural earth.”',
            'The width: “He requires adequate personal space.”',
            'The decorations: “Those colors clash with his ceremonial harness.”',
            'The musicians: “He dislikes excessive percussion.”',
            'The length: “Where will he take his afternoon refreshments?”',
            'The spectators: “Has anyone considered the psychological burden of celebrity?”',
            'The water: “He has expressed reservations about the sea.”',
          ],
        },
        {
          name: 'Flavia’s Branding',
          playersCanRoll: true,
          items: [
            'Official event sponsor: Flavia’s Finest Garum',
            'Premium viewing platform: Imperial Gold Seating',
            'Commemorative merchandise: Authentic Incitatus Collectibles',
            'Food and drink vendors: The Official Refreshments of Rome',
            'Individual ship sponsorships: Sponsor a Piece of History',
            'Exclusive horse endorsement: Incitatus Approved Oats',
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Baiae: The Bridge of Ships',
      scene: false,
      grid: { cols: 120, rows: 26, hexSize: 30 },
      spawn: { col: 6, row: 13 },
      folders: [
        { key: 'handouts', name: 'Crossing Handouts' },
        { key: 'crowd', name: 'Spectators' },
        { key: 'platform', name: 'Senators’ Platform' },
        { key: 'crew', name: 'Ship Captains' },
        { key: 'guards', name: 'Praetorians' },
      ],
      tokens: [
        ...row('Roman Citizen', 'Spectator', 6, 4, 4, { folder: 'crowd', color: CROWD }, 3),
        { npc: 'Roman Citizen', name: 'Souvenir Vendor', at: { col: 10, row: 20 }, folder: 'crowd', color: CROWD },
        { npc: 'Roman Citizen', name: 'Musician (First Ensemble)', at: { col: 14, row: 20 }, folder: 'crowd', color: CROWD },
        { npc: 'Roman Citizen', name: 'Musician (Second Ensemble)', at: { col: 18, row: 20 }, folder: 'crowd', color: CROWD, dmNote: 'Complication 3: two ensembles, two different imperial anthems.' },
        ...row('Roman Senator', 'Senator', 3, 24, 4, { folder: 'platform', color: SENATE }, 3),
        { npc: 'Roman Priest', name: 'Augur', at: { col: 30, row: 8 }, color: SENATE, dmNote: 'Complication 6: declares the weather an unfavourable omen. Othmar could reinterpret it.' },
        ...row('Merchant Sailor', 'Ship Captain', 3, 40, 10, { folder: 'crew', color: SAILOR, dmNote: 'Complication 4: one of them refuses to take part until his sponsorship banner is repositioned.' }, 20),
        ...row('Praetorian Guard', 'Escort', 2, 8, 12, { folder: 'guards', color: GUARD }, 2),
      ],
      chests: [
        {
          name: 'Equine Refreshment Station', description: 'Halfway across, and unnecessarily luxurious.', at: { col: 60, row: 13 },
          items: [
            { name: 'Incitatus Approved Oats', description: 'Flavia’s exclusive equine endorsement, in a branded sack.', qty: 3, dmNote: 'Lucius insisted on this station. Complication 7: the horse stops halfway to eat the ceremonial decorations instead.' },
          ],
        },
        {
          name: 'Imperial Dressing Tent', description: 'At the foot of the bridge, guarded.', at: { col: 4, row: 14 },
          items: [
            { name: 'Caligula’s Ceremonial Armor', description: 'Gilded parade armor.', qty: 1, dmNote: 'Complication 2: he decides it makes him look fat.' },
          ],
        },
        {
          name: 'Vendor’s Cart', description: 'Commemorative everything.', at: { col: 10, row: 21 },
          items: [
            { name: 'Commemorative Clay Horse', description: 'An Authentic Incitatus Collectible.', qty: 40 },
            { name: 'Miniature Bridge Souvenir', description: 'A row of tiny clay ships on a string.', qty: 25 },
          ],
        },
      ],
      handouts: [
        {
          title: 'Julia’s Offer',
          folder: 'handouts',
          body: '“You’ve built a three-mile bridge for a horse. I don’t know whether to be impressed or deeply concerned.”\n\nTHE COMPROMISE: Caligula crosses the bay aboard a ship, accompanied by Incitatus. The Agents leave Rome peacefully.',
          dmNotes: 'HURDLE 5. Julia approaches before the crossing. She does not threaten; she asks them to reconsider. They can accept, negotiate or refuse. If they refuse she tries to persuade Caligula to cancel on safety grounds.\n\nTHE DAY: thousands line the shore; vendors sell clay horses; senators fill expensive platforms; musicians perform “The Emperor Conquers Water”. Then it starts going wrong — roll on “Crossing Complications”. Each Agent can take a different problem: the firefighter runs a maritime rescue, Vos manages the ships, Othmar reinterprets omens, Boldo performs for the crowd.\n\nNeeds Ego Meter 7.\n\nSUCCESS: “I have conquered the sea! What else has nobody conquered?”',
        },
      ],
      tables: [
        {
          name: 'Crossing Complications',
          items: [
            'Incitatus refuses to step onto the first ship.',
            'Caligula decides his ceremonial armor makes him look fat.',
            'Two competing musical ensembles begin playing different imperial anthems.',
            'A merchant vessel’s captain refuses to participate until his sponsorship banner is repositioned.',
            'A section of the bridge becomes disconnected.',
            'A priest declares the weather an unfavorable omen.',
            'Incitatus stops halfway across to eat ceremonial decorations.',
            'Caligula suddenly asks whether the entire undertaking is actually rather ridiculous.',
          ],
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Senate Floor',
      scene: true,
      spawn: { col: 24, row: 36 },
      folders: [
        { key: 'handouts', name: 'Senate Handouts' },
        { key: 'senators', name: 'Senators' },
      ],
      tokens: [
        ...row('Roman Senator', 'Senator', 6, 14, 18, { folder: 'senators', color: SENATE }, 4),
      ],
      handouts: [
        {
          title: 'S.Y.S.T.E.M. Restoration Notice',
          folder: 'handouts',
          body: 'S.Y.S.T.E.M. — TIMELINE STATUS\n\nRome, 39 AD: RESTORED.\nIncitatus is recorded as consul-designate. The crossing of the Bay of Baiae is recorded.\n\nTIMELINE STABILITY: ___ %\n\nReturn to headquarters for decontamination.',
          dmNotes: 'EPILOGUE. The new consul-designate is led onto the Senate floor and defecates on it. S.Y.S.T.E.M. confirms restoration. Fill in the new stability figure before sharing.\n\nNeeds Ego Meter 9 for the announcement.',
        },
      ],
    },

    // ------------------------------------------------------------------
    {
      name: 'Rome: Imperial Gardens',
      scene: true,
      spawn: { col: 24, row: 34 },
      chests: [
        {
          name: 'Severin’s effects', description: '', at: { col: 26, row: 20 }, hidden: true,
          items: [
            { name: 'Stolen CSB Time Device', description: 'Bureau issue, serial number removed.', qty: 1, dmNote: 'His way in and his way out. This is evidence of time travel: it leaves Rome with the Agents or is destroyed. Whether he keeps it is the heart of the ending.' },
            { name: 'CSB Jammer', description: 'A palm-sized Bureau countermeasure unit.', qty: 1, dmNote: 'How he “remotely interferes with compatible CSB equipment”. No rule is written for it yet — rule it at the table.' },
          ],
        },
      ],
      handouts: [],
    },
  ],
};
