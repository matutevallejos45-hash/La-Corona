import type { MarkerKind } from '@shared/index';

export type Tool = 'select' | 'pan' | 'marker' | 'line' | 'arrow' | 'path' | 'area' | 'erase';

export interface ToolOptions {
  color: string;
  width: number;
  markerKind: MarkerKind;
  markerLabel: string;
}

export const TOOL_LABELS: Record<Tool, string> = {
  select: 'Seleccionar y mover',
  pan: 'Desplazar vista',
  marker: 'Marcador',
  line: 'Línea',
  arrow: 'Flecha',
  path: 'Trayectoria',
  area: 'Marcar área',
  erase: 'Borrar dibujo o marcador',
};

export const TOOL_ICONS: Record<Tool, string> = {
  select: '➤',
  pan: '✥',
  marker: '⌖',
  line: '╱',
  arrow: '➚',
  path: '〰',
  area: '▭',
  erase: '⌫',
};

export const DRAW_COLORS = ['#ffcc00', '#1f8bff', '#5cc8ff', '#ff4d5e', '#39d98a', '#ffffff', '#111111'];
