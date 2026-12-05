# Playtrail

Biblioteca personal de videojuegos: lo que estás jugando, lo pendiente, lo completado y lo abandonado, con carátulas como protagonistas. Aplicación web estática (React + TypeScript + Vite) publicada en GitHub Pages, con Firebase Authentication (Google) y Cloud Firestore en el plan gratuito.

El plan del producto y las fases futuras (Descubrir, Steam) están en [PLAN_IMPLEMENTACION_PLAYTRAIL.md](PLAN_IMPLEMENTACION_PLAYTRAIL.md).

## Requisitos

- Node.js 20 o superior (probado con 24) y npm.
- Java 11 o superior, solo para el emulador de Firestore (pruebas de reglas y desarrollo local).
- En Windows, ejecuta los comandos desde una ruta con la letra de unidad en mayúscula (`C:\…`). Con `c:\…`, Vitest carga dos instancias de sí mismo y todas las pruebas fallan con «Cannot read properties of undefined (reading 'config')».

## Puesta en marcha

```bash
npm ci
cp .env.example .env.local   # y rellena la configuración pública de Firebase
npm run dev                  # http://localhost:5173
```

### Desarrollo sin tocar el proyecto real

```bash
npm run dev:emulators        # en una terminal: Auth + Firestore emulados (UI en http://localhost:4000)
# en .env.local: VITE_USE_EMULATORS=true
npm run dev
```

Con el emulador, «Continuar con Google» abre un inicio de sesión ficticio y los datos se pierden al pararlo.

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Comprobación de tipos y compilación a `dist/` |
| `npm run preview` | Sirve `dist/` localmente |
| `npm test` | Pruebas unitarias (filtros, orden, duplicados, copia de seguridad, preferencias) |
| `npm run test:rules` | Pruebas de las reglas de Firestore contra el emulador |
| `npm run test:all` | Ambas |

## Firebase

La configuración del SDK web (`VITE_FIREBASE_*`) **es pública**: termina en el JavaScript que descarga cualquier visitante. No es una credencial. Lo que protege los datos son las reglas de Firestore y los dominios autorizados. Nunca añadas al repositorio ni al frontend cuentas de servicio, claves privadas ni el Admin SDK.

Pasos en la [consola de Firebase](https://console.firebase.google.com/) (proyecto `playtrail`):

1. **Authentication → Método de acceso**: activa *Google*.
2. **Authentication → Configuración → Dominios autorizados**: deben estar `localhost` (desarrollo) y `<usuario>.github.io` (producción). Si usas un dominio propio, añádelo también.
3. **Firestore Database**: créala en modo producción (denegar todo) y elige una ubicación cercana, por ejemplo `eur3` o `europe-southwest1`. La ubicación no se puede cambiar después.
4. **Publica las reglas** del repositorio (sustituyen a las de la consola):
   ```bash
   npx firebase login
   npx firebase deploy --only firestore:rules --project playtrail
   ```
5. Plan: **Spark (gratuito)**. La aplicación no usa Cloud Functions ni nada que requiera facturación.

### Reglas de seguridad ([firestore.rules](firestore.rules))

- Denegación por defecto; solo existe `users/{uid}/library/{gameId}` y `users/{uid}/settings/preferences`, accesibles únicamente por su propietario autenticado.
- Validan tipos y valores permitidos (estado, valoración entera 1–5 o nula, horas ≥ 0, prioridad), rechazan campos desconocidos, exigen `updatedAt` = hora del servidor y hacen inmutables `gameId`, `createdAt` y los metadatos tras el alta.
- No hay catálogo global escribible desde el cliente (`/games` está denegado).
- [tests/rules](tests/rules/firestore.rules.test.ts) comprueba que A no puede leer ni modificar a B, que sin sesión se rechaza todo y que las operaciones válidas del propio usuario funcionan.

## Modelo de datos

```
users/{uid}/library/{gameId}     registro personal + copia privada de los metadatos del juego
users/{uid}/settings/preferences tema, paleta, orden, filtros y secciones plegadas
```

Los tipos están en [src/domain/types.ts](src/domain/types.ts). El registro guarda `status`, `rating` (1–5 o `null`), `hoursPlayed` (horas jugadas o `null`), `priority`, `createdAt` y `updatedAt`, y en `game` los metadatos de catálogo: título, carátula, imagen de fondo, géneros, etiquetas, desarrolladores, descripción, fecha de lanzamiento, duración estimada (distinta de las horas jugadas), plataformas, identificadores externos (Wikidata, Steam AppID, IGDB, id y slug de RAWG) y procedencia (`source`, `fetchedAt`).

Mientras no exista un escritor de catálogo de confianza, el plan prevé una colección compartida `games/{gameId}` pero aún no se usa: cada usuario guarda su propia copia de los metadatos y no se abren escrituras globales. Los componentes acceden a los datos a través de interfaces ([src/data/repository.ts](src/data/repository.ts)) y no dependen de Firestore directamente.

## Catálogo

El buscador de «Añadir juego» usa [RAWG](https://rawg.io/) como fuente principal, consultado directamente desde el navegador (RAWG permite CORS), sin backend ni intermediarios.

- **Clave.** Cada persona introduce su clave gratuita de RAWG en **Ajustes** (menú de usuario → Ajustes). La clave se guarda solo en el `localStorage` de ese navegador: no está en el repositorio ni en el código compilado y no se guarda en Firestore. Se puede comprobar, cambiar o eliminar desde la misma pantalla.
- **Búsqueda.** Con una espera de 400 ms al teclear, `GET /api/games?search=…` devuelve título, imagen, géneros, etiquetas, plataformas, fecha y duración media. Al elegir un juego se piden su ficha (`/api/games/{id}`: descripción y desarrolladores) y sus tiendas (`/api/games/{id}/stores`: Steam AppID).
- **Persistencia.** Los metadatos, con el id original de RAWG (`externalIds.rawgId`) y su slug, se copian en el registro del juego en Firestore. La biblioteca no vuelve a consultar RAWG.
- **Carátulas.** Se usa la vertical del CDN de Steam si hay AppID. Si no la hay, la imagen de RAWG recortada a 2:3, y si no hay ninguna, la carátula generada.
- **Errores.** Cada consulta se guarda en caché en memoria. Los 429 y 5xx se reintentan respetando `retry-after`. Una clave rechazada o un límite agotado se muestran como aviso. RAWG no envía cabeceras CORS en sus respuestas de error, así que una clave no válida aparece en el navegador como fallo de red: la app lo indica como «revisa la clave o la conexión».
- **Atribución.** Los términos de RAWG exigen un enlace a RAWG donde se muestran sus datos: aparece en el buscador y al pie de la biblioteca.
- **Alternativa.** Sin clave, o si RAWG falla, se busca en [Wikidata](https://www.wikidata.org/) (CC0, sin clave). Si nada encuentra el juego, el alta manual pide solo el título.

El proveedor está desacoplado ([src/catalog/provider.ts](src/catalog/provider.ts), [src/catalog/service.ts](src/catalog/service.ts)). IGDB y SteamGridDB se descartaron porque exigen un secreto o no permiten CORS, y por tanto necesitarían un backend.

## Despliegue en GitHub Pages

1. Crea el repositorio en GitHub y sube la rama `main`.
2. **Settings → Pages → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables**: crea `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID` y `VITE_FIREBASE_APP_ID`, con los mismos valores que `.env.local`. Son variables y no secretos porque su contenido es público.
4. Cada push a `main` ejecuta [.github/workflows/deploy.yml](.github/workflows/deploy.yml): comprueba tipos, ejecuta las pruebas unitarias y de reglas, compila con `base` = `/<nombre-del-repositorio>/` y publica.

La app usa enrutado por hash (`#/biblioteca`), así que recargar una ruta interna nunca da 404 en Pages.

**Antes de hacer público el sitio**, publica las reglas (paso 4 de Firebase) y comprueba con dos cuentas de Google que ninguna ve la biblioteca de la otra.

## Limitaciones conocidas

- La duración estimada de RAWG es la media de horas de sus usuarios: orientativa, y nunca se usa como horas jugadas. Wikidata casi nunca la tiene.
- Los géneros y etiquetas de RAWG están en inglés.
- El plan gratuito de RAWG tiene un cupo mensual de consultas; cuando se agota, la búsqueda pasa a Wikidata.
- Los géneros de Wikidata son muy detallados (p. ej. «Metroidvania») y a veces solo están en inglés. El filtro de géneros se construye con los de tu biblioteca.
- Algunos juegos no tienen Steam AppID o carecen de carátula vertical en Steam; en esos casos se usa la carátula generada.
- Wikimedia limita la frecuencia de consultas. La app guarda en caché los resultados, reintenta y avisa si el límite persiste.
- Descubrir es solo un acceso a la fase 2; no muestra recomendaciones.
