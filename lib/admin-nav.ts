/** Az admin menüpontjai (a sorrend a menü sorrendje). */
export const adminNav = [
  { href: "/admin", label: "Foglalások" },
  { href: "/admin/bevetelek", label: "Bevételek" },
  { href: "/admin/sajat-orak", label: "Saját órák" },
  { href: "/admin/termek", label: "Termek" },
  { href: "/admin/szovegek", label: "Szövegek" },
  { href: "/admin/kuponok", label: "Kuponok" },
  { href: "/admin/fizetes", label: "Fizetés és e-mailek" },
  { href: "/admin/adminok", label: "Adminok" },
] as const;
