import type { Prisma } from '@prisma/client';
import { prisma } from '../database/prisma';
import { config } from '../config';
import type { LiveRoom } from '../rooms/liveRoom';

type StatusFn = (roomId: string, status: 'saving' | 'saved' | 'error', message?: string) => void;

/**
 * Guardado automático del tablero. Los cambios frecuentes (posiciones,
 * pelota, marcadores, dibujos, campo) se agrupan y se escriben poco después;
 * las escrituras de una misma sala se hacen en orden.
 */
export class Persistence {
  private timers = new Map<string, NodeJS.Timeout>();
  private dirtyBoard = new Set<string>();
  private dirtyTokens = new Map<string, Set<string>>();
  private chains = new Map<string, Promise<void>>();

  constructor(private getRoom: (id: string) => LiveRoom | undefined, private onStatus: StatusFn) {}

  markBoard(room: LiveRoom) {
    room.version += 1;
    this.dirtyBoard.add(room.id);
    this.schedule(room.id);
  }

  markToken(room: LiveRoom, tokenId: string) {
    let set = this.dirtyTokens.get(room.id);
    if (!set) this.dirtyTokens.set(room.id, (set = new Set()));
    set.add(tokenId);
    this.schedule(room.id);
  }

  private schedule(roomId: string) {
    if (this.timers.has(roomId)) return;
    this.onStatus(roomId, 'saving');
    this.timers.set(
      roomId,
      setTimeout(() => {
        this.timers.delete(roomId);
        void this.flush(roomId);
      }, config.autosaveDelayMs),
    );
  }

  /** Ejecuta una tarea de base de datos en orden para la sala. */
  run<T>(roomId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(roomId) ?? Promise.resolve();
    const next = prev.then(task, task);
    this.chains.set(
      roomId,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  async flush(roomId: string): Promise<boolean> {
    const t = this.timers.get(roomId);
    if (t) {
      clearTimeout(t);
      this.timers.delete(roomId);
    }
    const room = this.getRoom(roomId);
    if (!room) return true;
    const board = this.dirtyBoard.delete(roomId);
    const tokenIds = [...(this.dirtyTokens.get(roomId) ?? [])];
    this.dirtyTokens.delete(roomId);
    if (!board && !tokenIds.length) {
      await this.run(roomId, async () => undefined);
      return true;
    }
    this.onStatus(roomId, 'saving');
    try {
      await this.run(roomId, async () => {
        const ops: Prisma.PrismaPromise<unknown>[] = [];
        if (board) {
          ops.push(
            prisma.boardState.update({
              where: { roomId },
              data: {
                fieldSettings: room.field as unknown as Prisma.InputJsonValue,
                ballPosition: room.ball as unknown as Prisma.InputJsonValue,
                markers: room.markers as unknown as Prisma.InputJsonValue,
                drawings: room.drawings as unknown as Prisma.InputJsonValue,
                version: room.version,
              },
            }),
          );
        }
        for (const id of tokenIds) {
          const tk = room.tokens.get(id);
          if (tk) ops.push(prisma.boardToken.updateMany({ where: { id, roomId }, data: { x: tk.x, y: tk.y, size: tk.size, visible: tk.visible } }));
        }
        await prisma.$transaction(ops);
      });
      this.onStatus(roomId, 'saved');
      return true;
    } catch (err) {
      console.error('[guardado] error', roomId, err);
      // Se vuelve a intentar con el próximo cambio o guardado manual.
      if (board) this.dirtyBoard.add(roomId);
      if (tokenIds.length) {
        const set = this.dirtyTokens.get(roomId) ?? new Set();
        tokenIds.forEach((x) => set.add(x));
        this.dirtyTokens.set(roomId, set);
      }
      this.onStatus(roomId, 'error', 'No se pudo guardar. Se reintentará.');
      setTimeout(() => this.schedule(roomId), 5000);
      return false;
    }
  }

  async flushAll() {
    const ids = new Set([...this.dirtyBoard, ...this.dirtyTokens.keys(), ...this.timers.keys()]);
    await Promise.all([...ids].map((id) => this.flush(id)));
  }
}
