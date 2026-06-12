# 🏆 Carrera al Mundial 2026

Juego de trivia para el aula con ambiente de Copa del Mundo 2026. Cada estudiante escoge una de las **48 selecciones reales** del Mundial como avatar, arranca en la ronda inicial que configure el profesor y **avanza una ronda por cada respuesta correcta** hasta llegar a campeón. Las preguntas son de **matemáticas temáticas del Mundial** (30 precargadas y editables).

## Requisitos

- [Node.js](https://nodejs.org) (versión 18 o superior)

## Cómo iniciar

```bash
cd mundial-trivia
npm install        # solo la primera vez
npm start
```

Abrir en el navegador: **http://localhost:3000**

## Pantallas

| URL | Para quién |
|---|---|
| `/race-host.html` | 📺 El profesor: crea la sala, proyecta el tablero, saca las preguntas |
| `/race-play.html` | 📱 Los estudiantes desde su celular |
| `/admin.html` | ✏️ Editor del banco de preguntas |

## Cómo se juega

1. El profe crea la sala y configura: **ronda inicial** (Dieciseisavos = 5 aciertos, Octavos = 4, Cuartos = 3, Semifinal = 2), **máximo de jugadores** (2 a 48) y **segundos por pregunta**.
2. El proyector muestra el código de 4 dígitos y la dirección a la que entran los celulares (misma red WiFi en el aula).
3. Cada estudiante pone su nombre y escoge su selección entre las 48, organizadas por grupo (cada país solo puede ser de un jugador). Las banderas son imágenes reales (con respaldo a emoji si no hay internet).
4. El profe saca preguntas; todos responden a la vez. Correcta = avanzas de ronda; incorrecta = te quedas.
5. El tablero muestra los avatares moviéndose por las rondas. El primero en llegar a 🏆 gana (si llegan varios en la misma pregunta, gana el más rápido) y aparece el podio con confeti.
6. Si un estudiante pierde conexión, vuelve a entrar con el mismo nombre y recupera su lugar.

## Las preguntas

Se editan en `/admin.html` (agregar, editar, borrar, importar/exportar JSON) y quedan en `data/questions-carrera.json`. Las 48 selecciones están en `data/teams2026.json` (lista oficial del sorteo FIFA de diciembre 2025). Formato de pregunta:

```json
{ "text": "¿Pregunta?", "options": ["A","B","C","D"], "correct": 0, "category": "Tema" }
```

(`correct` es el índice de la opción correcta: 0, 1, 2 o 3)

## Probarlo sin estudiantes

```bash
npm start              # en una terminal
node test-race.js      # en otra: simula una carrera de 4 jugadores hasta campeón
```

## 🚀 Despliegue gratuito (jugar por internet)

### ¿Cómo se conectan los usuarios sin base de datos?

No hace falta base de datos. El servidor Node mantiene las **salas en memoria RAM**: cuando el profe crea una sala se genera el código de 4 dígitos, y cada celular abre una **conexión WebSocket permanente** (Socket.io) contra ese mismo servidor. El código de sala solo agrupa las conexiones — el servidor recibe cada respuesta y reenvía el estado a todos en tiempo real. Una partida dura minutos, así que no hay nada que persistir; lo único en disco es el banco de preguntas (un JSON).

La consecuencia: **todos deben conectarse al mismo servidor**, y si este se reinicia, las salas activas se pierden (las preguntas no).

### ⚠️ Vercel NO sirve para esta app

Vercel ejecuta *funciones serverless*: procesos que atienden una petición y mueren. No mantienen conexiones WebSocket abiertas ni memoria compartida entre peticiones, que es justo lo que esta app necesita. Lo mismo aplica a Netlify y GitHub Pages.

### ✅ Opciones gratuitas que sí funcionan

Se necesita un host de **servidor Node persistente**:

| Servicio | Plan gratis | Detalle |
|---|---|---|
| **Render** (recomendado) | Sí | Se duerme tras 15 min sin uso; el primer acceso tarda ~1 min en despertar. Abrir la página 2 min antes de clase y listo. |
| **Railway** | Crédito mensual | Sin siesta mientras dure el crédito. |
| **Fly.io** | Sí (limitado) | Requiere tarjeta para registrarse. |

### Desplegar en Render (pasos)

1. Subir la carpeta a un repositorio de GitHub.
2. En [render.com](https://render.com): **New → Web Service** → conectar el repo.
3. Configurar: *Build command* `npm install`, *Start command* `npm start`. Plan **Free**.
4. Render asigna una URL tipo `https://carrera-mundial.onrender.com` — esa URL la abren profe (`/race-host.html`) y estudiantes (`/race-play.html`) desde cualquier lugar con internet.

Nota: en Render el plan gratis no persiste cambios en disco entre reinicios, así que las preguntas editadas en `/admin.html` pueden volver a las del repositorio cuando el servicio se reinicia. Solución simple: editar las preguntas en local, exportar el JSON y subirlo al repo (o editarlas justo antes de jugar).

En el aula no hace falta nada de esto: `npm start` en la PC del profe y todos en la misma WiFi.
