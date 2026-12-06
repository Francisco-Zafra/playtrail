# Playtrail

Biblioteca personal de videojuegos: lo que estás jugando, lo pendiente, lo completado y lo abandonado, con carátulas como protagonistas. Aplicación de escritorio para Windows hecha con [Tauri 2](https://v2.tauri.app/) (interfaz React + TypeScript + Vite, parte nativa en Rust). Los datos se guardan en el propio equipo; no hay cuentas ni servidor.

La versión web anterior (Firebase + GitHub Pages) está en la etiqueta `web-v1`. El plan del producto está en [PLAN_IMPLEMENTACION_PLAYTRAIL.md](PLAN_IMPLEMENTACION_PLAYTRAIL.md).

## Requisitos

- Node.js 20 o superior y npm.
- Rust estable con el toolchain MSVC, y las herramientas de compilación de C++ de Visual Studio. WebView2 viene con Windows 11.
- En Windows, ejecuta los comandos desde una ruta con la letra de unidad en mayúscula (`C:\…`). Con `c:\…`, Vitest carga dos instancias de sí mismo y todas las pruebas fallan con «Cannot read properties of undefined (reading 'config')».

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | App de escritorio en modo desarrollo (Vite + ventana nativa, recarga en caliente) |
| `npm run build` | Instalador NSIS en `src-tauri/target/release/bundle/nsis/` |
| `npm run dev:web` | Solo la interfaz en el navegador (datos y clave en `localStorage`, para maquetar) |
| `npm run build:web` | Comprobación de tipos y compilación de la interfaz a `dist/` |
| `npm test` | Pruebas unitarias (filtros, orden, duplicados, repositorio local, copias, RAWG, mural) |

## Datos

- **Biblioteca y ajustes**: `library.json` y `settings.json` en `%APPDATA%\com.playtrail.app`. Cada escritura es atómica (archivo temporal + renombrado) y la versión anterior queda como `.bak.json`. Si el archivo no se puede leer, la app no escribe encima.
- **Copias**: en **Ajustes → Datos** se exporta o importa una copia (`playtrail-library`, versión 1, la misma que exportaba la versión web). Importar solo añade los juegos que aún no estén y conserva sus fechas.
- **Claves y credenciales** (RAWG, SteamGridDB, IGDB): en el Administrador de credenciales de Windows (servicio `playtrail`; nombres `rawg`, `sgdb`, `igdb_client_id`, `igdb_client_secret` e `igdb_token`), nunca en archivos ni en el código compilado. Se gestionan en **Ajustes → Servicios**.

Los tipos están en [src/domain/types.ts](src/domain/types.ts). Cada registro guarda `status`, `rating` (1–5 o `null`), `priority`, `createdAt`, `updatedAt` y en `game` los metadatos del catálogo (título, carátula, géneros, etiquetas, desarrolladores, descripción, fecha, duración estimada, plataformas e identificadores externos). La interfaz accede a los datos mediante [src/data/repository.ts](src/data/repository.ts); la implementación local está en [src/data/localRepository.ts](src/data/localRepository.ts).

## Parte nativa

[src-tauri/src/lib.rs](src-tauri/src/lib.rs) expone solo estos comandos: leer y guardar los dos almacenes, leer, guardar y borrar claves, escribir el archivo elegido en un diálogo de guardar y leer el elegido en uno de abrir. [src/platform.ts](src/platform.ts) los envuelve y ofrece equivalentes web para `dev:web` y las pruebas.

Permisos ([src-tauri/capabilities/default.json](src-tauri/capabilities/default.json)):

- HTTP solo hacia RAWG, Wikidata, SteamGridDB (API y CDN), el endpoint de tokens de Twitch y la API de IGDB (plugin HTTP de Tauri, sin CORS).
- Abrir enlaces `https://` en el navegador del sistema y la carpeta de datos en el Explorador.
- Diálogos de abrir y guardar.

La CSP de [tauri.conf.json](src-tauri/tauri.conf.json) solo permite scripts propios; las imágenes pueden venir de cualquier `https:` (Steam, RAWG).

## Catálogo

El buscador de «Añadir juego» consulta, por orden, [IGDB](https://www.igdb.com/), [RAWG](https://rawg.io/) y [Wikidata](https://www.wikidata.org/) (CC0, sin clave). Una fuente sin credenciales se salta. Si una falla (credenciales, límite, caída) se pasa a la siguiente y se avisa; si no encuentra nada, se prueba la siguiente sin aviso.

- **IGDB.** `search` sobre `games` con `where version_parent = null` (sin ediciones), ocultando DLC, packs, mods, episodios y actualizaciones (`game_type`). Una sola consulta trae título, resumen, fecha, carátula, artwork, géneros, temas, modos, plataformas, desarrolladores y Steam AppID (`external_games`). Al elegir el juego se piden sus tiempos.
- **RAWG.** `GET /api/games?search=…`; al elegir un juego, su ficha y sus tiendas (Steam AppID).
- **Persistencia.** Los metadatos se copian en el registro del juego; la biblioteca no vuelve a consultar las fuentes.
- **Carátulas.** IGDB: su carátula (`t_cover_big_2x`). RAWG y Wikidata: la vertical del CDN de Steam si hay AppID, o la imagen recortada a 2:3. Si no hay ninguna, una generada. En la ficha se puede elegir otra (Steam o SteamGridDB).
- **Errores.** Caché en memoria por consulta; los 429 y 5xx se reintentan.
- **Atribución.** Se enlaza a la fuente en el buscador, la biblioteca y el mural.

## SteamGridDB

Carátulas y logos de la comunidad ([steamgriddb.com](https://www.steamgriddb.com/)). Necesita la clave personal de la cuenta (Preferencias → API), enviada como `Authorization: Bearer`.

- **Ficha del juego** (desde el mural o «Ver ficha» en la biblioteca): «Cambiar carátula» muestra las verticales (600×900 y similares) y «Elegir logo» los logos transparentes. Si el juego no se identifica por su Steam AppID ni por título exacto, se ofrece elegir entre los resultados. El cambio se puede deshacer.
- **Mural**: «Buscar N logos» toma el logo mejor valorado de cada juego que sale en círculo. Las imágenes se descargan por la parte nativa y se usan como blob para poder recortarlas y exportarlas.
- Solo imágenes estáticas, sin contenido adulto ni de broma.

## IGDB

Catálogo principal y tiempos para completar cada juego (historia, normal y al 100 %), de `game_time_to_beats`. Se autentica con una aplicación de Twitch (Client ID + Client Secret, flujo `client_credentials`); el token dura unos 60 días, se guarda en el Administrador de credenciales y se renueva solo.

- El juego se busca por Steam AppID (`external_games`) o, si no, por título exacto (y año si hay varios).
- Los juegos encontrados en IGDB traen sus tiempos al añadirlos; los de RAWG, Wikidata o alta manual se consultan en segundo plano. En la ficha se puede volver a consultar.
- **Ajustes → IGDB → «Actualizar N fichas con IGDB»** pasa a IGDB las fichas que vienen de otras fuentes (descripción, géneros, plataformas, desarrolladores, tiempos). Conserva el id interno, la carátula, la imagen de fondo, el logo, el estado, la valoración y el playtime de RAWG. Antes copia `library.json` a `library-antes-igdb-<fecha>.json` en la carpeta de datos.
- La «Duración» que se muestra es la partida normal de IGDB si existe; si no, el playtime de RAWG.
- Las peticiones van en serie, por debajo del límite de 4 por segundo.

## Limitaciones conocidas

- La duración estimada de RAWG es la media de horas de sus usuarios: orientativa. IGDB tiene tiempos de menos juegos, pero más fiables.
- Los géneros y etiquetas de RAWG están en inglés.
- El plan gratuito de RAWG tiene un cupo mensual; cuando se agota, la búsqueda pasa a Wikidata.
- Algunos juegos no tienen Steam AppID o carátula vertical en Steam; se usa otra imagen o la generada.
- Descubrir es solo un acceso a una fase futura; no muestra recomendaciones.
