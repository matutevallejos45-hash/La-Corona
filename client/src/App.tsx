import { useRoute } from './services/router';
import { HomePage } from './pages/HomePage';
import { InvitePage } from './pages/InvitePage';
import { RoomPage } from './pages/RoomPage';
import { SERVER_URL_ERROR } from './services/config';

export function App() {
  const route = useRoute();
  if (SERVER_URL_ERROR) {
    return (
      <div className="home center">
        <div className="card join-card">
          <h1>Error de configuración</h1>
          <p className="muted">No se puede conectar con el servidor del tablero.</p>
          <p className="warn">{SERVER_URL_ERROR}</p>
        </div>
      </div>
    );
  }
  if (route.page === 'invite') return <InvitePage code={route.code} />;
  if (route.page === 'room') return <RoomPage key={route.roomId} roomId={route.roomId} />;
  return <HomePage />;
}
