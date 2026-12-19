import type { Connection } from '../../hooks/useRoom';

const LABEL: Record<Connection, string> = { connecting: 'Conectando…', connected: 'Conectado', reconnecting: 'Reconectando…', offline: 'Desconectado' };

export function ConnectionBadge({ connection }: { connection: Connection }) {
  return (
    <span className={`conn conn-${connection}`} role="status">
      <i />
      {LABEL[connection]}
    </span>
  );
}
