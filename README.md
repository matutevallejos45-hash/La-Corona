# La Corona: tablero virtual multijugador

Tablero online para la campaña de rol de fútbol **La Corona**. El DM crea una partida, comparte un enlace y los jugadores entran solo con su nombre. Todos ven el mismo campo, mueven sus fichas en tiempo real, importan el JSON de su personaje desde el creador Blue Lock 5e y tiran dados que genera el servidor.

- **Frontend:** React 19 + TypeScript + Vite, con el campo dibujado en SVG.
- **Backend:** Node.js + TypeScript + Express 5 + Socket.IO 4.
- **Base de datos:** PostgreSQL (Neon) con Prisma 6.
- **Despliegue:** Render Static Site (frontend) + Render Web Service (backend) + Neon.

---

## 1. Arquitectura

```
 Navegador (React)                 Render Web Service (Node)                Neon
┌──────────────────┐  HTTPS/REST  ┌──────────────────────────────┐  SQL  ┌────────────┐
│ Inicio / Invitar │─────────────▶│ Express /api                 │──────▶│ PostgreSQL │
│ Sala de espera   │              │  crear sala, unirse, DM,     │       │ (Prisma)   │
│ Tablero SVG      │  WebSocket   │  imágenes                    │       └────────────┘
│ Panel, Dados…    │◀────────────▶│ Socket.IO (una sala por      │
└──────────────────┘  Socket.IO   │  partida): valida, aplica,   │
   localStorage:                  │  guarda, difunde             │
   solo token de sesión           │ Estado en memoria (LiveRoom) │
   y preferencias                 │ + guardado automático        │
                                  └──────────────────────────────┘
```

- **El servidor es la fuente de verdad.** Cada partida activa vive en memoria (`LiveRoom`) y cada cambio se guarda en PostgreSQL. Si el servidor se reinicia, la partida se recarga desde la base de datos.
- **El cliente nunca modifica el estado oficial.** Envía *solicitudes*. El servidor identifica al participante, comprueba que pertenece a la sala, comprueba los permisos, valida los datos con zod, aplica el cambio, lo guarda y lo envía a toda la sala.
- **Tipos y esquemas compartidos** en `shared/`: reglas, Skills, importador JSON, fórmulas de dados, esquemas zod y tipos de eventos Socket.IO. Los usan el frontend y el backend.

### Flujo de una acción

1. El cliente emite un evento con un `actionId` único (UUID).
2. El servidor rechaza el evento si se superó el límite de frecuencia del socket.
3. Identifica al participante por la sesión del handshake y comprueba que sigue en la sala (no expulsado, sala no cerrada).
4. Valida el payload con zod.
5. Si ese `actionId` ya se procesó, devuelve la misma respuesta (no lo procesa dos veces). Las tiradas además tienen un índice único `(roomId, actionId)` en la base de datos.
6. Comprueba los permisos (`server/src/permissions`).
7. Actualiza `LiveRoom` y la base de datos: al instante para importaciones, tiradas y administración, y con guardado automático agrupado (unos 400 ms) para posiciones, pelota, marcadores, dibujos y campo.
8. Emite el resultado a la sala (`io.to(roomId)`).

Si el ack no llega en 8 s, el cliente reintenta con el **mismo** `actionId`.

### Movimiento en tiempo real y conflictos

- Al empezar a arrastrar, el cliente pide `token:grab`. El servidor concede un **bloqueo** de 5 s, que se renueva con cada movimiento y se libera al soltar o al desconectarse. Si otro participante tiene la ficha, el servidor rechaza el bloqueo.
- Durante el arrastre se envían `token:move` volátiles, como máximo uno por fotograma. El servidor valida el bloqueo y el permiso y los retransmite a los demás. Al soltar, `token:drop` valida, guarda y confirma la posición final.
- Un clic sin arrastre (menos de 5 px) **solo selecciona** la ficha y abre el panel, sin moverla.

### Identidad y seguridad

| Elemento | Cómo funciona |
|---|---|
| Sala | `id` aleatorio de 96 bits. El enlace usa un `inviteCode` distinto, de 120 bits. Nada es secuencial. |
| Credencial de DM | `<roomId>.<secreto de 256 bits>`. Se entrega **una sola vez** al crear la partida y se guarda en el navegador del DM. En la base solo se guarda su SHA-256. Permite recuperar el control desde otro navegador (`/api/recover`), y la sesión anterior del DM queda invalidada. |
| Sesión de participante | Token aleatorio de 256 bits. En la base solo se guarda su SHA-256 (`sessionIdHash`). Las sesiones de jugador caducan tras `PLAYER_SESSION_DAYS` días sin actividad. |
| Nombre visible | No da ninguna identidad. Dos "Thiago" son dos participantes distintos, y escribir el nombre del DM no da permisos. |
| Enlace de invitación | Solo permite unirse como **jugador**. No equivale a la credencial de DM. |
| Expulsión | La sesión se invalida en el servidor y el socket se desconecta. |
| JSON importado | Máximo 200 KB. El servidor lo vuelve a validar entero y **recalcula** los valores a partir de las tiradas. Ignora la sección `calculado`. |
| Imágenes | PNG, JPEG o WebP de hasta 512 KB, verificadas por su firma binaria. Se sirven con `nosniff` y CSP `sandbox`. |
| Dados | `crypto.randomInt` en el servidor. El cliente nunca envía resultados. |
| Errores | El cliente solo recibe mensajes seguros, sin trazas. |
| Límites | Límite de frecuencia por socket y por IP (REST), y tamaño máximo de los mensajes Socket.IO (300 KB). |

`localStorage` solo guarda el token de sesión de cada partida, la credencial del DM en su propio navegador y preferencias visuales. Las partidas viven en PostgreSQL.

---

## 2. Formato JSON del creador (analizado en su código fuente)

Lo comprobé en `src/services/exportJson.ts` y `src/domain/*.ts` del creador Blue Lock 5e. El importador está en `shared/src/import/blueLock.ts`.

```jsonc
{
  "format": "bluelock-5e-character",          // obligatorio
  "exportedAt": "2026-12-19T19:41:29.277Z",
  "character": {
    "schemaVersion": 1,                        // versión admitida: 1
    "nombre": "Samuel", "apellido": "Ríos",
    "edad": 17,                                // number | null
    "nivel": 3,                                // 1–20
    "ego": 1,
    "rolls": [ { "id": "r…", "dice": [1,10,3], "droppedIndex": 0, "total": 39 }, … ×6 ],
    "assignment": { "SPEED": "r…", "DEFENSE": "r…", … },   // id de tirada por atributo
    "adjustments": { "SPEED": 0, "DRIBBLE": 13, … },        // ajuste manual sobre la tirada
    "skills": ["regate-uno-contra-uno", "conduccion", "definicion"],   // ids, máx. 3
    "narrative": { "historia", "gustos", "disgustos", "conexiones", "objetivos", "arma" },
    "completed": true
  },
  "calculado": { … }   // solo lectura: el tablero NO lo usa
}
```

- **Valor del atributo** = `rolls[assignment[A]].total + adjustments[A]`, limitado a 0–100. Es la misma fórmula del creador.
- Se verifica cada tirada igual que en el creador: 3d10, se descarta la más baja, (a + b) × 3. Una tirada editada a mano hace fallar la importación.
- Las Skills se reconocen por los mismos ids (slug) del creador: 29 Skills con el mismo atributo cada una. Si una Skill no existe o hay más de 3, la importación falla.
- **El JSON no contiene imagen ni avatar.** El tablero permite subir una imagen aparte para la ficha (PNG, JPEG o WebP).
- `fixtures` de prueba: `tests/fixtures/*.json`, generados con el exportador real del creador.

Correspondencia con el modelo: `nombre→name`, `apellido→surname`, `edad→age`, `nivel→level`, `ego→ego`, `narrative.historia→story`, `gustos→likes`, `disgustos→dislikes`, `conexiones→connections`, `objetivos→goals`, `arma→weapon`.

---

## 3. Reglas implementadas (sistema La Corona)

- Atributos: SPEED, DEFENSE, PASS, DRIBBLE, SHOOT y OFFENSE (0–100).
- Rangos: S 90–100, A 80–89, B 70–79, C 60–69, D 50–59, E 40–49, F 30–39, G 0–29.
- Modificador: `floor(valor/10) − 3`, de −3 a +6 (90–100 → +6).
- Competencia por nivel: 1–4 +2, 5–8 +3, 9–12 +4, 13–16 +5, 17–20 +6.
- Tirada de personaje: **dados + modificador del atributo + competencia (solo si posee la Skill elegida) + bonificación adicional**. La Skill tiene que pertenecer al atributo elegido.
- El EGO se muestra aparte, sin bonificaciones automáticas.
- No hay turnos, iniciativa, clases, progresión ni mecánicas nuevas.

---

## 4. Modelo de datos (`prisma/schema.prisma`)

| Tabla | Contenido |
|---|---|
| `GameRoom` | `id`, `name`, `inviteCode` (único), `ownerCredentialHash`, `status` (OPEN, LOCKED o CLOSED), `settings` (permisos y bloqueo de actualizaciones) |
| `RoomParticipant` | `sessionIdHash` (único), `displayName`, `role` (DM o PLAYER), `status` (ACTIVE o KICKED), `connectedAt`, `lastSeenAt` |
| `Character` | `sourceJson` (JSON original), `sourceVersion`, datos del personaje, `stats` (valores recalculados y detalle base/ajuste), `skills[]`, `ownerParticipantId` (reasignable) |
| `CharacterAvatar` | Imagen subida (bytes y tipo) |
| `BoardToken` | Ficha del campo: `characterId` (único), `x`, `y` (0–1), `size`, `visible`. Borrar la ficha **no** borra al personaje. |
| `BoardState` | `fieldSettings`, `ballPosition`, `markers`, `drawings`, `version` |
| `BoardSnapshot` | Puntos de guardado manuales del tablero |
| `DiceRoll` | Tirada completa e inmutable. `hiddenAt` registra cuándo el DM limpió el historial visible: no se borra nada. Índice único `(roomId, actionId)`. |
| `RoomEvent` | Auditoría: importaciones, expulsiones, permisos, cargas, etc. |
| `Category` | Categorías de fichas por sala: `name`, `sortOrder`. `Character.categoryId` apunta acá (nulo = «Sin categoría»; borrar la categoría no borra personajes). |
| `Scoreboard` | Nombres de equipo local y visitante de la sala. |
| `Goal` | Gol: `team` (HOME o AWAY), `scorerCharacterId` (opcional) y `scorerName`. El resultado se calcula contando goles. |
| `Sanction` | Tarjetas: `type` (YELLOW, RED_DIRECT o RED_SECOND_YELLOW), personaje y jugador copiados al momento, `reason`, `dmParticipantId`, `causeId` (2.ª amarilla que causó la roja), `revokedAt`/`revokeNote` (correcciones: nunca se borra). |

Las posiciones se guardan **normalizadas entre 0 y 1** (x = 0 a la izquierda, y = 0 arriba). Cambiar las medidas del campo o la cámara no las altera.

---

## 5. Estructura

```
client/src
  pages/            HomePage (crear, mis partidas, recuperar DM), InvitePage, RoomPage
  features/rooms    Lobby (sala de espera), DMPanels (participantes, permisos, campo, partida)
  features/board    BoardScreen, Field (SVG, cámara, arrastre, herramientas), FieldMarkings
  features/characters  ImportDialog, CharacterPanel, CharacterList, RadarChart
  features/dice     DicePanel, CharacterRollForm
  features/history  HistoryPanel, RollCard
  features/tools    ToolsPanel (colores, marcadores, pelota)
  hooks/            useRoom (Socket.IO y estado), useToasts
  services/         api (REST), sessions (localStorage), router, config
  styles/
server/src
  api/              rutas REST
  auth/             tokens y hashes, validación de sesión
  sockets/          servidor Socket.IO, contexto, validación y deduplicación
  rooms/            LiveRoom (estado oficial), roomManager (carga y creación), handlers del DM
  board/            fichas, pelota, marcadores, dibujos
  characters/       importación, reasignación, borrado
  dice/             generador seguro y tiradas
  permissions/      reglas de permisos
  services/         guardado automático, validación de imágenes
  database/         cliente Prisma y conversores
shared/src          constants, rules, import (JSON del creador), dice (fórmulas), schemas (zod), types
prisma/             schema.prisma y migraciones
tests/              pruebas de reglas e importador, prueba multijugador de punta a punta, fixtures
render.yaml         blueprint de Render
```

---

## 6. Desarrollo local

Requisitos: Node 20 o superior y PostgreSQL (local o una rama de Neon).

```bash
npm install
cp .env.example .env          # completa DATABASE_URL y DIRECT_URL
npm run db:migrate            # crea las tablas
npm run dev                   # backend :3001 + frontend :5173
```

Abre `http://localhost:5173`. En desarrollo, Vite reenvía `/api` y `/socket.io` al backend, así que `VITE_SERVER_URL` puede quedar vacía. Para probar con otro equipo de tu red, abre `http://<tu-ip>:5173` y añade ese origen a `CLIENT_ORIGIN`.

### Pruebas

```bash
npm run typecheck
npm run build:server
TEST_DATABASE_URL="postgresql://…/lacorona_test" npm test
```

- `tests/shared.test.ts`: rangos, modificadores, competencia, Skills, importador con el JSON real (incluye archivos manipulados) y fórmulas.
- `tests/multiplayer.test.ts`: levanta el servidor real contra PostgreSQL con varios clientes Socket.IO. Cubre la creación con enlace, nombres repetidos, suplantación del DM, importación, colocación y arrastre en tiempo real, permisos, bloqueo de fichas, tiradas en servidor (todas iguales y sin duplicados), tiradas simultáneas, actualización de ficha que conserva la posición, retirada de la ficha sin borrar al personaje, marcadores, dibujos, payloads inválidos, reconexión, expulsión, bloqueo de entrada, limpieza del historial, recuperación del DM, puntos de guardado, **reinicio del servidor**, duplicación e imágenes falsas.

Usa una base de datos de pruebas: las pruebas crean salas nuevas.

---

## 7. Despliegue: Neon + Render

### 7.1 Neon (base de datos)

1. Crea un proyecto en <https://neon.tech> y una base de datos, por ejemplo `lacorona`.
2. En **Connect**, copia dos cadenas de conexión:
   - **Pooled** (el host contiene `-pooler`) → `DATABASE_URL`
   - **Direct** (sin `-pooler`) → `DIRECT_URL`

   Las dos deben terminar en `?sslmode=require`.

### 7.2 Render Web Service (backend)

1. Sube este proyecto a un repositorio de GitHub.
2. En Render: **New → Web Service** y elige el repositorio. También puedes usar **New → Blueprint**, que lee `render.yaml` y crea los dos servicios.
3. Configuración:
   - Runtime: Node. Usa Node 22, fijado en `.node-version`.
   - Build Command: `npm ci && npm run build:server`
   - Start Command: `npm run start:server` (aplica las migraciones con `prisma migrate deploy` y arranca)
   - Health Check Path: `/api/health`
4. Variables de entorno:
   - `DATABASE_URL`: la URL pooled de Neon
   - `DIRECT_URL`: la URL directa de Neon
   - `CLIENT_ORIGIN`: la URL del Static Site, por ejemplo `https://la-corona.onrender.com`. Puedes poner varias separadas por coma.
   - `PLAYER_SESSION_DAYS`: opcional, por defecto 30
5. Despliega y comprueba `https://<backend>.onrender.com/api/health` → `{"ok":true}`.

### 7.3 Render Static Site (frontend)

1. **New → Static Site**, con el mismo repositorio.
2. Build Command: `npm ci && npm run build:client`
3. Publish Directory: `client/dist`
4. Variable de entorno: `VITE_SERVER_URL=https://<backend>.onrender.com`, sin barra final. Se incrusta al compilar, así que **vuelve a desplegar** el sitio si la cambias.
5. **Redirects/Rewrites:** añade `/*` → `/index.html` con la acción **Rewrite**. Así funcionan los enlaces `/i/<código>` y `/p/<sala>`. El blueprint ya lo incluye.

### 7.4 CORS y Socket.IO

- `CLIENT_ORIGIN` del backend tiene que coincidir **exactamente** con la URL del Static Site, con `https` y sin barra final. Se usa tanto en Express como en Socket.IO.
- Socket.IO usa WebSocket con *polling* de respaldo. Render admite WebSocket sin configuración extra.
- El backend debe ejecutarse en **una sola instancia**, porque el estado activo vive en su memoria. No actives el escalado horizontal sin añadir antes un adaptador (por ejemplo, Redis).

### 7.5 Probar desde internet

1. Abre el Static Site, crea una partida y **guarda la credencial de DM** que aparece en la sala de espera.
2. Abre el enlace de invitación en otro equipo o navegador, escribe un nombre y entra.
3. Importa un JSON del creador, coloca la ficha, muévela y comprueba que el otro navegador la ve moverse.
4. Lanza dados desde los dos lados y comprueba que el historial coincide.
5. Recarga un navegador: vuelve a entrar con la misma identidad.
6. En Render, **Manual Deploy → Restart**: al volver, la partida sigue igual.

> En el plan gratuito, Render apaga el backend tras unos 15 minutos sin tráfico y tarda unos segundos en despertar. Mientras tanto, los clientes muestran «Reconectando…» y se sincronizan solos al volver.

---

## 8. Estado por fases

| Fase | Estado |
|---|---|
| 1. Infraestructura: salas, sesiones, permisos | Hecha y probada |
| 2. Campo: medidas, coordenadas normalizadas, zoom y desplazamiento | Hecha y probada en navegador |
| 3. Personajes: importación del JSON real, fichas, panel, radar, movimiento | Hecha y probada |
| 4. Dados: fórmulas, modificadores, Skills, tiradas de personaje, historial | Hecha y probada |
| 5. Herramientas: pelota, marcadores, dibujos, trayectorias, áreas, permisos | Hecha y probada |
| 6. Persistencia: guardado automático, guardado manual, puntos de guardado, duplicar, reconexión, reinicio | Hecha y probada |
| 7. Pruebas | Automáticas (79) y en navegador con dos sesiones (Chrome headless). **Falta** probar con personas reales en equipos distintos por internet. |
| 8. Despliegue | Preparado (`render.yaml` y guía). **Falta** crear los servicios en tu cuenta de Render y Neon. |

## 9. Funcionalidades agregadas (diciembre 2026)

- **Movimiento conjunto:** Shift + clic (o el botón «Selección múltiple») sobre tu ficha y la pelota; arrastrás cualquiera y se mueven juntas. Esc o «Deseleccionar» la limpia. El servidor valida cada pieza por separado (bloqueo de ficha, permiso de pelota).
- **Marcador:** arriba del campo. Pestaña «Marcador»: el DM pone nombres de equipos y agrega, corrige o elimina goles; los jugadores solo ven.
- **Tiradas en pantalla:** cada tirada nueva aparece unos segundos para todos («NOMBRE — Personaje: X / d20: 17 + 4 = 21»). El historial no cambia.
- **Trazos temporales:** clic derecho y arrastrar. Se ven en vivo y el servidor los borra a los 4 s. No se guardan. Permiso «Trazos temporales» (habilitado por defecto).
- **Estela de la pelota:** solo visual, en cada navegador.
- **Categorías:** pestaña «Personajes». El DM crea, renombra, ordena, elimina y asigna; cada usuario pliega o despliega a su gusto (se recuerda en su navegador).
- **Nat 1 / Nat 20:** el servidor marca la tirada (`critical`) cuando tiene exactamente un d20 y el natural es 1 o 20. Todos ven `client/public/animations/nat1.mp4` o `nat20.mp4` a pantalla completa; si falta el video, una animación de reemplazo. Se reproduce una vez por tirada y nunca al reconectar.
- **Permisos por defecto:** en partidas nuevas «Mover la pelota» y «Trazos temporales» quedan habilitados; el DM los puede apagar. Las partidas creadas antes conservan lo que tenían guardado.

## 10. Tarjetas y efectos de sonido (diciembre 2026)

- **Tarjetas (solo DM, validado en el servidor):** desde la ficha del personaje: «Amarilla», «Roja directa», motivo opcional, historial y «Retirar». La 2.ª amarilla guarda la amarilla y una roja por acumulación (`RED_SECOND_YELLOW`), distinta de la roja directa. Retirar una amarilla cae también la roja por acumulación; retirar esa roja cae también la 2.ª amarilla. En «Marcador», el DM puede retirar todas las tarjetas vigentes para un partido nuevo (quedan en el historial).
- **Indicador:** tarjetita arriba a la derecha de la ficha; con doble amarilla se ve la amarilla detrás de la roja. Una roja **no** saca la ficha del campo ni bloquea su movimiento.
- **Anuncio a pantalla completa:** distinto para amarilla, roja directa y doble amarilla. Videos opcionales `client/public/animations/amarilla.mp4` y `roja.mp4`; si faltan, animación CSS.
- **Efectos de sonido (solo DM):** recuadro «Efectos de sonido» en el campo: SILBATO y SONIDO DE GOL. Se envía solo el id del efecto. Archivos: `client/public/audio/whistle.mp3` y `goal.mp3`; si faltan, cada navegador genera un tono de prueba. Si el navegador bloquea el audio aparece «Activar sonido». No modifican el marcador.

### Decisiones tomadas y pendientes

- **Imagen del personaje:** el JSON del creador no trae imagen, así que se sube aparte desde el panel (lo puede hacer el dueño o el DM). Si en el futuro el creador exporta una imagen, el importador se puede ampliar.
- **EGO:** se importa el valor del archivo (el creador siempre exporta 1) y solo se muestra.
- **Expulsión:** invalida la sesión, pero como no hay cuentas, la persona podría volver a entrar con el enlace. Para impedirlo, bloquea las nuevas incorporaciones.
- **Permisos:** son por sala (los mismos para todos los jugadores). El DM puede todo.
- **"Cargar partidas":** la página de inicio lista las partidas guardadas en ese navegador. Además, cada partida tiene puntos de guardado del tablero que el DM puede cargar.
