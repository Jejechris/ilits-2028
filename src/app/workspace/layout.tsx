import type { ReactNode } from "react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { logout } from "./actions";
import "./workspace.css";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-frame">
      <a className="skip-link" href="#konten">Lewati ke konten</a>
      <header className="app-top">
        <div className="app-top-inner">
          <Link href="/workspace" className="brand-link"><Brand /></Link>
          <form action={logout}><button className="plain-button">Keluar</button></form>
        </div>
      </header>
      {children}
    </div>
  );
}
