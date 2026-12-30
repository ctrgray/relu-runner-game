'use strict';
// The maths. A line is [nx, nz, b, s]. With u = nx*x + nz*z - b, the neuron outputs max(0, u), or a sigmoid of u if s is 1.
// Either way it is on where the player was heading.
const GRID = 9;                       // dots per side
const SIG = 8;                        // how steep a sigmoid is, on a floor that runs from -1 to 1
const PASS = [40, 70];                // a score turns yellow, then green, from these percentages
// Each game picks one function from each stage, mostly the curvier ones:
//   1: one or two bends, like a ridge or a tilted wave.   2: hills, bowls and saddles.   3: ups and downs, often in two directions.
// The simple ones have one plain idea each: a single bend, then corners, then waves and staircases in one direction.
const STAGES = [[2], [2, 2], [2, 2, 2]];   // the layers of each stage's net
const bump = (x, z, k) => Math.exp(-k * (x * x + z * z));   // a round hill
const LEVELS = [
  // hard: 1 = held back, since even a good player tends to score badly on it. Remove the mark to bring it into play
  // the simple ones, which turn up about half the time (SIMPLE in game.js)
  { id: 'valley', stage: 0, simple: 1, name: 'The Valley', emoji: '🏞️', formula: 'y = x²', f: x => x * x,
    best: [[[1, 0, 0.375], [-1, 0, 0.375]]] },
  { id: 'gully', stage: 0, simple: 1, name: 'The Gully', emoji: '🏜️', formula: 'y = (x + z)²', f: (x, z) => (x + z) ** 2,
    best: [[[0.7071, 0.7071, 0.441], [-0.7071, -0.7071, 0.441]]] },
  { id: 'fold', stage: 0, simple: 1, name: 'The Crease', emoji: '📄', formula: 'y = |x + z|', f: (x, z) => Math.abs(x + z),
    best: [[[0.7071, 0.7071, 0], [-0.7071, -0.7071, 0]]] },
  { id: 'arch', stage: 0, simple: 1, name: 'The Arch', emoji: '🌈', formula: 'y = cos(2x)', f: x => Math.cos(2 * x),
    best: [[[1, 0, -0.1879], [-1, 0, -0.3338]]] },
  { id: 'bridge', stage: 0, simple: 1, name: 'The Bridge', emoji: '🌉', formula: 'y = cos(1.5(x − z))', f: (x, z) => Math.cos(1.5 * (x - z)),
    best: [[[-0.7071, 0.7071, 0.2254], [0.7071, -0.7071, 0.2254]]] },
  { id: 'ridge', stage: 0, simple: 1, name: 'The Ridge', emoji: '⛰️', formula: 'y = exp(−4z²)', f: (x, z) => Math.exp(-4 * z * z),
    best: [[[0, 1, -0.4072, 1], [0, 1, 0.4072, 1]]] },
  { id: 'cliff', stage: 0, simple: 1, name: 'The Cliff', emoji: '🧗', formula: 'y = tanh(4z)', f: (x, z) => Math.tanh(4 * z),
    best: [[[-0.0075, 1, 0.0003, 1], [0.0011, 1, 0, 1]]] },
  { id: 'step', stage: 0, simple: 1, name: 'The Big Step', emoji: '👣', formula: 'y = sigmoid(6(x + z))', f: (x, z) => 1 / (1 + Math.exp(-6 * (x + z))),
    best: [[[0.7071, 0.7071, 0.0541, 1], [0.7071, 0.7071, 0.0718, 1]]] },
  { id: 'and', stage: 1, simple: 1, name: 'The Platform', emoji: '🏢', formula: 'y = 1 if x > 0 and z > 0', f: (x, z) => +(x > 0 && z > 0),
    best: [[[-1, 0, -0.25], [0, -1, -0.25]], [[-0.7071, -0.7071, -0.17], [-0.7071, -0.7071, -0.09]]] },
  { id: 'or', stage: 1, simple: 1, name: 'The Missing Corner', emoji: '🧩', formula: 'y = 1 if x > 0 or z > 0', f: (x, z) => +(x > 0 || z > 0),
    best: [[[1, 0, 0], [0, 1, 0]], [[-0.7071, -0.7071, -0.17], [-0.7071, -0.7071, -0.09]]] },
  { id: 'andnot', stage: 1, simple: 1, name: 'The Other Platform', emoji: '🏬', formula: 'y = 1 if x < 0 and z > 0', f: (x, z) => +(x < 0 && z > 0),
    best: [[[1, 0, -0.25], [0, -1, -0.25]], [[-0.7071, -0.7071, -0.17], [-0.7071, -0.7071, -0.09]]] },
  { id: 'xor', stage: 1, hard: 1, simple: 1, name: 'The Checkerboard', emoji: '🏁', formula: 'y = 1 if x > 0 xor z > 0', f: (x, z) => +((x > 0) !== (z > 0)),
    best: [[[0.9933, 0.1159, 0.1353, 1], [-0.1159, -0.9933, -0.1353, 1]], [[0.7062, 0.708, 0.9187, 1], [0.708, 0.7062, 0.4955, 1]]] },
  { id: 'slice', stage: 1, simple: 1, name: 'The Slice', emoji: '🍕', formula: 'y = 1 if x > |z|', f: (x, z) => +(x > Math.abs(z)),
    best: [[[-0.7071, 0.7071, -0.17], [-0.7071, -0.7071, -0.17]], [[-0.7071, -0.7071, -0.12], [-0.7071, -0.7071, -0.06]]] },
  { id: 'ramp', stage: 1, simple: 1, name: 'The Corner Ramp', emoji: '🛹', formula: 'y = max(0, min(x, z))', f: (x, z) => Math.max(0, Math.min(x, z)),
    best: [[[1, 0, 0], [0, 1, 0]], [[0.7071, -0.7071, 0], [1, 0, 0]]] },
  { id: 'prow', stage: 1, simple: 1, name: 'The Prow', emoji: '🚢', formula: 'y = max(0, x − |z|)', f: (x, z) => Math.max(0, x - Math.abs(z)),
    best: [[[0.7071, 0.7071, 0], [0.7071, -0.7071, 0]], [[0.7071, -0.7071, 0], [1, 0, 0]]] },
  { id: 'wave', stage: 2, simple: 1, name: 'The Wave', emoji: '🌊', formula: 'y = cos(4x)', f: x => Math.cos(4 * x),
    best: [[[-1, 0, 0.1374], [1, 0, 0.1348]], [[-0.7083, -0.7059, -0.6124], [-0.6362, -0.7715, -0.2327]], [[-0.9558, -0.2939, -0.3608], [0.9959, -0.0903, 0.1462]]] },
  { id: 'swell', stage: 2, simple: 1, hard: 1, name: 'The Swell', emoji: '🏄', formula: 'y = sin(4z)', f: (x, z) => Math.sin(4 * z),
    best: [[[0, 1, -0.2702], [0, -1, 0.5361]], [[-0.6838, -0.7297, -0.5342], [0.9594, 0.2819, 0.5592]], [[-0.8902, 0.4556, 0.027], [0.7851, 0.6194, 0.1317]]] },
  { id: 'ripple', stage: 2, simple: 1, hard: 1, name: 'The Ripple', emoji: '💧', formula: 'y = sin(3(x − z))', f: (x, z) => Math.sin(3 * (x - z)),
    best: [[[-0.7071, 0.7071, 0.4747], [0.7071, -0.7071, -0.2582]], [[0.7057, 0.7086, 0.5103], [-0.7008, -0.7133, -0.4899]], [[-0.9894, -0.1451, -0.3465], [-0.222, 0.975, 0.1295]]] },
  { id: 'stairs', stage: 2, simple: 1, name: 'The Stairs', emoji: '🪜', formula: 'y = ⌊1.5x⌋', f: x => Math.floor(1.5 * x),
    best: [[[-1, -0.0011, 0.5138], [1, 0, -0.2289]], [[0.6924, -0.7215, -0.1475], [-0.3833, 0.9236, 0.7289]], [[0, -1, -0.1838], [-0.9995, -0.0328, -0.2949]]] },
  { id: 'staircase', stage: 2, simple: 1, name: 'The Long Staircase', emoji: '🏛️', formula: 'y = ⌊2z⌋', f: (x, z) => Math.floor(2 * z),
    best: [[[-0.0011, 1, 0.7888], [0, -1, -0.5207]], [[0.8376, -0.5463, -0.5576], [0.7414, 0.671, 0.8521, 1]], [[-0.6121, -0.7908, -0.2517], [0.2828, -0.9592, 0.0071]]] },
  { id: 'cornerstairs', stage: 2, simple: 1, name: 'The Slanted Stairs', emoji: '👟', formula: 'y = ⌊x + z⌋', f: (x, z) => Math.floor(x + z),
    best: [[[-0.7064, -0.7078, 0.0863], [0.7064, 0.7078, 0.6311]], [[0.6397, -0.7686, -0.0581], [-0.8922, 0.4517, -0.5539]], [[-0.7995, 0.6007, 0.1929], [-0.8142, -0.5806, -0.4637]]] },
  // the curvier ones. Many have no perfect fit with this few neurons
  { id: 'shortwave', stage: 0, name: 'The Short Wave', emoji: '🐍', formula: 'y = sin(3x)', f: x => Math.sin(3 * x),
    best: [[[1, 0.0055, 0.0004, 1], [0.9999, 0.0163, -0.9958]]] },
  { id: 'surfhill', stage: 0, name: 'The Tilted Wave', emoji: '🏂', formula: 'y = sin(3x) + z/2', f: (x, z) => Math.sin(3 * x) + z / 2,
    best: [[[1, -0.0004, -0.0002, 1], [-0.9321, 0.3622, -1.2684]]] },
  { id: 'slantwave', stage: 0, name: 'The Slanted Wave', emoji: '🪁', formula: 'y = sin(2(x + z))', f: (x, z) => Math.sin(2 * (x + z)),
    best: [[[-0.7071, -0.7071, -1.3859], [-0.7071, -0.7071, 0.0002, 1]]] },
  { id: 'leanridge', stage: 0, name: 'The Leaning Ridge', emoji: '🐫', formula: 'y = exp(−4(x − z/2)²)', f: (x, z) => Math.exp(-4 * (x - z / 2) ** 2),
    best: [[[0.8942, -0.4477, 0.3508, 1], [-0.8942, 0.4477, 0.3508, 1]]] },
  { id: 'tent', stage: 0, name: 'The Open Tent', emoji: '⛺', formula: 'y = (z + 1)·cos(2x)', f: (x, z) => (z + 1) * Math.cos(2 * x),
    best: [[[-0.9596, -0.2812, 0.3043, 1], [-0.9596, 0.2812, -0.3043, 1]]] },
  { id: 'whale', stage: 0, name: 'The Whale', emoji: '🐋', formula: 'y = cos(2.5x + z)', f: (x, z) => Math.cos(2.5 * x + z),
    best: [[[0.9284, 0.3715, -0.5763, 1], [0.9284, 0.3715, 0.5763, 1]]] },
  { id: 'shoulder', stage: 0, name: 'The Shoulder', emoji: '🧥', formula: 'y = sin(2x) + cos(2z)', f: (x, z) => Math.sin(2 * x) + Math.cos(2 * z),
    best: [[[-0.564, 0.8258, -1.1368], [-0.0129, -0.9999, -0.0702]]] },
  { id: 'gutter', stage: 0, name: 'The Gutter', emoji: '🎳', formula: 'y = sin(2x) + z²', f: (x, z) => Math.sin(2 * x) + z * z,
    best: [[[0.6873, -0.7264, -1.1288], [0.0191, 0.9998, -0.0906]]] },
  { id: 'chute', stage: 0, name: 'The Chute', emoji: '🛝', formula: 'y = (x + z)² + x', f: (x, z) => (x + z) ** 2 + x,
    best: [[[-0.6456, -0.7637, -0.3748], [0.7876, 0.6162, -0.5365]]] },
  { id: 'wings', stage: 0, name: 'The Wings', emoji: '🦋', formula: 'y = exp(1.5xz)', f: (x, z) => Math.exp(1.5 * x * z),
    best: [[[-0.7071, -0.7071, 0.6354], [0.7071, 0.7071, 0.6354]]] },
  { id: 'bowl', stage: 1, hard: 1, name: 'The Bowl', emoji: '🥣', formula: 'y = x² + z²', f: (x, z) => x * x + z * z,
    best: [[[-0.8206, -0.5715, -0.6534], [0.585, 0.811, -0.6569]], [[0.7081, 0.7061, 0.9685], [-0.7155, -0.6986, -0.7984]]] },
  { id: 'cone', stage: 1, hard: 1, name: 'The Funnel', emoji: '🌪️', formula: 'y = √(x² + z²)', f: (x, z) => Math.hypot(x, z),
    best: [[[-0.688, -0.7257, -0.5066], [0.6011, 0.7991, -0.6333]], [[-0.7102, -0.704, -0.893], [-0.7073, -0.7069, -0.806]]] },
  { id: 'saddle', stage: 1, name: 'The Saddle', emoji: '🐎', formula: 'y = xz', f: (x, z) => x * z,
    best: [[[0.6667, 0.7454, -1.3838], [0.3193, -0.9476, -1.1561, 1]], [[-0.1967, 0.9805, 1.1295, 1], [0.9611, 0.2764, 1.5306]]] },
  { id: 'crisp', stage: 1, hard: 1, name: 'The Potato Crisp', emoji: '🥔', formula: 'y = x² − z²', f: (x, z) => x * x - z * z,
    best: [[[-0.704, 0.7102, 0.0591, 1], [-0.7041, -0.7101, 0.0593, 1]], [[0.7072, 0.707, 0.1175], [-0.7071, -0.7071, -0.7048]]] },
  { id: 'pillows', stage: 1, name: 'The Pillows', emoji: '🛏️', formula: 'y = sin(2x)·sin(2z)', f: (x, z) => Math.sin(2 * x) * Math.sin(2 * z),
    best: [[[-0.0245, 0.9997, -0.0316, 1], [0.9997, -0.0245, -0.0315, 1]], [[0.7071, 0.7071, 0.7079], [-0.7071, -0.7071, -0.7079]]] },
  { id: 'propeller', stage: 1, name: 'The Propeller', emoji: '🚁', formula: 'y = sin(3xz)', f: (x, z) => Math.sin(3 * x * z),
    best: [[[-0.0147, -0.9999, 0.0302, 1], [0.9999, 0.0147, 0.0305, 1]], [[0.7071, 0.7071, 0.7142], [-0.7067, -0.7076, -0.6981]]] },
  { id: 'hill', stage: 1, hard: 1, name: 'The Hill', emoji: '🌄', formula: 'y = hill at (0.4, 0.4)', f: (x, z) => bump(x - 0.4, z - 0.4, 3),
    best: [[[0.7392, -0.6735, -0.3038], [-0.9037, 0.4281, -0.6896]], [[-0.734, -0.6791, -0.7955], [-0.7143, -0.6999, -0.5622]]] },
  { id: 'banana', stage: 1, hard: 1, name: 'The Banana', emoji: '🍌', formula: 'y = exp(−4(x − z²)²)', f: (x, z) => Math.exp(-4 * (x - z * z) ** 2),
    best: [[[-0.6557, -0.755, 0.344, 1], [-0.5928, 0.8053, 0.426, 1]], [[-0.7423, -0.6701, -0.0366], [0.6885, 0.7252, 0.4858, 1]]] },
  { id: 'horseshoe', stage: 1, hard: 1, name: 'The Horseshoe', emoji: '🧲', formula: 'y = sin(2x + 2z²)', f: (x, z) => Math.sin(2 * x + 2 * z * z),
    best: [[[0.0045, 1, -0.0892], [0.6202, -0.7844, -1.2055]], [[0.8141, 0.5807, 1.3062, 1], [0.8096, 0.587, 0.9569, 1]]] },
  { id: 'flag', stage: 1, name: 'The Flag', emoji: '🚩', formula: 'y = z·sin(3x)', f: (x, z) => z * Math.sin(3 * x),
    best: [[[0.6082, 0.7938, -0.8994], [0.9999, -0.0173, 0.0066, 1]], [[-0.4272, 0.9042, 0.1162], [0.4142, -0.9102, -0.0178]]] },
  { id: 'whip', stage: 1, name: 'The Whip', emoji: '🤠', formula: 'y = exp(x)·sin(3z)', f: (x, z) => Math.exp(x) * Math.sin(3 * z),
    best: [[[-0.131, 0.9914, -0.6645], [-0.1309, -0.9914, -0.6646]], [[0.7208, 0.6932, 0.6512, 1], [-0.6933, -0.7206, -0.6512, 1]]] },
  { id: 'dunes', stage: 1, name: 'The Dunes', emoji: '🐪', formula: 'y = sin(3x) + cos(2z)', f: (x, z) => Math.sin(3 * x) + Math.cos(2 * z),
    best: [[[0.0258, -0.9997, -0.9738], [-1, 0.0045, -0.046, 1]], [[-0.8342, 0.5514, -0.5486], [0.8115, 0.5843, 1.0765]]] },
  { id: 'halfpipe', stage: 1, hard: 1, name: 'The Half-Pipe', emoji: '🛼', formula: 'y = x² + sin(3z)', f: (x, z) => x * x + Math.sin(3 * z),
    best: [[[-1, -0.0021, 0.982], [0.0198, 0.9998, -0.98]], [[-0.8933, 0.4495, -0.029], [-0.9563, -0.2923, -0.2897, 1]]] },
  { id: 'rollers', stage: 2, name: 'The Rollers', emoji: '🎢', formula: 'y = sin(5x)', f: x => Math.sin(5 * x),
    best: [[[1, 0, 0.801, 1], [-1, 0, -0.146]], [[-0.5442, -0.8389, -0.4116], [0.4702, 0.8825, 0.2796]], [[0.9734, 0.229, 0.1178], [-0.6137, -0.7895, -0.2876, 1]]] },
  { id: 'climb', stage: 2, hard: 1, name: 'The Rolling Climb', emoji: '🚵', formula: 'y = sin(4x) + z', f: (x, z) => Math.sin(4 * x) + z,
    best: [[[-1, 0.0075, -0.5416], [-0.9647, 0.2634, -1.2036]], [[0.9987, -0.0504, 0.242], [0.7228, -0.691, -0.6449]], [[-0.4958, -0.8684, -0.9667], [0.9995, -0.0325, 0.6]]] },
  { id: 'quickening', stage: 2, hard: 1, name: 'The Quickening', emoji: '🪗', formula: 'y = sin(3(x + 0.6)²)', f: x => Math.sin(3 * (x + 0.6) ** 2),
    best: [[[1, 0, -0.4075], [-1, 0, 0.7263]], [[0.8812, -0.4727, 0.4835], [-0.7983, -0.6023, -0.5199]], [[0.9978, 0.0666, 0.4035], [-0.9136, -0.4066, -0.4887]]] },
  { id: 'ramps', stage: 2, name: 'The Rolling Slope', emoji: '🎿', formula: 'y = cos(3(x + z)) + x − z', f: (x, z) => Math.cos(3 * (x + z)) + x - z,
    best: [[[0.9051, 0.4252, -1.0591], [-0.6937, -0.7203, -0.7733]], [[0.5652, 0.825, 0.8721], [0.0312, -0.9995, -1.4245]], [[-0.0375, -0.9993, -0.6506], [-0.9897, 0.1428, -0.8459]]] },
  { id: 'rainbow', stage: 2, name: 'The Corner Ripple', emoji: '📡', formula: 'y = cos(3√((x + 1)² + (z + 1)²))', f: (x, z) => Math.cos(3 * Math.hypot(x + 1, z + 1)),
    best: [[[0.9167, 0.3996, -1.1919], [-0.7082, 0.706, 0.0685]], [[-0.7432, -0.669, -0.531], [0.7824, 0.6228, 0.826]], [[-0.7159, -0.6982, -0.5729], [-0.0424, 0.9991, 0.5475]]] },
  { id: 'river', stage: 2, hard: 1, name: 'The River Bend', emoji: '🐟', formula: 'y = sin(3x + 2z²)', f: (x, z) => Math.sin(3 * x + 2 * z * z),
    best: [[[-0.7679, -0.6405, -1.2483], [0.012, -0.9999, -0.1651]], [[0.011, 0.9999, 0.7755], [0.7453, -0.6668, -1.0512]], [[0.4512, -0.8924, -1.664, 1], [-0.4483, 0.8939, 0.9735]]] },
  { id: 'snake', stage: 2, hard: 1, name: 'The Winding River', emoji: '🛶', formula: 'y = cos(3x + 2sin(2z))', f: (x, z) => Math.cos(3 * x + 2 * Math.sin(2 * z)),
    best: [[[-0.0156, -0.9999, 0.0065, 1], [0.9789, 0.2045, -1.1443]], [[0.6534, -0.757, -1.6201], [-0.7348, 0.6783, 1.0887]], [[-0.686, 0.7276, -1.0043, 1], [0.5633, 0.8262, 0.2537]]] },
  { id: 'rodeo', stage: 2, name: 'The Rodeo', emoji: '🐂', formula: 'y = xz + sin(3x)/2', f: (x, z) => x * z + Math.sin(3 * x) / 2,
    best: [[[-0.7929, 0.6093, -1.1782], [-0.9702, 0.2422, -0.4601]], [[0.4597, -0.8881, -1.1643], [0.9899, 0.1417, 1.4861]], [[0.9856, -0.1693, 0.916], [-0.9765, -0.2155, -1.1369]]] },
  { id: 'peakpit', stage: 2, hard: 1, name: 'The Peak and Pit', emoji: '🌋', formula: 'y = hill(0.4, 0.4) − hill(−0.4, −0.4)', f: (x, z) => bump(x - 0.4, z - 0.4, 3) - bump(x + 0.4, z + 0.4, 3),
    best: [[[-0.6358, -0.7719, -0.93], [0.795, 0.6067, -0.9339]], [[-0.701, -0.7131, -1.2298, 1], [0.9836, -0.1804, 0.7448, 1]], [[1, -0.0051, 0.3648, 1], [0.9997, -0.0237, 0.3554, 1]]] },
  { id: 'twopeaks', stage: 2, hard: 1, name: 'The Twin Peaks', emoji: '🗻', formula: 'y = hill(0.5, 0.5) + hill(−0.5, −0.5)', f: (x, z) => bump(x - 0.5, z - 0.5, 4) + bump(x + 0.5, z + 0.5, 4),
    best: [[[0.993, 0.1182, -0.129], [0.0689, -0.9976, -0.2494]], [[0.729, 0.6845, 0.4912], [-0.9532, 0.3024, -0.6522]], [[-0.6646, 0.7472, 0.4875], [-0.7624, -0.6471, -0.4329]]] },
  { id: 'fade', stage: 2, hard: 1, name: 'The Fading Wave', emoji: '🌫️', formula: 'y = cos(4x)·exp(−z²)', f: (x, z) => Math.cos(4 * x) * Math.exp(-z * z),
    best: [[[-0.9951, 0.0986, -0.0236], [0.9951, -0.0988, -0.0274]], [[0.7092, 0.705, 0.1304], [-0.7099, -0.7043, -0.3084, 1]], [[-0.9984, 0.0565, -0.56, 1], [0.9005, 0.4348, 0.3927]]] },
  { id: 'washboard', stage: 2, hard: 1, name: 'The Washboard', emoji: '🧺', formula: 'y = x² + cos(4z)', f: (x, z) => x * x + Math.cos(4 * z),
    best: [[[0.0064, 1, 0.0141, 1], [-0.9959, 0.0899, -1.0641]], [[-0.9735, -0.2287, -0.7711, 1], [-0.9873, 0.1586, -0.3802, 1]], [[0.6151, 0.7884, 0, 1], [0.5326, 0.8464, 1.287]]] },
  { id: 'eggbox', stage: 2, name: 'The Egg Box', emoji: '🥚', formula: 'y = sin(3x) + cos(3z)', f: (x, z) => Math.sin(3 * x) + Math.cos(3 * z),
    best: [[[-1, 0.0003, -0.2314], [0.0288, -0.9996, -0.8861]], [[-0.0472, -0.9989, -1.8553], [-0.9998, -0.0191, -0.4814]], [[-1, -0.0061, -1.0109], [0.6991, -0.715, -0.3183]]] },
  { id: 'swirl', stage: 2, hard: 1, name: 'The Swirl', emoji: '🌀', formula: 'y = sin(angle + 3·radius)', f: (x, z) => Math.sin(Math.atan2(z, x) + 3 * Math.hypot(x, z)),
    best: [[[0.8229, 0.5681, -0.0068, 1], [-0.3366, -0.9416, -1.1557]], [[0.7859, 0.6184, 0.1151], [-0.9989, -0.047, -0.0884]], [[-0.6951, -0.7189, -0.6893, 1], [-0.3524, 0.9359, -0.5835]]] },
  { id: 'surge', stage: 2, hard: 1, name: 'The Surge', emoji: '📈', formula: 'y = exp(x)·sin(4z)', f: (x, z) => Math.exp(x) * Math.sin(4 * z),
    best: [[[-0.0183, -0.9998, -0.4142], [0.0951, -0.9955, -1.0687]], [[-0.8626, 0.5059, -0.1121], [-0.5853, 0.8108, 0.6613]], [[0.4839, -0.8751, -0.0631], [-0.8632, 0.5048, -0.1599]]] },
  { id: 'quilt', stage: 2, hard: 1, name: 'The Quilt', emoji: '🧵', formula: 'y = sin(3x)·cos(2z)', f: (x, z) => Math.sin(3 * x) * Math.cos(2 * z),
    best: [[[-0.9892, 0.1462, -0.1128], [0.0934, 0.9956, -0.9567]], [[-0.1734, -0.9849, -2.0147], [-1, 0.0096, -0.2235]], [[0.1431, -0.9897, -0.2283], [0.142, -0.9899, 0.0277, 1]]] },
  { id: 'pinwheel', stage: 2, hard: 1, name: 'The Pinwheel', emoji: '🎡', formula: 'y = sin(4xz)', f: (x, z) => Math.sin(4 * x * z),
    best: [[[-0.3279, 0.9447, -0.7337], [0.8741, -0.4858, -0.5924]], [[-0.5613, -0.8276, -0.9661, 1], [0.7038, 0.7104, 0.6336]], [[-0.6657, -0.7462, -0.6786, 1], [0.6532, 0.7572, 0.5699, 1]]] },
];
for (const l of LEVELS) l.layers = STAGES[l.stage];
const fire = (lines, p, k = SIG) => lines.map(l => { const u = l[0] * p[0] + l[1] * p[1] - l[2]; return l[3] ? 1 / (1 + Math.exp(-k * u)) : Math.max(0, u); });
const scaleFor = H => { let m = 0.2; for (const h of H) for (const v of h) if (v > m) m = v; return 1.92 / m; };   // how much a layer's outputs are enlarged to fill the next floor
const gridDots = f => { const d = []; for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) { const x = -1 + 2 * i / (GRID - 1), z = -1 + 2 * j / (GRID - 1); d.push({ x, z, y: f(x, z) }); } return d; };

// Work out the floors under a stack of layers. Ls holds each layer's lines.
// Ks[i] is how much the floor under layer i is enlarged, and ks[i] is how steep its sigmoids are, so that they look equally steep on every floor.
function stack(dots, Ls) {
  const Ks = [1], ks = [SIG]; let H = dots.map(d => [d.x, d.z]);
  Ls.forEach((L, i) => { H = H.map(h => fire(L, h, ks[i])); Ks.push(scaleFor(H)); ks.push(SIG * Ks[i + 1]); });
  return { Ls, Ks, ks, H };
}
// Fit the output layer by least squares. Returns the weights, the loss (mean squared error) and the share of variance explained.
function solve(dots, Ls) {
  const { Ks, ks, H } = stack(dots, Ls);
  const k = Ls[Ls.length - 1].length, n = dots.length;
  const my = dots.reduce((a, d) => a + d.y, 0) / n, mh = H[0].map((_, j) => H.reduce((a, h) => a + h[j], 0) / n);
  const A = mh.map((_, i) => mh.map((_, j) => H.reduce((a, h) => a + (h[i] - mh[i]) * (h[j] - mh[j]), 0) / n + (i === j ? 1e-9 : 0)));
  const b = mh.map((_, i) => H.reduce((a, h, r) => a + (h[i] - mh[i]) * (dots[r].y - my), 0) / n);
  for (let i = 0; i < k; i++) for (let r = i + 1; r < k; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < k; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  const w = Array(k).fill(0); for (let i = k - 1; i >= 0; i--) { w[i] = b[i]; for (let c = i + 1; c < k; c++) w[i] -= A[i][c] * w[c]; w[i] /= A[i][i]; }
  const c = my - w.reduce((a, v, i) => a + v * mh[i], 0);
  let loss = 0, vary = 0; dots.forEach((d, r) => { loss += (w.reduce((a, v, i) => a + v * H[r][i], c) - d.y) ** 2 / n; vary += (d.y - my) ** 2 / n; });
  return { Ls, Ks, ks, w, c, loss, r2: 1 - loss / vary };
}
const through = (net, p, n = net.Ls.length) => { for (let i = 0; i < n; i++) p = fire(net.Ls[i], p, net.ks[i]); return p; };   // a point's position after n layers
const netAt = (net, x, z) => through(net, [x, z]).reduce((a, h, i) => a + h * net.w[i], net.c);
const scoreOf = (net, best) => Math.round(100 * Math.min(1, Math.max(0, net.r2 / best.r2)));
if (typeof module !== 'undefined') module.exports = { LEVELS, STAGES, SIG, gridDots, solve, netAt, fire, scoreOf };
