import type { NextConfig } from "next";

// Every page: no other site may show FableChat inside its own page (and so borrow your clicks),
// the address of the page you are on is not sent along with requests, and a file is what its
// type says. The CSP is deliberately narrow: the browser talks to the model programs at
// addresses you choose, so connections and pictures are not limited here. API routes set
// their own headers (assets and pass-through answers are sandboxed there).
const nextConfig: NextConfig = {
  async headers() {
    return [{
      source: "/((?!api/).*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
};

export default nextConfig;
