export default function WorkspaceLoading() {
  return (
    <main id="konten" className="screen-state" aria-busy="true" tabIndex={-1}>
      <p role="status">Memuat workspace…</p>
      <div className="loading-lines" aria-hidden="true"><span /><span /><span /></div>
    </main>
  );
}
