import { useEffect, useState } from 'react';
import { Brand } from '../components/Brand';
import { useRoom } from '../hooks/useRoom';
import { navigate } from '../services/router';
import { sessions } from '../services/sessions';
import { Lobby } from '../features/rooms/Lobby';
import { BoardScreen } from '../features/board/BoardScreen';

export function RoomPage({ roomId }: { roomId: string }) {
  const stored = sessions.get(roomId);
  const token = stored?.sessionToken || null;
  const room = useRoom(roomId, token);
  const [inBoard, setInBoard] = useState(() => sessionStorage.getItem(`lacorona.inboard.${roomId}`) === '1');

  useEffect(() => {
    sessionStorage.setItem(`lacorona.inboard.${roomId}`, inBoard ? '1' : '0');
  }, [inBoard, roomId]);

  useEffect(() => {
    if (room.state) sessions.save({ roomId, sessionToken: token!, name: room.state.room.name, inviteCode: room.state.room.inviteCode, role: room.state.me.role });
  }, [room.state?.room.name, room.state?.me.role]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!token || room.authError || room.ended) {
    const message = room.ended?.message ?? room.authError ?? 'Este navegador no tiene una sesión en esta partida.';
    return (
      <div className="home center">
        <div className="card join-card">
          <Brand />
          <h1>No puedes entrar</h1>
          <p className="muted">{message}</p>
          {room.ended?.reason !== 'kicked' && <p className="muted">
            Si eres jugador, vuelve a abrir el enlace de invitación y escribe tu nombre: el DM podrá devolverte el control de tu personaje.
            {stored?.adminKey ? '' : ' Si eres el DM, recupera el control con tu credencial privada desde el inicio.'}
          </p>}
          <div className="row">
            {stored?.inviteCode && room.ended?.reason !== 'kicked' && (
              <button
                className="btn btn-gold"
                onClick={() => {
                  sessions.remove(roomId);
                  navigate(`/i/${stored.inviteCode}`);
                }}
              >
                Volver a entrar
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                if (room.authError || room.ended) sessions.remove(roomId);
                navigate('/');
              }}
            >
              Ir al inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!room.state) {
    return (
      <div className="home center">
        <div className="loading">
          <Brand />
          <p className="muted">{room.connection === 'reconnecting' ? 'Reconectando con el servidor…' : 'Conectando con la partida…'}</p>
        </div>
      </div>
    );
  }

  if (!inBoard) return <Lobby room={room} state={room.state} adminKey={stored?.adminKey} onEnter={() => setInBoard(true)} />;
  return <BoardScreen room={room} state={room.state} adminKey={stored?.adminKey} onLeave={() => setInBoard(false)} />;
}
