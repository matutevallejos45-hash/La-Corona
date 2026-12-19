import { useRoute } from './services/router';
import { HomePage } from './pages/HomePage';
import { InvitePage } from './pages/InvitePage';
import { RoomPage } from './pages/RoomPage';

export function App() {
  const route = useRoute();
  if (route.page === 'invite') return <InvitePage code={route.code} />;
  if (route.page === 'room') return <RoomPage key={route.roomId} roomId={route.roomId} />;
  return <HomePage />;
}
