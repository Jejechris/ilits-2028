import { Brand } from "@/components/brand";
import { RouteLink } from "@/components/route-link";

export default function NotFound() {
  return (
    <main id="konten" className="screen-state" tabIndex={-1}>
      <Brand />
      <h1>Halaman tidak tersedia</h1>
      <p className="description">Buka daftar workspace untuk melihat halaman yang bisa kamu akses.</p>
      <div className="screen-actions"><RouteLink className="primary" href="/workspace">Buka workspace</RouteLink></div>
    </main>
  );
}
