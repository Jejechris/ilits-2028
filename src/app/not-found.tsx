import Link from "next/link";
import { Brand } from "@/components/brand";

export default function NotFound() {
  return (
    <main id="konten" className="screen-state" tabIndex={-1}>
      <Brand />
      <h1>Halaman tidak tersedia</h1>
      <p className="description">Buka daftar workspace untuk melihat halaman yang bisa kamu akses.</p>
      <div className="screen-actions"><Link className="primary" prefetch={false} href="/workspace">Buka workspace</Link></div>
    </main>
  );
}
