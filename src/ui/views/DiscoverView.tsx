/** Descubrir: acceso reservado a la fase 2. No muestra recomendaciones simuladas. */
export function DiscoverView() {
  return (
    <main className="main page">
      <div className="titlerow">
        <h1>Descubrir</h1>
      </div>
      <div className="empty" style={{ paddingTop: 24 }}>
        <p className="t">Disponible en una próxima fase</p>
        <p className="d">
          Aquí aparecerán juegos que no están en tu biblioteca, elegidos a partir de tus valoraciones y estados reales, con una breve explicación de por qué se sugieren.
          Mientras tanto, tu biblioteca ya recoge las señales que se usarán.
        </p>
        <div className="acts">
          <a className="ghost" href="#/biblioteca">
            Volver a la biblioteca
          </a>
        </div>
      </div>
    </main>
  );
}
