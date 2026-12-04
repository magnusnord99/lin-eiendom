import Link from "next/link";

export default function Footer() {
  return (
    <footer className="bg-[var(--primary)] text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
                <rect width="40" height="40" rx="6" fill="rgba(255,255,255,0.15)"/>
                <polygon points="6,6 16,6 23,22 23,34 17,34 17,22 9,22" fill="white"/>
                <polygon points="22,6 34,6 31,22 19,22" fill="#4A90D9"/>
              </svg>
              <span className="font-black text-xl tracking-tight uppercase leading-none">
                <span className="text-white">YAPPU</span><span className="text-[#4A90D9]">CCINO</span>
              </span>
            </div>
            <p className="text-white/70 text-sm leading-relaxed">
              Vi kjøper boliger som trenger renovering, pusser dem opp og selger
              eller leier dem ut. Karl Johns Veg 12.
            </p>
          </div>

          {/* Links */}
          <div>
            <h3 className="font-semibold mb-4 text-sm uppercase tracking-wider text-white/50">
              Navigasjon
            </h3>
            <ul className="space-y-2 text-sm">
              {[
                { href: "/boliger", label: "Våre boliger" },
                { href: "/selg-til-oss", label: "Selg til oss" },
                { href: "/om-oss", label: "Om oss" },
                { href: "/kontakt", label: "Kontakt" },
              ].map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-white/70 hover:text-white transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h3 className="font-semibold mb-4 text-sm uppercase tracking-wider text-white/50">
              Kontakt
            </h3>
            <ul className="space-y-2 text-sm text-white/70">
              <li>post@lineiendom.no</li>
              <li>+47 952 37 615</li>
              <li>Karl Johns Veg 12</li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/20 mt-10 pt-6 flex flex-col sm:flex-row justify-between items-center gap-4 text-sm text-white/50">
          <p>© {new Date().getFullYear()} Yappuccino AS. Alle rettigheter forbeholdt.</p>
          <Link href="/admin" className="hover:text-white/80 transition-colors">
            Admin
          </Link>
        </div>
      </div>
    </footer>
  );
}
