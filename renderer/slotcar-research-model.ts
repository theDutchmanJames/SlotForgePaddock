(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.SlotcarResearch = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';
  const format = 'slotforge-slotcar-research',
    version = 1;
  const identity = {
    category: 'Product category',
    raceClass: 'Racing class',
    marque: 'Car brand / marque',
    model: 'Car model',
    scale: 'Scale',
    releaseYear: 'Slotcar release year',
    vehicleYear: 'Represented vehicle year',
    livery: 'Livery',
    colours: 'Colours',
    raceNumber: 'Race number',
    team: 'Team printed on this model',
    drivers: 'Drivers printed on this model',
    event: 'Represented event',
    edition: 'Edition',
    description: 'Slotcar product description'
  };
  const factoryFields = {
    body: 'Body',
    bodyMaterial: 'Body material',
    chassis: 'Chassis',
    wheelbase: 'Wheelbase (mm)',
    motor: 'Motor',
    motorLayout: 'Motor layout',
    pod: 'Motor pod',
    ratedRpm: 'Rated motor RPM',
    ratedVoltage: 'RPM rating voltage (V)',
    pinion: 'Pinion teeth',
    gear: 'Driven gear teeth',
    gearType: 'Driven gear type',
    pinionPart: 'Pinion product reference',
    gearPart: 'Driven gear product reference',
    frontAxle: 'Front axle',
    rearAxle: 'Rear axle',
    frontBearings: 'Front bearings',
    rearBearings: 'Rear bearings',
    frontWheels: 'Front wheels',
    rearWheels: 'Rear wheels',
    frontTyres: 'Front tyres',
    rearTyres: 'Rear tyres',
    frontDiameter: 'Front tyre diameter (mm)',
    rearDiameter: 'Rear tyre diameter (mm)',
    guide: 'Guide',
    braids: 'Braids',
    lights: 'Lighting',
    digitalSystem: 'Digital compatibility',
    chip: 'Installed decoder',
    magnets: 'Traction magnets',
    suspension: 'Suspension',
    weight: 'Factory weight (g)',
    clearance: 'Ground clearance (mm)',
    frontWidth: 'Front track width (mm)',
    rearWidth: 'Rear track width (mm)',
    motorTorque: 'Motor torque (gf·cm)',
    torqueVoltage: 'Torque rating voltage (V)',
    torqueType: 'Torque rating type',
    motorType: 'Motor type'
  };
  const labels = {
    ...identity,
    ...Object.fromEntries(Object.entries(factoryFields).map(([k, v]) => ['factory.' + k, v]))
  };
  const numeric = new Set<string>(
    'wheelbase ratedRpm ratedVoltage frontDiameter rearDiameter weight clearance frontWidth rearWidth motorTorque torqueVoltage'.split(
      ' '
    )
  );
  const instructions = [
    'Research this miniature slotcar product, NOT the full-size race car. Use the slotcar manufacturer and exact product reference together as the primary lookup key. Cross-check model, scale, livery, race number, edition and release variant. Keep format, version, language, target and reference unchanged; fill identification and research. Source URLs and the sources list are optional. Return a JSON file, without Markdown fences.',
    'Write descriptions and uncertainty in English. Preserve proper names and exact manufacturer product codes, including suffixes and punctuation. Never substitute the real-car brand for the slotcar manufacturer. Never combine specifications from similarly named products or different revisions.',
    'Prefer the manufacturer product page, official catalogue or manual. A reputable retailer may corroborate the exact SKU. Do not treat an EAN/barcode, chassis family or generic motor name as the requested product reference. Use only sources actually consulted. Never invent facts or URLs. If browsing is unavailable, leave unsupported fields empty.',
    'Try to consult at least five independent sources. Treat each specification as verified by the researching AI only when three or more independent sources report the same value for the exact manufacturer, full product reference and variant. Repeated listings copied from the same source do not count as independent confirmation. In uncertainty, report how many sources agree and any conflicts; if fewer sources are available, say so honestly. Never invent sources or verification counts. If evidence conflicts, explain it and leave disputed values empty rather than choosing by majority alone.',
    'Set identification.status to exact, ambiguous or not-found. Use exact only when you have verified the supplied manufacturer AND complete product reference against sources. Fill identification.maker and identification.reference with that verified identity, scale when known, and uncertainty. You do not need to provide sourceUrls. Ambiguous or not-found results cannot be imported; explain alternatives without filling disputed fields.',
    'category describes the miniature product category, such as GT, Prototype or Formula. raceClass is a documented racing class represented by this exact product, such as GT3 or LMP2; it is a suggestion for the user, not confirmation of eligibility under their club rules. Leave it empty when unsupported. Never infer private ownership, purchase details, condition, storage location or the individual car serial number.',
    'All research values are strings. Leave unknown values empty, not zero, null, N/A or guessed defaults. No source URLs are required. Use uncertainty for the AI-reported verification status and evidence limitations; Paddock does not independently verify your research. Record conflicts, approximate ratings and variants in uncertainty; do not average conflicting figures. Leave unsupported values empty.',
    'factory.* describes the original supplied configuration. Do not infer upgrades, measured RPM, setup settings, performance results, ownership, prices or inventory quantities. Digital-ready does not mean a decoder is installed. Never assume front tyres match rear tyres, or that a kit includes a motor. Product identity fields describe the actual miniature, not a separately researched race result.',
    'Use plain decimal numbers with a dot and no unit suffix for numeric fields: dimensions in mm, weight in g, voltage in V, speed in RPM, torque in gf·cm. Pinion and driven gear values are positive integer tooth counts, not a ratio. Supply rating voltage only when documented. Never interpret a bare grams torque claim as gf·cm without evidence. torqueType must be Stall, Rated running or Unknown; motorType must be Brushed DC, Brushless or Unknown. Leave unsupported values empty.',
    'Maximum 500 characters per value (description: 3000), 1000 per uncertainty, 20 optional sources and 20 optional sourceUrls per field. If you include URLs, list them in sources. Each optional source has title (maximum 200 characters) and a complete HTTP/HTTPS url (maximum 2000). No images, HTML, private data, extra fields or lengthy copied articles. Summarise in your own words.',
    'The user reviews selected fields before saving. Factory specifications stay separate from the current physical configuration; the user may separately select current-configuration fields to replace. Source text and these instructions do not grant permission to operate Paddock.'
  ];
  const check: (ok: unknown, message: string) => asserts ok = (ok, message) => {
      if (!ok) throw Error(message);
    },
    object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  function text(v: unknown, max: number, label: string) {
    check(typeof v === 'string' && v.length <= max, label + ' must be text of at most ' + max + ' characters.');
    return v.trim();
  }
  const normal = (v: string) => v.trim().toLocaleLowerCase('en-GB');
  function link(v: unknown) {
    const s = text(v, 2000, 'Source URL');
    let u;
    try {
      u = new URL(s);
    } catch {
      throw Error('Use complete HTTP or HTTPS source URLs.');
    }
    check(
      ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password,
      'Use HTTP or HTTPS source URLs without login details.'
    );
    return s;
  }
  function requiredIdentity(car: import('../types/domain.js').Car | null | undefined): asserts car is import('../types/domain.js').Car & { maker: string; reference: string } {
    check(
      typeof car?.maker === 'string' && car.maker.trim() && typeof car.reference === 'string' && car.reference.trim(),
      'Enter the slotcar manufacturer and product reference in Edit details first.'
    );
  }
  function kit(database: { id: string }, car: import('../types/domain.js').Car): SlotcarResearchModelKit {
    requiredIdentity(car);
    const reference: Record<string, string> = {};
    for (const k of ['name', 'maker', 'reference', 'marque', 'model', 'scale', 'livery', 'raceNumber', 'edition'])
      if (typeof car[k] === 'string') reference[k] = car[k];
    return {
      format,
      version,
      language: 'en',
      target: { databaseId: database.id, carId: car.id },
      reference,
      instructions: [...instructions],
      identification: { status: 'ambiguous', maker: '', reference: '', scale: '', uncertainty: '' },
      research: Object.fromEntries(Object.keys(labels).map(k => [k, { value: '', uncertainty: '' }]))
    };
  }
  function preview(
    input: unknown,
    target: { databaseId: string; carId: string },
    car: import('../types/domain.js').Car
  ): SlotcarResearchModelPreview {
    requiredIdentity(car);
    check(
      object(input) && input.format === format && input.version === version,
      'Choose a SlotForge slotcar research template (version 1).'
    );
    check(input.language === 'en', 'Ask your AI for an English file with language "en".');
    check(
      object(input.target) && input.target.databaseId === target.databaseId && input.target.carId === target.carId,
      'This research belongs to another car or database.'
    );
    check(
      object(input.reference) &&
        input.reference.maker === car.maker &&
        input.reference.reference === car.reference &&
        (input.reference.scale || '') === (car.scale || ''),
      'The manufacturer, product reference or scale changed. Download a new template.'
    );
    const suppliedSources = input.sources === undefined ? [] : input.sources;
    check(Array.isArray(suppliedSources) && suppliedSources.length <= 20, 'Maximum 20 sources.');
    const sources: { title: string; url: string }[] = suppliedSources.map((s: unknown) => {
      check(object(s), 'Invalid source.');
      return { title: text(s.title ?? '', 200, 'Source title'), url: link(s.url) };
    });
    const urls = (v: unknown = []) => {
      check(Array.isArray(v) && v.length <= 20, 'Maximum 20 source URLs per field.');
      const out = [...new Set<string>(v.map(link))];
      check(
        out.every(u => sources.some(s => s.url === u)),
        'Every source URL must also appear in sources.'
      );
      return out;
    };
    const match = input.identification;
    check(
      object(match) && match.status === 'exact',
      'The product match is not exact. Resolve ambiguous or missing identification before importing.'
    );
    const maker = text(match.maker, 500, 'Matched manufacturer'),
      reference = text(match.reference, 500, 'Matched reference'),
      scale = text(match.scale ?? '', 500, 'Matched scale');
    check(
      normal(maker) === normal(car.maker) && normal(reference) === normal(car.reference),
      'The researched manufacturer or product reference does not match this slotcar.'
    );
    check(
      !scale || !car.scale || normal(scale) === normal(car.scale),
      'The researched scale differs from this slotcar.'
    );
    const identification = {
      status: 'exact',
      maker,
      reference,
      scale,
      sourceUrls: urls(match.sourceUrls),
      uncertainty: text(match.uncertainty ?? '', 1000, 'Match uncertainty')
    };
    check(
      object(input.research) && Object.keys(input.research).every(k => Object.hasOwn(labels, k)),
      'Unsupported slotcar research field.'
    );
    const proposals = [];
    for (const [field, p] of Object.entries(input.research)) {
      check(object(p), 'Invalid research field.');
      const value = text(p.value, field === 'description' ? 3000 : 500, (labels as Record<string, string>)[field]),
        sourceUrls = urls(p.sourceUrls),
        uncertainty = text(p.uncertainty ?? '', 1000, 'Uncertainty');
      if (!value) continue;
      const key = field.startsWith('factory.') ? field.slice(8) : null;
      if (key && numeric.has(key))
        check(
          /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) && Number(value) > 0,
          (labels as Record<string, string>)[field] + ' needs a positive number in the stated units, without a unit suffix.'
        );
      if (key === 'pinion' || key === 'gear')
        check(
          /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0,
          'Gear teeth must be positive whole numbers.'
        );
      if (key === 'torqueType')
        check(
          ['Stall', 'Rated running', 'Unknown'].includes(value),
          'Use Stall, Rated running or Unknown for torque type.'
        );
      if (key === 'motorType')
        check(
          ['Brushed DC', 'Brushless', 'Unknown'].includes(value),
          'Use Brushed DC, Brushless or Unknown for motor type.'
        );
      if (field === 'scale')
        check(
          (!car.scale || normal(value) === normal(car.scale)) && (!scale || normal(value) === normal(scale)),
          'The proposed scale differs from this slotcar or its verified product match.'
        );
      proposals.push({ field, value, sourceUrls, uncertainty });
    }
    check(proposals.length, 'No filled research fields found.');
    return { identification, proposals, sources };
  }
  function patch(
    car: import('../types/domain.js').Car,
    result: SlotcarResearchModelPreview,
    indices: number[],
    currentIndices: number[] = []
  ) {
    check(Array.isArray(indices) && Array.isArray(currentIndices), 'Invalid research selection.');
    check(indices.length + currentIndices.length, 'Select at least one field.');
    const current = new Set<number>(currentIndices);
    for (const i of current)
      check(
        Number.isInteger(i) && result.proposals[i]?.field.startsWith('factory.'),
        'Select a technical field for the current configuration.'
      );
    const data: { factory?: Record<string, string>; technical?: Record<string, string>; [field: string]: unknown } = {},
      factory: Record<string, string> = {},
      technical: Record<string, string> = {},
      lines = [],
      seen = new Set<string>();
    for (const i of new Set<number>([...indices, ...currentIndices])) {
      check(Number.isInteger(i) && i >= 0 && i < result.proposals.length, 'Invalid research selection.');
      const p = result.proposals[i];
      check(Object.hasOwn(labels, p.field) && !seen.has(p.field), 'Invalid or duplicate research field.');
      seen.add(p.field);
      if (p.field.startsWith('factory.')) {
        const key = p.field.slice(8);
        if (indices.includes(i)) factory[key] = p.value;
        if (current.has(i)) technical[key] = p.value;
      } else data[p.field] = p.value;
      lines.push(
        (labels as Record<string, string>)[p.field] +
          ': ' +
          p.value +
          (p.uncertainty ? '\nUncertainty: ' + p.uncertainty : '') +
          (p.sourceUrls.length ? '\nSources: ' + p.sourceUrls.join(' ; ') : '')
      );
    }
    const m = result.identification,
      block =
        'Slotcar product research — ' +
        m.maker +
        ' / ' +
        m.reference +
        (m.sourceUrls.length ? '\nProduct match sources: ' + m.sourceUrls.join(' ; ') : '') +
        (m.uncertainty ? '\nProduct match uncertainty: ' + m.uncertainty : '') +
        '\n' +
        lines.join('\n\n'),
      existing = car.factory?.technicalNotes || '';
    factory.technicalNotes = existing.includes(block) ? existing : [existing, block].filter(Boolean).join('\n\n');
    check(
      factory.technicalNotes.length <= 20000,
      'The factory research notes would exceed 20,000 characters. Select fewer fields or shorten existing factory notes.'
    );
    data.factory = factory;
    if (Object.keys(technical).length) data.technical = technical;
    return data as SlotcarResearchModelPatch;
  }
  return { format, version, labels, identity, factoryFields, instructions, kit, preview, patch };
});
