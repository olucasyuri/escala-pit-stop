import type { Metadata } from "next";
import { Cinzel, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const cinzel = Cinzel({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-cinzel",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mapa do Maroto Ops — Escala 5×2, Call Center & Control Desk",
  description:
    "Central mágica de gestão de Call Center e Control Desk: escala 5×2 (07:12 + pausas 10-20-10), capacidade por TMA, férias, quem está OFF, treinamentos e mural de avisos.",
  manifest: "/manifest.json",
  icons: {
    icon: "/owl-icon.png",
    apple: "/owl-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} ${cinzel.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#f6f1e6] font-sans text-stone-900 antialiased">
        {children}
      </body>
    </html>
  );
}
