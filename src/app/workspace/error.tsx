"use client";

import { RouteLink } from "@/components/route-link";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <main id="konten" className="screen-state" tabIndex={-1}>
      <h1>Halaman belum bisa dimuat</h1>
      <p className="description">Coba muat ulang halaman atau kembali ke daftar workspace.</p>
      <div className="screen-actions">
        <button type="button" className="primary" onClick={reset}>Coba lagi</button>
        <RouteLink className="secondary" href="/workspace">Daftar workspace</RouteLink>
      </div>
    </main>
  );
}
