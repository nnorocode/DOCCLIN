import type { Metadata } from "next";
import "../../inicio/module-design-system.css";
import "./acesso.css";

export const metadata: Metadata = {
  title: "Acesso DOCCLIN · Laboratório",
  robots: { index: false, follow: false },
};

export default function AccessLabLayout({ children }: { children: React.ReactNode }) {
  return children;
}
