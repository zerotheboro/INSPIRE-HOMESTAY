import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Inspire Homestay & Coffee | Đặt phòng tại Biên Hòa",
  description:
    "Đặt phòng linh hoạt theo giờ, qua đêm, ngày đêm cùng tiệc BBQ và ăn sáng tại Inspire Homestay & Coffee, Biên Hòa, Đồng Nai.",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "Inspire Homestay & Coffee | Đặt phòng tại Biên Hòa",
    description:
      "9 phòng nghỉ 50 m² giữa không gian xanh tại Biên Hòa. Đặt linh hoạt 4 giờ, 8 giờ, qua đêm, ngày đêm, ăn sáng & BBQ.",
    locale: "vi_VN",
    type: "website",
    images: [{ url: "/garden-cover.webp", alt: "Khu vườn tại Inspire Homestay & Coffee" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#14683a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
