import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import StorageNotice from "./components/StorageNotice";
import "./globals.css";
import "./landing.css";
import "./auth.css";
import "./inicio/dark-theme.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "DOCCLIN: gestão para clínicas odontológicas", template: "%s | DOCCLIN" },
  description: "Agenda, pacientes, prontuário, estoque, financeiro e equipe da clínica em um só sistema.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body className={`${geistSans.variable} ${geistMono.variable}`}>{children}<StorageNotice/></body></html>;
}
