(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.FactorySpecs = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';
  const present = (value: any) => typeof value === 'string' && value.trim() !== '';
  function preview(car: any, labels: any, installations: any[] = [], parts: any[] = []) {
    return Object.entries(labels).flatMap(([field, label]) => {
      const value = car.factory?.[field],
        current = car.technical?.[field] || '';
      if (!present(value) || value === current) return [];
      const returns = installations
        .filter(i => i.carId === car.id && !i.removed && i.field === field)
        .flatMap(i => {
          const name = parts.find(p => p.id === i.partId)?.name;
          return value === name
            ? []
            : [{ name: name || i.name || 'Installed part', quantity: i.quantity, assembly: !!i.assemblyId }];
        });
      return [{ field, label, value, current, returns, selected: !present(current) && !returns.length }];
    });
  }
  function patch(rows: any, fields: any) {
    if (!Array.isArray(fields) || !fields.length) throw Error('Select at least one Factory specification to apply.');
    const technical = {},
      stockOverrides = [];
    for (const field of new Set<any>(fields)) {
      const row = rows.find((r: any) => r.field === field);
      if (!row) throw Error('Invalid Factory specification selection.');
      (technical as any)[field] = row.value;
      if (row.returns.length) stockOverrides.push(field);
    }
    return { data: { technical }, ...(stockOverrides.length ? { stockOverrides } : {}) };
  }
  return { preview, patch };
});
