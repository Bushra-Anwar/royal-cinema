function rangeSeats(start, end) {
  const out = [];
  for (let i = start; i <= end; i++) out.push(String(i));
  return out;
}

const STANDARD_20_BLOCKS = [rangeSeats(1, 5), rangeSeats(6, 15), rangeSeats(16, 20)];
const SCREEN2_10_BLOCKS = [rangeSeats(1, 5), rangeSeats(6, 10)];

const SCREEN_LAYOUTS = {
  SCREEN_1: {
    id: 'SCREEN_1',
    name: 'Screen 1 — Dolby Atmos 7.1',
    shortName: 'Screen 1',
    sections: [
      {
        id: 'RECLINER',
        name: 'Recliner',
        rows: [
          { row: 'A', blocks: [rangeSeats(1, 24)] },
          { row: 'B', blocks: STANDARD_20_BLOCKS }
        ]
      },
      {
        id: 'GOLD',
        name: 'Gold',
        rows: ['C', 'D', 'E'].map(row => ({ row, blocks: STANDARD_20_BLOCKS }))
      },
      {
        id: 'SILVER',
        name: 'Silver',
        rows: ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P'].map(row => ({
          row,
          blocks: STANDARD_20_BLOCKS
        }))
      }
    ]
  },
  SCREEN_2: {
    id: 'SCREEN_2',
    name: 'Screen 2 — 4K Laser',
    shortName: 'Screen 2',
    sections: [
      {
        id: 'GOLD',
        name: 'Gold',
        rows: [
          { row: 'A', blocks: [rangeSeats(1, 12)] },
          ...['B', 'C', 'D', 'E', 'F', 'G'].map(row => ({ row, blocks: SCREEN2_10_BLOCKS }))
        ]
      },
      {
        id: 'SILVER',
        name: 'Silver',
        rows: ['H', 'I'].map(row => ({ row, blocks: SCREEN2_10_BLOCKS }))
      }
    ]
  }
};

function validateSeatInLayout({ screenId, section, row, seatNumber }) {
  const screen = SCREEN_LAYOUTS[String(screenId || '').toUpperCase()]
    || Object.values(SCREEN_LAYOUTS).find(s => s.name.toLowerCase() === String(screenId || '').toLowerCase());
  if (!screen) {
    return { ok: false, error: 'Invalid cinema screen selected.' };
  }
  const sec = screen.sections.find(
    s => s.id === String(section || '').toUpperCase() || s.name.toLowerCase() === String(section || '').toLowerCase()
  );
  if (!sec) {
    return { ok: false, error: `Section "${section}" does not exist in ${screen.name}.` };
  }
  const rowObj = sec.rows.find(r => r.row === String(row || '').toUpperCase().trim());
  if (!rowObj) {
    return { ok: false, error: `Row "${row}" does not exist in ${screen.name} — ${sec.name} Section.` };
  }
  const cleanSeatNum = String(seatNumber || '').replace(/^[A-Za-z]+/, '').trim();
  const allSeats = rowObj.blocks.flat();
  if (!allSeats.includes(cleanSeatNum)) {
    return { ok: false, error: `Seat "${seatNumber}" does not exist in ${screen.name} — ${sec.name} — Row ${rowObj.row}.` };
  }
  return {
    ok: true,
    screenId: screen.id,
    screenName: screen.name,
    section: sec.name,
    row: rowObj.row,
    seatNumber: cleanSeatNum,
    seatLabel: `${rowObj.row}${cleanSeatNum}`
  };
}

function getAllSeatsForScreen(screenId) {
  const screen = SCREEN_LAYOUTS[String(screenId || '').toUpperCase()];
  if (!screen) return [];
  const list = [];
  for (const sec of screen.sections) {
    for (const r of sec.rows) {
      for (const num of r.blocks.flat()) {
        list.push({
          screenId: screen.id,
          screenName: screen.name,
          section: sec.name,
          row: r.row,
          seatNumber: num,
          seatLabel: `${r.row}${num}`
        });
      }
    }
  }
  return list;
}

module.exports = {
  SCREEN_LAYOUTS,
  validateSeatInLayout,
  getAllSeatsForScreen
};
