import type { ChromeGroupColor } from './types.js';

export const CHROME_GROUP_COLORS: readonly ChromeGroupColor[] = [
  'blue',
  'purple',
  'cyan',
  'orange',
  'red',
  'green',
  'pink',
  'yellow',
  'grey',
] as const;

export const CHROME_COLOR_LABELS: Record<ChromeGroupColor, string> = {
  blue: 'Azul',
  purple: 'Morado',
  cyan: 'Cian',
  orange: 'Naranja',
  red: 'Rojo',
  green: 'Verde',
  pink: 'Rosa',
  yellow: 'Amarillo',
  grey: 'Gris',
};

export const CHROME_COLOR_HEX: Record<ChromeGroupColor, { dot: string; bg: string; border: string; text: string }> = {
  blue: {
    dot: '#669DF6',
    bg: 'rgba(102, 157, 246, 0.14)',
    border: 'rgba(102, 157, 246, 0.30)',
    text: '#A8C7FA',
  },
  purple: {
    dot: '#C58AF9',
    bg: 'rgba(197, 138, 249, 0.14)',
    border: 'rgba(197, 138, 249, 0.30)',
    text: '#D7AEFB',
  },
  cyan: {
    dot: '#78D9EC',
    bg: 'rgba(120, 217, 236, 0.14)',
    border: 'rgba(120, 217, 236, 0.30)',
    text: '#A1E4F2',
  },
  orange: {
    dot: '#FCAD70',
    bg: 'rgba(252, 173, 112, 0.14)',
    border: 'rgba(252, 173, 112, 0.30)',
    text: '#FDC69C',
  },
  red: {
    dot: '#F28B82',
    bg: 'rgba(242, 139, 130, 0.14)',
    border: 'rgba(242, 139, 130, 0.30)',
    text: '#F6AEA9',
  },
  green: {
    dot: '#81C995',
    bg: 'rgba(129, 201, 149, 0.14)',
    border: 'rgba(129, 201, 149, 0.30)',
    text: '#A8DAB5',
  },
  pink: {
    dot: '#FF8BCB',
    bg: 'rgba(255, 139, 203, 0.14)',
    border: 'rgba(255, 139, 203, 0.30)',
    text: '#FBA9D6',
  },
  yellow: {
    dot: '#FDD663',
    bg: 'rgba(253, 214, 99, 0.14)',
    border: 'rgba(253, 214, 99, 0.30)',
    text: '#FDE293',
  },
  grey: {
    dot: '#BDC1C6',
    bg: 'rgba(189, 193, 198, 0.14)',
    border: 'rgba(189, 193, 198, 0.28)',
    text: '#D2D5D9',
  },
};

export function createColorAllocator(initialUsedColors: Iterable<ChromeGroupColor> = []): (preferred?: ChromeGroupColor) => ChromeGroupColor {
  const used = new Set<ChromeGroupColor>(initialUsedColors);
  let fallbackCursor = 0;

  return (preferred?: ChromeGroupColor): ChromeGroupColor => {
    if (preferred && !used.has(preferred)) {
      used.add(preferred);
      return preferred;
    }

    for (const candidate of CHROME_GROUP_COLORS) {
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }

    // All 9 native colors are currently in use; cycle cleanly while still honoring preferred if provided.
    if (preferred) {
      return preferred;
    }
    const chosen = CHROME_GROUP_COLORS[fallbackCursor % CHROME_GROUP_COLORS.length] ?? 'blue';
    fallbackCursor += 1;
    return chosen;
  };
}
