'use strict';
// The articles of Help & Guides (help.ts), grouped like the main menu. Every page, car section and main tab has one,
// found through `here`; tests/help.test.cts checks that none is missing. Name buttons exactly as they read on screen.
/** One article. The text is our own HTML, never anything a user typed. */
interface HelpArticle {
  id: string;
  title: string;
  /** The "In plain words" line. */
  note: string;
  body: string;
  /** Extra search words. */
  words?: string;
  /** Ids of related articles. */
  related?: string[];
  /** Where this is the article for what is on screen: a page name, 'Car: <section>' or '<page>: <tab>'. */
  here?: string[];
  /** The page its Open button goes to, and a tab or section there. */
  open?: [page: string, tab?: string];
}
interface HelpGroup {
  id: string;
  title: string;
  /** The line on its tile. */
  words: string;
  topics: HelpArticle[];
}
const HelpArticles = (() => {
  const steps = (...items: string[]) => `<ol class="help-howto">${items.map(i => `<li>${i}</li>`).join('')}</ol>`,
    list = (...items: string[]) => `<ul class="help-list">${items.map(i => `<li>${i}</li>`).join('')}</ul>`,
    tip = (text: string) => `<p class="help-tip">${text}</p>`;

  const start: HelpArticle[] = [
    {
      id: 'first-collection',
      title: 'Your first collection',
      note: 'A name is enough to add a car. Photos, parts and specifications can come later, or never.',
      words: 'start begin new quick tour guide',
      related: ['manage', 'photos', 'display', 'stock-take', 'backups'],
      body:
        steps(
          '<b>Add a car.</b> Choose <b>Add car</b> on the Overview or in the Garage, or press Ctrl+N, and type its name.',
          '<b>Give it a photo.</b> Drop a picture from Explorer on the car, or open the car and use <b>Photos &amp; documents › Add photo</b>.',
          '<b>See it on display.</b> Open <b>Garage › Display</b>.',
          '<b>Count your parts.</b> While your stock is empty, <b>Parts</b> offers a stock-take to count what is in your drawers.',
          '<b>Write down the work.</b> On a car, <b>Record work</b> keeps what you did and can remind you when it is due again.'
        ) +
        '<h4>Good to know</h4>' +
        list(
          'Every change is saved straight away. There is no save button for the collection itself.',
          'Paddock works offline. Your collection stays on this computer unless you turn on sharing.',
          'Already have a list in Excel? Use <b>Import &amp; Export › Import car spreadsheet</b>.'
        )
    },
    {
      id: 'overview',
      title: 'Overview',
      note: 'The first page: the car you changed last, how big your collection is, what is on the workbench and what it is all worth.',
      words: 'home dashboard value worth spent money chart activity welcome',
      here: ['Overview'],
      open: ['Overview'],
      related: ['manage', 'workshop', 'settings-look', 'identity'],
      body:
        list(
          '<b>The four figures</b> (cars, owned part types, open jobs, service reminders) are buttons. Each opens its page.',
          '<b>On the workbench</b> shows your open workshop jobs.',
          '<b>Recent activity</b> and <b>Recently changed</b> take you back to what you were doing.',
          '<b>Customise welcome</b> changes the three lines of the welcome banner.'
        ) +
        '<h4>Collection value</h4>' +
        list(
          '<b>Worth now</b> uses each car\'s valuation, or what you paid when there is none.',
          '<b>Spent on cars</b> adds up purchase prices per year. Sold cars still count. Wishlist cars do not.',
          'Each currency has its own total. Paddock never converts money.',
          '<b>Show as a table</b> gives the same figures as numbers.'
        )
    },
    {
      id: 'search',
      title: 'Search and shortcuts',
      note: 'Ctrl+K finds cars, parts, jobs, manuals, pages and commands from anywhere.',
      words: 'find keyboard palette keys quick alt ctrl',
      related: ['manage', 'parts'],
      body:
        list(
          '<b>Ctrl+K</b> or <b>/</b> searches everything. Type words in any order; accents do not matter.',
          '<b>F1</b> opens help for the page you are on, and closes it again.',
          '<b>Ctrl+F</b> goes to the search box of this page.',
          '<b>Ctrl+N</b> adds a car.',
          '<b>Ctrl+,</b> opens Settings.',
          '<b>Alt+1</b> to <b>Alt+9</b> open the pages in the menu, in order.',
          '<b>?</b> lists the shortcuts.',
          '<b>Esc</b> closes a window, a menu or the help drawer.'
        ) + '<p>On a Mac, use ⌘ instead of Ctrl and ⌥ instead of Alt.</p>'
    },
    {
      id: 'review',
      title: 'Review',
      note: 'The inbox. Things from outside wait here until you approve them, so nothing changes your collection behind your back.',
      words: 'inbox approve incoming proposal merge duplicate dealership results',
      here: ['Review'],
      open: ['Review'],
      related: ['exchange', 'dealership', 'spreadsheet', 'maintenance'],
      body:
        '<p>Open it with the <b>Review</b> button at the top right. The number on it is how many things are waiting.</p>' +
        list(
          '<b>Timing collection</b>: cars and settings that come from SlotForge Timing.',
          '<b>Incoming cars</b>: cars from a Paddock file or another computer. Choose which fields to take.',
          '<b>Workshop jobs</b> and <b>Maintenance</b>: what is planned and what is due.',
          '<b>Spreadsheet imports</b>: imports you have not finished yet.',
          '<b>Car merges</b>: two records of the same car, joined into one after you approve.',
          '<b>Historical imports</b> and <b>Race results</b>: racing history waiting for your check.'
        ) +
        tip('An incoming value never replaces yours by itself. Fields you leave unticked stay as they are.')
    }
  ];

  const garage: HelpArticle[] = [
    {
      id: 'display',
      title: 'Display: the showroom',
      note: 'Your cars as a showroom: a big cover photo with one car in the spotlight, and the whole collection below.',
      words: 'showroom cover spotlight presentation slideshow full screen favourites groups shelf',
      here: ['Showroom'],
      open: ['Showroom'],
      related: ['manage', 'photos', 'real-history', 'logos'],
      body:
        list(
          '<b>Cover options</b> chooses which car is in the spotlight, and whether it changes.',
          '<b>Presentation</b> runs a slideshow of all cars, a group, a use or your favourites.',
          '<b>Full screen</b> hides everything but the showroom.',
          'The <b>star</b> on a card marks a favourite.',
          'Click a car to see its photos large.'
        ) +
        '<h4>In the photo viewer</h4>' +
        list('<b>Arrow keys</b>: previous and next car.', '<b>P</b> or the space bar: pause and play.', '<b>Esc</b>: close.') +
        '<h4>Groups</h4><p><b>New group</b> puts cars together under a name, such as Le Mans or Group C, in the order you like. Choose it under <b>Group</b> to show only those cars.</p>'
    },
    {
      id: 'manage',
      title: 'Manage: search and edit cars',
      note: 'The same cars as a working list: search, sort, filter, select several and edit them together.',
      words: 'cars list gallery table filter sort select bulk edit columns saved view archive delete print compare',
      here: ['Cars'],
      open: ['Cars'],
      related: ['wishlist', 'car-page', 'logos', 'exchange', 'names-lists'],
      body:
        list(
          '<b>Add car</b> (or Ctrl+N) adds one. Only the name is needed.',
          '<b>Display</b> and <b>Manage</b> are two views of one Garage. Your search comes along when you switch.',
          '<b>Filters</b> narrows the list by use and shows archived cars.',
          '<b>Gallery</b> shows photos, <b>Table</b> shows columns.',
          'The <b>⋯</b> on a card archives or deletes the car.'
        ) +
        '<h4>Several cars at once</h4>' +
        steps(
          'Tick the cars, or use <b>Select</b> to take the page or all results (up to 1,000).',
          'Choose <b>Edit selected…</b>, <b>Export selected</b> or <b>Compare…</b> in the bar that appears.',
          'Check the list of changes, then confirm.'
        ) +
        '<h4>View options</h4><p>Choose the columns of the table, save a view you use often, and open <b>Print / PDF</b>.</p>'
    },
    {
      id: 'wishlist',
      title: 'Wishlist',
      note: 'Cars you would like to own. They stay out of your collection, the showroom and Timing until you buy them.',
      words: 'want buy purchase plan price',
      here: ['Cars: Wishlist'],
      open: ['Cars', 'Wishlist'],
      related: ['manage', 'shopping'],
      body:
        list(
          'Add a car on the <b>Wishlist</b> tab, with photos, specifications and a price.',
          'When you have bought it, open the car and choose <b>Mark purchased</b>. The same record moves to My Cars, with its photos and setups.',
          'Wishlist cars do not count in the collection value.'
        )
    },
    {
      id: 'logos',
      title: 'Car brand logos',
      note: 'Add a logo once for a car brand, and every car of that brand shows it.',
      words: 'logo brand marque mercedes svg transparent picture',
      related: ['car-page', 'names-lists', 'display'],
      body:
        '<p>The logo belongs to the <b>Brand / marque</b> of a car (Mercedes), not to the slotcar maker (NSR).</p>' +
        steps(
          'Open a car and choose <b>Add logo</b> in the brand card under its name.',
          'Choose, drop or paste a file: SVG, PNG, WebP or JPG.',
          'Pick the background. The preview shows the logo on a dark and a light theme.',
          'Choose <b>Save logo</b>.'
        ) +
        list(
          '<b>See-through</b> takes a plain background away. Tick <b>Also clear the background colour inside the logo</b> for the holes in rings and letters.',
          '<b>White plate</b> puts the logo on a small white disc.',
          'You find all logos under <b>Names &amp; lists</b>, field <b>Marque</b>.'
        )
    }
  ];

  const car: HelpArticle[] = [
    {
      id: 'car-page',
      title: 'A car\'s own page',
      note: 'Everything about one car. The sections are down the left, the big photo and the main figures are in the middle.',
      words: 'profile overview more duplicate archive delete merge rebuild export send',
      here: ['Car: Overview'],
      related: ['identity', 'technical', 'setups', 'maintenance', 'car-performance', 'photos'],
      body:
        list(
          '<b>Record work</b> writes down maintenance or a change you made.',
          '<b>Edit details</b> opens all fields of the car.',
          '<b>Record to beat</b>, <b>Odometer</b> and <b>Service</b> fill themselves from races and recorded work.',
          '<b>Choose fields</b> on the Car details card sets which details show there.'
        ) +
        '<h4>The More menu</h4>' +
        list(
          '<b>Add setup…</b> and <b>Compare…</b>: keep how the car is now, or put it beside another car.',
          '<b>Start a rebuild…</b>: turn the car into a linked new one; its history stays.',
          '<b>Archive car</b>: hide it. Nothing is deleted, and you can restore it.',
          '<b>Duplicate</b> and <b>Merge duplicate car…</b>: a second copy, or two records joined into one.',
          '<b>Export this car</b> and <b>Print / PDF…</b>: a file to share, or a sheet on paper.'
        )
    },
    {
      id: 'identity',
      title: 'Identity & ownership',
      note: 'What the car is, where it lives and what you paid for it.',
      words: 'reference serial livery owner location purchase price value loan borrower condition packaging',
      here: ['Car: Identity & ownership'],
      related: ['names-lists', 'logos', 'overview'],
      body:
        '<p>Choose <b>Edit details</b> to fill these in. Every field except the name may stay empty.</p>' +
        list(
          '<b>Manufacturer</b> is the slotcar maker, such as Slot.it. <b>Marque</b> is the real car\'s brand, such as Porsche.',
          '<b>Reference</b> is the product code on the box. Research and parts lists use it to find the exact car.',
          'Lent a car out? Fill in <b>Borrower</b> and <b>Return due</b>.',
          'Prices and private notes are left out when you export a car.'
        ) +
        tip('Values you type become suggestions for the next car. Fix a spelling for all cars at once in <b>Names &amp; lists</b>.')
    },
    {
      id: 'technical',
      title: 'Technical & parts',
      note: 'The specifications of the car as it is now, and the parts from your stock that are fitted to it.',
      words: 'specification motor gear tyres install fit factory reference research ai template',
      here: ['Car: Technical & parts'],
      related: ['parts', 'setups', 'catalogue'],
      body:
        list(
          '<b>Edit specifications</b> types them in by hand.',
          '<b>Install part</b> fits a part from your stock. Paddock takes it out of the free stock and fills in the matching specification.',
          '<b>Use Factory specifications…</b> copies the values the car left the factory with.'
        ) +
        '<h4>Research this slotcar</h4>' +
        steps(
          'Fill in the manufacturer and the exact product reference.',
          '<b>Download slotcar template</b> and give it to your own AI.',
          '<b>Import slotcar research…</b> and tick the suggestions you trust.'
        ) +
        '<p>Factory values stay apart from your own changes. Paddock has no AI of its own and sends nothing anywhere.</p>'
    },
    {
      id: 'real-history',
      title: 'Real Car History',
      note: 'The story of the full-size car your slotcar is a model of: the team, the drivers, the race and how it finished.',
      words: 'team driver race event year result livery source webpage research',
      here: ['Car: Real Car History'],
      related: ['display', 'photos'],
      body:
        list(
          '<b>Edit history</b> fills it in by hand.',
          '<b>Read webpage…</b> looks for labelled facts on a page you give it. You choose what to keep.',
          '<b>Download research template</b> and <b>Import research JSON…</b> let your own AI do the looking up.',
          '<b>Add reference photograph</b> keeps pictures of the real car apart from your slotcar photos.'
        ) + '<p>The showroom shows this story beside the cover photo.</p>'
    },
    {
      id: 'setups',
      title: 'Setups',
      note: 'A setup is a snapshot of how the car is put together, so you can go back to it or compare it later.',
      words: 'configuration snapshot compare apply club rules suggestion',
      here: ['Car: Setups'],
      related: ['technical', 'car-performance', 'workshop'],
      body:
        steps(
          'Choose <b>Add setup</b> and give it a name, such as Club night, 25 July.',
          'Change the car as you like.',
          'Come back to compare the setup with the car as it is now, or with another setup.'
        ) +
        list(
          'Applying a setup first shows what you need from stock, and what moves from another car.',
          'You can make a setup the goal of a workshop job and work towards it step by step.'
        )
    },
    {
      id: 'maintenance',
      title: 'Maintenance and reminders',
      note: 'Write down what you did, and let Paddock tell you when it is due again, by date or by laps.',
      words: 'service record work journal laps due braids oil reminder',
      here: ['Car: Maintenance'],
      related: ['workshop', 'car-performance'],
      body:
        steps(
          'Choose <b>Record work</b> and say what you did.',
          'For a reminder, give a next date, a number of laps, or both. Whichever comes first makes it due.',
          'Do the same task again later, and the count starts over.'
        ) +
        list(
          'Laps raced in SlotForge Timing count by themselves, from the start of the day of the work.',
          'Due work shows in the Workshop, in Review and on the car\'s page.'
        )
    },
    {
      id: 'car-performance',
      title: 'Performance',
      note: 'How fast the car has been: races from SlotForge Timing, and the tests you write down yourself.',
      words: 'lap time record pace lane test consistency compare race timing grid pit wall',
      here: ['Car: Performance'],
      related: ['setups', 'timing', 'maintenance'],
      body:
        list(
          'Choose a <b>Track</b> and <b>Lane</b> to look at one at a time. Lap times of different tracks say little about each other.',
          'Click a dot in the chart or a row in the <b>Session log</b> to see one race.',
          'The <b>Lane matrix</b> has the best measured lap per track and lane.',
          '<b>Compare pace…</b> puts two sessions side by side, with what was different about the cars.',
          '<b>Record test</b> writes down a test you timed yourself, in the <b>Bench log</b>.'
        ) +
        tip('Laps that are invalid or through the pits never set a record. Each race says which app recorded it, Timing or Grid.')
    },
    {
      id: 'photos',
      title: 'Photos & documents',
      note: 'Pictures of your car, and papers that belong to it.',
      words: 'picture image drop main photo gallery framing focus document manual receipt pdf portal phone',
      here: ['Car: Photos & documents'],
      related: ['display', 'portal', 'manuals'],
      body:
        list(
          'Drop pictures from Explorer on a car card or on the car\'s page. The first one becomes the main photo.',
          '<b>Add photo</b> adds to the gallery. <b>Make main</b> puts that photo on the card and in the showroom; the old main photo stays as one of the others.',
          '<b>Replace</b> swaps the main photo for a new file, and <b>Remove…</b> deletes a photo. Remove the main one, and the next photo takes over.',
          '<b>Fit</b> shows the whole photo at the top of the car\'s page, <b>Fill</b> fills the frame.',
          '<b>Attach document</b> keeps a manual, receipt or setup sheet with the car, up to 20 MB.'
        ) +
        '<p>Paddock keeps your original pictures. Documents go into backups, but never into a car you export.</p>' +
        tip('Photos on your phone? Send them with <b>Connections › Paddock Portal</b>.')
    },
    {
      id: 'history',
      title: 'History',
      note: 'Everything that happened to this car, newest first.',
      words: 'log changes timeline journal',
      here: ['Car: History'],
      related: ['maintenance', 'car-page'],
      body:
        '<p>Paddock writes this itself: when the car was added, edited, serviced, tested, given a setup or fitted with a part.</p><p>Renaming something in <b>Names &amp; lists</b> does not rewrite history. Old entries keep the words of that day.</p>'
    }
  ];

  const parts: HelpArticle[] = [
    {
      id: 'parts',
      title: 'Parts cabinet',
      note: 'Your parts, in drawers by kind. The number on a drawer is how many free pieces you have.',
      words: 'stock inventory drawer tyre motor gear quantity used spares reserved fitted location catalogue',
      here: ['Parts'],
      open: ['Parts'],
      related: ['stock-take', 'assemblies', 'shopping', 'technical', 'catalogue'],
      body:
        list(
          '<b>My stock</b> has the parts you own. <b>Catalogue</b> has every part Paddock knows, also those you do not own.',
          'Open a drawer, then click a part to see where it is, how many are free and where they are fitted.',
          '<b>Add parts</b> adds a part that is not listed.',
          '<b>Add to my stock</b> adds pieces you bought, <b>Install on car</b> fits one, and <b>Add to shopping list</b> puts it on a list.'
        ) +
        '<h4>What the counts mean</h4>' +
        list(
          '<b>Available</b>: free to use.',
          '<b>Fitted / reserved</b>: on a car, or in an assembly.',
          'A part you take off a car comes back as a used spare.'
        )
    },
    {
      id: 'stock-take',
      title: 'Stock-take',
      note: 'The quick way to start: go through your drawers and give every part you have a number.',
      words: 'count drawers empty start quantity',
      here: ['Parts: Stock-take'],
      related: ['parts', 'catalogue'],
      body:
        '<p>Parts offers this while your stock is empty.</p>' +
        steps(
          'Choose a drawer at the left.',
          'Use <b>+</b> and <b>−</b> to count the parts you have. Search by name, maker or reference.',
          'Save at the bottom. All counted parts go into your stock together.'
        ) +
        tip('No parts listed? Import a ready-made parts list first, under <b>Import &amp; Export</b>.')
    },
    {
      id: 'assemblies',
      title: 'Assemblies',
      note: 'Parts joined into one unit, such as a rear axle with wheels and gear, that you fit or swap in one go.',
      words: 'unit axle set build dismantle transfer component',
      here: ['Parts: Assemblies'],
      open: ['Parts', 'Assemblies'],
      related: ['parts', 'build'],
      body:
        list(
          '<b>Build assembly</b> takes the parts from your stock and keeps them together.',
          '<b>Install on car…</b> fits the whole unit, and <b>Transfer…</b> moves it to another car.',
          '<b>Replace component…</b> swaps one part and keeps the history.',
          '<b>Dismantle…</b> takes it apart again; the parts go back to stock.'
        )
    },
    {
      id: 'shopping',
      title: 'Shopping List',
      note: 'What you still have to buy, for yourself, for a job or for a build.',
      words: 'buy order list done receive purchase supplier price quantity',
      here: ['Shopping List'],
      open: ['Shopping List'],
      related: ['parts', 'workshop', 'build'],
      body:
        steps(
          'Search under <b>Find a Part</b> and choose <b>Add</b>, or use <b>Add item</b> for anything else.',
          'Tick it off when you have it.',
          'Choose whether the parts go into your stock. A tick alone does not add them.'
        ) +
        list(
          '<b>All Items</b> puts every list together, grouped by job.',
          '<b>New list</b> makes your own list, for a shop or a race day.',
          'The <b>⋯</b> on a line has the quantity, moving to another list, stock history and delete.'
        ) +
        '<p>Buying a part does not fit it to a car. That is a separate step, on the car or in the job.</p>'
    }
  ];

  const work: HelpArticle[] = [
    {
      id: 'build',
      title: 'Build from Scratch',
      note: 'Plan a car part by part on the drawing. Paddock shows what you have, what you must buy and what the gearing does.',
      words: 'plan diagram gearing ratio top speed torque draft rebuild chassis',
      here: ['Build from Scratch'],
      open: ['Build from Scratch'],
      related: ['parts', 'shopping', 'assemblies', 'setups'],
      body:
        steps(
          'Click a part on the drawing or on the build sheet, and choose what goes there.',
          '<b>Save plan</b> keeps the build and starts a shopping list for what is missing.',
          'When you have the parts, name the car and choose <b>Review &amp; save to Cars</b>.'
        ) +
        list(
          'Green means from stock, amber means to buy.',
          'A draft takes nothing out of your stock. That happens when you save it to Cars.',
          '<b>Numbers</b> works out gear ratio, top speed and axle speed. They are ideal figures without losses, good for comparing.',
          '<b>Rebuild a car…</b> starts from a car you already have.'
        ) +
        tip('Paddock does not know whether parts fit each other. Check that yourself.')
    },
    {
      id: 'workshop',
      title: 'Workshop: the pit lane',
      note: 'Each open job is a box with the car in it. Service that is coming up waits at the pit entry.',
      words: 'job jobs box service reminder category checklist waiting parts priority complete cancel',
      here: ['Workshop', 'Workshop: Jobs', 'Workshop: Job'],
      open: ['Workshop', 'Jobs'],
      related: ['maintenance', 'supplies', 'manuals', 'shopping', 'setups'],
      body:
        steps(
          'Choose <b>New workshop job</b>, pick the car and say what you want to do.',
          'Open the box to add steps, photos and parts to buy.',
          'Choose <b>Complete job…</b> when you are done. It goes into the car\'s history.'
        ) +
        list(
          'An amber box is <b>waiting for parts</b>.',
          '<b>Pit entry</b> lists service that is coming up. <b>Bring in for this</b> starts a job for it.',
          '<b>Pit exit</b> shows recent work.',
          'Leave a job whenever you like; everything stays as it is.'
        ) +
        '<p>Already did the work? Skip the job and use <b>Record work</b> on the car.</p>'
    },
    {
      id: 'supplies',
      title: 'Workshop supplies',
      note: 'Your tools, and the oil, glue and tyre dressing that run out.',
      words: 'tool consumable oil glue amount toolbox',
      here: ['Workshop: Workshop supplies'],
      open: ['Workshop', 'Workshop supplies'],
      related: ['workshop', 'shopping'],
      body:
        list(
          '<b>Add toolbox item</b> adds a tool or a consumable, with a photo if you like.',
          '<b>Update amount</b> changes how much is left of a consumable.',
          '<b>Archive…</b> hides something you no longer have.'
        )
    },
    {
      id: 'manuals',
      title: 'Manuals and Part Guides',
      note: 'Exploded views, part-number sheets and catalogues in one place, linked to a car or not.',
      words: 'pdf guide sheet exploded view document',
      here: ['Workshop: Manuals and Part Guides'],
      open: ['Workshop', 'Manuals and Part Guides'],
      related: ['photos', 'workshop'],
      body:
        list(
          '<b>Add guide</b> takes a PDF or a picture, up to 20 MB.',
          'Click a guide to open it in your normal PDF or picture app. Changes you make there are not saved in Paddock.',
          'Ctrl+K finds guides by name too.'
        )
    },
    {
      id: 'names-lists',
      title: 'Names & lists',
      note: 'The words you use over and over: makers, scales, tracks, drivers. Fix a spelling here once, for every car.',
      words: 'library choices rename merge spelling duplicate option catalogue',
      here: ['Library', 'Library: Choices'],
      open: ['Library'],
      related: ['catalogue-table', 'custom-fields', 'logos'],
      body:
        steps(
          'Choose the <b>Field</b>, such as Maker.',
          'Click a value to rename it. Give it the name of another value to merge the two.',
          'Check which cars change, then confirm.'
        ) + '<p>Old history keeps the old spelling. With the field <b>Marque</b>, each brand also has its logo here.</p>'
    },
    {
      id: 'catalogue-table',
      title: 'Parts catalogue',
      note: 'Every part Paddock knows, in one table you can edit, whether you own it or not.',
      words: 'library products table reference delete entries',
      here: ['Library: Parts catalogue'],
      open: ['Library', 'Parts catalogue'],
      related: ['parts', 'catalogue'],
      body:
        list(
          'Filter by maker and kind, and edit an entry.',
          '<b>Add catalogue entry</b> adds a product. It starts at zero owned.',
          'Tick entries and choose <b>Review deletion…</b> to remove them. Parts you own or have used are kept.'
        )
    },
    {
      id: 'custom-fields',
      title: 'Custom fields',
      note: 'A field of your own on every car, for what Paddock does not ask.',
      words: 'extra field text number date choice yes no notes',
      here: ['Library: Custom fields', 'Settings: Custom fields'],
      open: ['Library', 'Custom fields'],
      related: ['names-lists', 'identity'],
      body: '<p>Add a field for text, a choice, a number, a date, yes/no or notes, such as Pit box slot. It then shows when you edit a car, and you can use it as a column, to sort and in spreadsheets.</p>'
    }
  ];

  const sharing: HelpArticle[] = [
    {
      id: 'connections',
      title: 'Connections',
      note: 'Link Paddock to your other computers, or to your phone for photos.',
      words: 'network computer phone share laptop club',
      here: ['Connections'],
      open: ['Connections'],
      related: ['portal', 'dealership', 'timing'],
      body:
        list(
          '<b>Paddock Portal</b>: add cars and photos from your phone or tablet.',
          '<b>Dealership Mode</b>: one collection on several computers.',
          'SlotForge Timing on <b>this</b> computer needs nothing here. The two share one library by themselves.'
        ) + '<p>Both work on your own network only, not over the internet. Both are off until you turn them on.</p>'
    },
    {
      id: 'portal',
      title: 'Paddock Portal: your phone',
      note: 'Take a picture of a car with your phone and it is in Paddock.',
      words: 'phone tablet qr code camera photo upload',
      open: ['Connections'],
      related: ['photos', 'connections'],
      body:
        steps(
          'Go to <b>Connections › Paddock Portal</b> and choose <b>Turn on</b>.',
          'Scan the QR code with your phone, on the same network.',
          'Add a new car with its photo, or choose <b>Existing Car</b> and send up to five photos.',
          'Turn the Portal off when you are done.'
        )
    },
    {
      id: 'dealership',
      title: 'Dealership Mode: several computers',
      note: 'One computer holds the official collection. The others keep a copy and send their changes to it.',
      words: 'dealer club password copy approve host join second computer',
      open: ['Connections'],
      related: ['connections', 'review', 'backups'],
      body:
        steps(
          'On the main computer choose <b>Enable Dealership Mode…</b> and set a password.',
          'On another computer choose <b>Connect to a dealership…</b> and type the address and the password.',
          'Work as usual. Everyday changes go straight through; big ones, such as new cars, wait in <b>Review</b> on the main computer.'
        ) +
        tip('The password gives the <b>whole</b> collection, with private notes and prices. Use it only between computers you trust.')
    },
    {
      id: 'timing',
      title: 'SlotForge Timing and Grid',
      note: 'Cars come from Paddock, races from Timing or Grid. On one computer they share the same library.',
      words: 'race lap results shared library digital telemetry',
      related: ['car-performance', 'library-file', 'connections'],
      body:
        list(
          'A car you add in Paddock is there in Timing, and the other way round. The other app does not have to be open.',
          'Races show on the car under <b>Performance</b>, each with the app that recorded it.',
          'A race keeps the setup the car had that day, even when you change the car later.',
          'Timing on <b>another</b> computer connects with the Dealership address and password.'
        )
    },
    {
      id: 'exchange',
      title: 'Import & Export',
      note: 'Bring cars and product lists in, and take cars out to share with someone.',
      words: 'json file share send car transfer timing export',
      here: ['Import & Export'],
      open: ['Import & Export'],
      related: ['spreadsheet', 'catalogue', 'backups', 'review'],
      body:
        list(
          '<b>Import car spreadsheet</b>: Excel or CSV.',
          '<b>Import cars</b>: a Paddock car file or a Timing export. You check every car in Review first.',
          '<b>Export cars</b>: tick cars and save them as a file for another Paddock, or for Timing.',
          '<b>Standard catalogue</b> and <b>Illustrated catalogue</b>: product lists and product pictures.'
        ) +
        tip('An exported file is for sharing, not a backup: it leaves out private notes, prices and workshop records. For a full copy, use <b>Settings › Backups</b>.')
    },
    {
      id: 'spreadsheet',
      title: 'Importing a spreadsheet',
      note: 'Turn your Excel or CSV list into cars, and check every row before it is saved.',
      words: 'excel csv xlsx columns import table',
      open: ['Import & Export'],
      related: ['exchange', 'review'],
      body:
        steps(
          'Choose <b>Choose CSV / XLSX</b> under Import &amp; Export.',
          'Match each column to a field. Paddock suggests the likely ones.',
          'Go through the rows. Possible duplicates are marked.',
          'Save the rows you want.'
        ) + '<p>An empty cell never wipes a value you already have. Stopped halfway? Go on under <b>Review › Spreadsheet imports</b>.</p>'
    },
    {
      id: 'catalogue',
      title: 'Product lists and pictures',
      note: 'Fill the catalogue with a maker\'s products, from a ready-made list or with your own AI.',
      words: 'parts list manufacturer nsr slot.it import kit template ai picture request',
      open: ['Import & Export'],
      related: ['parts', 'catalogue-table', 'stock-take'],
      body:
        '<h4>Ready-made lists</h4><p>Lists for 15 makers come with every release of Paddock, as a separate download. Unpack it, then choose <b>Import catalogue files…</b>.</p><h4>Your own list</h4>' +
        steps(
          '<b>Download research templates</b> and give them to your AI with the maker\'s website.',
          '<b>Import catalogue files…</b> and check the products.',
          'New products start at zero owned, so your stock does not change.'
        ) +
        '<h4>Pictures</h4><p><b>Create picture request</b> asks your AI for pictures of products you already have. A picture changes only when you choose it.</p>'
    }
  ];

  const settings: HelpArticle[] = [
    {
      id: 'backups',
      title: 'Backups',
      note: 'Paddock makes a complete copy by itself. Put it on another drive, and a broken disk costs you nothing.',
      words: 'safe restore copy automatic schedule folder drive lost recover missed',
      here: ['Settings', 'Settings: Backups'],
      open: ['Settings', 'Backups'],
      related: ['library-file', 'exchange'],
      body:
        '<p><b>Is my data safe?</b> at the top of Settings answers in one look. Amber means something needs you.</p>' +
        list(
          '<b>Back up now</b> makes a copy straight away.',
          '<b>Change schedule…</b> sets how often, and how many to keep.',
          '<b>Choose folder…</b> puts the copies on another drive. That is the most useful thing you can do here.',
          '<b>Save a backup as…</b> makes one wherever you like, for example to move to a new computer.'
        ) +
        '<h4>Putting a backup back</h4><p><b>Restore a backup…</b> replaces your collection with the one in the file. Paddock checks the file and keeps your present collection as a recovery copy first.</p>'
    },
    {
      id: 'library-file',
      title: 'Library file and storage',
      note: 'Your whole collection is one file. You can see where it is, how big it is, and move it.',
      words: 'database sqlite move folder disk space size revision timing',
      here: ['Settings: Library file', 'Settings: Storage'],
      open: ['Settings', 'Library file'],
      related: ['backups', 'timing'],
      body:
        list(
          '<b>Move library…</b> puts it in another folder, such as on a second drive. Paddock restarts to do it, and Timing follows by itself.',
          'Move it only this way. Do not move or rename the file yourself.',
          '<b>Storage</b> shows how much room the collection and its photos take.'
        )
    },
    {
      id: 'updates',
      title: 'Updates',
      note: 'Paddock tells you when there is a new version. It never installs anything by itself.',
      words: 'version new download install check',
      here: ['Settings: Updates'],
      open: ['Settings', 'Updates'],
      related: ['backups'],
      body:
        '<p>A notice in the top bar has <b>Download</b>, which opens the download page, and <b>Not now</b>. <b>Check now</b> looks straight away.</p><p>Close Paddock before you run the new installer. Your collection, photos and settings stay.</p>'
    },
    {
      id: 'settings-look',
      title: 'Theme, size and welcome',
      note: 'Choose the colours, make everything bigger or smaller, and write your own welcome.',
      words: 'appearance dark light colour text bigger zoom banner',
      here: ['Settings: Theme', 'Settings: Interface size', 'Settings: Welcome banner'],
      open: ['Settings', 'Theme'],
      related: ['overview'],
      body:
        list(
          '<b>Theme</b>: eight sets of colours, or your own.',
          '<b>Interface size</b>: from 80% to 200%, for this computer only.',
          '<b>Welcome banner</b>: the three lines on the Overview.'
        )
    },
    {
      id: 'settings-more',
      title: 'Saved views, background mode and reset',
      note: 'The settings you seldom need.',
      words: 'view background tray integration service reset start over empty delete everything',
      here: ['Settings: Saved views', 'Settings: Background mode', 'Settings: Integration services', 'Settings: Reset'],
      open: ['Settings', 'Background mode'],
      related: ['backups', 'manage', 'connections'],
      body:
        list(
          '<b>Saved views</b>: the views you saved in the Garage.',
          '<b>Background mode</b>: keeps Paddock running when you close the window, so other computers stay connected.',
          '<b>Integration services</b>: older ways of connecting. Leave these unless you already use them.',
          '<b>Reset</b>: starts an empty collection. You type RESET to confirm, and Paddock makes a full backup first. If the backup fails, nothing is reset.'
        )
    }
  ];

  const groups: HelpGroup[] = [
    { id: 'start', title: 'Getting started', words: 'Your first car, the Overview, search and Review', topics: start },
    { id: 'garage', title: 'Garage', words: 'Your cars on display and in a list', topics: garage },
    { id: 'car', title: 'A car\'s page', words: 'Details, parts, setups, races and photos', topics: car },
    { id: 'parts', title: 'Parts & shopping', words: 'What you have and what you still need', topics: parts },
    { id: 'work', title: 'Build & Workshop', words: 'Plans, jobs, manuals and your lists', topics: work },
    { id: 'sharing', title: 'Sharing & files', words: 'Phone, other computers, Timing and files', topics: sharing },
    { id: 'settings', title: 'Settings', words: 'Backups, the library file and how it looks', topics: settings }
  ];

  const all = groups.flatMap(g => g.topics.map(t => ({ ...t, group: g }))),
    byHere = new Map(all.flatMap(t => (t.here || []).map((h): [string, string] => [h, t.id])));
  /** The article for a place: the most exact of "page: tab" and "page". '' when there is none. */
  const at = (...places: string[]) => places.map(p => byHere.get(p)).find(Boolean) || '';

  const plain = (s: unknown) =>
      String(s ?? '')
        .replace(/<\/?b>/g, '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&[a-z#0-9]+;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    fold = (s: unknown) =>
      plain(s)
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim(),
    index = all.map(t => ({ t, title: fold(t.title), key: fold(`${t.title} ${t.note} ${t.words || ''} ${t.body} ${t.group.title}`) }));
  /** Articles with every word of the query: a match in the title first. */
  function search(query: string) {
    const q = fold(query),
      terms = q.split(' ').filter(Boolean);
    if (!terms.length) return [];
    return index
      .filter(x => terms.every(w => x.key.includes(w)))
      .map(x => ({ t: x.t, score: x.title === q ? 3 : x.title.includes(q) ? 2 : terms.some(w => x.title.includes(w)) ? 1 : 0 }))
      .sort((a, b) => b.score - a.score || a.t.title.localeCompare(b.t.title))
      .map(x => x.t);
  }
  return { groups, all, at, search, plain, fold };
})();
if (typeof module === 'object') module.exports = HelpArticles;
