/** Permisos que el DM puede habilitar o deshabilitar para los jugadores. */
export const PERMISSION_KEYS = ['moveTokens', 'moveBall', 'placeTokens', 'importCharacters', 'editMarkers', 'drawing', 'traces'] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type RoomPermissions = Record<PermissionKey, boolean>;

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  moveTokens: 'Mover sus propias fichas',
  moveBall: 'Mover la pelota',
  placeTokens: 'Colocar sus personajes en el campo',
  importCharacters: 'Importar personajes',
  editMarkers: 'Crear y modificar marcadores',
  drawing: 'Usar herramientas de dibujo',
  traces: 'Trazos temporales con clic derecho (4 s)',
};

export const DEFAULT_PERMISSIONS: RoomPermissions = {
  moveTokens: true,
  moveBall: true,
  placeTokens: true,
  importCharacters: true,
  editMarkers: false,
  drawing: false,
  traces: true,
};

export interface RoomSettings {
  permissions: RoomPermissions;
  /** El DM bloquea las reimportaciones (actualizaciones) de fichas. */
  lockCharacterUpdates: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  permissions: DEFAULT_PERMISSIONS,
  lockCharacterUpdates: false,
};
