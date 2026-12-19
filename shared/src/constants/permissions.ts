/** Permisos que el DM puede habilitar o deshabilitar para los jugadores. */
export const PERMISSION_KEYS = ['moveTokens', 'moveBall', 'placeTokens', 'importCharacters', 'editMarkers', 'drawing'] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type RoomPermissions = Record<PermissionKey, boolean>;

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  moveTokens: 'Mover sus propias fichas',
  moveBall: 'Mover la pelota',
  placeTokens: 'Colocar sus personajes en el campo',
  importCharacters: 'Importar personajes',
  editMarkers: 'Crear y modificar marcadores',
  drawing: 'Usar herramientas de dibujo',
};

export const DEFAULT_PERMISSIONS: RoomPermissions = {
  moveTokens: true,
  moveBall: false,
  placeTokens: true,
  importCharacters: true,
  editMarkers: false,
  drawing: false,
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
