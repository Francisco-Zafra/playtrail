# Playtrail: biblioteca personal y descubrimiento de videojuegos

## Instrucciones para Claude

Implementa Playtrail a partir del frontend y diseño ya aprobados. Inspecciona primero el repositorio, identifica su estructura y reutiliza sus componentes. No reconstruyas la interfaz desde cero ni cambies su identidad visual sin una razón técnica justificada. Utiliza Playtrail como nombre visible del producto y `playtrail` como identificador técnico cuando sea necesario.

**Prioridad absoluta: completar la fase 1 (biblioteca).** Las fases posteriores son decisiones de diseño que deben quedar documentadas, no funcionalidades que haya que implementar ahora.

## 1. Objetivo y experiencia de usuario

- Combinar la sencillez de NXTO para gestionar la biblioteca con un futuro sistema de descubrimiento inspirado en GameCrawler.
- Aplicación principalmente de escritorio, adaptable a pantallas pequeñas sin sacrificar la experiencia en PC.
- Diseño sobrio, integrado, elegante y minimalista; tema claro/oscuro según sistema, con elección manual opcional.
- Las carátulas son protagonistas. Evitar dashboards genéricos, exceso de cajas, sombras, degradados y estética gamer de neón.
- Añadir un juego debe requerir pocos clics y no exigir rellenar campos innecesarios.

## 2. Arquitectura y presupuesto

| Componente | Tecnología propuesta |
|---|---|
| Frontend | React + TypeScript + Vite, si coincide con el proyecto existente |
| Hosting | GitHub Pages |
| Despliegue | GitHub Actions |
| Identidad | Firebase Authentication (Google) |
| Persistencia | Cloud Firestore |
| Catálogo | Proveedor desacoplado; evaluar IGDB, RAWG u opciones legales gratuitas |
| Automatizaciones futuras | n8n autohospedado, si resulta necesario |

Mantener la aplicación operativa sin contratar servicios de pago ni activar facturación. Comprobar cuotas y condiciones vigentes antes de elegir una API. No usar Firebase Cloud Functions si requiere pasar al plan de facturación. No depender de un servidor doméstico para que la biblioteca básica funcione, si es posible.

La aplicación de GitHub Pages es estática; no puede guardar secretos ni ejecutar backend. La configuración pública del SDK de Firebase no debe confundirse con credenciales privadas de administración. No incluir tokens privados, claves de terceros, cookies de sesión, contraseñas ni cuentas de servicio en el frontend, el repositorio o los artefactos compilados. Una variable VITE_* acaba siendo visible en el navegador.

## 3. Fase 1: biblioteca funcional

### Funcionalidades

- Autenticación con Google, persistencia de sesión, cierre de sesión y aislamiento de bibliotecas por UID.
- Pantalla principal Biblioteca con cuadrícula de carátulas, navegación rápida, agrupación por estado y vista de todos los juegos.
- Estados mutuamente excluyentes: `backlog`, `playing`, `completed`, `abandoned` (Pendiente, Jugando, Completado, Abandonado).
- Valoración opcional de 1 a 5 estrellas. Sin nota es distinto de 3/5. El estado y la valoración son independientes.
- Horas jugadas opcionales (no confundir con duración estimada de un videojuego).
- Prioridad baja, media o alta para pendientes; valor inicial media.
- Añadir, modificar y quitar juegos; actualizar estado y valoración desde la biblioteca.
- Buscador, filtros por estado, género, prioridad y valoración; ordenación por fecha de incorporación, título, valoración y duración estimada cuando exista.
- Mantener preferencias de interfaz, como ordenación y filtros, entre sesiones.
- No pedir motivos de abandono ni puntuaciones por categorías.

### Flujo de añadir juego

1. Pulsar Añadir juego.
2. Escribir un título en un buscador integrado, con resultados y carátulas.
3. Escoger el juego exacto y el estado (por defecto, pendiente).
4. Guardar; valoración, horas y prioridad son opcionales y editables posteriormente.

No añadir duplicados: si ya existe un registro, mostrar su estado y permitir editarlo. Distinguir versiones y ediciones cuando proceda. El buscador debe tener estados de carga, error y ausencia de resultados. Si el catálogo remoto no puede consultarse de forma gratuita y segura, incorporar alta manual provisional con título y datos mínimos, sin romper el resto del flujo.

### Modelo de datos propuesto

Separar metadatos de catálogo de información personal. Diseñar interfaces TypeScript y una capa de repositorios que evite que los componentes dependan directamente de Firestore.

```
users/{uid}
  settings/{documentId}
  library/{gameId}
games/{gameId}
```

Registro de biblioteca: `gameId`, `status`, `rating` (1-5 o nulo), `hoursPlayed` (número no negativo o nulo), `priority` (baja/media/alta o nulo), `createdAt`, `updatedAt`.

Registro de catálogo: identificador interno estable, título, carátula, géneros, fecha de lanzamiento si existe, duración estimada si existe, plataforma(s), proveedores e identificadores externos (Steam AppID, RAWG ID, IGDB ID, cuando estén disponibles). Conservar procedencia de datos y permitir actualización futura. No inventar identificadores ni información faltante.

### Firebase y seguridad

- Configurar Authentication y Firestore mediante SDK modular. Autorizar los dominios reales de desarrollo y producción en Authentication.
- Reglas de Firestore con denegación por defecto: cada usuario solo accede a sus datos, incluidos subdocumentos, y validar tipos, valores permitidos y campos mutables. El catálogo compartido puede ser legible según diseño, pero no editable arbitrariamente desde el cliente.
- Si no hay un escritor de catálogo confiable gratuito, almacenar una copia de metadatos dentro del registro privado o una estructura privada por usuario hasta disponer de uno, sin abrir escrituras globales.
- Incluir las reglas en el repositorio, probarlas con el emulador: usuario A no puede leer ni modificar usuario B; usuario no autenticado debe ser rechazado; operaciones válidas del propio usuario funcionan.
- No usar reglas abiertas, Admin SDK desde cliente ni exponer credenciales de servicio.
- No conectar, autenticar ni solicitar permisos de Steam durante esta fase.

### Migración y copias

Implementar exportación e importación JSON versionada (con esquema documentado), con validación, vista previa, resumen de importados/omitidos y política de duplicados explícita. No sobrescribir valoraciones existentes sin indicar el conflicto y confirmar. Preparar la migración de la biblioteca de NXTO (52 juegos en el momento de la conversación), conservando nombres, estados, notas, prioridades y horas cuando su procedencia sea realmente verificable. No asumir que toda duración mostrada por NXTO son horas efectivamente jugadas. No modificar ni borrar NXTO. Permitir restaurar los datos mediante exportación/importación.

### Navegación

Biblioteca como vista principal; Estadísticas sencillas si ya forman parte del diseño aprobado (recuentos por estado, horas registradas y géneros). Descubrir puede figurar como acceso de futura fase, sin mostrar recomendaciones simuladas como si fueran reales.

## 4. Despliegue y entrega

- Reutilizar la configuración del proyecto y lockfile existentes. Usar `npm ci` para compilación reproducible.
- Configurar `base` de Vite para el nombre real del repositorio en GitHub Pages (por ejemplo, `/Playtrail/` si ese es su nombre). Resolver la navegación SPA y recargas en rutas internas, preferiblemente mediante hash routing si encaja con la app existente.
- Workflow de GitHub Actions en `.github/workflows/` para compilar y desplegar desde la rama principal; permisos mínimos necesarios.
- Mantener un `.env.example` sin secretos y documentar configuración pública Firebase, dominios autorizados, proyecto Firestore, reglas y despliegue. No crear un proyecto Firebase ni modificar servicios externos sin las decisiones y autorización del usuario.
- No publicar el sitio hasta que esté comprobado que la biblioteca permanece privada tras autenticación.
- Incluir scripts de desarrollo, build y tests; instrucciones claras en README para reproducir y desplegar.
- Documentación oficial: [Vite y GitHub Pages](https://vite.dev/guide/static-deploy.html), [Firebase Web](https://firebase.google.com/docs/web/setup), [reglas de Firestore](https://firebase.google.com/docs/firestore/security/get-started), [precios de Firebase](https://firebase.google.com/pricing).

### Criterios de aceptación de la fase 1

- Una persona autenticada puede añadir y editar un juego en segundos, incluso con valoración vacía.
- Tras recargar, su biblioteca mantiene los datos y preferencias.
- Un juego abandonado puede conservar cualquier valoración; ningún estado implica una valoración automática.
- No hay duplicados y la importación/exportación conserva los datos.
- El registro de horas jugadas es opcional; se distingue de duración estimada.
- El usuario puede buscar, filtrar, ordenar y cambiar estados desde la biblioteca.
- No existe acceso cruzado a bibliotecas ni datos privados expuestos.
- El proyecto compila y funciona en GitHub Pages, sin dependencias de pago obligatorias.
- Se preserva el diseño aprobado y se informa de limitaciones o decisiones pendientes.

## 5. Fase 2 (NO implementar ahora): recomendador propio

La vista Descubrir debe mostrar juegos que no estén en la biblioteca, con tres acciones principales, discretas y claras:

| Acción | Semántica |
|---|---|
| Guardar | Añade al backlog y lo excluye de recomendaciones de descubrimiento |
| No me interesa | Descarta el título; señal negativa débil, sin afirmar que se ha jugado |
| Saltar | Omite por ahora, sin penalizar preferencias; puede reaparecer más adelante |

Incluir una acción secundaria «Ya lo he jugado» que despliegue estados (incluido Abandonado) y valoración opcional de 1 a 5. No saturar la tarjeta principal de botones. Esto permite corregir el historial cuando el algoritmo sugiera un juego conocido.

### Historial independiente

En una futura colección privada `users/{uid}/discoveryHistory/{gameId}`, conservar acciones, fechas y origen de la recomendación. Poder consultar y deshacer descartes. No almacenar juegos saltados como parte de la biblioteca; no confundir «No me interesa» con «No me ha gustado». Los juegos conocidos se excluyen del flujo de descubrir, mientras que los pendientes pueden tener una sección separada en biblioteca para elegir el próximo juego.

### Algoritmo futuro

- Usar valoraciones reales de biblioteca, estados, géneros, etiquetas, mecánicas, plataformas, duración y similitud entre juegos; valorar evidencia explícita por encima de descartes de títulos no jugados.
- Un 3/5 es neutral; un juego sin valorar no es una señal negativa ni positiva fuerte.
- Abandono no equivale a disgusto: usar conjuntamente estado y nota, sin invalidar una buena valoración.
- Explicar brevemente por qué se recomienda un juego y evitar porcentajes de compatibilidad que aparenten precisión estadística sin fundamento.
- Diversificar candidatos y evitar recomendar únicamente juegos del mismo género. Preferir un modelo gratuito que pueda ejecutarse localmente o en el cliente, evaluando calidad antes de añadir modelos más complejos.

## 6. Fase 3 (NO implementar ahora): Steam y fuentes externas

Interesa especialmente aprovechar las siguientes secciones públicas de Steam como fuentes de candidatos:

- Novedades populares.
- Más vendidos.
- Próximos lanzamientos populares.
- Ofertas.
- Gratuitos populares.
- Destacados generales.

Aplicar posteriormente nuestros filtros, exclusiones y orden personalizado a esas listas; distinguir claramente origen Steam y clasificación propia. No presentar nuestras recomendaciones como recomendaciones oficiales de Steam.

Las secciones personalizadas «Destacados y recomendados», «Lista de descubrimientos» y el [recomendador interactivo](https://store.steampowered.com/recommender/) son interesantes, pero no se ha identificado una API pública oficial para recuperar directamente todas las recomendaciones vinculadas a la cuenta. No asumir que existe ni implementar métodos privados no documentados, automatizar sesiones autenticadas, extraer cookies, eludir controles o solicitar contraseñas. Priorizar importación manual de títulos/enlaces seleccionados por el usuario y evaluar integraciones oficiales de solo lectura cuando proceda.

Las listas públicas pueden actualizarse periódicamente (por ejemplo, cada 6 horas) mediante un n8n autohospedado, siempre que la fuente y sus términos permitan esa consulta. Usar caché y respetar los límites de acceso. Una automatización futura puede guardar resultados normalizados en Firestore o un catálogo estático. No almacenar secretos de Steam en el navegador ni exigir que el usuario haga público su perfil para usar la biblioteca.

Referencias: [Steam Charts](https://store.steampowered.com/charts/), [descripción de Steam Discovery](https://store.steampowered.com/about/newstore2016/), [Steamworks API](https://partner.steamgames.com/doc/webapi/iplayerservice).

## 7. Orden de ejecución para Claude

1. Revisar código y diseño existentes; informar de la estructura y decisiones que puedan bloquear el desarrollo.
2. Implementar modelos, capa de acceso a datos y autenticación.
3. Conectar biblioteca, edición, alta y filtros al almacenamiento real.
4. Resolver catálogo con una opción gratuita y segura; desacoplarlo para evitar bloqueo por un proveedor.
5. Implementar exportación/importación y pruebas de seguridad y funcionalidad.
6. Configurar build, GitHub Pages y documentar Firebase; comprobar la compilación.
7. Entregar un resumen de lo realizado, instrucciones de configuración y limitaciones pendientes. Mantener las fases 2 y 3 en este documento, sin desarrollarlas aún.
