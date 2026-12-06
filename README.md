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
- **Clave de RAWG**: en el Administrador de credenciales de Windows (servicio `playtrail`, nombre `rawg`), nunca en archivos ni en el código compilado. Se gestiona en **Ajustes**.

Los tipos están en [src/domain/types.ts](src/domain/types.ts). Cada registro guarda `status`, `rating` (1–5 o `null`), `priority`, `createdAt`, `updatedAt` y en `game` los metadatos del catálogo (título, carátula, géneros, etiquetas, desarrolladores, descripción, fecha, duración estimada, plataformas e identificadores externos). La interfaz accede a los datos mediante [src/data/repository.ts](src/data/repository.ts); la implementación local está en [src/data/localRepository.ts](src/data/localRepository.ts).

## Parte nativa

[src-tauri/src/lib.rs](src-tauri/src/lib.rs) expone solo estos comandos: leer y guardar los dos almacenes, leer, guardar y borrar claves, escribir el archivo elegido en un diálogo de guardar y leer el elegido en uno de abrir. [src/platform.ts](src/platform.ts) los envuelve y ofrece equivalentes web para `dev:web` y las pruebas.

Permisos ([src-tauri/capabilities/default.json](src-tauri/capabilities/default.json)):

- HTTP solo hacia `api.rawg.io` y `www.wikidata.org` (plugin HTTP de Tauri, sin CORS).
- Abrir enlaces `https://` en el navegador del sistema y la carpeta de datos en el Explorador.
- Diálogos de abrir y guardar.

La CSP de [tauri.conf.json](src-tauri/tauri.conf.json) solo permite scripts propios; las imágenes pueden venir de cualquier `https:` (Steam, RAWG).

## Catálogo

El buscador de «Añadir juego» usa [RAWG](https://rawg.io/) como fuente principal y [Wikidata](https://www.wikidata.org/) (CC0, sin clave) si no hay clave o RAWG falla.

- **Búsqueda.** Con una espera de 400 ms al teclear, `GET /api/games?search=…`. Al elegir un juego se piden su ficha (descripción, desarrolladores) y sus tiendas (Steam AppID).
- **Persistencia.** Los metadatos se copian en el registro del juego; la biblioteca no vuelve a consultar RAWG.
- **Carátulas.** La vertical del CDN de Steam si hay AppID; si no, la imagen de RAWG recortada a 2:3; si no, una generada.
- **Errores.** Caché en memoria por consulta; los 429 y 5xx se reintentan respetando `retry-after`.
- **Atribución.** Los términos de RAWG exigen enlazar a RAWG donde se muestran sus datos: aparece en el buscador, la biblioteca y el mural.

## Limitaciones conocidas

- La duración estimada de RAWG es la media de horas de sus usuarios: orientativa.
- Los géneros y etiquetas de RAWG están en inglés.
- El plan gratuito de RAWG tiene un cupo mensual; cuando se agota, la búsqueda pasa a Wikidata.
- Algunos juegos no tienen Steam AppID o carátula vertical en Steam; se usa otra imagen o la generada.
- Descubrir es solo un acceso a una fase futura; no muestra recomendaciones.
