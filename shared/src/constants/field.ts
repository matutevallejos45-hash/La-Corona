/** Configuración del campo. Las medidas están en metros. */
export interface FieldSettings {
  /** Largo (eje x, de arco a arco). */
  length: number;
  /** Ancho (eje y, de lateral a lateral). */
  width: number;
  /** Escala visual del campo en pantalla (1 = normal). */
  visualScale: number;
  lineColor: string;
  lineWidth: number;
  grassColor: string;
  stripes: boolean;
  showAreas: boolean;
  /** Tamaño por defecto de las fichas (radio en metros). */
  tokenRadius: number;
}

export const DEFAULT_FIELD: FieldSettings = {
  length: 105,
  width: 68,
  visualScale: 1,
  lineColor: '#f2f6ff',
  lineWidth: 0.18,
  grassColor: '#1d6b3a',
  stripes: true,
  showAreas: true,
  tokenRadius: 2.2,
};

export const FIELD_PRESETS: { id: string; label: string; length: number; width: number }[] = [
  { id: 'fifa', label: 'Estándar FIFA (105 × 68 m)', length: 105, width: 68 },
  { id: 'max', label: 'Máximo internacional (110 × 75 m)', length: 110, width: 75 },
  { id: 'min', label: 'Mínimo internacional (100 × 64 m)', length: 100, width: 64 },
  { id: 'f7', label: 'Fútbol 7 (65 × 45 m)', length: 65, width: 45 },
  { id: 'f5', label: 'Fútbol 5 (40 × 20 m)', length: 40, width: 20 },
];

export const FIELD_LIMITS = { minLength: 20, maxLength: 130, minWidth: 15, maxWidth: 100 };

/** Medidas reglamentarias de las marcas (FIFA), escaladas si el campo es menor. */
export function fieldMarkings(f: Pick<FieldSettings, 'length' | 'width'>) {
  const k = Math.min(1, f.length / 105, f.width / 68);
  return {
    centerCircle: 9.15 * k,
    penaltyDepth: 16.5 * k,
    penaltyWidth: Math.min(40.32 * k, f.width * 0.8),
    goalAreaDepth: 5.5 * k,
    goalAreaWidth: Math.min(18.32 * k, f.width * 0.5),
    penaltySpot: 11 * k,
    goalWidth: Math.min(7.32 * Math.max(k, 0.5), f.width * 0.3),
    goalDepth: 2 * Math.max(k, 0.5),
    cornerRadius: 1,
    spotRadius: 0.22 * Math.max(k, 0.6),
  };
}
