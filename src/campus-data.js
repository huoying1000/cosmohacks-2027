// Synthetic "Example Campus". Every building, door, bridge, elevator and
// distance here is invented for demonstration. It does not describe any
// real campus.

const FLOOR_H = 58;
const LOWER_GROUND = 372; // y of lower-quad ground line in the section view
const UPPER_GROUND = LOWER_GROUND - FLOOR_H; // upper quad sits one storey higher

export const buildings = [
  { id: 'MH', name: 'Maple Hall', floors: 4, x: 40, w: 120, base: LOWER_GROUND },
  { id: 'SU', name: 'Willow Student Union', floors: 2, x: 215, w: 105, base: LOWER_GROUND },
  { id: 'SC', name: 'Cedar Science Center', floors: 5, x: 375, w: 150, base: LOWER_GROUND },
  { id: 'LB', name: 'Birch Library', floors: 4, x: 600, w: 120, base: LOWER_GROUND },
  { id: 'AR', name: 'Aspen Arts Building', floors: 3, x: 815, w: 125, base: UPPER_GROUND },
];

export const elevators = [
  { id: 'MH-E1', building: 'MH', name: 'Maple Hall elevator', floors: [1, 2, 3, 4], corridor: 20, shaft: 0.75 },
  { id: 'SC-E1', building: 'SC', name: 'Science main elevator', floors: [1, 2, 3, 4, 5], corridor: 15, shaft: 0.3 },
  { id: 'SC-E2', building: 'SC', name: 'Science east-wing elevator', floors: [1, 2, 3, 4, 5], corridor: 90, shaft: 0.88 },
  { id: 'LB-E1', building: 'LB', name: 'Library elevator', floors: [1, 2, 3, 4], corridor: 20, shaft: 0.25 },
  { id: 'AR-E1', building: 'AR', name: 'Arts elevator', floors: [1, 2, 3], corridor: 15, shaft: 0.8 },
];

// Outdoor junctions (x, y in the section view).
export const outdoor = [
  { id: 'OUT:L1', name: 'Lower Quad (west)', x: 187, y: LOWER_GROUND },
  { id: 'OUT:L2', name: 'Lower Quad (centre)', x: 348, y: LOWER_GROUND },
  { id: 'OUT:L3', name: 'Lower Quad (east)', x: 560, y: LOWER_GROUND },
  { id: 'OUT:U1', name: 'Upper Quad', x: 770, y: UPPER_GROUND },
];

// kind: entrance | path | ramp | stairs | skybridge
// stepFree: false marks anything with steps.
export const links = [
  { a: 'MH:1', b: 'OUT:L1', kind: 'entrance', meters: 15, label: 'Maple Hall east door (automatic)' },
  { a: 'SU:1', b: 'OUT:L1', kind: 'entrance', meters: 20, label: 'Student Union west door' },
  { a: 'SU:1', b: 'OUT:L2', kind: 'entrance', meters: 20, label: 'Student Union east door' },
  { a: 'SC:1', b: 'OUT:L2', kind: 'entrance', meters: 15, label: 'Science Center main door' },
  { a: 'SC:1', b: 'OUT:L3', kind: 'entrance', meters: 25, label: 'Science Center east door' },
  { a: 'LB:1', b: 'OUT:L3', kind: 'entrance', meters: 15, label: 'Library lower entrance' },
  { a: 'LB:2', b: 'OUT:U1', kind: 'entrance', meters: 20, label: 'Library upper-quad entrance' },
  { a: 'AR:1', b: 'OUT:U1', kind: 'entrance', meters: 25, label: 'Arts Building main door' },

  { a: 'OUT:L1', b: 'OUT:L2', kind: 'path', meters: 60, label: 'Lower Quad path' },
  { a: 'OUT:L2', b: 'OUT:L3', kind: 'path', meters: 70, label: 'Lower Quad path' },
  { a: 'OUT:L3', b: 'OUT:U1', kind: 'ramp', meters: 150, label: 'switchback ramp to the Upper Quad' },
  { a: 'OUT:L3', b: 'OUT:U1', kind: 'stairs', meters: 25, label: 'hill steps', stepFree: false },

  { a: 'MH:2', b: 'SU:2', kind: 'skybridge', meters: 40, label: 'Maple–Union bridge' },
  { a: 'SU:2', b: 'SC:2', kind: 'skybridge', meters: 35, label: 'Union–Science bridge' },
  { a: 'SC:3', b: 'LB:3', kind: 'skybridge', meters: 45, label: 'Science–Library bridge' },
  { a: 'SU:1', b: 'SU:2', kind: 'ramp', meters: 50, label: 'Student Union interior ramp' },
];

export const floorHeight = FLOOR_H;

export const scenarios = [
  { id: 'none', name: 'All elevators running', out: [] },
  { id: 'sc-main', name: 'Science main elevator out', out: ['SC-E1'] },
  { id: 'sc-both', name: 'Both Science elevators out', out: ['SC-E1', 'SC-E2'] },
  { id: 'arts', name: 'Arts elevator out', out: ['AR-E1'] },
];

export const defaults = {
  from: 'MH:3',
  to: 'SC:4',
  periodMin: 10,
  speed: 1.0, // metres per second; an adjustable example assumption
  wait: 45, // seconds of elevator wait; an adjustable example assumption
  out: ['SC-E1'],
};

export function floorY(building, floor) {
  return building.base - (floor - 1) * FLOOR_H - FLOOR_H / 2;
}

export const sampleSchedules = [
  { id: 'stem', name: 'STEM morning (4 classes)', legs: [
    {label: 'Physics lab', from: 'MH:3', to: 'SC:4', periodMin: 5},
    {label: 'Calculus', from: 'SC:4', to: 'LB:2', periodMin: 6},
    {label: 'Design studio', from: 'LB:2', to: 'AR:2', periodMin: 8},
    {label: 'Robotics', from: 'AR:2', to: 'SC:5', periodMin: 10},
  ] },
  { id: 'quad', name: 'Cross-quad day (3 classes)', legs: [
    {label: 'Writing', from: 'SU:1', to: 'LB:4', periodMin: 6},
    {label: 'Print studio', from: 'LB:4', to: 'AR:3', periodMin: 5},
    {label: 'Seminar', from: 'AR:3', to: 'MH:4', periodMin: 8},
  ] },
];

export const campus = { name:'Example Campus', sampleSchedules, buildings, elevators, outdoor, links, scenarios, defaults, floorHeight };
export default campus;
